//! Fetches a song ahead of the player in bounded ranges (#806).
//!
//! googlevideo paces one open-ended request at about the song's bitrate, and `WebKitGTK` waits for
//! its download buffer (about 170 to 390 KB) to fill before a song starts, so a song asked for as
//! one long request started 2 to 9 s late on Linux. Ranges of 1 MiB or less come back at full
//! speed. One buffer per song answers every request the element makes, including the reconnect
//! `WebKitGTK` makes about every 180 KB when bytes arrive fast.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use futures_util::future::BoxFuture;
use futures_util::stream::FuturesOrdered;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio::sync::watch;
use tracing::{debug, warn};

use super::proxy::{CORS_HEADERS, MEDIA_STALL_TIMEOUT, debug_refusal_due, parse_range_spec};
use super::range::parse_content_range;
use super::swap::StreamLink;

/// Holds the start of a song with 20 s clusters (about 390 KB) in one quick request.
const FIRST_CHUNK: u64 = 512 * 1024;
const CHUNK: u64 = 1024 * 1024;
const IN_FLIGHT: usize = 2;
/// How far the fetcher runs ahead of the furthest byte the element has asked for.
const MAX_AHEAD: u64 = 8 * 1024 * 1024;
/// Longer files, such as hour-long mixes, are relayed directly instead of held in memory.
const MAX_FILL_BYTES: u64 = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 96 * 1024 * 1024;
const MAX_CHUNK_ATTEMPTS: u32 = 4;
/// Links one range may move through before the song is left to the direct relay.
const MAX_CHUNK_MOVES: u32 = 3;
/// A request this far past the fetched bytes is a seek, which a direct range answers sooner.
const SEEK_DISTANCE: u64 = 2 * 1024 * 1024;
const FIRST_CHUNK_WAIT: Duration = Duration::from_secs(30);
const IDLE: Duration = Duration::from_mins(10);
const WRITE_SLICE: u64 = 256 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Progress {
    Starting,
    Filling { filled: u64, total: u64 },
    Failed,
}

/// What the fetcher writes and every reader of the song reads.
struct Shared {
    data: Mutex<Vec<u8>>,
    content_type: Mutex<Option<String>>,
    progress: watch::Sender<Progress>,
}

impl Shared {
    fn append(&self, bytes: &[u8], total: u64) {
        let filled = {
            let mut data = self.data.lock().unwrap();
            data.extend_from_slice(bytes);
            data.len() as u64
        };
        self.progress
            .send_replace(Progress::Filling { filled, total });
    }

    fn fail(&self) {
        self.progress.send_replace(Progress::Failed);
    }
}

struct Fill {
    shared: Arc<Shared>,
    /// The byte the fetcher may fetch up to. Dropping the fill ends its fetcher.
    wanted: watch::Sender<u64>,
    last_used: Mutex<Instant>,
}

impl Fill {
    fn want(&self, until: u64) {
        *self.last_used.lock().unwrap() = Instant::now();
        self.wanted.send_if_modified(|wanted| {
            let more = until > *wanted;
            if more {
                *wanted = until;
            }
            more
        });
    }

    fn idle(&self) -> Duration {
        self.last_used.lock().unwrap().elapsed()
    }

    fn size(&self) -> u64 {
        self.shared.data.lock().unwrap().len() as u64
    }

    /// The fetched length and the song's length once the first chunk is in, `None` if it failed.
    async fn settled(&self) -> Option<(u64, u64)> {
        let mut progress = self.shared.progress.subscribe();
        let settled = tokio::time::timeout(
            FIRST_CHUNK_WAIT,
            progress.wait_for(|progress| *progress != Progress::Starting),
        )
        .await
        .ok()?
        .ok()
        .map(|progress| *progress)?;
        match settled {
            Progress::Filling { filled, total } => Some((filled, total)),
            Progress::Starting | Progress::Failed => None,
        }
    }
}

