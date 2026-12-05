//! Finding streams for one movie or episode: every enabled provider (extension or Stremio add-on)
//! runs at once, each link it returns goes to the video host extension that handles its domain,
//! and the streams found are ranked and sent to the player as they arrive. Results the player
//! can't open (torrents, MKV files) are listed apart for an external player.

pub mod check;
pub mod ranker;
pub mod report;

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use futures_util::stream::{FuturesUnordered, StreamExt as _};
use serde::Serialize;
use tokio::sync::Semaphore;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};
use tokio::task::JoinSet;

use super::error::{ErrorKind, ExtError};
use super::manifest::Kind;
use super::permissions::Allowlist;
use super::playback::{Fixes, Stream};
use super::repo::catalog::Loaded;
use super::sandbox::{Entry, Script};
use super::stremio::{Addon, External};
use crate::db::media_ext::SourceStats;
use ranker::{Origin, Prefs};

/// Video host calls running at once across all providers of one title.
const EXTRACTS_AT_ONCE: usize = 8;
/// Streams being checked at once across all providers of one title.
const CHECKS_AT_ONCE: usize = 8;
/// A link a video host returns may lead to one more host, no further.
const MAX_SOURCE_DEPTH: usize = 2;
const MAX_ITEMS_PER_CALL: usize = 200;
const MAX_STREAMS_PER_PROVIDER: usize = 100;
const CACHE_FOR: Duration = Duration::from_mins(30);
const MAX_CACHED: usize = 200;
const KEEP_RESOLUTIONS: usize = 20;
const KEEP_RESOLUTION_FOR: Duration = Duration::from_hours(6);
/// External results listed per title, best first; torrent add-ons return hundreds.
const MAX_EXTERNAL: usize = 80;

/// A source as the resolver uses it: an extension, or a Stremio add-on (no script).
pub struct Ext {
    pub id: String,
    pub name: String,
    pub version: String,
    /// The extension's code; `None` for a Stremio add-on.
    pub script: Option<Arc<Script>>,
    /// The hosts its streams may fetch beyond their own (an add-on's streams name their own).
    pub allow: Allowlist,
    addon: Option<Arc<Addon>>,
    handles: Allowlist,
}

impl Ext {
    pub fn new(loaded: &Loaded) -> Arc<Self> {
        let manifest = &loaded.script.manifest;
        Arc::new(Self {
            id: loaded.id.clone(),
            name: manifest.name.clone(),
            version: manifest.version.clone(),
            handles: Allowlist::new(manifest.handles.iter().cloned()),
            allow: loaded.script.allow.clone(),
            script: Some(loaded.script.clone()),
            addon: None,
        })
    }

    pub fn stremio(addon: Addon) -> Arc<Self> {
        Arc::new(Self {
            id: addon.id.clone(),
            name: addon.name.clone(),
            version: addon.version.clone(),
            script: None,
            allow: Allowlist::default(),
            handles: Allowlist::default(),
            addon: Some(Arc::new(addon)),
        })
    }
}

pub type CallFuture =
    std::pin::Pin<Box<dyn std::future::Future<Output = Result<String, ExtError>> + Send>>;
/// Told about every extension call: how many items it returned or why it failed, and how long it took.
pub type Record = dyn Fn(&Ext, Result<usize, &ExtError>, Duration) + Send + Sync;
/// Gets every update of a resolution.
pub type Sink = dyn Fn(ResolveUpdate) + Send + Sync;
/// A stream a provider's chain found and the check kept.
#[derive(Clone)]
struct FoundStream {
    stream: Stream,
    producer: Arc<Ext>,
    fixes: Fixes,
    /// Estimated bits per second, when the check could tell.
    bitrate: Option<u64>,
}
type Found = Vec<FoundStream>;

/// What the check made of a stream.
enum Checked {
    Kept(Box<FoundStream>),
    External(External),
    Dropped,
}

/// One result as soon as it is known, so the list fills while slower links are still followed.
enum Event {
    Stream(Box<FoundStream>),
    External(Vec<External>),
}

type Report = UnboundedSender<(Arc<Ext>, Event)>;

/// A provider's answer: streams that play here, and results for an external player.
#[derive(Clone, Default)]
struct Batch {
    streams: Found,
    external: Vec<External>,
}

