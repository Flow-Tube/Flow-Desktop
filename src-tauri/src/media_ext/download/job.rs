//! One download, from finding its stream to the finished file. HLS streams are read segment by
//! segment (three in flight) into one MP4; single files are saved as they come. Progress is saved
//! every few seconds, so a pause, a crash or a restart carries on where the file ends.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncSeekExt as _, AsyncWriteExt as _};
use tokio::sync::Notify;

use super::fmp4_in::{self, InitTrack};
use super::hls::{self, Key, Media, Segment};
use super::media::Parsed;
use super::paths;
use super::request::{DownloadRequest, Status};
use super::subtitles;
use super::ts::{self, TsReader};
use super::writer::{Writer, WriterState};
use crate::media_ext::playback::fetch;
use crate::media_ext::playback::{Fixes, Session, StreamKind};
use crate::media_ext::resolve::{self, Candidate};

/// Video and audio segments fetched at once for one download, about what a player asks for.
/// Hosts such as Vixcloud refuse a client that pulls harder (seen with three of each).
const VIDEO_IN_FLIGHT: usize = 2;
const AUDIO_IN_FLIGHT: usize = 1;
/// How often the file's progress is saved.
const CHECKPOINT_EVERY: Duration = Duration::from_secs(5);
/// How long a stream search may take before the best found so far is used.
const SEARCH_WAIT: Duration = Duration::from_secs(45);
const RETRY_DELAYS: [Duration; 3] = [
    Duration::from_secs(1),
    Duration::from_secs(3),
    Duration::from_secs(8),
];
/// Room left on the disk beyond the file itself.
const SPARE_BYTES: u64 = 200 * 1024 * 1024;

/// Pause and cancel, as the job sees them.
#[derive(Default)]
pub struct Control {
    cancelled: AtomicBool,
    paused: AtomicBool,
    pub changed: Notify,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    Cancelled,
    Paused,
}

impl Control {
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
        self.changed.notify_waiters();
    }

    pub fn pause(&self) {
        self.paused.store(true, Ordering::Relaxed);
        self.changed.notify_waiters();
    }

    pub fn stop(&self) -> Option<Stop> {
        if self.cancelled.load(Ordering::Relaxed) {
            Some(Stop::Cancelled)
        } else if self.paused.load(Ordering::Relaxed) {
            Some(Stop::Paused)
        } else {
            None
        }
    }
}

#[derive(Debug)]
pub enum Failure {
    Stopped(Stop),
    NoStream,
    Blocked,
    Network(String),
    Unsupported(String),
    Space,
    Disk(String),
}

impl Failure {
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Stopped(_) => "stopped",
            Self::NoStream => "noStream",
            Self::Blocked => "blocked",
            Self::Network(_) => "network",
            Self::Unsupported(_) => "unsupported",
            Self::Space => "space",
            Self::Disk(_) => "disk",
        }
    }

    fn io(error: &std::io::Error) -> Self {
        // ENOSPC on Unix, ERROR_DISK_FULL / ERROR_HANDLE_DISK_FULL on Windows.
        if matches!(error.raw_os_error(), Some(28 | 39 | 112)) {
            Self::Space
        } else {
            Self::Disk(error.to_string())
        }
    }
}

impl std::fmt::Display for Failure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(why) | Self::Unsupported(why) | Self::Disk(why) => {
                write!(f, "{}: {why}", self.kind())
            }
            _ => f.write_str(self.kind()),
        }
    }
}

/// What a download has written so far, saved with its job.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "layout")]
pub enum Saved {
    Fragmented {
        /// Segment count and length of the playlist, so a different stream starts over.
        fingerprint: String,
        next_segment: usize,
        writer: WriterState,
    },
    File {
        total: Option<u64>,
    },
}

/// Live numbers the progress ticker reads.
#[derive(Default)]
pub struct Meter {
    pub bytes: AtomicU64,
    /// 0 when unknown.
    pub total: AtomicU64,
    /// Thousandths; `u64::MAX` when unknown.
    pub fraction: AtomicU64,
    pub status: std::sync::Mutex<Option<Status>>,
}

impl Meter {
    pub fn new() -> Self {
        Self {
            fraction: AtomicU64::new(u64::MAX),
            ..Self::default()
        }
    }

    pub fn set_status(&self, status: Status) {
        *self
            .status
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(status);
    }
}

