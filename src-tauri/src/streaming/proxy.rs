use futures_util::StreamExt;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tracing::{debug, error, info, warn};

use super::fill_ahead::{self, FillAhead};
use super::sabr::{SabrError, SabrSessionManager};
use super::swap::{LinkResolver, RefusedStreamSwapper, StreamLink};
use crate::api::innertube::core::clients;
use crate::sync2::network_failure::NetworkFailure;

#[derive(Clone)]
pub enum StreamSessionKind {
    Remote { remote_url: String },
    Inline { body: Vec<u8> },
    Local { path: String },
}

#[derive(Clone)]
pub struct StreamSession {
    pub kind: StreamSessionKind,
    pub content_type: String,
    /// When the session was registered, close to when its links were issued.
    pub registered_at: u64,
    pub expires_at: u64,
    pub user_agent: String,
    /// The video a media link belongs to, so a refused link can be swapped for its twin.
    pub video_id: Option<String>,
}

#[derive(Clone)]
struct CachedResponse {
    status_code: u16,
    reason: String,
    content_type: String,
    content_range: Option<String>,
    accept_ranges: String,
    body: Vec<u8>,
    cached_at: u64,
}

/// The proxy's two listeners: one for media and manifests, one for artwork.
/// Both serve the same sessions; they exist only to be separate origins.
pub struct ProxyListeners {
    pub media: std::net::TcpListener,
    pub images: std::net::TcpListener,
}

#[derive(Clone)]
pub struct StreamingManager {
    sessions: Arc<Mutex<HashMap<String, StreamSession>>>,
    response_cache: Arc<Mutex<HashMap<String, Arc<CachedResponse>>>>,
    port: u16,
    image_port: u16,
    sabr: SabrSessionManager,
    swapper: Arc<RefusedStreamSwapper>,
    fill_ahead: Arc<FillAhead>,
    /// Songs whose newest link googlevideo refused, until a newer one is registered.
    refused_songs: Arc<Mutex<HashSet<String>>>,
}

const MAX_CACHED_RESPONSE_BYTES: usize = 32 * 1024 * 1024;
const MAX_TOTAL_CACHE_BYTES: usize = 192 * 1024 * 1024;
const CACHE_TTL_SECONDS: u64 = 30 * 60;
const MAX_REFUSED_SONGS: usize = 64;
const MAX_UPSTREAM_RECOVERIES: u32 = 6;
const MAX_HEADER_BYTES: usize = 32 * 1024;
const LOCAL_FILE_CHUNK_BYTES: usize = 256 * 1024;
const IMAGE_UPSTREAM_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(15);
// How long a video or audio body may go without a byte before the relay treats
// the connection as dead and resumes from the next byte. Scoped to media: a live
// HLS playlist can legitimately take longer than this on a congested link, and
// failing it stops the live stream.
#[cfg(not(test))]
pub(super) const MEDIA_STALL_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(15);
#[cfg(test)]
pub(super) const MEDIA_STALL_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(200);

static IMAGE_FETCH_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(6);

pub(crate) const CORS_HEADERS: &str = "Access-Control-Allow-Origin: *\r\n\
Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
Access-Control-Allow-Headers: Range, Content-Type, Origin, Accept\r\n\
Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n";

// googlevideo validates that the UA fetching a stream matches the client (`c=`)
// that minted the URL; a mismatch (e.g. a web UA on a `c=IOS` URL) is a known
// cause of 403s.
//
// The session UA is the one the winning client actually used, recorded at
// extraction time, so it is authoritative and used whenever it is set. The `c=`
// lookup is the fallback for URLs registered without one (manifest and caption
// proxy routes), and reads the same client registry the request was built from —
// previously these were hand-copied constants that had drifted a version behind.
fn user_agent_for_media_url(url: &str, session_user_agent: &str) -> String {
    if !session_user_agent.is_empty() {
        return session_user_agent.to_string();
    }

    reqwest::Url::parse(url)
        .ok()
        .and_then(|parsed| {
            parsed
                .query_pairs()
                .find(|(key, _)| key == "c")
                .map(|(_, value)| value.into_owned())
        })
        .and_then(|name| clients::by_name(&name))
        .map_or_else(
            || clients::WEB.user_agent.to_string(),
            |client| client.user_agent.to_string(),
        )
}

/// How long a session lives when its URL names no expiry, as a generated manifest
/// or an image does: as long as a googlevideo URL's own six hours.
const UNDATED_SESSION_SECS: u64 = 6 * 3600;

/// A remote session lives as long as its URL does. A fixed hour cut every video
/// still playing an hour after it resolved off mid-stream.
pub(crate) fn remote_session_expiry(remote_url: &str, now: u64) -> u64 {
    crate::api::innertube::core::gate_tracker::url_expiry_secs(remote_url)
        .filter(|expire| *expire > now)
        .unwrap_or(now + UNDATED_SESSION_SECS)
}

/// Media ranges must arrive byte-exact, but manifests and captions are text a
/// live stream refetches every few seconds: a live playlist is about 880 KB as
/// text and 12 KB compressed. The proxy's client never decodes, so the response's
/// `Content-Encoding` is relayed and the webview does. Only gzip is asked for
/// because the webview sees plain http here, where brotli support is uncertain.
fn upstream_accept_encoding(content_type: &str) -> &'static str {
    let content_type = content_type.to_ascii_lowercase();
    if content_type.contains("mpegurl")
        || content_type.contains("dash+xml")
        || content_type.contains("text/vtt")
    {
        "gzip"
    } else {
        "identity"
    }
}

fn session_link_age(session: &StreamSession) -> std::time::Duration {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs());
    std::time::Duration::from_secs(now.saturating_sub(session.registered_at))
}

impl StreamingManager {
    pub fn new() -> (Self, ProxyListeners) {
        let bind =
            || std::net::TcpListener::bind("127.0.0.1:0").expect("Failed to bind streaming proxy");
        let listeners = ProxyListeners {
            media: bind(),
            images: bind(),
        };

        let manager = Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            response_cache: Arc::new(Mutex::new(HashMap::new())),
            port: listeners.media.local_addr().unwrap().port(),
            image_port: listeners.images.local_addr().unwrap().port(),
            sabr: SabrSessionManager::new(),
            swapper: Arc::new(RefusedStreamSwapper::default()),
            fill_ahead: Arc::default(),
            refused_songs: Arc::default(),
        };