/// How the resolver reaches extension code; the app's runtime, or a stand-in in tests.
pub trait Caller: Send + Sync + 'static {
    fn call(&self, script: Arc<Script>, entry: Entry, input: String) -> CallFuture;
}

/// A stream found for the title, with where it came from.
#[derive(Clone)]
pub struct Candidate {
    pub id: u32,
    pub stream: Stream,
    /// The provider that found it, for ranking and the source label.
    pub provider: Arc<Ext>,
    /// The extension that returned the stream itself, whose hosts and `playlist()` it uses.
    pub producer: Arc<Ext>,
    /// What the proxy must fix while it plays.
    pub fixes: Fixes,
    pub score: f64,
    /// More than the viewer's connection carries, by the check's estimate.
    pub too_heavy: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankedStream {
    pub id: u32,
    pub label: String,
    pub kind: super::playback::StreamKind,
    pub height: Option<u32>,
    pub size_bytes: Option<u64>,
    pub audio_langs: Vec<String>,
    pub subtitle_langs: Vec<String>,
    /// Subtitles burned into the picture.
    pub burned_sub_langs: Vec<String>,
    /// The provider's name.
    pub source: String,
    /// The video host's name, when a host extension produced the stream.
    pub host: Option<String>,
    /// More than the viewer's connection carries, by the check's estimate.
    pub too_heavy: bool,
}

/// A result for an external player, with the source that found it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalStream {
    #[serde(flatten)]
    pub result: External,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CallFailure {
    pub source: String,
    pub kind: String,
}

/// Sent as streams pass their check and sources finish, and once more with `done` set.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveUpdate {
    pub resolve_id: String,
    pub streams: Vec<RankedStream>,
    pub done: bool,
    pub failures: Vec<CallFailure>,
    /// Set when `done` found nothing: `noSourcesFound` or `extensionBlocked`.
    pub error_kind: Option<String>,
    /// The audio language the player should pick when a stream has several.
    pub preferred_audio: Option<String>,
    /// The subtitle language to show when the audio isn't in it.
    pub preferred_subtitles: Option<String>,
    /// Torrents and files the player can't open, best first.
    pub external: Vec<ExternalStream>,
}

pub struct Resolution {
    candidates: Mutex<Vec<Candidate>>,
    external: Mutex<Vec<ExternalStream>>,
    task: Mutex<Option<tokio::task::AbortHandle>>,
}

/// Resolutions by id, with when they started, newest last.
type Resolutions = Vec<(String, Instant, Arc<Resolution>)>;
static RESOLUTIONS: LazyLock<Mutex<Resolutions>> = LazyLock::new(|| Mutex::new(Vec::new()));

type CacheKey = (String, String, String);
type Cached = (Batch, Instant);
static CACHE: LazyLock<Mutex<HashMap<CacheKey, Cached>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn find(resolve_id: &str) -> Option<Arc<Resolution>> {
    lock(&RESOLUTIONS)
        .iter()
        .find(|(id, at, _)| id == resolve_id && at.elapsed() < KEEP_RESOLUTION_FOR)
        .map(|(_, _, resolution)| resolution.clone())
}

/// A stream the player asked for by its id in a resolution.
pub fn candidate(resolve_id: &str, stream_id: u32) -> Option<Candidate> {
    let resolution = find(resolve_id)?;
    let candidates = lock(&resolution.candidates);
    candidates.iter().find(|c| c.id == stream_id).cloned()
}

/// The external result with this link in a resolution, if it listed one.
pub fn external(resolve_id: &str, link: &str) -> Option<ExternalStream> {
    let resolution = find(resolve_id)?;
    let listed = lock(&resolution.external);
    listed.iter().find(|e| e.result.link == link).cloned()
}

/// Stops a resolution that is still asking extensions, e.g. when the picker closes.
pub fn cancel(resolve_id: &str) {
    if let Some(task) = find(resolve_id).and_then(|r| lock(&r.task).take()) {
        task.abort();
    }
}

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64() * 1000.0)
}

fn host_of(url: &str) -> Option<String> {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_ascii_lowercase))
}

fn is_stream(item: &serde_json::Value) -> bool {
    matches!(
        item.get("kind").and_then(serde_json::Value::as_str),
        Some("hls" | "dash" | "mp4")
    )
}