/// Saves a job's progress (its `Saved` and request) as it goes.
pub trait Checkpoints: Send + Sync {
    fn save(&self, saved: &Saved) -> futures_util::future::BoxFuture<'_, ()>;
    fn settled_on(&self, request: &DownloadRequest) -> futures_util::future::BoxFuture<'_, ()>;
}

/// Finds a stream to save: the one the window picked while it is still known, else a new search
/// (the source used before first). DASH streams are passed over.
pub async fn find_stream(
    request: &mut DownloadRequest,
    search: impl FnOnce(
        Arc<resolve::Sink>,
    ) -> futures_util::future::BoxFuture<'static, Result<String, String>>,
    control: &Control,
    meter: &Meter,
) -> Result<Candidate, Failure> {
    if let Some(pick) = request.pick.take()
        && let Some(candidate) = resolve::candidate(&pick.resolve_id, pick.stream_id)
        && candidate.stream.kind != StreamKind::Dash
    {
        return Ok(candidate);
    }
    meter.set_status(Status::Searching);
    let (tx, mut rx) = tokio::sync::watch::channel::<Option<resolve::ResolveUpdate>>(None);
    let resolve_id = search(Arc::new(move |update| {
        let _ = tx.send(Some(update));
    }))
    .await
    .map_err(Failure::Network)?;
    let deadline = tokio::time::sleep(SEARCH_WAIT);
    tokio::pin!(deadline);
    let update = loop {
        if let Some(stop) = control.stop() {
            resolve::cancel(&resolve_id);
            return Err(Failure::Stopped(stop));
        }
        if let Some(update) = rx.borrow().clone().filter(|u| u.done) {
            break Some(update);
        }
        tokio::select! {
            changed = rx.changed() => if changed.is_err() { break rx.borrow().clone() },
            () = control.changed.notified() => {}
            () = &mut deadline => {
                resolve::cancel(&resolve_id);
                break rx.borrow().clone();
            }
        }
    }
    .ok_or(Failure::NoStream)?;
    let candidates: Vec<Candidate> = update
        .streams
        .iter()
        .filter_map(|s| resolve::candidate(&update.resolve_id, s.id))
        .filter(|c| c.stream.kind != StreamKind::Dash)
        .collect();
    let chosen = request
        .provider
        .as_ref()
        .and_then(|p| candidates.iter().find(|c| &c.provider.id == p))
        .or_else(|| candidates.first())
        .cloned()
        .ok_or(Failure::NoStream)?;
    Ok(chosen)
}

/// The session a download fetches through: the stream's headers, hosts and playlist hook.
pub fn session_for(candidate: &Candidate) -> Result<Arc<Session>, Failure> {
    let hook = candidate
        .stream
        .playback
        .as_ref()
        .and_then(|p| p.hook.clone())
        .and_then(|hook| {
            let script = candidate.producer.script.clone()?;
            Some(crate::media_ext::runtime::playlist_hook(script, hook))
        });
    fetch::session(
        &candidate.stream,
        candidate.producer.allow.clone(),
        hook,
        candidate.fixes,
    )
    .map_err(|e| Failure::Unsupported(e.to_string()))
}

async fn pause_for(control: &Control, wait: Duration) -> Result<(), Failure> {
    tokio::select! {
        () = tokio::time::sleep(wait) => {}
        () = control.changed.notified() => {}
    }
    control
        .stop()
        .map_or(Ok(()), |stop| Err(Failure::Stopped(stop)))
}

