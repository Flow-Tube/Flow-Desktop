//! Movies & TV playback through the local proxy's `/mext/` route (host-changes Y10–Y14, G24).
//! Its sessions live here, never in `StreamingManager`, so none of the `YouTube` relay's link
//! swapping, client demotion, response cache or UA rules ever see an extension stream.

pub(crate) mod fetch;
pub mod hls;
pub mod mkv;
pub mod relay;
pub mod remux;
pub(crate) mod saved;
pub mod subtitles;
pub mod warm;

use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use regex::{Regex, RegexBuilder};
use reqwest::Url;
use serde::{Deserialize, Serialize};

use super::error::ExtError;
use super::live::USER_AGENT;
use super::permissions::Allowlist;

const MAX_ENTRIES: usize = 256;
const MAX_LEARNED_HOSTS: usize = 256;
const MAX_FALLBACK_RULES: usize = 8;
const MAX_STRIP_BYTES: usize = 64 * 1024;
const DEFAULT_LIFETIME: Duration = Duration::from_hours(6);
const MAX_LIFETIME: Duration = Duration::from_hours(12);
const MIN_LIFETIME: Duration = Duration::from_secs(60);
/// Headers the proxy sets itself or that only make sense on one hop.
const DROPPED_HEADERS: &[&str] = &[
    "host",
    "content-length",
    "connection",
    "keep-alive",
    "proxy-connection",
    "transfer-encoding",
    "te",
    "trailer",
    "upgrade",
    "range",
    "accept-encoding",
];

/// Rewrites one HLS playlist with the extractor's `playlist(text, {url, hook})` (G24).
pub type PlaylistHook = Arc<
    dyn Fn(String, String) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send>>
        + Send
        + Sync,