/// The array an entry point returned; anything else is a broken extension.
fn items(output: &str) -> Result<Vec<serde_json::Value>, ExtError> {
    match serde_json::from_str(output) {
        Ok(serde_json::Value::Array(items)) => {
            Ok(items.into_iter().take(MAX_ITEMS_PER_CALL).collect())
        }
        Ok(serde_json::Value::Null) => Ok(Vec::new()),
        _ => Err(ExtError::Script(
            "expected an array of sources and streams".into(),
        )),
    }
}

/// A stream inherits the audio and burned-in subtitle languages its source link named when its
/// host didn't know them (G11, G12).
fn stream_from(item: serde_json::Value, source: Option<&serde_json::Value>) -> Option<Stream> {
    let mut stream: Stream = serde_json::from_value(item).ok()?;
    let hint = |key: &str| {
        source
            .and_then(|s| s.get(key))
            .and_then(|l| serde_json::from_value::<Vec<String>>(l.clone()).ok())
            .unwrap_or_default()
    };
    if stream.audio_langs.is_empty() {
        stream.audio_langs = hint("audioLangs");
    }
    if stream.sub_langs.is_empty() {
        stream.sub_langs = hint("subLangs");
    }
    stream.tidy_audio_tracks();
    Some(stream)
}

struct Chain<'a> {
    caller: &'a dyn Caller,
    hosts: &'a [Arc<Ext>],
    extracts: &'a Semaphore,
    checks: &'a Semaphore,
    decoders: check::Decoders,
    /// Wanted audio languages, for picking an MKV's track.
    audio: &'a [String],
    runtime_secs: Option<u32>,
    record: &'a Record,
    report: &'a Report,
}