/// A whole 2xx answer, retried on network errors. A refusal ends it: hosts ban clients that keep
/// asking after a 403 (host-changes, playback robustness).
async fn get_ok(
    session: &Session,
    url: &str,
    range: Option<&str>,
    control: &Control,
) -> Result<Vec<u8>, Failure> {
    let mut last = String::new();
    for attempt in 0..=RETRY_DELAYS.len() {
        if let Some(stop) = control.stop() {
            return Err(Failure::Stopped(stop));
        }
        let reply = fetch::get(session, url, range).await;
        if reply.complete() {
            return Ok(reply.body);
        }
        match reply.status {
            401 | 403 => return Err(Failure::Blocked),
            404 | 410 => return Err(Failure::Network("the host no longer has this file".into())),
            status => last = format!("the host answered {status}"),
        }
        if let Some(wait) = RETRY_DELAYS.get(attempt) {
            pause_for(control, *wait).await?;
        }
    }
    Err(Failure::Network(last))
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// What an HLS stream gives the download: the playlists to follow and what they hold.
pub struct HlsPlan {
    pub video: Media,
    pub audio: Option<Media>,
    pub subtitles: Vec<hls::Rendition>,
    pub bandwidth: u64,
    pub height: Option<u32>,
    pub audio_lang: Option<String>,
}

/// Reads the stream's playlists and picks the variant, audio and subtitles to save.
pub async fn plan_hls(
    session: &Session,
    request: &DownloadRequest,
    stream_langs: &[String],
    control: &Control,
) -> Result<HlsPlan, Failure> {
    let first = text(&get_ok(session, &session.url, None, control).await?);
    let mut plan = HlsPlan {
        video: Media::default(),
        audio: None,
        subtitles: Vec::new(),
        bandwidth: 0,
        height: None,
        audio_lang: stream_langs.first().cloned(),
    };
    let media_text = if let Some(master) = hls::master(&first) {
        let variant = hls::choose_variant(&master, request.max_height).ok_or(Failure::NoStream)?;
        plan.bandwidth = variant.bandwidth;
        plan.height = (variant.height > 0).then_some(variant.height);
        if let Some(group) = &variant.audio
            && let Some(rendition) = hls::choose_audio(
                &master,
                group,
                request.audio_langs.as_deref().unwrap_or_default(),
            )
        {
            plan.audio_lang = rendition.lang.clone().or(plan.audio_lang);
            if let Some(uri) = &rendition.uri {
                let audio = text(&get_ok(session, uri, None, control).await?);
                plan.audio = Some(hls::media(&audio).map_err(Failure::Unsupported)?);
            }
        }
        if let Some(group) = &variant.subtitles {
            plan.subtitles = hls::choose_subtitles(
                &master,
                group,
                request.subtitle_langs.as_deref().unwrap_or_default(),
            )
            .into_iter()
            .cloned()
            .collect();
        }
        text(&get_ok(session, &variant.uri, None, control).await?)
    } else {
        first
    };
    plan.video = hls::media(&media_text).map_err(Failure::Unsupported)?;
    let protected = plan
        .video
        .segments
        .iter()
        .chain(plan.audio.iter().flat_map(|a| a.segments.iter()))
        .any(|s| s.key == Some(Key::Unsupported));
    if protected {
        return Err(Failure::Unsupported("the stream is protected".into()));
    }
    Ok(plan)
}

impl HlsPlan {
    pub fn fingerprint(&self) -> String {
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // Lengths are small.
        let tenths = (self.video.total_secs * 10.0).round() as u64;
        format!("{}:{tenths}", self.video.segments.len())
    }

    pub fn estimate(&self) -> Option<u64> {
        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            clippy::cast_precision_loss
        )]
        (self.bandwidth > 0).then(|| (self.bandwidth as f64 * self.video.total_secs / 8.0) as u64)
    }
}

/// AES keys by address, fetched once each.
type Keys = Arc<tokio::sync::Mutex<HashMap<String, Arc<Vec<u8>>>>>;

async fn segment_bytes(
    session: &Session,
    segment: &Segment,
    keys: &Keys,
    control: &Control,
) -> Result<Vec<u8>, Failure> {
    let range = segment.range_header();
    let body = get_ok(session, &segment.uri, range.as_deref(), control).await?;
    let Some(Key::Aes128 { uri, iv }) = &segment.key else {
        return Ok(body);
    };
    let key = {
        let mut known = keys.lock().await;
        if let Some(key) = known.get(uri) {
            key.clone()
        } else {
            let key = Arc::new(get_ok(session, uri, None, control).await?);
            known.insert(uri.clone(), key.clone());
            key
        }
    };
    hls::decrypt(&body, &key, &hls::segment_iv(segment, *iv)).map_err(Failure::Unsupported)
}

type SegmentTask = tokio::task::JoinHandle<Result<Vec<u8>, Failure>>;
/// Init sections by address and byte range.
type Inits = HashMap<(String, Option<(u64, u64)>), Arc<Vec<InitTrack>>>;

/// Fetches a playlist's segments in background tasks, a few ahead of the one being written, and
/// hands them back in order. Dropping it stops what is still running.
struct Ahead {
    session: Arc<Session>,
    keys: Keys,
    control: Arc<Control>,
    segments: Arc<Vec<Segment>>,
    in_flight: usize,
    next_spawn: usize,
    queue: std::collections::VecDeque<(usize, SegmentTask)>,
}