>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StreamKind {
    Hls,
    Dash,
    Mp4,
    /// Matroska, which the proxy remuxes for the player.
    #[serde(rename = "mkv")]
    Matroska,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SubtitleFormat {
    Vtt,
    Srt,
    Ass,
}

/// A `Subtitle` as an extractor returns it (`flow-ext.d.ts`).
#[derive(Debug, Clone, Deserialize)]
pub struct Subtitle {
    pub url: String,
    pub format: SubtitleFormat,
    pub lang: Option<String>,
    pub label: Option<String>,
    #[serde(default)]
    pub default: bool,
    #[serde(default)]
    pub forced: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct StripPrefixSpec {
    pub bytes: usize,
    pub hosts: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FallbackSpec {
    #[serde(rename = "match")]
    pub pattern: String,
    pub replace: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackSpec {
    pub hook: Option<serde_json::Value>,
    pub strip_prefix: Option<StripPrefixSpec>,
    #[serde(default)]
    pub fallbacks: Vec<FallbackSpec>,
}

/// Audio beyond what a stream carries itself, such as a full-length MP3 in another language (G29).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct AudioTrack {
    pub url: String,
    #[serde(default)]
    pub lang: Option<String>,
}

/// Extra audio tracks a stream may name; more is a broken extension.
const MAX_AUDIO_TRACKS: usize = 8;

/// A `Stream` as an extractor returns it (`flow-ext.d.ts`).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stream {
    pub url: String,
    pub kind: StreamKind,
    pub label: String,
    pub height: Option<u32>,
    pub size_bytes: Option<u64>,
    #[serde(default)]
    pub audio_langs: Vec<String>,
    /// Subtitles burned into the picture (G26), or inherited from the link's `subLangs` (G11).
    #[serde(default)]
    pub sub_langs: Vec<String>,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub subtitles: Vec<Subtitle>,
    /// Extra audio, fetched with the stream's headers (G29).
    #[serde(default)]
    pub audio_tracks: Vec<AudioTrack>,
    pub expires_at_ms: Option<f64>,
    pub playback: Option<PlaybackSpec>,
    /// The tracks an MKV's check picked, which the remux carries.
    #[serde(skip)]
    pub mkv_choice: Option<mkv::Choice>,
}

impl Stream {
    /// Keeps the extra audio tracks the player can use: web addresses only, each once, at most
    /// eight, with their languages as primary subtags.
    pub fn tidy_audio_tracks(&mut self) {
        let mut seen = HashSet::new();
        let tracks = std::mem::take(&mut self.audio_tracks);
        self.audio_tracks = tracks
            .into_iter()
            .filter(|track| {
                Url::parse(&track.url).is_ok_and(|u| matches!(u.scheme(), "http" | "https"))
                    && seen.insert(track.url.clone())
            })
            .map(|track| AudioTrack {
                lang: track
                    .lang
                    .as_deref()
                    .map(crate::media_ext::language::primary_language)
                    .filter(|l| !l.is_empty()),
                url: track.url,
            })
            .take(MAX_AUDIO_TRACKS)
            .collect();
    }

    /// Every audio language the stream offers: its own, then its extra tracks'.
    pub fn all_audio_langs(&self) -> Vec<String> {
        let mut langs = self.audio_langs.clone();
        for lang in self.audio_tracks.iter().filter_map(|t| t.lang.clone()) {
            if !langs.contains(&lang) {
                langs.push(lang);
            }
        }
        langs
    }
}

/// What the player gets: everything goes through `/mext/` on the media proxy port.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedStream {
    pub token: String,
    pub url: String,
    pub kind: StreamKind,
    pub label: String,
    pub height: Option<u32>,
    pub audio_langs: Vec<String>,
    pub subtitles: Vec<OpenedSubtitle>,
    /// Extra audio tracks on the stream's own session, for a second audio element.
    pub audio_tracks: Vec<OpenedAudioTrack>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OpenedAudioTrack {
    pub url: String,
    pub lang: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OpenedSubtitle {
    pub url: String,
    pub lang: Option<String>,
    pub label: Option<String>,
    pub default: bool,
    pub forced: bool,
}

pub(crate) struct StripPrefix {
    pub bytes: usize,
    hosts: Vec<String>,
}

pub(crate) struct Fallback {
    pattern: Regex,
    replace: String,
}

pub(crate) struct Session {
    pub url: String,
    pub user_agent: String,
    pub headers: Vec<(String, String)>,
    allow: Allowlist,
    learned: Mutex<HashSet<String>>,
    pub hook: Option<PlaylistHook>,
    strip: Option<StripPrefix>,
    fallbacks: Vec<Fallback>,
    /// HEVC tagged `hev1`, which `WebKit`'s media source refuses; served as `hvc1` instead.
    pub retag_hev1: bool,
    /// Replies fetched ahead of the player, by address (`warm.rs`).
    warmed: Mutex<HashMap<String, warm::Warm>>,
    /// Media bytes relayed so far, for the player's start watchdog.
    pub(crate) progress: Progress,
}

/// Media bytes a session has relayed, and the sizes its hosts declared for them.
#[derive(Default)]
pub(crate) struct Progress {
    received: std::sync::atomic::AtomicU64,
    expected: std::sync::atomic::AtomicU64,
}

/// What a stream has received so far, in bytes; `expected` counts only replies that declared a size.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamProgress {
    pub received: u64,
    pub expected: u64,
}

impl Progress {
    pub(crate) fn expect(&self, bytes: u64) {
        self.expected
            .fetch_add(bytes, std::sync::atomic::Ordering::Relaxed);
    }

    pub(crate) fn add(&self, bytes: usize) {
        self.received
            .fetch_add(bytes as u64, std::sync::atomic::Ordering::Relaxed);
    }

    fn read(&self) -> StreamProgress {
        StreamProgress {
            received: self.received.load(std::sync::atomic::Ordering::Relaxed),
            expected: self.expected.load(std::sync::atomic::Ordering::Relaxed),
        }
    }
}

/// How much of an opened stream has arrived; `None` for streams the relay doesn't count (MKV
/// remuxes, saved files) and for unknown tokens.
pub fn stream_progress(token: &str) -> Option<StreamProgress> {
    match &*get(token)? {
        Entry::Stream(session) => Some(session.progress.read()),
        _ => None,
    }
}

pub(crate) enum Entry {
    Stream(Session),
    /// An MKV served as HLS with fragmented MP4 segments.
    Remux(remux::RemuxSession),
    Inline {
        body: Vec<u8>,
        content_type: String,
    },
    /// A body still on its way, such as a slow subtitle file; served once it arrives.
    Pending {
        body: warm::Warm,
        content_type: String,
    },
    /// A download played from disk.
    Saved(saved::Saved),
}

struct Slot {
    entry: Arc<Entry>,
    expires: Instant,
}

static REGISTRY: LazyLock<Mutex<HashMap<String, Slot>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn registry() -> std::sync::MutexGuard<'static, HashMap<String, Slot>> {
    REGISTRY
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn insert(entry: Entry, lifetime: Duration) -> String {
    let token = hex::encode(rand::random::<[u8; 16]>());
    let now = Instant::now();
    let mut map = registry();
    map.retain(|_, slot| slot.expires > now);
    if map.len() >= MAX_ENTRIES
        && let Some(oldest) = map
            .iter()
            .min_by_key(|(_, slot)| slot.expires)
            .map(|(token, _)| token.clone())
    {
        map.remove(&oldest);
    }
    map.insert(
        token.clone(),
        Slot {
            entry: Arc::new(entry),
            expires: now + lifetime,
        },
    );
    token
}

pub(crate) fn get(token: &str) -> Option<Arc<Entry>> {
    let map = registry();
    map.get(token)
        .filter(|slot| slot.expires > Instant::now())
        .map(|slot| slot.entry.clone())
}

/// Ends a stream's session, e.g. when the player closes.
/// Fetches the start of an opened stream in the background (`warm.rs`); an unknown token is ignored.
pub async fn warm_stream(
    token: &str,
    start_sec: f64,
    max_height: u32,
    bandwidth_bps: Option<u64>,
) -> Option<warm::Pace> {
    let entry = get(token)?;
    warm::warm(entry, start_sec, max_height, bandwidth_bps).await
}

pub fn revoke(token: &str) {
    registry().remove(token);
}

pub(crate) fn register_pending(body: warm::Warm, content_type: &str) -> String {
    insert(
        Entry::Pending {
            body,
            content_type: content_type.to_string(),
        },
        DEFAULT_LIFETIME,
    )
}

pub(crate) fn register_inline(body: Vec<u8>, content_type: &str) -> String {
    insert(
        Entry::Inline {
            body,
            content_type: content_type.to_string(),
        },
        DEFAULT_LIFETIME,
    )
}

fn host_of(url: &Url) -> String {
    url.host_str().unwrap_or_default().to_ascii_lowercase()
}

fn matches_host(host: &str, listed: &str) -> bool {
    host == listed
        || host
            .strip_suffix(listed)
            .is_some_and(|rest| rest.ends_with('.'))
}

impl Session {
    fn new(
        stream: &Stream,
        allow: Allowlist,
        hook: Option<PlaylistHook>,
    ) -> Result<Self, ExtError> {
        let url = Url::parse(&stream.url)
            .ok()
            .filter(|u| matches!(u.scheme(), "http" | "https"))
            .ok_or_else(|| ExtError::Host(format!("not a playable URL: {}", stream.url)))?;
        let mut user_agent = USER_AGENT.to_string();
        let mut headers = Vec::new();
        for (name, value) in &stream.headers {
            let lower = name.trim().to_ascii_lowercase();
            if reqwest::header::HeaderName::from_bytes(lower.as_bytes()).is_err()
                || reqwest::header::HeaderValue::from_str(value).is_err()
            {
                return Err(ExtError::Host(format!("invalid stream header {name}")));
            }
            if lower == "user-agent" {
                user_agent.clone_from(value);
            } else if !DROPPED_HEADERS.contains(&lower.as_str()) {
                headers.push((lower, value.clone()));
            }
        }
        let playback = stream.playback.clone().unwrap_or_default();
        if playback.hook.is_some() && hook.is_none() {
            return Err(ExtError::Host(
                "the stream has a playlist hook but no extractor to run it".into(),
            ));
        }
        let strip = match playback.strip_prefix {
            Some(spec) if spec.bytes == 0 || spec.bytes > MAX_STRIP_BYTES => {
                return Err(ExtError::Host(format!(
                    "stripPrefix bytes out of range: {}",
                    spec.bytes
                )));
            }
            Some(spec) => Some(StripPrefix {
                bytes: spec.bytes,
                hosts: spec
                    .hosts
                    .iter()
                    .map(|h| h.trim().trim_start_matches("*.").to_ascii_lowercase())
                    .filter(|h| !h.is_empty())
                    .collect(),
            }),
            None => None,
        };
        if playback.fallbacks.len() > MAX_FALLBACK_RULES {
            return Err(ExtError::Host("too many playback fallbacks".into()));
        }
        let fallbacks = playback
            .fallbacks
            .iter()
            .map(|rule| {
                RegexBuilder::new(&rule.pattern)
                    .size_limit(1 << 20)
                    .build()
                    .map(|pattern| Fallback {
                        pattern,
                        replace: rule.replace.clone(),
                    })
                    .map_err(|e| ExtError::Host(format!("bad fallback pattern: {e}")))
            })
            .collect::<Result<Vec<_>, _>>()?;
        // Hosts the extension named for this stream's subtitles and extra audio come from the same
        // output as the stream itself, so they are fetched as its own host is (E1).
        let mut learned = HashSet::from([host_of(&url)]);
        for named in stream
            .subtitles
            .iter()
            .map(|s| s.url.as_str())
            .chain(stream.audio_tracks.iter().map(|t| t.url.as_str()))
            .filter_map(|u| Url::parse(u).ok())
            .filter(|u| matches!(u.scheme(), "http" | "https") && allow.reachable(&host_of(u)))
        {
            if learned.len() < MAX_LEARNED_HOSTS {
                learned.insert(host_of(&named));
            }
        }
        Ok(Self {
            learned: Mutex::new(learned),
            url: url.to_string(),
            user_agent,
            headers,
            allow,
            hook: if playback.hook.is_some() { hook } else { None },
            strip,
            fallbacks,
            retag_hev1: false,
            warmed: Mutex::new(HashMap::new()),
            progress: Progress::default(),
        })
    }

    /// Never this machine or the local network, whatever a playlist or manifest says.
    pub fn reachable(&self, url: &Url) -> bool {
        matches!(url.scheme(), "http" | "https")
            && url.host_str().is_some()
            && self.allow.reachable(&host_of(url))
    }

    /// The stream's own host, the extension's hosts, and hosts its playlists or redirects named.
    pub fn may_fetch(&self, url: &Url) -> bool {
        let host = host_of(url);
        self.reachable(url)
            && (self.allow.allows(&host)
                || self
                    .learned
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .contains(&host))
    }

    pub fn learn(&self, url: &Url) {
        if !self.reachable(url) {
            return;
        }
        let mut learned = self
            .learned
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if learned.len() < MAX_LEARNED_HOSTS {
            learned.insert(host_of(url));
        }
    }

    pub fn strip_for(&self, url: &Url) -> Option<&StripPrefix> {
        let host = host_of(url);
        self.strip
            .as_ref()
            .filter(|strip| strip.hosts.iter().any(|listed| matches_host(&host, listed)))
    }

    /// The fallback addresses for `url`, in rule order (G24: Rust `Regex::replace` templates).
    pub fn fallbacks_for(&self, url: &str) -> Vec<Url> {
        self.fallbacks
            .iter()
            .filter(|rule| rule.pattern.is_match(url))
            .filter_map(|rule| Url::parse(&rule.pattern.replace(url, rule.replace.as_str())).ok())
            .filter(|next| next.as_str() != url && self.reachable(next))
            .collect()
    }
}

/// How long a stream's session lives. An expiry already past is ignored: some sites report one
/// from a stale cache while the link still works (`VidLink`), and the session would die at once.
fn lifetime(expires_at_ms: Option<f64>) -> Duration {
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64() * 1000.0);
    expires_at_ms
        .filter(|at| at.is_finite() && *at > now_ms)
        .map_or(DEFAULT_LIFETIME, |at| {
            Duration::from_secs_f64(((at - now_ms) / 1000.0).max(0.0))
        })
        .clamp(MIN_LIFETIME, MAX_LIFETIME)
}

/// What the resolver's check of a stream found that the proxy must fix while it plays.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Fixes {
    pub retag_hev1: bool,
}