impl Chain<'_> {
    async fn call(
        &self,
        ext: &Ext,
        entry: Entry,
        input: String,
    ) -> Result<Vec<serde_json::Value>, ExtError> {
        let Some(script) = ext.script.clone() else {
            return Err(ExtError::Host("a Stremio add-on runs no script".into()));
        };
        let started = Instant::now();
        let result = self
            .caller
            .call(script, entry, input)
            .await
            .and_then(|output| items(&output));
        (self.record)(ext, result.as_ref().map(Vec::len), started.elapsed());
        result
    }

    /// A provider's streams, its links followed through the video hosts. Each stream is checked
    /// as soon as it is found and reported once it passes, while other links are still followed.
    async fn provider(&self, provider: &Arc<Ext>, media: &str) -> Result<Found, ExtError> {
        let mut follows = FuturesUnordered::new();
        let mut checks = FuturesUnordered::new();
        let mut queued = 0usize;
        for item in self
            .call(provider, Entry::Resolve, media.to_string())
            .await?
        {
            if is_stream(&item) {
                if let Some(stream) = stream_from(item, None)
                    && queued < MAX_STREAMS_PER_PROVIDER
                {
                    queued += 1;
                    checks.push(self.check(provider, stream, provider.clone()));
                }
            } else {
                follows.push(self.follow(item, 0));
            }
        }
        let mut kept = Vec::new();
        loop {
            tokio::select! {
                Some((streams, more)) = follows.next(), if !follows.is_empty() => {
                    for (stream, producer) in streams {
                        if queued < MAX_STREAMS_PER_PROVIDER {
                            queued += 1;
                            checks.push(self.check(provider, stream, producer));
                        }
                    }
                    if queued < MAX_STREAMS_PER_PROVIDER {
                        follows.extend(more.into_iter().map(|(link, depth)| self.follow(link, depth)));
                    }
                }
                Some(outcome) = checks.next(), if !checks.is_empty() => {
                    if let Checked::Kept(found) = outcome {
                        let _ = self.report.send((provider.clone(), Event::Stream(found.clone())));
                        kept.push(*found);
                    }
                }
                else => break,
            }
        }
        Ok(kept)
    }

    /// A Stremio add-on's results: its direct links checked like any stream, the rest external.
    async fn addon(
        &self,
        provider: &Arc<Ext>,
        addon: &Addon,
        media: &str,
    ) -> Result<Batch, ExtError> {
        let started = Instant::now();
        let answer = super::stremio::streams(addon, media)
            .await
            .map_err(|error| ExtError::Flow {
                kind: ErrorKind::Network,
                message: error.to_string(),
            });
        let outcome = match &answer {
            Ok(found) => Ok(found.streams.len() + found.external.len()),
            Err(error) => Err(error),
        };
        (self.record)(provider, outcome, started.elapsed());
        let found = answer?;
        if !found.external.is_empty() {
            let _ = self
                .report
                .send((provider.clone(), Event::External(found.external.clone())));
        }
        let mut checks: FuturesUnordered<_> = found
            .streams
            .into_iter()
            .take(MAX_STREAMS_PER_PROVIDER)
            .map(|stream| self.check(provider, stream, provider.clone()))
            .collect();
        let mut batch = Batch {
            streams: Vec::new(),
            external: found.external,
        };
        while let Some(outcome) = checks.next().await {
            match outcome {
                Checked::Kept(stream) => {
                    let _ = self
                        .report
                        .send((provider.clone(), Event::Stream(stream.clone())));
                    batch.streams.push(*stream);
                }
                Checked::External(file) => {
                    let _ = self
                        .report
                        .send((provider.clone(), Event::External(vec![file.clone()])));
                    batch.external.push(file);
                }
                Checked::Dropped => {}
            }
        }
        Ok(batch)
    }

    /// A stream that answers, with what it says about itself. An MKV this player can't show
    /// goes to the external list, since another player can.
    async fn check(&self, provider: &Ext, stream: Stream, producer: Arc<Ext>) -> Checked {
        // The resolver's tests use made-up stream addresses; check.rs tests the check itself.
        if cfg!(test) {
            return Checked::Kept(Box::new(FoundStream {
                stream,
                producer,
                fixes: Fixes::default(),
                bitrate: None,
            }));
        }
        let Ok(_slot) = self.checks.acquire().await else {
            return Checked::Dropped;
        };
        let host = host_of(&stream.url).unwrap_or_default();
        let handed_on = (stream.kind == super::playback::StreamKind::Matroska).then(|| External {
            kind: super::stremio::ExternalKind::File,
            title: stream.label.clone(),
            tag: String::new(),
            link: stream.url.clone(),
            height: stream.height,
            size_bytes: stream.size_bytes,
            seeders: None,
        });
        match check::check(
            stream,
            &producer.allow,
            self.decoders,
            self.audio,
            self.runtime_secs,
        )
        .await
        {
            Ok(passed) => Checked::Kept(Box::new(FoundStream {
                stream: passed.stream,
                producer,
                fixes: passed.fixes,
                bitrate: passed.bitrate,
            })),
            Err(check::Rejected::Unplayable(why)) if handed_on.is_some() => {
                tracing::info!(target: "flow_desktop::media_ext", provider = %provider.id, %host, %why, "listed an MKV for another player");
                handed_on.map_or(Checked::Dropped, Checked::External)
            }
            Err(why) => {
                tracing::info!(target: "flow_desktop::media_ext", provider = %provider.id, extension = %producer.id, %host, %why, "dropped a stream before offering it");
                Checked::Dropped
            }
        }
    }

    /// One link: the streams its host returned, and further links to follow.
    async fn follow(
        &self,
        link: serde_json::Value,
        depth: usize,
    ) -> (Vec<(Stream, Arc<Ext>)>, Vec<(serde_json::Value, usize)>) {
        let host = link
            .get("url")
            .and_then(serde_json::Value::as_str)
            .and_then(host_of);
        let Some(extractor) = host
            .as_deref()
            .and_then(|host| self.hosts.iter().find(|ext| ext.handles.allows(host)))
        else {
            tracing::debug!(target: "flow_desktop::media_ext", host = host.as_deref().unwrap_or_default(), "no video host extension handles a link");
            return (Vec::new(), Vec::new());
        };
        let Ok(_slot) = self.extracts.acquire().await else {
            return (Vec::new(), Vec::new());
        };
        let Ok(returned) = self.call(extractor, Entry::Extract, link.to_string()).await else {
            return (Vec::new(), Vec::new());
        };
        let mut streams = Vec::new();
        let mut more = Vec::new();
        for item in returned {
            if is_stream(&item) {
                streams.extend(stream_from(item, Some(&link)).map(|s| (s, extractor.clone())));
            } else if depth + 1 < MAX_SOURCE_DEPTH {
                more.push((item, depth + 1));
            }
        }
        (streams, more)
    }
}