impl Ahead {
    fn new(
        session: Arc<Session>,
        keys: Keys,
        control: Arc<Control>,
        segments: &[Segment],
        start: usize,
        in_flight: usize,
    ) -> Self {
        Self {
            session,
            keys,
            control,
            segments: Arc::new(segments.to_vec()),
            in_flight,
            next_spawn: start,
            queue: std::collections::VecDeque::new(),
        }
    }

    fn fill(&mut self) {
        while self.queue.len() < self.in_flight && self.next_spawn < self.segments.len() {
            let index = self.next_spawn;
            let (session, keys, control, segments) = (
                self.session.clone(),
                self.keys.clone(),
                self.control.clone(),
                self.segments.clone(),
            );
            let task = tokio::spawn(async move {
                segment_bytes(&session, &segments[index], &keys, &control).await
            });
            self.queue.push_back((index, task));
            self.next_spawn += 1;
        }
    }

    async fn next(&mut self) -> Option<(usize, Result<Vec<u8>, Failure>)> {
        self.fill();
        let (index, task) = self.queue.pop_front()?;
        let bytes = task
            .await
            .unwrap_or_else(|_| Err(Failure::Network("a segment fetch stopped".into())));
        self.fill();
        Some((index, bytes))
    }
}

impl Drop for Ahead {
    fn drop(&mut self) {
        for (_, task) in &self.queue {
            task.abort();
        }
    }
}

/// Turns one playlist's segments into samples: MPEG-TS, or fragmented MP4 after its init section.
struct Reader {
    ts: TsReader,
    inits: Inits,
}

impl Reader {
    fn new(audio_langs: Vec<String>) -> Self {
        Self {
            ts: TsReader::new(audio_langs),
            inits: HashMap::new(),
        }
    }

    async fn read(
        &mut self,
        session: &Session,
        segment: &Segment,
        bytes: &[u8],
        control: &Control,
    ) -> Result<Parsed, Failure> {
        if let Some((uri, range)) = &segment.map {
            let key = (uri.clone(), *range);
            let tracks = if let Some(tracks) = self.inits.get(&key) {
                tracks.clone()
            } else {
                let header = range
                    .map(|(len, offset)| format!("bytes={offset}-{}", offset + len.max(1) - 1));
                let init = get_ok(session, uri, header.as_deref(), control).await?;
                let tracks = Arc::new(fmp4_in::init(&init).map_err(Failure::Unsupported)?);
                self.inits.insert(key, tracks.clone());
                tracks
            };
            return fmp4_in::segment(bytes, &tracks).map_err(Failure::Unsupported);
        }
        if ts::looks_like_ts(bytes) {
            return self.ts.segment(bytes).map_err(Failure::Unsupported);
        }
        if ts::looks_like_packed_audio(bytes) {
            return self.ts.packed_audio(bytes).map_err(Failure::Unsupported);
        }
        Err(Failure::Unsupported(
            "a segment is in a format Flow can't save".into(),
        ))
    }
}

/// Where each segment of a playlist starts, in seconds.
fn starts(media: &Media) -> Vec<f64> {
    let mut at = 0.0;
    media
        .segments
        .iter()
        .map(|s| {
            let start = at;
            at += s.duration;
            start
        })
        .collect()
}

/// What a finished HLS download made.
pub struct HlsDone {
    pub size: u64,
    pub duration_ms: i64,
    pub video_codec: Option<String>,
    pub audio_codec: Option<String>,
    pub height: Option<u32>,
    pub origin_ms: i64,
}

pub struct HlsJob<'a> {
    pub session: Arc<Session>,
    pub plan: &'a HlsPlan,
    pub request: &'a DownloadRequest,
    pub part: &'a Path,
    pub resume: Option<(usize, WriterState)>,
    pub control: &'a Arc<Control>,
    pub meter: &'a Meter,
    pub checkpoints: &'a dyn Checkpoints,
}