/// Another link to the same file as the refused one, given with when it was swapped in (`None`
/// for the link the session was registered with).
pub(super) type Relinker =
    Arc<dyn Fn(String, Option<Instant>) -> BoxFuture<'static, Option<StreamLink>> + Send + Sync>;

#[derive(Clone)]
struct Link {
    url: String,
    user_agent: String,
    swapped_at: Option<Instant>,
}

/// Where a song's bytes come from.
pub(super) struct Upstream {
    client: reqwest::Client,
    link: Mutex<Link>,
    relink: Relinker,
}

impl Upstream {
    pub(super) fn new(
        client: reqwest::Client,
        url: String,
        user_agent: String,
        relink: Relinker,
    ) -> Self {
        Self {
            client,
            link: Mutex::new(Link {
                url,
                user_agent,
                swapped_at: None,
            }),
            relink,
        }
    }

    fn link(&self) -> Link {
        self.link.lock().unwrap().clone()
    }

    /// Moves on from `refused`, and says whether there is another link to ask.
    async fn move_on(&self, refused: &Link) -> bool {
        // The other range in flight may have met the refusal first.
        if self.link().url != refused.url {
            return true;
        }
        let Some(link) = (self.relink)(refused.url.clone(), refused.swapped_at).await else {
            return false;
        };
        *self.link.lock().unwrap() = Link {
            url: link.url,
            user_agent: link.user_agent,
            swapped_at: Some(link.issued_at),
        };
        true
    }
}

/// The music sessions that may be filled ahead, and their fills.
#[derive(Default)]
pub(super) struct FillAhead {
    allowed: Mutex<HashSet<String>>,
    fills: Mutex<HashMap<String, Arc<Fill>>>,
}

impl FillAhead {
    pub(super) fn allow(&self, token: String) {
        self.allowed.lock().unwrap().insert(token);
    }

    pub(super) fn allows(&self, token: &str) -> bool {
        self.allowed.lock().unwrap().contains(token)
    }

    /// Forgets the sessions `live` no longer knows and the fills nobody read for a while.
    pub(super) fn prune(&self, live: impl Fn(&str) -> bool) {
        self.allowed.lock().unwrap().retain(|token| live(token));
        self.fills
            .lock()
            .unwrap()
            .retain(|token, fill| live(token) && fill.idle() < IDLE);
    }

    fn existing(&self, token: &str) -> Option<Arc<Fill>> {
        self.fills.lock().unwrap().get(token).cloned()
    }

    fn get_or_start(&self, token: &str, upstream: impl FnOnce() -> Upstream) -> Arc<Fill> {
        let mut fills = self.fills.lock().unwrap();
        if let Some(fill) = fills.get(token) {
            return Arc::clone(fill);
        }
        let shared = Arc::new(Shared {
            data: Mutex::new(Vec::new()),
            content_type: Mutex::new(None),
            progress: watch::Sender::new(Progress::Starting),
        });
        let (wanted, wanted_rx) = watch::channel(MAX_AHEAD);
        tokio::spawn(fetch(Arc::clone(&shared), wanted_rx, upstream()));
        let fill = Arc::new(Fill {
            shared,
            wanted,
            last_used: Mutex::new(Instant::now()),
        });
        fills.insert(token.to_string(), Arc::clone(&fill));

        fills.retain(|_, fill| fill.idle() < IDLE);
        let mut held: u64 = fills.values().map(|fill| fill.size()).sum();
        while held > MAX_TOTAL_BYTES {
            let Some(oldest) = fills
                .iter()
                .filter(|(_, other)| !Arc::ptr_eq(other, &fill))
                .max_by_key(|(_, other)| other.idle())
                .map(|(token, _)| token.clone())
            else {
                break;
            };
            if let Some(removed) = fills.remove(&oldest) {
                held = held.saturating_sub(removed.size());
            }
        }
        fill
    }
}