fn cache_get(key: &CacheKey) -> Option<Batch> {
    lock(&CACHE)
        .get(key)
        .filter(|(_, until)| Instant::now() < *until)
        .map(|(batch, _)| batch.clone())
}

fn cache_put(key: CacheKey, batch: &Batch) {
    let now = now_ms();
    let soonest = batch
        .streams
        .iter()
        .filter_map(|found| found.stream.expires_at_ms)
        // An expiry already past is a site's stale guess (VidLink), not a dead link.
        .filter(|at| at.is_finite() && *at > now)
        .map(|at| Duration::from_secs_f64(((at - now) / 1000.0).max(0.0)))
        .min()
        .unwrap_or(CACHE_FOR)
        .min(CACHE_FOR);
    let mut cache = lock(&CACHE);
    let at = Instant::now();
    cache.retain(|_, (_, until)| *until > at);
    if cache.len() >= MAX_CACHED {
        cache.clear();
    }
    cache.insert(key, (batch.clone(), at + soonest));
}

pub struct Request {
    /// The title's id, which with the extension's id and version keys the cache.
    pub media_id: String,
    /// The `Media` JSON every provider gets.
    pub media: String,
    pub extensions: Vec<Loaded>,
    /// Enabled Stremio add-ons, asked after the extensions.
    pub addons: Vec<Addon>,
    pub stats: HashMap<String, SourceStats>,
    /// Leave out providers made only for languages the search doesn't want (`prefs`).
    pub my_languages_only: bool,
    /// Results larger than this are left out, when known.
    pub max_size_bytes: Option<u64>,
    pub prefs: Prefs,
    pub decoders: check::Decoders,
    /// The movie's runtime, for a file's bitrate; unknown for episodes.
    pub runtime_secs: Option<u32>,
}

/// Registers a resolution and starts it; `send` gets every update. Returns its id at once.
pub fn start(
    request: Request,
    caller: Arc<dyn Caller>,
    record: Arc<Record>,
    send: Arc<Sink>,
) -> String {
    let resolve_id = hex::encode(rand::random::<[u8; 8]>());
    let resolution = Arc::new(Resolution {
        candidates: Mutex::new(Vec::new()),
        external: Mutex::new(Vec::new()),
        task: Mutex::new(None),
    });
    {
        let mut all = lock(&RESOLUTIONS);
        all.retain(|(_, at, _)| at.elapsed() < KEEP_RESOLUTION_FOR);
        if all.len() >= KEEP_RESOLUTIONS {
            all.remove(0);
        }
        all.push((resolve_id.clone(), Instant::now(), resolution.clone()));
    }
    let id = resolve_id.clone();
    let task = tokio::spawn({
        let resolution = resolution.clone();
        async move { run(id, request, &resolution, caller, record, send).await }
    });
    *lock(&resolution.task) = Some(task.abort_handle());
    resolve_id
}

struct Split {
    providers: Vec<Arc<Ext>>,
    hosts: Vec<Arc<Ext>>,
    origins: HashMap<String, Origin>,
}

/// Providers in the user's order with what the ranker knows of each, and the video hosts.
fn split(extensions: &[Loaded], addons: Vec<Addon>, stats: &HashMap<String, SourceStats>) -> Split {
    let mut origins = HashMap::new();
    let mut providers = Vec::new();
    let mut hosts = Vec::new();
    let mut add_provider = |ext: Arc<Ext>, unhealthy: bool, providers: &mut Vec<Arc<Ext>>| {
        let SourceStats {
            successes,
            failures,
            ..
        } = stats.get(&ext.id).copied().unwrap_or_default();
        origins.insert(
            ext.id.clone(),
            Origin {
                priority: providers.len(),
                successes,
                failures,
                unhealthy,
            },
        );
        providers.push(ext);
    };
    for loaded in extensions {
        let ext = Ext::new(loaded);
        match loaded.kind {
            Kind::Provider => add_provider(
                ext,
                matches!(loaded.status.as_deref(), Some("blocked" | "error")),
                &mut providers,
            ),
            Kind::Extractor => hosts.push(ext),
        }
    }
    for addon in addons {
        add_provider(Ext::stremio(addon), false, &mut providers);
    }
    Split {
        providers,
        hosts,
        origins,
    }
}