#[allow(clippy::too_many_lines)] // One loop: fetch, read, write, report, save.
pub async fn save_hls(job: HlsJob<'_>) -> Result<HlsDone, Failure> {
    let HlsJob {
        session,
        plan,
        request,
        part,
        resume,
        control,
        meter,
        checkpoints,
    } = job;
    let segments = &plan.video.segments;
    let fingerprint = plan.fingerprint();
    if let Some(total) = plan.estimate() {
        meter.total.store(total, Ordering::Relaxed);
        if let Some(free) = part.parent().and_then(paths::free_bytes)
            && free < total.saturating_add(SPARE_BYTES)
        {
            return Err(Failure::Space);
        }
    }
    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(part)
        .await
        .map_err(|e| Failure::io(&e))?;
    let on_disk = file.metadata().await.map_err(|e| Failure::io(&e))?.len();
    let (mut writer, mut next) = match resume {
        Some((next, state)) if on_disk >= state.written && state.written > 0 => {
            file.set_len(state.written)
                .await
                .map_err(|e| Failure::io(&e))?;
            (Some(Writer::resume(state)), next)
        }
        _ => {
            file.set_len(0).await.map_err(|e| Failure::io(&e))?;
            (None, 0)
        }
    };
    file.seek(std::io::SeekFrom::End(0))
        .await
        .map_err(|e| Failure::io(&e))?;
    let duration_ms = {
        #[allow(clippy::cast_possible_truncation)] // Lengths are small.
        let ms = (plan.video.total_secs * 1000.0).round() as i64;
        ms
    };
    let video_starts = starts(&plan.video);
    let mut audio_side = plan.audio.as_ref().map(|media| {
        let starts = starts(media);
        // A resumed file asks again for the audio segment its written audio ends in.
        let written = writer
            .as_ref()
            .and_then(|w| w.state.audio.as_ref())
            .map_or(0.0, |a| {
                #[allow(clippy::cast_precision_loss)]
                let secs = a.flushed as f64 / f64::from(a.timescale.max(1));
                secs
            });
        let first = starts.iter().rposition(|s| *s <= written).unwrap_or(0);
        (
            media,
            starts,
            first,
            Reader::new(request.audio_langs.clone().unwrap_or_default()),
        )
    });
    let keys: Keys = Arc::default();
    let mut audio_ahead = audio_side.as_ref().map(|(media, _, first, _)| {
        Ahead::new(
            session.clone(),
            keys.clone(),
            control.clone(),
            &media.segments,
            *first,
            AUDIO_IN_FLIGHT,
        )
    });
    // Muxed audio after the last written video comes from the segment before; read it again.
    let muxed_audio = plan.audio.is_none();
    let first = if writer.is_some() && muxed_audio {
        next.saturating_sub(1)
    } else {
        next
    };
    meter.bytes.store(
        writer.as_ref().map_or(0, |w| w.state.written),
        Ordering::Relaxed,
    );
    meter.set_status(Status::Downloading);
    let mut reader = Reader::new(request.audio_langs.clone().unwrap_or_default());
    let mut fetches = Ahead::new(
        session.clone(),
        keys.clone(),
        control.clone(),
        segments,
        first,
        VIDEO_IN_FLIGHT,
    );
    let mut saved_at = Instant::now();
    let mut formats: (Option<String>, Option<String>, Option<u32>) = (None, None, None);
    while let Some((index, bytes)) = fetches.next().await {
        let bytes = bytes?;
        let mut parsed = reader
            .read(&session, &segments[index], &bytes, control)
            .await?;
        if let Some((media, starts, cursor, audio_reader)) = audio_side.as_mut() {
            let end = video_starts[index] + segments[index].duration;
            let mut pieces: Option<super::media::Piece> = None;
            while *cursor < media.segments.len() && starts[*cursor] < end {
                let segment = &media.segments[*cursor];
                let Some((_, bytes)) = (match audio_ahead.as_mut() {
                    Some(ahead) => ahead.next().await,
                    None => None,
                }) else {
                    break;
                };
                let audio = audio_reader
                    .read(&session, segment, &bytes?, control)
                    .await?;
                if let Some(piece) = audio.audio {
                    match pieces.as_mut() {
                        Some(gathered) => gathered.samples.extend(piece.samples),
                        None => pieces = Some(piece),
                    }
                }
                *cursor += 1;
            }
            parsed.audio = pieces;
        }
        if index < next {
            // Read again for its audio only; the writer drops what it already has.
            if let Some(writer) = writer.as_mut()
                && let Some(bytes) = writer.push(Parsed {
                    video: None,
                    audio: parsed.audio,
                })
            {
                file.write_all(&bytes).await.map_err(|e| Failure::io(&e))?;
            }
            continue;
        }
        if formats.0.is_none() {
            formats = (
                parsed
                    .video
                    .as_ref()
                    .map(|v| v.format.codec.name().to_string()),
                parsed
                    .audio
                    .as_ref()
                    .map(|a| a.format.codec.name().to_string()),
                parsed
                    .video
                    .as_ref()
                    .map(|v| v.format.height)
                    .filter(|h| *h > 0),
            );
        }
        if writer.is_none() {
            let (fresh, init) = Writer::start(&parsed, u64::try_from(duration_ms).unwrap_or(0))
                .map_err(Failure::Unsupported)?;
            file.write_all(&init).await.map_err(|e| Failure::io(&e))?;
            writer = Some(fresh);
        }
        let Some(active) = writer.as_mut() else {
            continue;
        };
        if let Some(bytes) = active.push(parsed) {
            file.write_all(&bytes).await.map_err(|e| Failure::io(&e))?;
        }
        next = index + 1;
        meter.bytes.store(active.state.written, Ordering::Relaxed);
        meter.fraction.store(
            (next as u64 * 1000) / segments.len() as u64,
            Ordering::Relaxed,
        );
        let stop = control.stop();
        if stop.is_some() || saved_at.elapsed() >= CHECKPOINT_EVERY {
            file.flush().await.map_err(|e| Failure::io(&e))?;
            file.sync_data().await.map_err(|e| Failure::io(&e))?;
            checkpoints
                .save(&Saved::Fragmented {
                    fingerprint: fingerprint.clone(),
                    next_segment: next,
                    writer: active.state.clone(),
                })
                .await;
            saved_at = Instant::now();
        }
        if let Some(stop) = stop {
            return Err(Failure::Stopped(stop));
        }
    }
    let mut writer =
        writer.ok_or_else(|| Failure::Unsupported("the stream had no video".into()))?;
    meter.set_status(Status::Finishing);
    let tail = writer.finish();
    file.write_all(&tail).await.map_err(|e| Failure::io(&e))?;
    file.flush().await.map_err(|e| Failure::io(&e))?;
    file.sync_all().await.map_err(|e| Failure::io(&e))?;
    let size = writer.state.written;
    Ok(HlsDone {
        size,
        duration_ms,
        video_codec: formats.0,
        audio_codec: formats.1,
        height: formats.2.or(plan.height),
        origin_ms: writer.state.origin_ms,
    })
}