        (manager, listeners)
    }

    pub fn get_port(&self) -> u16 {
        self.port
    }

    /// The port artwork is served from. The web view allows only a handful of open
    /// connections per host and port, so images on the media port could fill
    /// them all and leave a song's request queued behind slow thumbnails.
    pub fn get_image_port(&self) -> u16 {
        self.image_port
    }

    pub fn sabr(&self) -> &SabrSessionManager {
        &self.sabr
    }

    pub fn register_session(
        &self,
        token: String,
        remote_url: String,
        content_type: String,
        user_agent: String,
    ) {
        self.register_remote_session(token, remote_url, content_type, user_agent, None);
    }

    /// A song's audio, which the proxy fetches ahead of the player in bounded ranges and
    /// continues on another client's link when googlevideo refuses it.
    pub fn register_music_stream(
        &self,
        video_id: &str,
        token: String,
        remote_url: String,
        content_type: String,
        user_agent: String,
    ) {
        self.fill_ahead.allow(token.clone());
        self.refused_songs.lock().unwrap().remove(video_id);
        self.register_video_stream(video_id, token, remote_url, content_type, user_agent);
    }

    /// Whether a request for the song's newest link ended in googlevideo's refusal.
    pub fn was_music_refused(&self, video_id: &str) -> bool {
        self.refused_songs.lock().unwrap().contains(video_id)
    }

    fn note_refused_song(&self, session: &StreamSession, token: &str) {
        if let Some(video_id) = &session.video_id
            && self.fill_ahead.allows(token)
        {
            let mut refused = self.refused_songs.lock().unwrap();
            if refused.len() >= MAX_REFUSED_SONGS {
                refused.clear();
            }
            refused.insert(video_id.clone());
        }
    }

    /// A media link of `video_id`, which the proxy swaps for the same file from another client
    /// when googlevideo refuses it.
    pub fn register_video_stream(
        &self,
        video_id: &str,
        token: String,
        remote_url: String,
        content_type: String,
        user_agent: String,
    ) {
        self.swapper.renewed(video_id);
        self.register_remote_session(
            token,
            remote_url,
            content_type,
            user_agent,
            Some(video_id.to_string()),
        );
    }

    /// Where the proxy gets fresh links for a video one of whose links was refused.
    pub fn set_link_resolver(&self, resolver: LinkResolver) {
        self.swapper.set_resolver(resolver);
    }

    fn register_remote_session(
        &self,
        token: String,
        remote_url: String,
        content_type: String,
        user_agent: String,
        video_id: Option<String>,
    ) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let session = StreamSession {
            registered_at: now,
            expires_at: remote_session_expiry(&remote_url, now),
            kind: StreamSessionKind::Remote { remote_url },
            content_type,
            user_agent,
            video_id,
        };
        self.sessions.lock().unwrap().insert(token, session);
    }

    pub fn register_inline_session(&self, token: String, body: Vec<u8>, content_type: String) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let session = StreamSession {
            kind: StreamSessionKind::Inline { body },
            content_type,
            registered_at: now,
            expires_at: now + UNDATED_SESSION_SECS,
            user_agent: String::new(),
            video_id: None,
        };
        self.sessions.lock().unwrap().insert(token, session);
    }

    pub fn register_local_session(&self, token: String, path: String, content_type: String) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let session = StreamSession {
            kind: StreamSessionKind::Local { path },
            content_type,
            registered_at: now,
            expires_at: now + 24 * 3600,
            user_agent: String::new(),
            video_id: None,
        };
        self.sessions.lock().unwrap().insert(token, session);
    }

    /// Forgets the sessions whose links have run out, and returns how many are left. Called
    /// from [`keep_tidy`]. Every registration used to do this itself, which walked the whole
    /// map under the lock every media request takes, once per stream of every video resolved.
    pub fn prune_expired(&self) -> usize {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_secs());
        let mut sessions = self.sessions.lock().unwrap();
        sessions.retain(|_, session| session.expires_at > now);
        self.fill_ahead.prune(|token| sessions.contains_key(token));
        sessions.len()
    }

    /// Stops serving the local files under `folder`, which the library no longer holds.
    pub fn revoke_local_sessions_under(&self, folder: &Path) {
        self.sessions.lock().unwrap().retain(|_, session| {
            !matches!(&session.kind, StreamSessionKind::Local { path } if Path::new(path).starts_with(folder))
        });
    }

    pub fn get_session(&self, token: &str) -> Option<StreamSession> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let mut lock = self.sessions.lock().unwrap();

        if let Some(session) = lock.get(token) {
            if session.expires_at > now {
                return Some(session.clone());
            }
            lock.remove(token);
        }
        None
    }

    fn get_cached_response(&self, key: &str) -> Option<Arc<CachedResponse>> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let mut cache = self.response_cache.lock().unwrap();
        cache.retain(|_, response| now.saturating_sub(response.cached_at) <= CACHE_TTL_SECONDS);
        cache.get(key).map(Arc::clone)
    }

    fn store_cached_response(&self, key: String, response: CachedResponse) {
        if response.body.len() > MAX_CACHED_RESPONSE_BYTES {
            return;
        }

        let mut cache = self.response_cache.lock().unwrap();
        cache.insert(key, Arc::new(response));

        let mut total_bytes: usize = cache.values().map(|cached| cached.body.len()).sum();
        while total_bytes > MAX_TOTAL_CACHE_BYTES {
            let oldest_key = cache
                .iter()
                .min_by_key(|(_, cached)| cached.cached_at)
                .map(|(key, _)| key.clone());

            if let Some(oldest_key) = oldest_key {
                if let Some(removed) = cache.remove(&oldest_key) {
                    total_bytes = total_bytes.saturating_sub(removed.body.len());
                }
            } else {
                break;
            }
        }
    }
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs()
}

// ---------------------------------------------------------------------------
// HTTP request parsing
// ---------------------------------------------------------------------------

struct RequestHead {
    method: String,
    // Path + query as received.
    target: String,
    range: Option<String>,
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

// Returns the parsed head plus any body bytes already read past the header
// terminator (so a POST body can be drained by the caller).
async fn read_request_head(socket: &mut TcpStream) -> std::io::Result<Option<RequestHead>> {
    let mut buf = Vec::with_capacity(2048);
    let mut tmp = [0u8; 4096];
    loop {
        if let Some(end) = find_header_end(&buf) {
            return Ok(parse_head(&buf[..end]));
        }
        if buf.len() > MAX_HEADER_BYTES {
            return Ok(None);
        }
        let n = socket.read(&mut tmp).await?;
        if n == 0 {
            return Ok(parse_head(&buf));
        }
        buf.extend_from_slice(&tmp[..n]);
    }
}

fn parse_head(bytes: &[u8]) -> Option<RequestHead> {
    let text = String::from_utf8_lossy(bytes);
    let mut lines = text.split("\r\n");
    let request_line = lines.next()?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();

    let mut range = None;
    for line in lines {
        if let Some((name, value)) = line.split_once(':')
            && name.trim().eq_ignore_ascii_case("range")
        {
            range = Some(value.trim().to_string());
        }
    }
    Some(RequestHead {
        method,
        target,
        range,
    })
}

// ---------------------------------------------------------------------------
// Response writers
// ---------------------------------------------------------------------------

async fn write_status_only(
    socket: &mut TcpStream,
    status: u16,
    reason: &str,
    body: &str,
) -> std::io::Result<()> {
    let headers = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/plain\r\nContent-Length: {}\r\n{CORS_HEADERS}Connection: close\r\n\r\n",
        body.len()
    );
    socket.write_all(headers.as_bytes()).await?;
    socket.write_all(body.as_bytes()).await?;
    Ok(())
}

fn upstream_failure_reason(failure: NetworkFailure) -> &'static str {
    match failure {
        NetworkFailure::NoSuchHost => "Upstream Not Found Or Unreachable",
        NetworkFailure::ConnectTimeout => "Upstream Connect Timeout",
        NetworkFailure::ConnectionRefused => "Upstream Refused Connection",
        NetworkFailure::NoAnswer => "Upstream No Answer",
        NetworkFailure::NotHttp => "Upstream Not HTTP",
        NetworkFailure::Other => "Bad Gateway",
    }
}

async fn write_options(socket: &mut TcpStream) -> std::io::Result<()> {
    let headers = format!(
        "HTTP/1.1 204 No Content\r\nContent-Length: 0\r\n{CORS_HEADERS}Access-Control-Max-Age: 600\r\nConnection: close\r\n\r\n"
    );
    socket.write_all(headers.as_bytes()).await
}

// Write a complete in-memory body (200/inline/SABR segment).
//
// Every response this server writes closes the connection: `handle_connection`
// serves exactly one request per socket. Saying anything else — or saying
// nothing, which HTTP/1.1 reads as keep-alive — leaves the client holding a
// connection that is already gone, and GStreamer's HTTP source (WebKitGTK's
// media stack) reacts to that mid-stream by stalling rather than reconnecting.
/// TMDB artwork for the Movies & TV pages, fetched whole with no headers of the app's own.
async fn relay_title_image(
    socket: &mut TcpStream,
    url: &str,
    head_only: bool,
) -> std::io::Result<()> {
    const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;
    let response = crate::api::http::shared_client()
        .get(url)
        .timeout(IMAGE_UPSTREAM_TIMEOUT)
        .send()
        .await;
    let Ok(response) = response.and_then(reqwest::Response::error_for_status) else {
        return write_status_only(socket, 502, "Bad Gateway", "Image unavailable").await;
    };
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .filter(|value| value.starts_with("image/"))
        .map_or_else(|| super::images::image_content_type(url), str::to_string);
    match response.bytes().await {
        Ok(body) if body.len() <= MAX_IMAGE_BYTES => {
            write_full_body(
                socket,
                &content_type,
                "public, max-age=604800",
                &body,
                head_only,
            )
            .await
        }
        _ => write_status_only(socket, 502, "Bad Gateway", "Image unavailable").await,
    }
}

async fn write_full_body(
    socket: &mut TcpStream,
    content_type: &str,
    cache_control: &str,
    body: &[u8],
    head_only: bool,
) -> std::io::Result<()> {
    let headers = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\n{CORS_HEADERS}Cache-Control: {cache_control}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    socket.write_all(headers.as_bytes()).await?;
    if !head_only {
        socket.write_all(body).await?;
    }
    Ok(())
}