/// Whether a provider covers a language the search wants: any of its declared languages matches
/// one in `wanted` by primary subtag. A provider that declares none may carry anything.
fn speaks(declared: &[String], wanted: &[String]) -> bool {
    let primary = |tag: &str| {
        tag.split(['-', '_'])
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase()
    };
    declared.is_empty()
        || declared
            .iter()
            .any(|lang| wanted.iter().any(|want| primary(lang) == primary(want)))
}

/// Drops the providers that cover only languages the search doesn't want.
/// Leaves out other-language providers when asked, and starts the search's Diagnostics entry.
fn begin_report(request: &mut Request) -> (Instant, f64) {
    let skipped = if request.my_languages_only {
        leave_out_other_languages(request)
    } else {
        Vec::new()
    };
    let started_at = now_ms();
    let title = serde_json::from_str::<serde_json::Value>(&request.media)
        .ok()
        .and_then(|m| m.get("title")?.as_str().map(str::to_string))
        .unwrap_or_default();
    report::begin(&request.media_id, &title, started_at, &skipped);
    (Instant::now(), started_at)
}

/// Returns the names of the providers left out.
fn leave_out_other_languages(request: &mut Request) -> Vec<String> {
    let wanted: Vec<String> = request
        .prefs
        .audio
        .iter()
        .chain(&request.prefs.subtitles)
        .cloned()
        .collect();
    let mut skipped = Vec::new();
    request.extensions.retain(|loaded| {
        let keep =
            loaded.kind != Kind::Provider || speaks(&loaded.script.manifest.languages, &wanted);
        if !keep {
            skipped.push(loaded.script.manifest.name.clone());
        }
        keep
    });
    tracing::info!(target: "flow_desktop::media_ext", skipped = skipped.len(), ?wanted, "left out sources in other languages");
    skipped
}

/// The order providers are asked in: those that have found streams here first, most reliable and
/// then quickest, then ones never heard from, then ones that only failed. The ranker still uses the
/// user's order; this only decides who gets a worker first when there are more providers than
/// workers.
fn ask_order(
    providers: &[Arc<Ext>],
    origins: &HashMap<String, Origin>,
    stats: &HashMap<String, SourceStats>,
) -> Vec<Arc<Ext>> {
    let mut ordered = providers.to_vec();
    ordered.sort_by_key(|ext| {
        let s = stats.get(&ext.id).copied().unwrap_or_default();
        let unhealthy = origins.get(&ext.id).is_some_and(|o| o.unhealthy);
        let tier = if unhealthy {
            3
        } else if s.successes > 0 {
            0
        } else if s.failures == 0 {
            1
        } else {
            2
        };
        let tenths_failing = if s.successes + s.failures > 0 {
            s.failures * 10 / (s.successes + s.failures)
        } else {
            0
        };
        (tier, tenths_failing, s.avg_ms)
    });
    ordered
}

/// What the check judges streams by: the device's decoders, the wanted audio languages and the
/// title's runtime.
#[derive(Clone)]
struct Judge {
    decoders: check::Decoders,
    audio: Arc<[String]>,
    runtime_secs: Option<u32>,
}