/// Saves a single file (MP4, MKV) as it comes, resuming with a byte range. Returns its size.
pub async fn save_file(
    session: &Session,
    part: &Path,
    total: Option<u64>,
    control: &Control,
    meter: &Meter,
    checkpoints: &dyn Checkpoints,
) -> Result<u64, Failure> {
    let mut total = total;
    let mut stalls = 0;
    meter.set_status(Status::Downloading);
    loop {
        if let Some(stop) = control.stop() {
            return Err(Failure::Stopped(stop));
        }
        let mut file = tokio::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(part)
            .await
            .map_err(|e| Failure::io(&e))?;
        let existing = file.metadata().await.map_err(|e| Failure::io(&e))?.len();
        if total.is_some_and(|t| existing >= t) {
            return Ok(existing);
        }
        if existing == 0
            && let (Some(total), Some(free)) = (total, part.parent().and_then(paths::free_bytes))
            && free < total.saturating_add(SPARE_BYTES)
        {
            return Err(Failure::Space);
        }
        meter.bytes.store(existing, Ordering::Relaxed);
        let counter = Arc::new(AtomicU64::new(0));
        let range = (existing > 0).then(|| format!("bytes={existing}-"));
        let streamed = {
            let ticking = counter.clone();
            let progress = async {
                loop {
                    tokio::time::sleep(Duration::from_millis(300)).await;
                    meter.bytes.store(
                        existing + ticking.load(Ordering::Relaxed),
                        Ordering::Relaxed,
                    );
                }
            };
            tokio::select! {
                head = fetch::stream_to(session, &session.url, range.as_deref(), &mut file, counter.clone()) => Some(head),
                () = control.changed.notified() => None,
                () = progress => None,
            }
        };
        file.flush().await.map_err(|e| Failure::io(&e))?;
        file.sync_data().await.map_err(|e| Failure::io(&e))?;
        let wrote = counter.load(Ordering::Relaxed);
        meter.bytes.store(existing + wrote, Ordering::Relaxed);
        let Some(head) = streamed else {
            checkpoints.save(&Saved::File { total }).await;
            if let Some(stop) = control.stop() {
                return Err(Failure::Stopped(stop));
            }
            continue;
        };
        let head = head.map_err(|e| Failure::io(&e))?;
        match head.status {
            // Asked for the rest, got the whole file: start over rather than append it.
            200 if existing > 0 => {
                file.set_len(0).await.map_err(|e| Failure::io(&e))?;
                continue;
            }
            200..=299 => {}
            401 | 403 => return Err(Failure::Blocked),
            404 | 410 => return Err(Failure::Network("the host no longer has this file".into())),
            status => {
                stalls += 1;
                if stalls > RETRY_DELAYS.len() {
                    return Err(Failure::Network(format!("the host answered {status}")));
                }
                pause_for(control, RETRY_DELAYS[stalls - 1]).await?;
                continue;
            }
        }
        total = head
            .content_range_total
            .or(head.content_length.map(|len| len + existing))
            .or(total);
        if let Some(total) = total {
            meter.total.store(total, Ordering::Relaxed);
        }
        checkpoints.save(&Saved::File { total }).await;
        let now = existing + wrote;
        if total.is_none_or(|t| now >= t) && wrote > 0 {
            return Ok(now);
        }
        if wrote == 0 {
            stalls += 1;
            if stalls > RETRY_DELAYS.len() {
                return Err(Failure::Network("the download stopped coming".into()));
            }
            pause_for(control, RETRY_DELAYS[stalls - 1]).await?;
        } else {
            stalls = 0;
        }
    }
}