async fn write_cached_response(
    socket: &mut TcpStream,
    cached: &CachedResponse,
    head_only: bool,
) -> std::io::Result<()> {
    let mut response_headers = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\n",
        cached.status_code,
        cached.reason,
        cached.content_type,
        cached.body.len()
    );
    if let Some(content_range) = cached.content_range.as_deref() {
        response_headers.push_str(&format!("Content-Range: {content_range}\r\n"));
    }
    response_headers.push_str(&format!("Accept-Ranges: {}\r\n", cached.accept_ranges));
    response_headers.push_str(CORS_HEADERS);
    response_headers.push_str("Cache-Control: private, max-age=1800\r\nConnection: close\r\n\r\n");

    socket.write_all(response_headers.as_bytes()).await?;
    if !head_only {
        socket.write_all(&cached.body).await?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

/// How often expired proxy sessions and idle SABR sessions are let go.
const TIDY_INTERVAL: std::time::Duration = std::time::Duration::from_secs(60);

/// Runs for the life of the app. Without it an expired session stayed until something else
/// was registered, and a finished SABR video kept its buffer until the next SABR resolve.
pub async fn keep_tidy(manager: StreamingManager) {
    let mut tick = tokio::time::interval(TIDY_INTERVAL);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tick.tick().await;
        let sessions = manager.prune_expired();
        manager.sabr().stop_idle();
        debug!(sessions, "proxy_sessions_tidied");
    }
}

pub async fn start_proxy_server(manager: StreamingManager, std_listener: std::net::TcpListener) {
    std_listener
        .set_nonblocking(true)
        .expect("Failed to set nonblocking");
    let listener = TcpListener::from_std(std_listener).expect("Failed to convert TcpListener");

    info!(
        "Starting local media proxy on {}",
        listener
            .local_addr()
            .map_or_else(|_| "an unknown port".to_string(), |addr| addr.to_string())
    );
    let client = crate::api::app_proxy::with_app_network(reqwest::Client::builder())
        .connect_timeout(std::time::Duration::from_secs(10))
        .no_gzip()
        .no_brotli()
        .no_deflate()
        .build()
        .unwrap_or_default();

    loop {
        match listener.accept().await {
            Ok((socket, _)) => {
                let mgr = manager.clone();
                let clt = client.clone();
                tokio::spawn(async move {
                    if let Err(e) = handle_connection(socket, mgr, clt).await {
                        debug!("Streaming connection closed: {:?}", e);
                    }
                });
            }
            Err(e) => {
                error!("Proxy server accept failed: {:?}", e);
            }
        }
    }
}

async fn handle_connection(
    mut socket: TcpStream,
    manager: StreamingManager,
    client: reqwest::Client,
) -> std::io::Result<()> {
    let Some(head) = read_request_head(&mut socket).await? else {
        write_status_only(&mut socket, 400, "Bad Request", "Malformed request").await?;
        return Ok(());
    };

    let method = head.method.to_ascii_uppercase();
    if method == "OPTIONS" {
        return write_options(&mut socket).await;
    }
    // POST is permitted for the in-page extraction sink (`/ytresult`); media
    // routes ignore the body and behave as GET.
    if method != "GET" && method != "HEAD" && method != "POST" {
        write_status_only(&mut socket, 405, "Method Not Allowed", "Unsupported method").await?;
        return Ok(());
    }
    let head_only = method == "HEAD";

    let request_url = match reqwest::Url::parse(&format!("http://localhost{}", head.target)) {
        Ok(url) => url,
        Err(_) => {
            write_status_only(&mut socket, 400, "Bad Request", "Bad request target").await?;
            return Ok(());
        }
    };
    let path = request_url.path().to_string();

    // Hidden WebView jobs (see api::innertube::core::hidden_webview): the pages
    // they open, the player script the n solver runs, and the result sink.
    if let Some((content_type, body)) = hidden_page(&path) {
        return write_full_body(
            &mut socket,
            content_type,
            "no-store",
            body.as_bytes(),
            head_only,
        )
        .await;
    }
    if path == "/nsolve/player.js" {
        let script = request_url
            .query_pairs()
            .find_map(|(key, value)| (key == "player").then(|| value.into_owned()))
            .and_then(|id| crate::api::innertube::core::player_js::script_path(&id));
        let body = match script {
            Some(path) => tokio::fs::read(path).await.ok(),
            None => None,
        };
        return match body {
            Some(body) => {
                write_full_body(
                    &mut socket,
                    "text/javascript; charset=utf-8",
                    "no-store",
                    &body,
                    head_only,
                )
                .await
            }
            None => write_status_only(&mut socket, 404, "Not Found", "No such player").await,
        };
    }
    if path == crate::api::innertube::core::hidden_webview::RESULT_PATH {
        crate::api::innertube::core::hidden_webview::resolve(
            request_url
                .query_pairs()
                .map(|(key, value)| (key.into_owned(), value.into_owned()))
                .collect(),
        );
        return write_full_body(&mut socket, "text/plain", "no-store", b"ok", head_only).await;
    }
    if path.starts_with("/sabr/") {
        return handle_sabr_route(
            &mut socket,
            &manager,
            &path,
            head.range.as_deref(),
            head_only,
        )
        .await;
    }

    if let Some(token) = path.strip_prefix("/img/") {
        let url = request_url
            .query_pairs()
            .find_map(|(key, value)| (key == "u").then(|| value.into_owned()))
            .unwrap_or_default();
        if let Some(target_url) = super::images::title_image_target(token, &url) {
            return relay_title_image(&mut socket, &target_url, head_only).await;
        }
        let Some(target_url) = super::images::image_route_target(token, &url) else {
            write_status_only(&mut socket, 403, "Forbidden", "Image URL not allowed").await?;
            return Ok(());
        };
        let session = StreamSession {
            kind: StreamSessionKind::Remote {
                remote_url: target_url.clone(),
            },
            content_type: super::images::image_content_type(&target_url),
            registered_at: 0,
            expires_at: 0,
            user_agent: crate::api::http::BROWSER_USER_AGENT.to_string(),
            video_id: None,
        };
        return relay_remote(
            &mut socket,
            &client,
            &manager,
            &session,
            &target_url,
            head.range.as_deref(),
            &path,
            head_only,
        )
        .await;
    }

    // Movies & TV streams: their own sessions and handler, never `relay_remote` (host-changes Y13).
    #[cfg(feature = "media-ext")]
    if let Some(token) = path.strip_prefix("/mext/") {
        let query = |name: &str| {
            request_url
                .query_pairs()
                .find_map(|(key, value)| (key == name).then(|| value.into_owned()))
        };
        let (target, part) = (query("url"), query("part"));
        return crate::media_ext::playback::relay::serve(
            &mut socket,
            token,
            target.as_deref(),
            part.as_deref(),
            head.range.as_deref(),
            head_only,
        )
        .await;
    }

    // Legacy direct/inline routes ------------------------------------------------
    let (token, target_url_override) = if let Some(token) = path.strip_prefix("/stream/") {
        (token.trim_start_matches('/').to_string(), None)
    } else if let Some(token) = path.strip_prefix("/proxy/") {
        let override_url = request_url
            .query_pairs()
            .find_map(|(key, value)| (key == "url").then(|| value.into_owned()));
        (token.trim_start_matches('/').to_string(), override_url)
    } else {
        write_status_only(&mut socket, 404, "Not Found", "Unknown proxy route").await?;
        return Ok(());
    };

    let session = match manager.get_session(&token) {
        Some(s) => s,
        None => {
            write_status_only(
                &mut socket,
                404,
                "Not Found",
                "Video stream session not found or expired",
            )
            .await?;
            return Ok(());
        }
    };

    if let StreamSessionKind::Inline { body } = &session.kind {
        return write_full_body(
            &mut socket,
            &session.content_type,
            "no-store",
            body,
            head_only,
        )
        .await;
    }

    if let StreamSessionKind::Local { path } = &session.kind {
        return relay_local_file(
            &mut socket,
            path,
            &session.content_type,
            head.range.as_deref(),
            head_only,
        )
        .await;
    }

    let fill_ahead =
        target_url_override.is_none() && !head_only && manager.fill_ahead.allows(&token);
    let target_url = target_url_override.unwrap_or_else(|| match &session.kind {
        StreamSessionKind::Remote { remote_url } => remote_url.clone(),
        StreamSessionKind::Inline { .. } | StreamSessionKind::Local { .. } => String::new(),
    });

    if fill_ahead {
        let upstream = || {
            fill_ahead::Upstream::new(
                client.clone(),
                target_url.clone(),
                user_agent_for_media_url(&target_url, &session.user_agent),
                relinker(manager.clone(), session.clone()),
            )
        };
        let range = head.range.as_deref();
        if fill_ahead::serve(
            &manager.fill_ahead,
            &mut socket,
            &token,
            upstream,
            range,
            &session.content_type,
        )
        .await?
        {
            return Ok(());
        }
    }

    relay_remote(
        &mut socket,
        &client,
        &manager,
        &session,
        &target_url,
        head.range.as_deref(),
        &path,
        head_only,
    )
    .await
}