fn spawn_providers(
    providers: &[Arc<Ext>],
    hosts: Vec<Arc<Ext>>,
    (media_id, media): (&str, String),
    caller: &Arc<dyn Caller>,
    record: &Arc<Record>,
    judge: &Judge,
    report: &Report,
) -> JoinSet<(Arc<Ext>, Result<Batch, ExtError>)> {
    let media = Arc::new(media);
    let hosts = Arc::new(hosts);
    let extracts = Arc::new(Semaphore::new(EXTRACTS_AT_ONCE));
    let checks = Arc::new(Semaphore::new(CHECKS_AT_ONCE));
    let mut tasks = JoinSet::new();
    for provider in providers {
        let key = (
            provider.id.clone(),
            provider.version.clone(),
            media_id.to_string(),
        );
        let checks = checks.clone();
        let judge = judge.clone();
        let report = report.clone();
        let (provider, media, hosts, extracts, caller, record) = (
            provider.clone(),
            media.clone(),
            hosts.clone(),
            extracts.clone(),
            caller.clone(),
            record.clone(),
        );
        tasks.spawn(async move {
            if let Some(cached) = cache_get(&key) {
                if !cached.external.is_empty() {
                    let _ =
                        report.send((provider.clone(), Event::External(cached.external.clone())));
                }
                for found in &cached.streams {
                    let _ = report.send((provider.clone(), Event::Stream(Box::new(found.clone()))));
                }
                return (provider, Ok(cached));
            }
            let chain = Chain {
                caller: caller.as_ref(),
                hosts: &hosts,
                extracts: &extracts,
                checks: &checks,
                decoders: judge.decoders,
                audio: &judge.audio,
                runtime_secs: judge.runtime_secs,
                record: record.as_ref(),
                report: &report,
            };
            let result = match provider.addon.clone() {
                Some(addon) => chain.addon(&provider, &addon, &media).await,
                None => chain
                    .provider(&provider, &media)
                    .await
                    .map(|streams| Batch {
                        streams,
                        external: Vec::new(),
                    }),
            };
            if let Ok(batch) = &result
                && !(batch.streams.is_empty() && batch.external.is_empty())
            {
                cache_put(key, batch);
            }
            (provider, result)
        });
    }
    tasks
}

fn ranked(candidates: &[Candidate]) -> Vec<RankedStream> {
    candidates
        .iter()
        .map(|c| RankedStream {
            id: c.id,
            label: c.stream.label.clone(),
            kind: c.stream.kind,
            height: c.stream.height,
            size_bytes: c.stream.size_bytes,
            audio_langs: c.stream.all_audio_langs(),
            subtitle_langs: c
                .stream
                .subtitles
                .iter()
                .filter_map(|s| s.lang.clone())
                .collect(),
            burned_sub_langs: c.stream.sub_langs.clone(),
            source: c.provider.name.clone(),
            host: (!Arc::ptr_eq(&c.provider, &c.producer)).then(|| c.producer.name.clone()),
            too_heavy: c.too_heavy,
        })
        .collect()
}

fn too_large(size: Option<u64>, max: Option<u64>) -> bool {
    matches!((size, max), (Some(size), Some(max)) if size > max)
}

/// External results best first: the tallest picture up to the cap, then taller ones, then the
/// most seeded.
fn sort_external(external: &mut Vec<ExternalStream>, max_height: u32) {
    external.sort_by_key(|e| {
        let height = e.result.height.unwrap_or(0);
        (
            height > max_height,
            std::cmp::Reverse(if height > max_height {
                u32::MAX - height
            } else {
                height
            }),
            std::cmp::Reverse(e.result.seeders.unwrap_or(0)),
        )
    });
    external.truncate(MAX_EXTERNAL);
}

fn is_kind(error: &ExtError, wanted: ErrorKind) -> bool {
    matches!(error, ExtError::Flow { kind, .. } if *kind == wanted)
}

/// Adds one result to the resolution: a stream ranked, or external results listed, anything over
/// the size limit left out.
fn take_event(
    resolution: &Resolution,
    provider: &Arc<Ext>,
    origin: &Origin,
    event: Event,
    max_size_bytes: Option<u64>,
    prefs: &Prefs,
    next_id: &AtomicU32,
) {
    match event {
        Event::External(external) => {
            let mut listed = lock(&resolution.external);
            listed.extend(
                external
                    .into_iter()
                    .filter(|e| !too_large(e.size_bytes, max_size_bytes))
                    .map(|result| ExternalStream {
                        result,
                        source: provider.name.clone(),
                    }),
            );
            sort_external(&mut listed, prefs.max_height);
        }
        Event::Stream(found) => {
            let FoundStream {
                stream,
                producer,
                fixes,
                bitrate,
            } = *found;
            if too_large(stream.size_bytes, max_size_bytes) {
                return;
            }
            let too_heavy = ranker::too_heavy(bitrate, prefs);
            let score = ranker::score(&stream, origin, prefs)
                + ranker::fixes_penalty(fixes)
                + ranker::heavy_penalty(too_heavy);
            let mut candidates = lock(&resolution.candidates);
            candidates.push(Candidate {
                id: next_id.fetch_add(1, Ordering::Relaxed),
                stream,
                provider: provider.clone(),
                producer,
                fixes,
                score,
                too_heavy,
            });
            candidates.sort_by(|a, b| b.score.total_cmp(&a.score).then(a.id.cmp(&b.id)));
        }
    }
}