/// The container a saved single file really is, from its first bytes.
pub fn sniff_container(head: &[u8], url: &str) -> &'static str {
    let path = url.split(['?', '#']).next().unwrap_or_default();
    let named = |extension: &str| {
        Path::new(path)
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case(extension))
    };
    if head.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        if named("webm") { "webm" } else { "mkv" }
    } else if head.get(4..8) == Some(b"ftyp".as_slice()) {
        "mp4"
    } else if named("mkv") {
        "mkv"
    } else {
        "mp4"
    }
}

/// Subtitles to save from what the stream lists and its playlists hold.
pub struct SubtitleJob<'a> {
    pub session_for_files: Option<Arc<Session>>,
    pub hls_session: &'a Session,
    pub stream_subtitles: &'a [crate::media_ext::playback::Subtitle],
    pub renditions: &'a [hls::Rendition],
    pub langs: &'a [String],
    pub origin_ms: i64,
    pub control: &'a Control,
}

/// One saved subtitle file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSubtitle {
    pub lang: String,
    pub label: String,
    pub forced: bool,
    pub path: String,
}

fn subtitle_path(
    stem: &Path,
    lang: &str,
    forced: bool,
    extension: &str,
    taken: &[SavedSubtitle],
) -> PathBuf {
    let lang = if lang.is_empty() { "und" } else { lang };
    let base = if forced {
        format!("{lang}.forced")
    } else {
        lang.to_string()
    };
    let mut n = 1;
    loop {
        let tag = if n == 1 {
            base.clone()
        } else {
            format!("{base}.{n}")
        };
        let path = paths::with_extension(stem, &format!("{tag}.{extension}"));
        if !taken.iter().any(|s| Path::new(&s.path) == path) {
            return path;
        }
        n += 1;
    }
}