fn valid_resume_range(
    status: u16,
    content_range: Option<&str>,
    start: u64,
    end: Option<u64>,
) -> bool {
    if status != 206 {
        return false;
    }
    let Some(spec) = content_range.and_then(|value| value.strip_prefix("bytes ")) else {
        return false;
    };
    let Some((range, total)) = spec.split_once('/') else {
        return false;
    };
    let Some((first, last)) = range.split_once('-') else {
        return false;
    };
    let (Ok(first), Ok(last)) = (first.parse::<u64>(), last.parse::<u64>()) else {
        return false;
    };
    first == start
        && last >= first
        && end.is_none_or(|end| last == end)
        && (total == "*" || total.parse::<u64>().is_ok_and(|total| last < total))
}

// Parse a `bytes=START-END` style range spec into (start, end_inclusive).
pub(super) fn parse_range_spec(range: Option<&str>) -> (u64, Option<u64>) {
    let Some(range) = range else {
        return (0, None);
    };
    let spec = range.split('=').nth(1).unwrap_or(range).trim();
    let mut parts = spec.split('-');
    let start = parts
        .next()
        .and_then(|s| s.trim().parse::<u64>().ok())
        .unwrap_or(0);
    let end = parts.next().and_then(|s| {
        if s.trim().is_empty() {
            None
        } else {
            s.trim().parse::<u64>().ok()
        }
    });
    (start, end)
}

async fn relay_local_file(
    socket: &mut TcpStream,
    path: &str,
    content_type: &str,
    client_range: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    let mut file = match tokio::fs::File::open(path).await {
        Ok(file) => file,
        Err(_) => return write_status_only(socket, 404, "Not Found", "Local file not found").await,
    };
    let total = match file.metadata().await {
        Ok(meta) => meta.len(),
        Err(_) => {
            return write_status_only(socket, 500, "Internal Server Error", "Cannot read file")
                .await;
        }
    };

    let is_range = client_range.is_some();
    let (range_start, range_end) = parse_range_spec(client_range);

    if is_range && total > 0 && range_start >= total {
        let headers = format!(
            "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total}\r\nContent-Length: 0\r\n{CORS_HEADERS}Connection: close\r\n\r\n"
        );
        return socket.write_all(headers.as_bytes()).await;
    }

    let last_byte = total.saturating_sub(1);
    let start = range_start.min(last_byte);
    let end_inclusive = range_end.map_or(last_byte, |end| end.min(last_byte));
    let length = if total == 0 {
        0
    } else {
        end_inclusive - start + 1
    };

    let (status, reason) = if is_range {
        (206, "Partial Content")
    } else {
        (200, "OK")
    };
    let mut headers = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {length}\r\nAccept-Ranges: bytes\r\n"
    );
    if is_range {
        headers.push_str(&format!(
            "Content-Range: bytes {start}-{end_inclusive}/{total}\r\n"
        ));
    }
    headers.push_str(CORS_HEADERS);
    headers.push_str("Cache-Control: private, max-age=3600\r\nConnection: close\r\n\r\n");
    socket.write_all(headers.as_bytes()).await?;

    if head_only || length == 0 {
        return Ok(());
    }

    if start > 0 && file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return Ok(());
    }

    let mut remaining = length;
    let mut buf = vec![0u8; LOCAL_FILE_CHUNK_BYTES];
    while remaining > 0 {
        let want = remaining.min(buf.len() as u64) as usize;
        let read = match file.read(&mut buf[..want]).await {
            Ok(0) => break,
            Ok(read) => read,
            Err(_) => break,
        };
        if socket.write_all(&buf[..read]).await.is_err() {
            return Ok(());
        }
        remaining -= read as u64;
    }
    Ok(())
}

/// For testing recovery: with `FLOW_DEBUG_REFUSE_AFTER_BYTES=N` set, media past
/// byte N is refused as googlevideo refuses a walled client.
pub(super) fn debug_refusal_due(offset: u64) -> bool {
    static AFTER: std::sync::OnceLock<Option<u64>> = std::sync::OnceLock::new();
    AFTER
        .get_or_init(|| {
            std::env::var("FLOW_DEBUG_REFUSE_AFTER_BYTES")
                .ok()
                .and_then(|value| value.parse().ok())
        })
        .is_some_and(|after| offset >= after)
}

/// Notes googlevideo's refusal of `url` and finds the same file on another client's link.
async fn on_refused(
    manager: &StreamingManager,
    session: &StreamSession,
    url: &str,
    swapped_at: Option<std::time::Instant>,
) -> Option<StreamLink> {
    let link_age = swapped_at.map_or_else(|| session_link_age(session), |at| at.elapsed());
    crate::api::innertube::core::gate_tracker::record_refused_url(url, link_age);
    let video_id = session.video_id.as_deref()?;
    manager.swapper.replace(video_id, url).await
}

/// [`on_refused`] for the fetcher that runs ahead of the player.
fn relinker(manager: StreamingManager, session: StreamSession) -> fill_ahead::Relinker {
    Arc::new(move |url, swapped_at| {
        let (manager, session) = (manager.clone(), session.clone());
        Box::pin(async move { on_refused(&manager, &session, &url, swapped_at).await })
    })
}