/// The stream without its playlist hook, for fetches that never read its playlists.
fn unhooked(stream: &Stream) -> Stream {
    let mut copy = stream.clone();
    if let Some(playback) = copy.playback.as_mut() {
        playback.hook = None;
    }
    copy
}

/// Registers a stream for the player. `allow` is the extension's host list; `hook` runs its
/// extractor's `playlist()` and is needed only when the stream carries `playback.hook`.
pub async fn open_stream(
    stream: &Stream,
    allow: Allowlist,
    hook: Option<PlaylistHook>,
    fixes: Fixes,
    proxy_port: u16,
) -> Result<OpenedStream, ExtError> {
    // Subtitle files never go through the playlist hook, and a hooked stream without a runner is
    // refused, so their session is made from a copy without it.
    let subtitle_session = Arc::new(Session::new(&unhooked(stream), allow.clone(), None)?);
    let mut session = Session::new(stream, allow, hook)?;
    session.retag_hev1 = fixes.retag_hev1;
    let subtitles = subtitles::open_all(subtitle_session, &stream.subtitles, proxy_port).await;
    let lifetime = lifetime(stream.expires_at_ms);
    // An MKV plays as the HLS stream the proxy remuxes it into.
    let (token, url, kind) = if stream.kind == StreamKind::Matroska {
        let token = insert(
            Entry::Remux(remux::RemuxSession::new(session, stream.mkv_choice)),
            lifetime,
        );
        let url = format!("http://127.0.0.1:{proxy_port}/mext/{token}?part=index.m3u8");
        (token, url, StreamKind::Hls)
    } else {
        let encoded: String =
            url::form_urlencoded::byte_serialize(session.url.as_bytes()).collect();
        let token = insert(Entry::Stream(session), lifetime);
        let url = format!("http://127.0.0.1:{proxy_port}/mext/{token}?url={encoded}");
        (token, url, stream.kind)
    };
    // A remuxed MKV's session serves only its parts; tracks ride on a plain stream session.
    let audio_tracks = if stream.kind == StreamKind::Matroska {
        Vec::new()
    } else {
        stream
            .audio_tracks
            .iter()
            .map(|track| {
                let encoded: String =
                    url::form_urlencoded::byte_serialize(track.url.as_bytes()).collect();
                OpenedAudioTrack {
                    url: format!("http://127.0.0.1:{proxy_port}/mext/{token}?url={encoded}"),
                    lang: track.lang.clone(),
                }
            })
            .collect()
    };
    Ok(OpenedStream {
        url,
        token,
        kind,
        label: stream.label.clone(),
        height: stream.height,
        audio_langs: stream.audio_langs.clone(),
        subtitles,
        audio_tracks,
    })
}