/// Logs a source's failure and lists it unless it simply had nothing; true when it was blocked.
fn note_failure(provider: &Ext, error: ExtError, failures: &mut Vec<CallFailure>) -> bool {
    tracing::info!(target: "flow_desktop::media_ext", provider = %provider.id, %error, "a source failed");
    let blocked = is_kind(&error, ErrorKind::Blocked);
    if !is_kind(&error, ErrorKind::NotFound) {
        failures.push(CallFailure {
            source: provider.name.clone(),
            kind: crate::errors::AppError::from(error).kind().to_string(),
        });
    }
    blocked
}

async fn run(
    resolve_id: String,
    mut request: Request,
    resolution: &Resolution,
    caller: Arc<dyn Caller>,
    record: Arc<Record>,
    send: Arc<Sink>,
) {
    let (began, started_at) = begin_report(&mut request);
    let note = |provider: &Ext, outcome: report::Outcome| {
        report::answered(
            &request.media_id,
            started_at,
            &provider.name,
            outcome,
            began.elapsed(),
        );
    };
    let Split {
        providers,
        hosts,
        origins,
    } = split(&request.extensions, request.addons, &request.stats);
    let (report, mut events) = unbounded_channel();
    let mut tasks = spawn_providers(
        &ask_order(&providers, &origins, &request.stats),
        hosts,
        (&request.media_id, request.media),
        &caller,
        &record,
        &Judge {
            decoders: request.decoders,
            audio: request.prefs.audio.clone().into(),
            runtime_secs: request.runtime_secs,
        },
        &report,
    );
    drop(report);
    let next_id = AtomicU32::new(0);
    let mut failures = Vec::new();
    let mut blocked = 0usize;
    let take_all = |events: &mut UnboundedReceiver<(Arc<Ext>, Event)>,
                    first: Option<(Arc<Ext>, Event)>| {
        for (provider, event) in first
            .into_iter()
            .chain(std::iter::from_fn(|| events.try_recv().ok()))
        {
            take_event(
                resolution,
                &provider,
                &origins[&provider.id],
                event,
                request.max_size_bytes,
                &request.prefs,
                &next_id,
            );
        }
    };
    let update =
        |failures: &Vec<CallFailure>, done: bool, error_kind: Option<String>| ResolveUpdate {
            resolve_id: resolve_id.clone(),
            streams: ranked(&lock(&resolution.candidates)),
            done,
            failures: failures.clone(),
            error_kind,
            preferred_audio: request.prefs.audio.first().cloned(),
            preferred_subtitles: request.prefs.subtitles.first().cloned(),
            external: lock(&resolution.external).clone(),
        };
    loop {
        tokio::select! {
            Some(event) = events.recv() => {
                // Everything that arrived meanwhile goes in one update.
                take_all(&mut events, Some(event));
            }
            joined = tasks.join_next() => {
                let Some(joined) = joined else { break };
                let Ok((provider, result)) = joined else {
                    continue;
                };
                take_all(&mut events, None);
                note(&provider, report::outcome_of(result.as_ref().map(|b| (b.streams.len(), b.external.len()))));
                match result {
                    Ok(batch) => {
                        tracing::info!(target: "flow_desktop::media_ext", provider = %provider.id, streams = batch.streams.len(), external = batch.external.len(), "a source answered");
                    }
                    Err(error) => blocked += usize::from(note_failure(&provider, error, &mut failures)),
                }
            }
        }
        send(update(&failures, false, None));
    }
    take_all(&mut events, None);
    report::finished(&request.media_id, started_at, began.elapsed());
    let found = lock(&resolution.candidates).len();
    tracing::info!(target: "flow_desktop::media_ext", title = %request.media_id, sources = providers.len(), streams = found, failed = failures.len(), "finished looking for streams");
    let error_kind = (found == 0 && lock(&resolution.external).is_empty()).then(|| {
        if blocked > 0 && blocked == providers.len() {
            "extensionBlocked".to_string()
        } else {
            "noSourcesFound".to_string()
        }
    });
    send(update(&failures, true, error_kind));
}

#[cfg(test)]
mod tests;