#[allow(clippy::too_many_arguments)]
async fn relay_remote(
    socket: &mut TcpStream,
    client: &reqwest::Client,
    manager: &StreamingManager,
    session: &StreamSession,
    target_url: &str,
    client_range: Option<&str>,
    path: &str,
    head_only: bool,
) -> std::io::Result<()> {
    let (range_start, range_end) = parse_range_spec(client_range);
    let started = std::time::Instant::now();
    // Match the fetch UA to the URL's `c=` client (mobile parity).
    let mut upstream_user_agent = user_agent_for_media_url(target_url, &session.user_agent);
    let mut target_url = target_url.to_string();
    // When a link of this file was refused before, its replacement is asked straight away.
    let mut swapped_at = None;
    if let Some(link) = session
        .video_id
        .as_deref()
        .and_then(|video_id| manager.swapper.current(video_id, &target_url))
    {
        (target_url, upstream_user_agent, swapped_at) =
            (link.url, link.user_agent, Some(link.issued_at));
    }
    let range_key = match (range_start, range_end) {
        (s, Some(e)) => format!("{s}-{e}"),
        (s, None) if client_range.is_some() => format!("{s}-"),
        _ => "full".to_string(),
    };
    let cache_key = format!("{target_url}|{range_key}");

    if let Some(cached) = manager.get_cached_response(&cache_key) {
        return write_cached_response(socket, &cached, head_only).await;
    }

    // Artwork that fails is better shown as a fallback than retried for a
    // minute while it holds one of the few connections the page has.
    let max_recoveries = if session.content_type.starts_with("image/") {
        1
    } else {
        MAX_UPSTREAM_RECOVERIES
    };
    let note_refusal = || {
        if let Some(token) = path.strip_prefix("/stream/") {
            manager.note_refused_song(session, token);
        }
    };
    let mut headers_written = false;
    let mut bytes_relayed: u64 = 0;
    let mut attempt: u32 = 0;
    let mut content_length_value: usize = 0;
    let mut content_type_value = session.content_type.clone();
    let mut content_range_value: Option<String> = None;
    let mut accept_ranges_value = "bytes".to_string();
    let mut status_code_value: u16 = 200;
    let mut reason_value = "OK".to_string();
    let mut cached_body: Option<Vec<u8>> = None;

    loop {
        let effective_start = range_start + bytes_relayed;
        let needs_range = client_range.is_some() || bytes_relayed > 0;
        let range_header = if needs_range {
            match range_end {
                Some(end) => Some(format!("bytes={effective_start}-{end}")),
                None => Some(format!("bytes={effective_start}-")),
            }
        } else {
            None
        };

        let is_image = session.content_type.starts_with("image/");
        let stall_guarded = session.content_type.starts_with("video/")
            || session.content_type.starts_with("audio/");
        let mut req = client
            .get(&target_url)
            .header("User-Agent", &upstream_user_agent)
            .header(
                "Accept-Encoding",
                upstream_accept_encoding(&session.content_type),
            );
        if is_image {
            req = req
                .header(
                    "Accept",
                    "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
                )
                .header("Origin", "https://music.youtube.com")
                .header("Referer", "https://music.youtube.com/")
                .timeout(IMAGE_UPSTREAM_TIMEOUT);
        }
        if let Some(rh) = &range_header {
            req = req.header("Range", rh);
        }

        // Held for the whole relay so a slot covers the body too, not just the
        // response head. Media is never gated here — only artwork.
        let _image_slot = if is_image {
            IMAGE_FETCH_SLOTS.acquire().await.ok()
        } else {
            None
        };

        // Only the links first handed out are refused, so a swap can be tried out.
        if stall_guarded && swapped_at.is_none() && debug_refusal_due(effective_start) {
            warn!(
                effective_start,
                "FLOW_DEBUG_REFUSE_AFTER_BYTES: refusing the relay"
            );
            if let Some(link) = on_refused(manager, session, &target_url, swapped_at).await {
                (target_url, upstream_user_agent, swapped_at) =
                    (link.url, link.user_agent, Some(link.issued_at));
                continue;
            }
            note_refusal();
            if headers_written {
                return Ok(());
            }
            return write_status_only(socket, 403, "Forbidden", "Refused for testing").await;
        }

        let response = match req.send().await {
            Ok(res) => res,
            Err(e) => {
                if headers_written {
                    warn!(error = ?e.without_url(), attempt, "Upstream re-request failed after partial relay");
                    attempt += 1;
                    if attempt > max_recoveries {
                        return Ok(());
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(150 * u64::from(attempt)))
                        .await;
                    continue;
                }
                // The status line reaches the player, whose saved log then says why.
                let reason = upstream_failure_reason(NetworkFailure::of(&e));
                error!(error = ?e.without_url(), content_type = %session.content_type, reason, "Failed to fetch upstream resource");
                return write_status_only(socket, 502, reason, "Failed to proxy media stream")
                    .await;
            }
        };

        let status = response.status();
        if stall_guarded
            && matches!(status.as_u16(), 401 | 403)
            && let Some(link) = on_refused(manager, session, &target_url, swapped_at).await
        {
            (target_url, upstream_user_agent, swapped_at) =
                (link.url, link.user_agent, Some(link.issued_at));
            continue;
        }
        if matches!(status.as_u16(), 401 | 403 | 410) {
            note_refusal();
        }
        if headers_written {
            let end = (content_length_value > 0)
                .then(|| range_start + content_length_value as u64 - 1)
                .or(range_end);
            let content_range = response
                .headers()
                .get("Content-Range")
                .and_then(|value| value.to_str().ok());
            // Nothing reached the client yet and it was promised the whole
            // resource, so a whole resource from the start is the right reply.
            let fresh_restart =
                bytes_relayed == 0 && status_code_value == 200 && status.as_u16() == 200;
            if !fresh_restart
                && !valid_resume_range(status.as_u16(), content_range, effective_start, end)
            {
                // Appending a full 200 response or the wrong offset corrupts the media.
                warn!(
                    status = status.as_u16(),
                    effective_start, "Invalid upstream range during recovery"
                );
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "Invalid upstream resume range",
                ));
            }
        }
        if !headers_written {
            status_code_value = status.as_u16();
            reason_value = status.canonical_reason().unwrap_or("OK").to_string();
            if !status.is_success() && !status.is_redirection() {
                warn!(
                    status = status.as_u16(),
                    range = ?range_header,
                    ua = %upstream_user_agent,
                    "Upstream rejected stream relay"
                );
            }
            let headers = response.headers();
            content_type_value = headers
                .get("Content-Type")
                .and_then(|h| h.to_str().ok())
                .unwrap_or(session.content_type.as_str())
                .to_string();
            // Live HLS playlists/segments arrive chunked (no Content-Length); reqwest decodes
            // the framing, so the length is unknown to us here.
            let content_length_header = headers
                .get("Content-Length")
                .and_then(|h| h.to_str().ok())
                .map(ToOwned::to_owned);
            content_length_value = content_length_header
                .as_deref()
                .and_then(|value| value.parse::<usize>().ok())
                .unwrap_or(0);
            content_range_value = headers
                .get("Content-Range")
                .and_then(|h| h.to_str().ok())
                .map(ToOwned::to_owned);
            accept_ranges_value = headers
                .get("Accept-Ranges")
                .and_then(|h| h.to_str().ok())
                .unwrap_or("bytes")
                .to_string();

            let ct_lower = content_type_value.to_ascii_lowercase();
            let is_manifest = ct_lower.contains("mpegurl")
                || ct_lower.contains("dash+xml")
                || ct_lower.contains("application/vnd.apple")
                || ct_lower.contains("text/vtt");
            let is_cacheable_kind = ct_lower.starts_with("image/");

            let should_cache = status.is_success()
                && !is_manifest
                && is_cacheable_kind
                && content_length_header.is_some()
                && content_length_value > 0
                && content_length_value <= MAX_CACHED_RESPONSE_BYTES
                && (client_range.is_some() || path.starts_with("/proxy/"));

            let mut response_headers = format!(
                "HTTP/1.1 {} {}\r\nContent-Type: {}\r\n",
                status.as_u16(),
                status.canonical_reason().unwrap_or(""),
                content_type_value,
            );
            if let Some(ref content_length) = content_length_header {
                response_headers.push_str(&format!("Content-Length: {content_length}\r\n"));
            }
            if let Some(range_val) = content_range_value.as_deref() {
                response_headers.push_str(&format!("Content-Range: {range_val}\r\n"));
            }
            if let Some(encoding) = headers
                .get("Content-Encoding")
                .and_then(|h| h.to_str().ok())
            {
                response_headers.push_str("Content-Encoding: ");
                response_headers.push_str(encoding);
                response_headers.push_str("\r\n");
            }
            response_headers.push_str(&format!("Accept-Ranges: {accept_ranges_value}\r\n"));
            response_headers.push_str(CORS_HEADERS);
            if is_manifest {
                response_headers.push_str("Cache-Control: no-cache, no-store, must-revalidate\r\n");
            } else {
                response_headers.push_str("Cache-Control: private, max-age=1800\r\n");
            }
            // Content-Length the body is delimited by that close anyway.
            response_headers.push_str("Connection: close\r\n\r\n");

            socket.write_all(response_headers.as_bytes()).await?;
            headers_written = true;
            debug!(
                range = ?client_range,
                status = status.as_u16(),
                content_range = ?content_range_value,
                content_length = content_length_value,
                first_byte_ms = started.elapsed().as_millis(),
                "proxy answered"
            );

            if head_only {
                return Ok(());
            }
            if should_cache {
                cached_body = Some(Vec::with_capacity(content_length_value));
            }
        }

        // Stream the body; on a clean finish we break, recover on a reset.
        let mut stream = response.bytes_stream();
        let mut clean_finish = true;
        loop {
            let next = if stall_guarded {
                if let Ok(next) = tokio::time::timeout(MEDIA_STALL_TIMEOUT, stream.next()).await {
                    next
                } else {
                    clean_finish = false;
                    warn!("Upstream media stalled after {bytes_relayed} bytes (attempt {attempt})");
                    cached_body = None;
                    break;
                }
            } else {
                stream.next().await
            };
            let Some(chunk_result) = next else { break };
            match chunk_result {
                Ok(chunk) => {
                    if let Some(body) = cached_body.as_mut() {
                        if body.len() + chunk.len() <= MAX_CACHED_RESPONSE_BYTES {
                            body.extend_from_slice(&chunk);
                        } else {
                            cached_body = None;
                        }
                    }
                    if socket.write_all(&chunk).await.is_err() {
                        return Ok(());
                    }
                    bytes_relayed += chunk.len() as u64;
                }
                Err(e) => {
                    clean_finish = false;
                    warn!(
                        "Upstream stream chunk error after {bytes_relayed} bytes (attempt {attempt}): {}",
                        e.without_url()
                    );
                    cached_body = None;
                    break;
                }
            }
        }

        if clean_finish
            && (content_length_value == 0 || bytes_relayed >= content_length_value as u64)
        {
            break;
        }

        attempt += 1;
        if attempt > max_recoveries {
            warn!("Giving up upstream recovery after {attempt} attempts");
            break;
        }
        if content_length_value > 0 && bytes_relayed as usize >= content_length_value {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(150 * u64::from(attempt))).await;
    }

    debug!(
        range = ?client_range,
        bytes = bytes_relayed,
        total_ms = started.elapsed().as_millis(),
        "proxy relay ended"
    );
    if let Some(body) = cached_body {
        if body.len() == content_length_value && content_length_value > 0 {
            manager.store_cached_response(
                cache_key,
                CachedResponse {
                    status_code: status_code_value,
                    reason: reason_value,
                    content_type: content_type_value,
                    content_range: content_range_value,
                    accept_ranges: accept_ranges_value,
                    body,
                    cached_at: now_secs(),
                },
            );
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------
// SABR routes
// ---------------------------------------------------------------------------

fn sabr_error_status(err: &SabrError) -> (u16, &'static str) {
    match err {
        SabrError::SegmentTimeout | SabrError::BackoffExceeded => (503, "Service Unavailable"),
        SabrError::AttestationRequired | SabrError::ReloadRequired => (409, "Conflict"),
        SabrError::HttpStatus(401 | 403) => (403, "Forbidden"),
        _ => (502, "Bad Gateway"),
    }
}

/// Completes when the player closes the connection, as it does with a request it aborts.
async fn closed(socket: &TcpStream) {
    let mut byte = [0; 1];
    while let Ok(1..) = socket.peek(&mut byte).await {
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    }
}

/// dash.js opens a `WebM` file by reading this much of it, whatever the manifest says of its index.
const HEAD_PROBE_BYTES: u64 = 8192;

/// Where a read of a SABR format stops, one past its last byte. A probe of the head that runs into
/// the first segment ends at the head: fetching that segment would move the session to the start.
fn sabr_read_end(start: u64, last: Option<u64>, head_len: u64, total: u64) -> u64 {
    let Some(last) = last else {
        return total;
    };
    let end = total.min(last.saturating_add(1));
    if start < head_len && end - start <= HEAD_PROBE_BYTES + 1 {
        end.min(head_len)
    } else {
        end
    }
}

/// A page a hidden `WebView` job opens, or a script of one.
fn hidden_page(path: &str) -> Option<(&'static str, &'static str)> {
    use crate::api::innertube::core::{signatures, webview_nsig, webview_pot};
    const HTML: &str = "text/html; charset=utf-8";
    const SCRIPT: &str = "text/javascript; charset=utf-8";
    match path {
        "/potmint" => Some((HTML, webview_pot::MINT_PAGE_HTML)),
        "/nsolve" => Some((HTML, webview_nsig::SOLVE_PAGE_HTML)),
        "/sigsolve" => Some((HTML, signatures::PAGE_HTML)),
        "/sigsolve/lib.js" => Some((SCRIPT, signatures::LIB_JS)),
        "/sigsolve/core.js" => Some((SCRIPT, signatures::CORE_JS)),
        _ => None,
    }
}

/// `/sabr/{session}/{format}`: a SABR session's format, read like a file. The bytes come from the
/// session as they are asked for, so a seek is a range request like any other.
async fn handle_sabr_route(
    socket: &mut TcpStream,
    manager: &StreamingManager,
    path: &str,
    client_range: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    let mut segments = path.trim_start_matches("/sabr/").split('/');
    let session_id = segments.next().unwrap_or_default();
    let format_number = segments.next().and_then(|number| number.parse().ok());
    let (Some(engine), Some(number)) = (manager.sabr().activate(session_id), format_number) else {
        return write_status_only(socket, 404, "Not Found", "Unknown SABR session").await;
    };
    let Some(format) = engine.format(number) else {
        return write_status_only(socket, 404, "Not Found", "Unknown SABR format").await;
    };
    let total = format.content_length;
    let content_type = format.mime_type.split(';').next().unwrap_or_default();

    let (start, last) = parse_range_spec(client_range);
    if start >= total {
        let headers = format!(
            "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total}\r\nContent-Length: 0\r\n{CORS_HEADERS}Connection: close\r\n\r\n"
        );
        return socket.write_all(headers.as_bytes()).await;
    }
    let end = sabr_read_end(start, last, format.head_len, total);
    let length = end.saturating_sub(start);
    let status = if client_range.is_some() {
        format!(
            "206 Partial Content\r\nContent-Range: bytes {start}-{}/{total}",
            end.saturating_sub(1)
        )
    } else {
        "200 OK".to_string()
    };
    let headers = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {length}\r\nAccept-Ranges: bytes\r\n{CORS_HEADERS}Cache-Control: no-store\r\nConnection: close\r\n\r\n"
    );
    if head_only {
        return socket.write_all(headers.as_bytes()).await;
    }

    let mut at = start;
    while at < end {
        let chunk = tokio::select! {
            chunk = engine.read(number, at) => chunk,
            () = closed(socket) => return Ok(()),
        };
        let chunk = match chunk {
            Ok(Some(chunk)) => chunk,
            Ok(None) => return Ok(()),
            Err(error) => {
                debug!(session = %session_id, number, at, %error, "sabr_read_failed");
                // Past the headers, a short body is what tells the player it failed.
                if at > start {
                    return Ok(());
                }
                let (code, reason) = sabr_error_status(&error);
                return write_status_only(socket, code, reason, &format!("SABR: {error}")).await;
            }
        };
        if at == start {
            socket.write_all(headers.as_bytes()).await?;
        }
        let wanted = usize::try_from(end - at).unwrap_or(usize::MAX);
        let bytes = chunk.bytes();
        let bytes = &bytes[..bytes.len().min(wanted)];
        socket.write_all(bytes).await?;
        at += bytes.len() as u64;
    }
    Ok(())
}

#[cfg(test)]
mod sabr_route_tests {
    use super::{StreamingManager, handle_sabr_route, sabr_read_end};
    use crate::streaming::sabr::session::tests::descriptor;
    use tokio::io::AsyncReadExt;
    use tokio::net::{TcpListener, TcpStream};

    #[test]
    fn a_probe_of_the_head_stops_before_the_first_segment() {
        assert_eq!(sabr_read_end(0, Some(8192), 875, 50_000), 875);
        assert_eq!(sabr_read_end(0, Some(265), 875, 50_000), 266);
        assert_eq!(sabr_read_end(266, Some(874), 875, 50_000), 875);
        assert_eq!(sabr_read_end(875, Some(1999), 875, 50_000), 2000);
        assert_eq!(sabr_read_end(0, None, 875, 5000), 5000);
        assert_eq!(sabr_read_end(40_000, Some(99_999), 875, 50_000), 50_000);
    }

    async fn status(path: &str, range: Option<&str>, manager: &StreamingManager) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut player = TcpStream::connect(listener.local_addr().unwrap())
            .await
            .unwrap();
        let (mut socket, _) = listener.accept().await.unwrap();
        handle_sabr_route(&mut socket, manager, path, range, true)
            .await
            .unwrap();
        drop(socket);
        let mut answer = String::new();
        player.read_to_string(&mut answer).await.unwrap();
        answer
    }

    #[tokio::test]
    async fn a_format_answers_like_a_file() {
        let (manager, _) = StreamingManager::new();
        let id = manager.sabr().prepare(descriptor());
        let total = descriptor().formats[0].content_length;
        let path = format!("/sabr/{id}/0");

        let whole = status(&path, None, &manager).await;
        assert!(whole.starts_with("HTTP/1.1 200 OK"));
        assert!(whole.contains(&format!("Content-Length: {total}")));
        let part = status(&path, Some("bytes=1000-1099"), &manager).await;
        assert!(part.starts_with("HTTP/1.1 206 Partial Content"));
        assert!(part.contains(&format!("Content-Range: bytes 1000-1099/{total}")));
        let beyond = status(&path, Some("bytes=999999-"), &manager).await;
        assert!(beyond.starts_with("HTTP/1.1 416"));
        for unknown in ["/sabr/nope/0".to_string(), format!("/sabr/{id}/99")] {
            let answer = status(&unknown, None, &manager).await;
            assert!(answer.starts_with("HTTP/1.1 404"), "{unknown}");
        }
    }
}