/// Fetches for the resolver's check of a stream before it is offered, with the stream's own
/// headers and the same host rules as playback. A playlist hook isn't run here.
pub(crate) struct Checker {
    session: Session,
}

/// How long one check request may take.
const CHECK_TIMEOUT: Duration = Duration::from_secs(6);
const CHECK_TEXT_BYTES: usize = 2 * 1024 * 1024;

impl Checker {
    pub(crate) fn new(stream: &Stream, allow: Allowlist) -> Option<Self> {
        Session::new(&unhooked(stream), allow, None)
            .ok()
            .map(|session| Self { session })
    }

    /// Byte ranges of `url` on the check's session, for reading an MKV's head.
    pub(crate) fn source(&self, url: Url) -> remux::SessionSource<'_> {
        remux::SessionSource {
            session: &self.session,
            url,
        }
    }

    async fn get(&self, url: &Url, range: Option<&str>) -> Result<(reqwest::Response, Url), u16> {
        if !self.session.reachable(url) {
            return Err(403);
        }
        let sent = tokio::time::timeout(
            CHECK_TIMEOUT,
            relay::send(&self.session, url.clone(), range),
        )
        .await
        .map_err(|_| 504_u16)?;
        let (response, final_url) = sent.map_err(|failure| failure.status)?;
        if !response.status().is_success() {
            return Err(response.status().as_u16());
        }
        Ok((response, final_url))
    }

    /// A playlist or manifest as text, and the address it finally came from.
    pub(crate) async fn text(&self, url: &Url) -> Result<(String, Url), u16> {
        let (mut response, final_url) = self.get(url, None).await?;
        let mut body = Vec::new();
        while let Ok(Ok(Some(chunk))) = tokio::time::timeout(CHECK_TIMEOUT, response.chunk()).await
        {
            body.extend_from_slice(&chunk);
            if body.len() > CHECK_TEXT_BYTES {
                return Err(413);
            }
        }
        Ok((String::from_utf8_lossy(&body).into_owned(), final_url))
    }

    /// The first few kilobytes of a media file, to see that it answers, and the file's full size
    /// where the answer says it. Some CDNs refuse byte ranges they would serve whole, so a refused
    /// range is asked again without one.
    pub(crate) async fn first_bytes(&self, url: &Url) -> Result<(Vec<u8>, Option<u64>), u16> {
        let (mut response, _) = match self.get(url, Some("bytes=0-4095")).await {
            Ok(answer) => answer,
            // Gone, refused or too slow: asking again without a range won't change that.
            Err(status @ (403 | 404 | 410 | 504)) => return Err(status),
            Err(_) => self.get(url, None).await?,
        };
        let total = if response.status() == reqwest::StatusCode::PARTIAL_CONTENT {
            response
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(range_total)
        } else {
            response.content_length()
        };
        let mut body = Vec::new();
        while body.len() < 4096 {
            match tokio::time::timeout(CHECK_TIMEOUT, response.chunk()).await {
                Ok(Ok(Some(chunk))) => body.extend_from_slice(&chunk),
                _ => break,
            }
        }
        Ok((body, total))
    }
}

/// The full size in a `Content-Range` such as `bytes 0-4095/1048576`; `*` means unknown.
pub(crate) fn range_total(header: &str) -> Option<u64> {
    header.rsplit_once('/')?.1.trim().parse().ok()
}

#[cfg(test)]
pub(crate) fn test_session(
    stream: &Stream,
    allow: Allowlist,
    hook: Option<PlaylistHook>,
) -> String {
    let session = Session::new(stream, allow, hook).unwrap();
    insert(Entry::Stream(session), DEFAULT_LIFETIME)
}

#[cfg(test)]
mod tests;