/// Answers a GET for the music session `token` from its fill. `false` leaves it to the direct
/// relay: the song is too long to hold, its fill failed, the range is a far seek, or it is a
/// small range (an HLS segment) that no fill holds yet.
pub(super) async fn serve(
    fills: &FillAhead,
    socket: &mut TcpStream,
    token: &str,
    upstream: impl FnOnce() -> Upstream,
    range: Option<&str>,
    content_type: &str,
) -> std::io::Result<bool> {
    let (start, end) = parse_range_spec(range);
    let open = end.is_none_or(|end| end.saturating_sub(start) >= CHUNK);
    let fill = if open {
        fills.get_or_start(token, upstream)
    } else if let Some(fill) = fills.existing(token) {
        fill
    } else {
        return Ok(false);
    };
    let Some((filled, total)) = fill.settled().await else {
        return Ok(false);
    };
    if range.is_some() && start >= total {
        let head = format!(
            "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total}\r\nContent-Length: 0\r\n{CORS_HEADERS}Connection: close\r\n\r\n"
        );
        socket.write_all(head.as_bytes()).await?;
        return Ok(true);
    }
    let last = end.map_or(total - 1, |end| end.min(total - 1));
    if (!open && last >= filled) || start > filled + SEEK_DISTANCE {
        return Ok(false);
    }

    let content_type = fill
        .shared
        .content_type
        .lock()
        .unwrap()
        .clone()
        .unwrap_or_else(|| content_type.to_string());
    let length = last - start + 1;
    let status = if range.is_some() {
        format!("206 Partial Content\r\nContent-Range: bytes {start}-{last}/{total}")
    } else {
        "200 OK".to_string()
    };
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {length}\r\nAccept-Ranges: bytes\r\n{CORS_HEADERS}Cache-Control: private, max-age=1800\r\nConnection: close\r\n\r\n"
    );
    socket.write_all(head.as_bytes()).await?;

    let mut progress = fill.shared.progress.subscribe();
    let mut at = start;
    while at <= last {
        fill.want(at + MAX_AHEAD);
        let slice = {
            let data = fill.shared.data.lock().unwrap();
            let to = (last + 1).min(data.len() as u64).min(at + WRITE_SLICE);
            (at < to).then(|| data[index(at)..index(to)].to_vec())
        };
        if let Some(slice) = slice {
            if socket.write_all(&slice).await.is_err() {
                return Ok(true);
            }
            at += slice.len() as u64;
            continue;
        }
        let next = progress
            .wait_for(|progress| match progress {
                Progress::Filling { filled, .. } => *filled > at,
                Progress::Starting => false,
                Progress::Failed => true,
            })
            .await
            .map(|progress| *progress);
        // The element asks again from here, and that request is relayed directly.
        if !matches!(next, Ok(Progress::Filling { .. })) {
            return Ok(true);
        }
    }
    Ok(true)
}

/// Fills are at most `MAX_FILL_BYTES` long, so every offset fits.
fn index(offset: u64) -> usize {
    usize::try_from(offset).unwrap_or(usize::MAX)
}

struct Chunk {
    bytes: Vec<u8>,
    total: u64,
    content_type: Option<String>,
}

#[derive(Debug)]
enum ChunkError {
    /// A dropped, stalled or cut-short response, or a server error: worth asking again.
    Network,
    /// The link was refused: worth asking another link to the same file.
    Refused,
    /// Answered without the range asked for.
    Status,
    WrongRange,
}