#[cfg(test)]
mod range_recovery_tests {
    use super::valid_resume_range;
    use super::{StreamLink, StreamSession, StreamSessionKind, StreamingManager, relay_remote};
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    async fn interrupted_relay(resume_response: &'static [u8]) -> (std::io::Result<()>, Vec<u8>) {
        let upstream = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/media", upstream.local_addr().unwrap());
        let server = tokio::spawn(async move {
            for (index, response) in [
                b"HTTP/1.1 206 Partial Content\r\nContent-Length: 6\r\nContent-Range: bytes 0-5/6\r\nConnection: close\r\n\r\nabc".as_slice(),
                resume_response,
            ].into_iter().enumerate() {
                let (mut socket, _) = upstream.accept().await.unwrap();
                let mut request = Vec::new();
                loop {
                    let mut bytes = [0; 1024];
                    let count = socket.read(&mut bytes).await.unwrap();
                    assert!(count > 0);
                    request.extend_from_slice(&bytes[..count]);
                    if request.windows(4).any(|part| part == b"\r\n\r\n") { break; }
                }
                if index == 1 {
                    assert!(String::from_utf8_lossy(&request).to_lowercase().contains("range: bytes=3-5"));
                }
                socket.write_all(response).await.unwrap();
            }
        });
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut downstream = TcpStream::connect(listener.local_addr().unwrap())
            .await
            .unwrap();
        let (mut socket, _) = listener.accept().await.unwrap();
        let relay = tokio::spawn(async move {
            let (manager, _) = StreamingManager::new();
            let session = StreamSession {
                kind: StreamSessionKind::Remote {
                    remote_url: url.clone(),
                },
                content_type: "audio/mp4".into(),
                registered_at: 0,
                expires_at: u64::MAX,
                user_agent: "test".into(),
                video_id: None,
            };
            relay_remote(
                &mut socket,
                &reqwest::Client::new(),
                &manager,
                &session,
                &url,
                Some("bytes=0-5"),
                "/stream/test",
                false,
            )
            .await
        });
        let mut received = Vec::new();
        downstream.read_to_end(&mut received).await.unwrap();
        server.await.unwrap();
        let result = relay.await.unwrap();
        let body_start = received
            .windows(4)
            .position(|part| part == b"\r\n\r\n")
            .unwrap()
            + 4;
        (result, received[body_start..].to_vec())
    }