/// Fetches the subtitles and writes them next to `stem`; a subtitle that fails is left out.
pub async fn save_subtitles(job: SubtitleJob<'_>, stem: &Path) -> Vec<SavedSubtitle> {
    use crate::media_ext::language::primary_language;
    use crate::media_ext::playback::SubtitleFormat;
    let mut saved: Vec<SavedSubtitle> = Vec::new();
    for rendition in job.renditions {
        let Some(uri) = &rendition.uri else {
            continue;
        };
        let Ok(list) = get_ok(job.hls_session, uri, None, job.control).await else {
            continue;
        };
        let Ok(media) = hls::media(&text(&list)) else {
            continue;
        };
        let mut parts = Vec::new();
        for segment in &media.segments {
            if let Ok(bytes) = get_ok(
                job.hls_session,
                &segment.uri,
                segment.range_header().as_deref(),
                job.control,
            )
            .await
            {
                parts.push(text(&bytes));
            }
        }
        let cues = subtitles::join_segments(&parts, job.origin_ms);
        if cues.is_empty() {
            continue;
        }
        let lang = rendition.lang.clone().unwrap_or_default();
        let path = subtitle_path(stem, &lang, rendition.forced, "srt", &saved);
        if tokio::fs::write(&path, subtitles::srt(&cues)).await.is_ok() {
            saved.push(SavedSubtitle {
                lang,
                label: rendition.name.clone(),
                forced: rendition.forced,
                path: path.to_string_lossy().into_owned(),
            });
        }
    }
    if let Some(session) = &job.session_for_files {
        for subtitle in job.stream_subtitles {
            let lang = subtitle
                .lang
                .as_deref()
                .map(primary_language)
                .unwrap_or_default();
            if !job.langs.contains(&lang) {
                continue;
            }
            let Ok(bytes) = get_ok(session, &subtitle.url, None, job.control).await else {
                continue;
            };
            let (body, extension) = match subtitle.format {
                SubtitleFormat::Vtt => {
                    (subtitles::srt(&subtitles::vtt_cues(&text(&bytes)).0), "srt")
                }
                SubtitleFormat::Srt => (text(&bytes), "srt"),
                SubtitleFormat::Ass => (text(&bytes), "ass"),
            };
            if body.trim().is_empty() {
                continue;
            }
            let path = subtitle_path(stem, &lang, subtitle.forced, extension, &saved);
            if tokio::fs::write(&path, body).await.is_ok() {
                saved.push(SavedSubtitle {
                    label: subtitle.label.clone().unwrap_or_else(|| lang.clone()),
                    lang,
                    forced: subtitle.forced,
                    path: path.to_string_lossy().into_owned(),
                });
            }
        }
    }
    saved
}

/// Writes one subtitle from `WebVTT` text (an `OpenSubtitles` file) next to `stem`.
pub async fn save_vtt(
    stem: &Path,
    lang: &str,
    vtt: &str,
    saved: &[SavedSubtitle],
) -> Option<SavedSubtitle> {
    let cues = subtitles::vtt_cues(vtt).0;
    if cues.is_empty() {
        return None;
    }
    let path = subtitle_path(stem, lang, false, "srt", saved);
    tokio::fs::write(&path, subtitles::srt(&cues)).await.ok()?;
    Some(SavedSubtitle {
        lang: lang.to_string(),
        label: format!("{lang} (OpenSubtitles)"),
        forced: false,
        path: path.to_string_lossy().into_owned(),
    })
}

/// A session for a stream's listed subtitle files: its headers, no playlist hook.
pub fn subtitle_session(candidate: &Candidate) -> Option<Arc<Session>> {
    fetch::session(
        &candidate.stream,
        candidate.producer.allow.clone(),
        None,
        Fixes::default(),
    )
    .ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_saved_files_apart_by_their_first_bytes() {
        assert_eq!(
            sniff_container(&[0x1A, 0x45, 0xDF, 0xA3, 0], "https://h/a?x=.mp4"),
            "mkv"
        );
        assert_eq!(
            sniff_container(&[0x1A, 0x45, 0xDF, 0xA3], "https://h/a.webm"),
            "webm"
        );
        assert_eq!(
            sniff_container(b"\0\0\0\x20ftypisom", "https://h/a.mkv"),
            "mp4"
        );
        assert_eq!(sniff_container(b"junk", "https://h/movie.MKV?t=1"), "mkv");
    }

    #[test]
    fn subtitle_files_never_overwrite_each_other() {
        let stem = Path::new("/d/Film (2024)");
        let first = subtitle_path(stem, "en", false, "srt", &[]);
        assert_eq!(first, Path::new("/d/Film (2024).en.srt"));
        let taken = [SavedSubtitle {
            lang: "en".into(),
            label: String::new(),
            forced: false,
            path: first.to_string_lossy().into_owned(),
        }];
        assert_eq!(
            subtitle_path(stem, "en", false, "srt", &taken),
            Path::new("/d/Film (2024).en.2.srt")
        );
        assert_eq!(
            subtitle_path(stem, "en", true, "srt", &taken),
            Path::new("/d/Film (2024).en.forced.srt")
        );
    }
}