async fn fetch(shared: Arc<Shared>, mut wanted: watch::Receiver<u64>, upstream: Upstream) {
    let upstream = &upstream;
    let started = Instant::now();
    let first = match fetch_chunk(upstream, 0, FIRST_CHUNK - 1).await {
        Ok(first) => first,
        Err(error) => {
            debug!(?error, "fill_ahead_unavailable");
            return shared.fail();
        }
    };
    let total = first.total;
    if total > MAX_FILL_BYTES {
        debug!(total, "fill_ahead_skips_long_file");
        return shared.fail();
    }
    *shared.content_type.lock().unwrap() = first.content_type;
    shared.append(&first.bytes, total);
    debug!(
        total,
        first_chunk_ms = started.elapsed().as_millis(),
        "fill_ahead_started"
    );

    let mut next = first.bytes.len() as u64;
    let mut in_flight = FuturesOrdered::new();
    loop {
        if wanted.has_changed().is_err() {
            return;
        }
        while in_flight.len() < IN_FLIGHT && next < total && next < *wanted.borrow() {
            let last = (next + CHUNK).min(total) - 1;
            in_flight.push_back(async move { fetch_chunk(upstream, next, last).await });
            next = last + 1;
        }
        let Some(result) = in_flight.next().await else {
            if next >= total {
                debug!(
                    total,
                    total_ms = started.elapsed().as_millis(),
                    "fill_ahead_complete"
                );
                return;
            }
            if wanted.changed().await.is_err() {
                return;
            }
            continue;
        };
        match result {
            Ok(chunk) if chunk.total == total => shared.append(&chunk.bytes, total),
            Ok(_) => {
                warn!("fill_ahead_length_changed");
                return shared.fail();
            }
            Err(error) => {
                warn!(?error, "fill_ahead_failed");
                return shared.fail();
            }
        }
    }
}

async fn fetch_chunk(upstream: &Upstream, first: u64, last: u64) -> Result<Chunk, ChunkError> {
    let mut attempt = 0;
    let mut moves = 0;
    loop {
        let link = upstream.link();
        attempt += 1;
        match try_chunk(&upstream.client, &link, first, last).await {
            Err(ChunkError::Refused)
                if moves < MAX_CHUNK_MOVES && upstream.move_on(&link).await =>
            {
                moves += 1;
                attempt = 0;
            }
            Err(ChunkError::Network) if attempt < MAX_CHUNK_ATTEMPTS => {
                tokio::time::sleep(Duration::from_millis(150 * u64::from(attempt))).await;
            }
            result => return result,
        }
    }
}

async fn try_chunk(
    client: &reqwest::Client,
    link: &Link,
    first: u64,
    last: u64,
) -> Result<Chunk, ChunkError> {
    // As in the relay, only the links first handed out are refused for testing.
    if link.swapped_at.is_none() && debug_refusal_due(first) {
        return Err(ChunkError::Refused);
    }
    let response = client
        .get(&link.url)
        .header("User-Agent", &link.user_agent)
        .header("Accept-Encoding", "identity")
        .header("Range", format!("bytes={first}-{last}"))
        .send()
        .await
        .map_err(|_| ChunkError::Network)?;
    let status = response.status().as_u16();
    if status >= 500 {
        return Err(ChunkError::Network);
    }
    if matches!(status, 401 | 403) {
        return Err(ChunkError::Refused);
    }
    if status != 206 {
        debug!(status, "fill_ahead_chunk_refused");
        return Err(ChunkError::Status);
    }
    let header = |name: &str| {
        response
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(ToOwned::to_owned)
    };
    let Some((start, end, Some(total))) = header("Content-Range")
        .as_deref()
        .and_then(parse_content_range)
    else {
        return Err(ChunkError::WrongRange);
    };
    if start != first || total == 0 || end != last.min(total - 1) {
        return Err(ChunkError::WrongRange);
    }
    let content_type = header("Content-Type");
    let expected = end - start + 1;
    let mut bytes = Vec::with_capacity(index(expected));
    let mut body = response.bytes_stream();
    loop {
        match tokio::time::timeout(MEDIA_STALL_TIMEOUT, body.next()).await {
            Ok(None) => break,
            Ok(Some(Ok(part))) => bytes.extend_from_slice(&part),
            Ok(Some(Err(_))) | Err(_) => return Err(ChunkError::Network),
        }
        if bytes.len() as u64 > expected {
            return Err(ChunkError::WrongRange);
        }
    }
    if bytes.len() as u64 != expected {
        return Err(ChunkError::Network);
    }
    Ok(Chunk {
        bytes,
        total,
        content_type,
    })
}