    /// The status line a player gets when the relay to `url` never gets an answer.
    async fn failed_relay(url: String, client: reqwest::Client) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut downstream = TcpStream::connect(listener.local_addr().unwrap())
            .await
            .unwrap();
        let (mut socket, _) = listener.accept().await.unwrap();
        let (manager, _) = StreamingManager::new();
        let session = StreamSession {
            kind: StreamSessionKind::Remote {
                remote_url: url.clone(),
            },
            content_type: "application/x-mpegURL".into(),
            registered_at: 0,
            expires_at: u64::MAX,
            user_agent: "test".into(),
            video_id: None,
        };
        relay_remote(
            &mut socket,
            &client,
            &manager,
            &session,
            &url,
            None,
            "/proxy/test",
            false,
        )
        .await
        .unwrap();
        drop(socket);
        let mut answer = String::new();
        downstream.read_to_string(&mut answer).await.unwrap();
        answer.lines().next().unwrap_or_default().to_string()
    }

    #[tokio::test]
    async fn an_unreachable_upstream_is_named_in_the_status_line() {
        let closed = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/live.m3u8", closed.local_addr().unwrap());
        drop(closed);
        let refused = failed_relay(url, reqwest::Client::new()).await;
        assert_eq!(refused, "HTTP/1.1 502 Upstream Refused Connection");

        let silent = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/live.m3u8", silent.local_addr().unwrap());
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_millis(200))
            .build()
            .unwrap();
        assert_eq!(
            failed_relay(url, client).await,
            "HTTP/1.1 502 Upstream No Answer"
        );
    }

    /// Relay one upstream exchange per entry, pausing `pause` before writing
    /// the bytes that follow each entry's split point.
    async fn slow_relay(
        content_type: &'static str,
        responses: Vec<(&'static [u8], std::time::Duration, &'static [u8])>,
    ) -> (std::io::Result<()>, Vec<u8>) {
        let upstream = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/media", upstream.local_addr().unwrap());
        let server = tokio::spawn(async move {
            for (head, pause, tail) in responses {
                let (mut socket, _) = upstream.accept().await.unwrap();
                let mut request = [0; 2048];
                let _ = socket.read(&mut request).await.unwrap();
                socket.write_all(head).await.unwrap();
                tokio::time::sleep(pause).await;
                let _ = socket.write_all(tail).await;
            }
        });
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut downstream = TcpStream::connect(listener.local_addr().unwrap())
            .await
            .unwrap();
        let (mut socket, _) = listener.accept().await.unwrap();
        let relay = tokio::spawn(async move {
            let (manager, _) = StreamingManager::new();
            let session = StreamSession {
                kind: StreamSessionKind::Remote {
                    remote_url: url.clone(),
                },
                content_type: content_type.into(),
                registered_at: 0,
                expires_at: u64::MAX,
                user_agent: "test".into(),
                video_id: None,
            };
            relay_remote(
                &mut socket,
                &reqwest::Client::new(),
                &manager,
                &session,
                &url,
                Some("bytes=0-5"),
                "/stream/test",
                false,
            )
            .await
        });
        let mut received = Vec::new();
        downstream.read_to_end(&mut received).await.unwrap();
        let result = relay.await.unwrap();
        server.abort();
        let body_start = received
            .windows(4)
            .position(|part| part == b"\r\n\r\n")
            .unwrap()
            + 4;
        (result, received[body_start..].to_vec())
    }

    #[tokio::test]
    async fn resumes_a_stalled_media_body_at_the_next_byte() {
        let stall = super::MEDIA_STALL_TIMEOUT * 3;
        let (result, body) = slow_relay(
            "audio/mp4",
            vec![
                (
                    b"HTTP/1.1 206 Partial Content\r\nContent-Length: 6\r\nContent-Range: bytes 0-5/6\r\n\r\nabc",
                    stall,
                    b"",
                ),
                (
                    b"HTTP/1.1 206 Partial Content\r\nContent-Length: 3\r\nContent-Range: bytes 3-5/6\r\nConnection: close\r\n\r\ndef",
                    std::time::Duration::ZERO,
                    b"",
                ),
            ],
        )
        .await;
        assert!(result.is_ok());
        assert_eq!(body, b"abcdef");
    }

    #[test]
    fn artwork_is_served_from_its_own_origin() {
        let (manager, listeners) = StreamingManager::new();
        assert_ne!(manager.get_port(), manager.get_image_port());
        assert_eq!(
            listeners.images.local_addr().unwrap().port(),
            manager.get_image_port()
        );
    }

    #[tokio::test]
    async fn restarts_a_full_response_that_dropped_before_any_bytes() {
        let (result, body) = slow_relay(
            "image/jpeg",
            vec![
                (
                    b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\n",
                    std::time::Duration::ZERO,
                    b"",
                ),
                (
                    b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\nabcdef",
                    std::time::Duration::ZERO,
                    b"",
                ),
            ],
        )
        .await;
        assert!(result.is_ok());
        assert_eq!(body, b"abcdef");
    }

    #[tokio::test]
    async fn relays_a_compressed_playlist_with_its_encoding() {
        let upstream = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/playlist", upstream.local_addr().unwrap());
        let server = tokio::spawn(async move {
            let (mut socket, _) = upstream.accept().await.unwrap();
            let mut request = [0; 2048];
            let count = socket.read(&mut request).await.unwrap();
            socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nContent-Encoding: gzip\r\nContent-Length: 4\r\nConnection: close\r\n\r\n\x1f\x8b\x08\x00")
                .await
                .unwrap();
            String::from_utf8_lossy(&request[..count]).to_lowercase()
        });
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut downstream = TcpStream::connect(listener.local_addr().unwrap())
            .await
            .unwrap();
        let (mut socket, _) = listener.accept().await.unwrap();
        let relay = tokio::spawn(async move {
            let (manager, _) = StreamingManager::new();
            let session = StreamSession {
                kind: StreamSessionKind::Remote {
                    remote_url: url.clone(),
                },
                content_type: "application/vnd.apple.mpegurl".into(),
                registered_at: 0,
                expires_at: u64::MAX,
                user_agent: "test".into(),
                video_id: None,
            };
            let client = reqwest::Client::builder()
                .no_gzip()
                .no_brotli()
                .no_deflate()
                .build()
                .unwrap();
            relay_remote(
                &mut socket,
                &client,
                &manager,
                &session,
                &url,
                None,
                "/stream/test",
                false,
            )
            .await
        });
        let mut received = Vec::new();
        downstream.read_to_end(&mut received).await.unwrap();
        relay.await.unwrap().unwrap();
        assert!(server.await.unwrap().contains("accept-encoding: gzip"));
        let body_start = received
            .windows(4)
            .position(|part| part == b"\r\n\r\n")
            .unwrap()
            + 4;
        let head = String::from_utf8_lossy(&received[..body_start]);
        assert!(head.contains("Content-Encoding: gzip\r\n"));
        assert_eq!(&received[body_start..], b"\x1f\x8b\x08\x00");
    }

    #[test]
    fn only_text_sessions_ask_for_compression() {
        for text in [
            "application/vnd.apple.mpegurl",
            "application/x-mpegURL",
            "application/dash+xml",
            "text/vtt",
        ] {
            assert_eq!(super::upstream_accept_encoding(text), "gzip");
        }
        for media in ["video/mp4", "audio/webm", "image/jpeg"] {
            assert_eq!(super::upstream_accept_encoding(media), "identity");
        }
    }

    #[tokio::test]
    async fn waits_out_a_slow_playlist_instead_of_failing_it() {
        // Longer than the media stall window: a live playlist on a congested
        // link must still arrive whole.
        let pause = super::MEDIA_STALL_TIMEOUT * 3;
        let (result, body) = slow_relay(
            "application/vnd.apple.mpegurl",
            vec![(
                b"HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nContent-Length: 6\r\nConnection: close\r\n\r\n#EX",
                pause,
                b"TM3",
            )],
        )
        .await;
        assert!(result.is_ok());
        assert_eq!(body, b"#EXTM3");
    }

    /// Serves `/walled` as googlevideo serves a walled client: three bytes, a dropped
    /// connection, then refusals. `/open` serves any range of the same six bytes.
    async fn walled_upstream() -> (String, Arc<Mutex<Vec<String>>>) {
        let upstream = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", upstream.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        tokio::spawn(async move {
            let mut served_walled = false;
            loop {
                let (mut socket, _) = upstream.accept().await.unwrap();
                let mut request = Vec::new();
                while !request.windows(4).any(|part| part == b"\r\n\r\n") {
                    let mut bytes = [0; 1024];
                    let count = socket.read(&mut bytes).await.unwrap();
                    request.extend_from_slice(&bytes[..count]);
                }
                let request = String::from_utf8_lossy(&request).to_lowercase();
                let line = |name: &str| {
                    request
                        .lines()
                        .find_map(|line| line.strip_prefix(name))
                        .unwrap_or_default()
                        .trim()
                        .to_string()
                };
                let path = request.split_whitespace().nth(1).unwrap_or_default();
                let range = line("range:");
                log.lock().unwrap().push(format!(
                    "{} {range} {}",
                    path.split('?').next().unwrap(),
                    line("user-agent:")
                ));
                let response = if path.starts_with("/open") {
                    let start: usize = range
                        .trim_start_matches("bytes=")
                        .split('-')
                        .next()
                        .unwrap()
                        .parse()
                        .unwrap();
                    let body = &"abcdef"[start..];
                    format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {start}-5/6\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    )
                } else if !std::mem::replace(&mut served_walled, true) {
                    "HTTP/1.1 206 Partial Content\r\nContent-Length: 6\r\nContent-Range: bytes 0-5/6\r\nConnection: close\r\n\r\nabc".to_string()
                } else {
                    "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        .to_string()
                };
                socket.write_all(response.as_bytes()).await.unwrap();
            }
        });
        (base, seen)
    }

    async fn relay_once(manager: &StreamingManager, session: &StreamSession, url: &str) -> Vec<u8> {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut downstream = TcpStream::connect(listener.local_addr().unwrap())
            .await
            .unwrap();
        let (mut socket, _) = listener.accept().await.unwrap();
        let (manager, session, url) = (manager.clone(), session.clone(), url.to_string());
        let relay = tokio::spawn(async move {
            relay_remote(
                &mut socket,
                &reqwest::Client::new(),
                &manager,
                &session,
                &url,
                Some("bytes=0-5"),
                "/stream/test",
                false,
            )
            .await
        });
        let mut received = Vec::new();
        downstream.read_to_end(&mut received).await.unwrap();
        relay.await.unwrap().unwrap();
        let body_start = received
            .windows(4)
            .position(|part| part == b"\r\n\r\n")
            .unwrap()
            + 4;
        received[body_start..].to_vec()
    }

    #[tokio::test]
    async fn a_refused_link_continues_on_the_same_file_at_the_same_byte() {
        let (base, seen) = walled_upstream().await;
        let walled = format!("{base}/walled?c=VISIONOS&itag=140&lmt=7&clen=6");
        let open = format!("{base}/open?c=TVHTML5&itag=140&lmt=7&clen=6");
        let (manager, _) = StreamingManager::new();
        manager.set_link_resolver(Arc::new(move |video_id| {
            assert_eq!(video_id, "vid");
            let links = vec![StreamLink::new(open.clone(), "tv".into())];
            Box::pin(async move { Some(links) })
        }));
        let session = StreamSession {
            kind: StreamSessionKind::Remote {
                remote_url: walled.clone(),
            },
            content_type: "audio/mp4".into(),
            registered_at: 0,
            expires_at: u64::MAX,
            user_agent: "vision".into(),
            video_id: Some("vid".into()),
        };

        assert_eq!(relay_once(&manager, &session, &walled).await, b"abcdef");
        assert_eq!(
            *seen.lock().unwrap(),
            [
                "/walled bytes=0-5 vision",
                "/walled bytes=3-5 vision",
                "/open bytes=3-5 tv"
            ]
        );

        // The next request for the file goes straight to the link that serves it.
        seen.lock().unwrap().clear();
        assert_eq!(relay_once(&manager, &session, &walled).await, b"abcdef");
        assert_eq!(*seen.lock().unwrap(), ["/open bytes=0-5 tv"]);
    }

    #[tokio::test]
    async fn reconnects_at_the_next_byte_without_duplicate_audio() {
        let (result, body) = interrupted_relay(b"HTTP/1.1 206 Partial Content\r\nContent-Length: 3\r\nContent-Range: bytes 3-5/6\r\nConnection: close\r\n\r\ndef").await;
        assert!(result.is_ok());
        assert_eq!(body, b"abcdef");
    }

    #[tokio::test]
    async fn refuses_to_append_an_ignored_resume_range() {
        let (result, body) = interrupted_relay(
            b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\nabcdef",
        )
        .await;
        assert!(result.is_err());
        assert_eq!(body, b"abc");
    }

    #[test]
    fn accepts_only_the_exact_remaining_partial_response() {
        assert!(valid_resume_range(
            206,
            Some("bytes 100-199/200"),
            100,
            Some(199)
        ));
        assert!(!valid_resume_range(200, None, 100, Some(199)));
        assert!(!valid_resume_range(
            206,
            Some("bytes 0-199/200"),
            100,
            Some(199)
        ));
        assert!(!valid_resume_range(
            206,
            Some("bytes 100-198/200"),
            100,
            Some(199)
        ));
        assert!(!valid_resume_range(
            403,
            Some("bytes 100-199/200"),
            100,
            Some(199)
        ));
        assert!(!valid_resume_range(
            206,
            Some("bytes 100-200/200"),
            100,
            None
        ));
    }
}

#[cfg(test)]
mod session_expiry_tests {
    use super::{UNDATED_SESSION_SECS, remote_session_expiry};

    #[test]
    fn a_session_lives_as_long_as_its_url() {
        let url = "https://rr1.googlevideo.com/videoplayback?expire=30000&c=VISIONOS";
        assert_eq!(remote_session_expiry(url, 1000), 30000);
    }

    #[test]
    fn an_undated_or_expired_url_gets_six_hours() {
        let undated = "https://example.com/manifest.mpd";
        assert_eq!(
            remote_session_expiry(undated, 1000),
            1000 + UNDATED_SESSION_SECS
        );
        let expired = "https://rr1.googlevideo.com/videoplayback?expire=500";
        assert_eq!(
            remote_session_expiry(expired, 1000),
            1000 + UNDATED_SESSION_SECS
        );
    }
}

#[cfg(test)]
mod session_pruning_tests {
    use super::StreamingManager;

    fn expire(manager: &StreamingManager, token: &str) {
        manager
            .sessions
            .lock()
            .unwrap()
            .get_mut(token)
            .unwrap()
            .expires_at = 1;
    }

    #[test]
    fn pruning_drops_expired_sessions_and_keeps_the_rest() {
        let (manager, _) = StreamingManager::new();
        for token in ["old", "live"] {
            manager.register_inline_session(token.into(), b"#EXTM3U".to_vec(), "text/plain".into());
        }
        expire(&manager, "old");

        assert_eq!(manager.prune_expired(), 1);
        assert!(manager.get_session("live").is_some());
        assert!(manager.get_session("old").is_none());
    }

    /// Registering used to walk every session under the lock. It now only adds its own, and
    /// an expired one is still refused when asked for.
    #[test]
    fn registering_leaves_other_sessions_alone_and_an_expired_one_is_still_refused() {
        let (manager, _) = StreamingManager::new();
        manager.register_inline_session("old".into(), Vec::new(), "text/plain".into());
        expire(&manager, "old");
        manager.register_inline_session("new".into(), Vec::new(), "text/plain".into());

        assert_eq!(manager.sessions.lock().unwrap().len(), 2);
        assert!(manager.get_session("old").is_none());
        assert_eq!(manager.sessions.lock().unwrap().len(), 1);
    }
}

#[cfg(test)]
mod local_session_tests {
    use super::StreamingManager;
    use std::path::Path;

    #[test]
    fn a_folder_leaving_the_library_stops_its_sessions_only() {
        let (manager, _) = StreamingManager::new();
        manager.register_local_session(
            "a".into(),
            "/music/hidden/a.mp3".into(),
            "audio/mpeg".into(),
        );
        manager.register_local_session("b".into(), "/music/kept/b.mp3".into(), "audio/mpeg".into());
        manager.register_local_session(
            "c".into(),
            "/music/hidden2/c.mp3".into(),
            "audio/mpeg".into(),
        );
        manager.revoke_local_sessions_under(Path::new("/music/hidden"));
        assert!(manager.get_session("a").is_none());
        assert!(manager.get_session("b").is_some());
        assert!(manager.get_session("c").is_some());
    }
}