#[cfg(test)]
mod tests {
    use super::{CHUNK, FIRST_CHUNK, FillAhead, MAX_AHEAD, Progress, StreamLink, Upstream, serve};
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    fn byte_at(index: u64) -> u8 {
        (index.wrapping_mul(31) % 251) as u8
    }

    /// A googlevideo stand-in: ranges only, every Range header logged, and the first response
    /// over `drop_once_at` cut off after that many bytes.
    struct Server {
        url: String,
        ranges: Arc<Mutex<Vec<String>>>,
    }

    async fn server(total: u64, drop_once_at: Option<usize>, delay: Duration) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/song", listener.local_addr().unwrap());
        let ranges = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&ranges);
        let dropped = Arc::new(AtomicBool::new(false));
        tokio::spawn(async move {
            loop {
                let (mut socket, _) = listener.accept().await.unwrap();
                let log = Arc::clone(&log);
                let dropped = Arc::clone(&dropped);
                tokio::spawn(async move {
                    let mut head = Vec::new();
                    while !head.windows(4).any(|part| part == b"\r\n\r\n") {
                        let mut bytes = [0; 1024];
                        match socket.read(&mut bytes).await {
                            Ok(0) | Err(_) => return,
                            Ok(count) => head.extend_from_slice(&bytes[..count]),
                        }
                    }
                    let head = String::from_utf8_lossy(&head).to_lowercase();
                    let Some(range) = head
                        .lines()
                        .find_map(|line| line.strip_prefix("range: bytes="))
                        .map(str::to_owned)
                    else {
                        log.lock().unwrap().push("none".into());
                        let _ = socket
                            .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n")
                            .await;
                        return;
                    };
                    log.lock().unwrap().push(range.clone());
                    tokio::time::sleep(delay).await;
                    let (first, last) = range.split_once('-').unwrap();
                    let first: u64 = first.parse().unwrap();
                    let last = last
                        .parse::<u64>()
                        .map_or(total - 1, |last| last.min(total - 1));
                    let body: Vec<u8> = (first..=last).map(byte_at).collect();
                    let response = format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Type: audio/webm\r\nContent-Length: {}\r\nContent-Range: bytes {first}-{last}/{total}\r\n\r\n",
                        body.len()
                    );
                    let _ = socket.write_all(response.as_bytes()).await;
                    let cut = drop_once_at
                        .filter(|at| *at < body.len() && !dropped.swap(true, Ordering::SeqCst));
                    let _ = socket.write_all(&body[..cut.unwrap_or(body.len())]).await;
                });
            }
        });
        Server { url, ranges }
    }

    fn upstream(url: &str) -> impl FnOnce() -> Upstream + use<> {
        let url = url.to_string();
        move || {
            Upstream::new(
                reqwest::Client::new(),
                url,
                "test".into(),
                Arc::new(|_, _| Box::pin(async { None })),
            )
        }
    }

    /// Serves a song until byte `refuse_from`, then refuses as googlevideo does a walled client.
    async fn walled(total: u64, refuse_from: u64) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/walled", listener.local_addr().unwrap());
        tokio::spawn(async move {
            loop {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut head = Vec::new();
                while !head.windows(4).any(|part| part == b"\r\n\r\n") {
                    let mut bytes = [0; 1024];
                    let count = socket.read(&mut bytes).await.unwrap();
                    head.extend_from_slice(&bytes[..count]);
                }
                let head = String::from_utf8_lossy(&head).to_lowercase();
                let (first, last) = head
                    .lines()
                    .find_map(|line| line.strip_prefix("range: bytes=")?.split_once('-'))
                    .map(|(first, last)| {
                        (first.parse::<u64>().unwrap(), last.parse::<u64>().unwrap())
                    })
                    .unwrap();
                if first >= refuse_from {
                    let _ = socket
                        .write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
                        .await;
                    continue;
                }
                let last = last.min(total - 1);
                let head = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {first}-{last}/{total}\r\n\r\n",
                    last - first + 1
                );
                let _ = socket.write_all(head.as_bytes()).await;
                let _ = socket.write_all(&expected(first, last)).await;
            }
        });
        url
    }

    /// The fill of a song whose link is refused from `refuse_from`, and how often it asked for
    /// another link.
    async fn refused_fill(total: u64, refuse_from: u64, twin: Option<String>) -> (Vec<u8>, u32) {
        let asked = Arc::new(AtomicU32::new(0));
        let count = Arc::clone(&asked);
        let url = walled(total, refuse_from).await;
        let fills = allowed();
        let fill = fills.get_or_start("song", || {
            Upstream::new(
                reqwest::Client::new(),
                url,
                "test".into(),
                Arc::new(move |_, _| {
                    count.fetch_add(1, Ordering::SeqCst);
                    let link = twin.clone().map(|url| StreamLink::new(url, "twin".into()));
                    Box::pin(async move { link })
                }),
            )
        });
        let mut progress = fill.shared.progress.subscribe();
        let _ = progress
            .wait_for(|progress| match progress {
                Progress::Filling { filled, .. } => *filled == total,
                Progress::Starting => false,
                Progress::Failed => true,
            })
            .await;
        let data = fill.shared.data.lock().unwrap().clone();
        (data, asked.load(Ordering::SeqCst))
    }

    #[tokio::test]
    async fn a_refused_song_goes_on_from_another_link_at_the_same_byte() {
        let total = 3 * CHUNK;
        for refuse_from in [0, FIRST_CHUNK] {
            let twin = server(total, None, Duration::ZERO).await;
            let (data, asked) = refused_fill(total, refuse_from, Some(twin.url)).await;
            assert_eq!(data, expected(0, total - 1));
            assert!((1..=2).contains(&asked), "asked {asked} times");
        }
    }

    #[tokio::test]
    async fn a_refused_song_with_no_other_link_keeps_what_it_has() {
        let (data, _) = refused_fill(3 * CHUNK, FIRST_CHUNK, None).await;
        assert_eq!(data, expected(0, FIRST_CHUNK - 1));
    }

    #[tokio::test]
    async fn a_song_that_every_link_refuses_stops_asking() {
        let twin = walled(3 * CHUNK, 0).await;
        let (data, asked) = refused_fill(3 * CHUNK, 0, Some(twin)).await;
        assert!(data.is_empty());
        assert!(asked <= super::MAX_CHUNK_MOVES, "asked {asked} times");
    }

    /// One request through `serve`, as the element makes it: status line and body.
    async fn request(
        fills: Arc<FillAhead>,
        url: &str,
        range: Option<&'static str>,
    ) -> (bool, String, Vec<u8>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap())
            .await
            .unwrap();
        let (mut socket, _) = listener.accept().await.unwrap();
        let upstream = upstream(url);
        let served = tokio::spawn(async move {
            serve(&fills, &mut socket, "song", upstream, range, "audio/webm")
                .await
                .unwrap()
        });
        let mut received = Vec::new();
        client.read_to_end(&mut received).await.unwrap();
        let served = served.await.unwrap();
        let split = received
            .windows(4)
            .position(|part| part == b"\r\n\r\n")
            .map_or(0, |at| at + 4);
        let head = String::from_utf8_lossy(&received[..split]).into_owned();
        (
            served,
            head.lines().next().unwrap_or_default().to_string(),
            received[split..].to_vec(),
        )
    }

    fn allowed() -> Arc<FillAhead> {
        let fills = Arc::new(FillAhead::default());
        fills.allow("song".into());
        fills
    }

    fn expected(first: u64, last: u64) -> Vec<u8> {
        (first..=last).map(byte_at).collect()
    }

    #[tokio::test]
    async fn serves_a_whole_song_from_bounded_ranges() {
        let total = 3 * CHUNK + 1234;
        let server = server(total, None, Duration::ZERO).await;
        let (answered, status, body) = request(allowed(), &server.url, None).await;
        assert!(answered);
        assert_eq!(status, "HTTP/1.1 200 OK");
        assert_eq!(body, expected(0, total - 1));
        let ranges = server.ranges.lock().unwrap().clone();
        assert_eq!(ranges[0], format!("0-{}", FIRST_CHUNK - 1));
        assert!(
            ranges.iter().all(|range| !range.ends_with('-')),
            "{ranges:?}"
        );
        let mut starts: Vec<u64> = ranges
            .iter()
            .map(|range| range.split('-').next().unwrap().parse().unwrap())
            .collect();
        starts.sort_unstable();
        assert_eq!(
            starts,
            vec![0, FIRST_CHUNK, FIRST_CHUNK + CHUNK, FIRST_CHUNK + 2 * CHUNK]
        );
    }

    #[tokio::test]
    async fn a_reconnect_reads_the_same_buffer() {
        let total = 2 * CHUNK;
        let server = server(total, None, Duration::ZERO).await;
        let fills = allowed();
        let (_, _, first) = request(Arc::clone(&fills), &server.url, Some("bytes=0-")).await;
        assert_eq!(first.len() as u64, total);
        let asked = server.ranges.lock().unwrap().len();
        let (_, status, body) = request(fills, &server.url, Some("bytes=180000-")).await;
        assert_eq!(status, "HTTP/1.1 206 Partial Content");
        assert_eq!(body, expected(180_000, total - 1));
        assert_eq!(
            server.ranges.lock().unwrap().len(),
            asked,
            "a reconnect went upstream"
        );
    }

    #[tokio::test]
    async fn a_chunk_cut_short_is_asked_again() {
        let total = 2 * CHUNK;
        let server = server(total, Some(300_000), Duration::ZERO).await;
        let (_, _, body) = request(allowed(), &server.url, Some("bytes=0-")).await;
        assert_eq!(body, expected(0, total - 1));
    }

    #[tokio::test]
    async fn stays_within_the_read_ahead_limit() {
        let total = MAX_AHEAD + 4 * CHUNK;
        let server = server(total, None, Duration::ZERO).await;
        let fills = allowed();
        let fill = fills.get_or_start("song", upstream(&server.url));
        let mut progress = fill.shared.progress.subscribe();
        let _ = progress.wait_for(|progress| matches!(progress, Progress::Filling { filled, .. } if *filled >= MAX_AHEAD)).await;
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert!(fill.size() < MAX_AHEAD + CHUNK, "fetched {}", fill.size());
        fill.want(total);
        let _ = progress
            .wait_for(
                |progress| matches!(progress, Progress::Filling { filled, .. } if *filled == total),
            )
            .await;
    }

    #[tokio::test]
    async fn a_dropped_fill_stops_fetching() {
        let total = MAX_AHEAD + 4 * CHUNK;
        let server = server(total, None, Duration::from_millis(100)).await;
        let fills = allowed();
        let fill = fills.get_or_start("song", upstream(&server.url));
        let _ = fill.settled().await;
        fills.prune(|_| false);
        drop(fill);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let asked = server.ranges.lock().unwrap().len();
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(server.ranges.lock().unwrap().len(), asked);
        assert!(
            asked <= 1 + 2,
            "asked {asked} ranges after the fill was dropped"
        );
    }

    #[tokio::test]
    async fn leaves_long_files_far_seeks_and_small_ranges_to_the_relay() {
        let long = server(super::MAX_FILL_BYTES + 1, None, Duration::ZERO).await;
        assert!(!request(allowed(), &long.url, None).await.0);

        let song = server(MAX_AHEAD + 4 * CHUNK, None, Duration::ZERO).await;
        assert!(
            !request(allowed(), &song.url, Some("bytes=0-1000")).await.0,
            "no fill yet"
        );
        let fills = allowed();
        let fill = fills.get_or_start("song", upstream(&song.url));
        let _ = fill.settled().await;
        assert!(
            !request(Arc::clone(&fills), &song.url, Some("bytes=12000000-"))
                .await
                .0
        );
        let (served, _, body) = request(fills, &song.url, Some("bytes=1000-1999")).await;
        assert!(served);
        assert_eq!(body, expected(1000, 1999));
    }
}
