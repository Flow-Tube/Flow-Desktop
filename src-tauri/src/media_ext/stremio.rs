//! Stremio add-ons as a built-in source (no extension code): the user adds an add-on's manifest
//! link and Flow asks `{base}/stream/{movie|series}/{imdb[:season:episode]}.json` for each title.
//! Direct links become streams like an extension's; torrents and files the player can't open
//! (MKV, AVI) are listed for an external player with their magnet or address.
//!
//! An add-on's link often carries the user's own configuration, debrid keys included, so it is
//! never logged or sent to the frontend; the add-on is known by a hash of it.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::sync::LazyLock;
use std::time::Duration;

use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use url::Url;

use super::playback::{Stream, StreamKind, Subtitle, SubtitleFormat};

const MAX_BODY_BYTES: usize = 4 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
const MANIFEST_TIMEOUT: Duration = Duration::from_secs(15);
/// Torrent add-ons search trackers on request and can take a while.
const STREAMS_TIMEOUT: Duration = Duration::from_secs(25);
const MAX_STREAMS: usize = 300;
const MAX_HEADERS: usize = 20;
const MAX_TRACKERS: usize = 20;
const MAX_TEXT: usize = 300;

/// What went wrong with an add-on, in words for the person who added it.
#[derive(Debug, thiserror::Error)]
pub enum AddonError {
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    Network(String),
}

/// An add-on as the resolver uses it.
#[derive(Debug, Clone)]
pub struct Addon {
    pub id: String,
    pub name: String,
    pub version: String,
    base: Url,
}

/// An add-on's manifest, as the settings page shows it.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AddonInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub logo: Option<String>,
    /// The host the add-on runs on; the rest of its link stays private.
    pub host: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ExternalKind {
    Torrent,
    File,
}

/// A result the built-in player can't open, for an external player.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct External {
    pub kind: ExternalKind,
    /// The release's name.
    pub title: String,
    /// What the add-on calls the result ("Torrentio 4k HDR").
    pub tag: String,
    /// A magnet link, or the file's address.
    pub link: String,
    pub height: Option<u32>,
    pub size_bytes: Option<u64>,
    pub seeders: Option<u32>,
}

/// One add-on's answer for a title.
#[derive(Debug, Default)]
pub struct Found {
    pub streams: Vec<Stream>,
    pub external: Vec<External>,
}

// ---- manifest ----

#[derive(Deserialize)]
#[serde(untagged)]
enum RawResource {
    Name(String),
    Full {
        name: String,
        types: Option<Vec<String>>,
        #[serde(rename = "idPrefixes")]
        id_prefixes: Option<Vec<String>>,
    },
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Hints {
    #[serde(default)]
    configuration_required: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawManifest {
    id: String,
    name: String,
    version: String,
    #[serde(default)]
    description: String,
    logo: Option<String>,
    #[serde(default)]
    types: Vec<String>,
    id_prefixes: Option<Vec<String>>,
    #[serde(default)]
    resources: Vec<RawResource>,
    #[serde(default)]
    behavior_hints: Hints,
}

impl RawManifest {
    /// Whether the add-on answers `stream` requests for movies or series by `IMDb` id.
    fn streams_by_imdb(&self) -> bool {
        self.resources.iter().any(|resource| {
            let (name, types, prefixes) = match resource {
                RawResource::Name(name) => (name.as_str(), None, None),
                RawResource::Full {
                    name,
                    types,
                    id_prefixes,
                } => (name.as_str(), types.as_ref(), id_prefixes.as_ref()),
            };
            let types = types.unwrap_or(&self.types);
            // No prefixes at all means the add-on is asked about every id.
            let prefixes = prefixes.or(self.id_prefixes.as_ref());
            name == "stream"
                && types.iter().any(|t| t == "movie" || t == "series")
                && prefixes.is_none_or(|p| {
                    p.iter()
                        .any(|prefix| prefix.starts_with("tt") || "tt".starts_with(prefix.as_str()))
                })
        })
    }
}

/// The manifest link the user pasted, as an `https`/`http` URL ending in `/manifest.json`.
pub fn manifest_url(input: &str) -> Result<Url, AddonError> {
    let trimmed = input.trim();
    let normalized = trimmed
        .strip_prefix("stremio://")
        .map_or_else(|| trimmed.to_string(), |rest| format!("https://{rest}"));
    let url =
        Url::parse(&normalized).map_err(|_| AddonError::Invalid("That isn't a link".into()))?;
    if !matches!(url.scheme(), "https" | "http") || url.host_str().is_none() {
        return Err(AddonError::Invalid(
            "Add-on links start with https://".into(),
        ));
    }
    if !url.path().ends_with("/manifest.json") {
        return Err(AddonError::Invalid(
            "Paste the add-on's install link; it ends in manifest.json".into(),
        ));
    }
    Ok(url)
}

/// The add-on's id: a hash of its link, which may hold the user's configuration.
pub fn addon_id(manifest: &Url) -> String {
    let digest = Sha256::digest(manifest.as_str().as_bytes());
    format!("stremio:{}", &hex::encode(digest)[..16])
}

fn base_of(manifest: &Url) -> Url {
    let mut base = manifest.clone();
    let path = manifest
        .path()
        .trim_end_matches("/manifest.json")
        .to_string();
    base.set_path(&path);
    base.set_query(None);
    base
}

impl Addon {
    pub fn new(id: String, name: String, version: String, manifest: &Url) -> Self {
        Self {
            id,
            name,
            version,
            base: base_of(manifest),
        }
    }
}

pub(super) async fn fetch(url: &Url, timeout: Duration) -> Result<Vec<u8>, AddonError> {
    let client = super::live::client().map_err(AddonError::Network)?;
    let mut url = url.clone();
    for _ in 0..=MAX_REDIRECTS {
        let mut response = client
            .get(url.clone())
            .timeout(timeout)
            .header(reqwest::header::USER_AGENT, super::live::USER_AGENT)
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|e| {
                AddonError::Network(format!("the add-on didn't answer ({})", e.without_url()))
            })?;
        let status = response.status();
        if status.is_redirection() {
            let next = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .and_then(|location| url.join(location).ok())
                .filter(|next| matches!(next.scheme(), "https" | "http"))
                .ok_or_else(|| AddonError::Network("the add-on sent a broken redirect".into()))?;
            url = next;
            continue;
        }
        if !status.is_success() {
            return Err(AddonError::Network(format!(
                "the add-on answered {}",
                status.as_u16()
            )));
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|e| {
            AddonError::Network(format!(
                "the add-on's answer broke off ({})",
                e.without_url()
            ))
        })? {
            if bytes.len() + chunk.len() > MAX_BODY_BYTES {
                return Err(AddonError::Invalid(
                    "the add-on's answer is too large".into(),
                ));
            }
            bytes.extend_from_slice(&chunk);
        }
        return Ok(bytes);
    }
    Err(AddonError::Network(
        "the add-on redirects too many times".into(),
    ))
}

fn info_from(raw: &RawManifest, manifest: &Url) -> AddonInfo {
    let clip = |text: &str, max: usize| text.chars().take(max).collect::<String>();
    AddonInfo {
        id: addon_id(manifest),
        name: clip(raw.name.trim(), 80),
        version: clip(raw.version.trim(), 40),
        description: clip(raw.description.trim(), 500),
        logo: raw
            .logo
            .as_deref()
            .and_then(|logo| Url::parse(logo).ok())
            .filter(|logo| logo.scheme() == "https")
            .map(String::from),
        host: manifest.host_str().unwrap_or_default().to_string(),
    }
}

/// Reads an add-on's manifest and checks it offers streams Flow can ask for.
pub async fn read_manifest(manifest: &Url) -> Result<AddonInfo, AddonError> {
    let bytes = fetch(manifest, MANIFEST_TIMEOUT).await?;
    parse_manifest(&bytes, manifest)
}

fn parse_manifest(bytes: &[u8], manifest: &Url) -> Result<AddonInfo, AddonError> {
    let raw: RawManifest = serde_json::from_slice(bytes).map_err(|_| {
        AddonError::Invalid("That link doesn't lead to a Stremio add-on manifest".into())
    })?;
    if raw.id.trim().is_empty() || raw.name.trim().is_empty() {
        return Err(AddonError::Invalid(
            "The add-on's manifest has no name".into(),
        ));
    }
    if raw.behavior_hints.configuration_required {
        return Err(AddonError::Invalid(
            "This add-on has to be configured first; open its page, set it up and paste the link it gives you".into(),
        ));
    }
    if !raw.streams_by_imdb() {
        return Err(AddonError::Invalid(
            "This add-on doesn't offer streams for movies or shows".into(),
        ));
    }
    Ok(info_from(&raw, manifest))
}

// ---- streams ----

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct RawProxyHeaders {
    #[serde(default)]
    request: HashMap<String, String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct RawStreamHints {
    filename: Option<String>,
    video_size: Option<u64>,
    proxy_headers: Option<RawProxyHeaders>,
}

#[derive(Deserialize)]
pub(super) struct RawSubtitle {
    pub url: String,
    pub lang: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawStream {
    url: Option<String>,
    info_hash: Option<String>,
    name: Option<String>,
    title: Option<String>,
    description: Option<String>,
    #[serde(default)]
    sources: Vec<String>,
    #[serde(default)]
    subtitles: Vec<RawSubtitle>,
    #[serde(default)]
    behavior_hints: RawStreamHints,
}

#[derive(Deserialize)]
struct RawStreams {
    #[serde(default)]
    streams: Vec<serde_json::Value>,
}

static HEIGHT: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(4320|2160|1440|1080|720|576|480|360|240)p\b|\b(4k|uhd)\b").ok()
});
static SIZE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(?i)(\d+(?:[.,]\d+)?)\s*(TB|GB|GiB|MB|MiB)\b").ok());
static SEEDERS: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"👤\s*(\d+)").ok());

/// The picture height a release names ("1080p", "4K").
pub fn height_in(text: &str) -> Option<u32> {
    let found = HEIGHT.as_ref()?.captures(text)?;
    match found.get(1) {
        Some(height) => height.as_str().parse().ok(),
        None => Some(2160),
    }
}

/// The size a release names ("💾 2.1 GB").
pub fn size_in(text: &str) -> Option<u64> {
    let found = SIZE.as_ref()?.captures(text)?;
    let number: f64 = found.get(1)?.as_str().replace(',', ".").parse().ok()?;
    let unit = match found.get(2)?.as_str().to_ascii_uppercase().as_str() {
        "TB" => 1e12,
        "GB" => 1e9,
        "GIB" => 1_073_741_824.0,
        "MB" => 1e6,
        _ => 1_048_576.0,
    };
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    // Sizes are small and positive.
    Some((number * unit) as u64)
}

fn seeders_in(text: &str) -> Option<u32> {
    SEEDERS
        .as_ref()?
        .captures(text)?
        .get(1)?
        .as_str()
        .parse()
        .ok()
}

fn extension(path: &str) -> Option<String> {
    let name = path.rsplit('/').next()?;
    let (_, ext) = name.rsplit_once('.')?;
    Some(ext.to_ascii_lowercase())
}

/// What the built-in player does with a file of this kind: play it, or hand it on.
fn kind_for(url: &Url, filename: Option<&str>) -> Option<StreamKind> {
    let ext = extension(url.path()).or_else(|| filename.and_then(extension));
    match ext.as_deref() {
        Some("m3u8") => Some(StreamKind::Hls),
        Some("mpd") => Some(StreamKind::Dash),
        // The proxy remuxes MKV for the player when its codecs allow; the check decides.
        Some("mkv") => Some(StreamKind::Matroska),
        Some("avi" | "wmv" | "flv" | "m2ts" | "ts" | "divx" | "xvid") => None,
        // MP4 and unknown endings: the check reads the first bytes before anything is offered.
        _ => Some(StreamKind::Mp4),
    }
}

fn clip(text: &str) -> String {
    text.chars().take(MAX_TEXT).collect()
}

fn magnet(hash: &str, name: &str, sources: &[String]) -> Option<String> {
    let hash = hash.trim().to_ascii_lowercase();
    if !(hash.len() == 40 && hash.bytes().all(|b| b.is_ascii_hexdigit())) {
        return None;
    }
    let encode =
        |text: &str| url::form_urlencoded::byte_serialize(text.as_bytes()).collect::<String>();
    // `xt` stays literal: some torrent clients don't decode it.
    let mut link = format!("magnet:?xt=urn:btih:{hash}");
    if !name.is_empty() {
        let _ = write!(link, "&dn={}", encode(name));
    }
    for tracker in sources
        .iter()
        .filter_map(|s| s.strip_prefix("tracker:"))
        .take(MAX_TRACKERS)
    {
        let _ = write!(link, "&tr={}", encode(tracker));
    }
    Some(link)
}

pub(super) fn subtitle(raw: RawSubtitle) -> Option<Subtitle> {
    let url = Url::parse(&raw.url)
        .ok()
        .filter(|u| u.scheme() == "https" || u.scheme() == "http")?;
    let format = match extension(url.path()).as_deref() {
        Some("vtt") => SubtitleFormat::Vtt,
        Some("ass" | "ssa") => SubtitleFormat::Ass,
        _ => SubtitleFormat::Srt,
    };
    Some(Subtitle {
        url: url.into(),
        format,
        lang: raw
            .lang
            .map(|lang| super::language::primary_language(&lang)),
        label: None,
        default: false,
        forced: false,
    })
}

/// One of the add-on's results, sorted into playable or external; `None` for ones Flow can't use
/// at all (`ytId`, `externalUrl`).
fn sort_one(raw: RawStream) -> Option<Result<Stream, External>> {
    let name = raw.name.as_deref().unwrap_or_default().replace('\n', " ");
    let details = raw
        .description
        .as_deref()
        .or(raw.title.as_deref())
        .unwrap_or_default();
    let release = details
        .lines()
        .next()
        .unwrap_or_default()
        .trim()
        .to_string();
    let filename = raw.behavior_hints.filename.clone();
    let text = format!(
        "{name}\n{details}\n{}",
        filename.as_deref().unwrap_or_default()
    );
    let height = height_in(&text);
    let size_bytes = raw.behavior_hints.video_size.or_else(|| size_in(&text));
    let label = if release.is_empty() {
        name.trim().to_string()
    } else {
        release.clone()
    };
    if let Some(hash) = raw.info_hash.as_deref() {
        return Some(Err(External {
            kind: ExternalKind::Torrent,
            title: clip(&label),
            tag: clip(name.trim()),
            link: magnet(hash, filename.as_deref().unwrap_or(&release), &raw.sources)?,
            height,
            size_bytes,
            seeders: seeders_in(&text),
        }));
    }
    let url = Url::parse(raw.url.as_deref()?)
        .ok()
        .filter(|u| matches!(u.scheme(), "https" | "http"))?;
    let Some(kind) = kind_for(&url, filename.as_deref()) else {
        return Some(Err(External {
            kind: ExternalKind::File,
            title: clip(&label),
            tag: clip(name.trim()),
            link: url.into(),
            height,
            size_bytes,
            seeders: None,
        }));
    };
    Some(Ok(Stream {
        url: url.into(),
        kind,
        label: clip(&label),
        height,
        size_bytes,
        audio_langs: Vec::new(),
        sub_langs: Vec::new(),
        headers: raw
            .behavior_hints
            .proxy_headers
            .map(|h| h.request.into_iter().take(MAX_HEADERS).collect())
            .unwrap_or_default(),
        subtitles: raw.subtitles.into_iter().filter_map(subtitle).collect(),
        audio_tracks: Vec::new(),
        expires_at_ms: None,
        playback: None,
        mkv_choice: None,
    }))
}

fn sort(bytes: &[u8]) -> Result<Found, AddonError> {
    let raw: RawStreams = serde_json::from_slice(bytes).map_err(|_| {
        AddonError::Invalid("the add-on sent something that isn't a stream list".into())
    })?;
    let mut found = Found::default();
    for item in raw.streams.into_iter().take(MAX_STREAMS) {
        // One malformed result shouldn't cost the rest.
        let Ok(stream) = serde_json::from_value::<RawStream>(item) else {
            continue;
        };
        match sort_one(stream) {
            Some(Ok(stream)) => found.streams.push(stream),
            Some(Err(external)) => found.external.push(external),
            None => {}
        }
    }
    Ok(found)
}

/// The Stremio type and id for a title's `Media` JSON: `movie/tt…` or `series/tt…:season:episode`.
pub(super) fn stremio_id(media: &serde_json::Value) -> Option<(&'static str, String)> {
    let imdb = media.get("imdb")?.as_str()?;
    if !imdb.starts_with("tt") || !imdb[2..].bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    match media.get("kind")?.as_str()? {
        "movie" => Some(("movie", imdb.to_string())),
        "episode" => {
            let season = media.get("season")?.as_u64()?;
            let episode = media.get("episode")?.as_u64()?;
            Some(("series", format!("{imdb}:{season}:{episode}")))
        }
        _ => None,
    }
}

/// The add-on's results for a title; nothing when the title has no `IMDb` id.
pub async fn streams(addon: &Addon, media: &str) -> Result<Found, AddonError> {
    let media: serde_json::Value =
        serde_json::from_str(media).map_err(|_| AddonError::Invalid("bad title".into()))?;
    let Some((kind, id)) = stremio_id(&media) else {
        return Ok(Found::default());
    };
    let mut url = addon.base.clone();
    url.path_segments_mut()
        .map_err(|()| AddonError::Invalid("bad add-on link".into()))?
        .pop_if_empty()
        .extend(["stream", kind, &format!("{id}.json")]);
    sort(&fetch(&url, STREAMS_TIMEOUT).await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn links_must_be_manifests() {
        assert_eq!(
            manifest_url("stremio://torrentio.strem.fun/manifest.json")
                .unwrap()
                .as_str(),
            "https://torrentio.strem.fun/manifest.json"
        );
        assert!(manifest_url(" https://a.example/conf%7Bx%7D/manifest.json ").is_ok());
        assert!(manifest_url("https://a.example/configure").is_err());
        assert!(manifest_url("ftp://a.example/manifest.json").is_err());
        assert!(manifest_url("not a link").is_err());
    }

    #[test]
    fn configuration_in_the_path_stays_in_the_base() {
        let manifest = url("https://a.example/providers=x|debrid=KEY/manifest.json");
        let addon = Addon::new("i".into(), "n".into(), "1".into(), &manifest);
        assert_eq!(
            addon.base.as_str(),
            "https://a.example/providers=x|debrid=KEY"
        );
        assert!(addon_id(&manifest).starts_with("stremio:"));
        assert_ne!(
            addon_id(&manifest),
            addon_id(&url("https://a.example/manifest.json"))
        );
    }

    #[test]
    fn manifests_must_offer_imdb_streams() {
        let manifest = url("https://a.example/manifest.json");
        let torrentio = br#"{"id":"t","name":"Torrentio","version":"0.0.15","types":["movie","series"],"resources":[{"name":"stream","types":["movie","series","anime"],"idPrefixes":["tt","kitsu"]}],"logo":"https://a.example/logo.png"}"#;
        let info = parse_manifest(torrentio, &manifest).unwrap();
        assert_eq!(
            (info.name.as_str(), info.host.as_str(), info.logo.as_deref()),
            ("Torrentio", "a.example", Some("https://a.example/logo.png"))
        );
        let short =
            br#"{"id":"s","name":"S","version":"1","types":["movie"],"resources":["stream"]}"#;
        assert!(parse_manifest(short, &manifest).is_ok());
        let catalog_only = br#"{"id":"c","name":"C","version":"1","types":["movie"],"resources":["catalog","meta"]}"#;
        assert!(parse_manifest(catalog_only, &manifest).is_err());
        let kitsu_only = br#"{"id":"k","name":"K","version":"1","types":["anime"],"resources":["stream"],"idPrefixes":["kitsu"]}"#;
        assert!(parse_manifest(kitsu_only, &manifest).is_err());
        let unconfigured = br#"{"id":"u","name":"U","version":"1","types":["movie"],"resources":["stream"],"behaviorHints":{"configurationRequired":true}}"#;
        assert!(parse_manifest(unconfigured, &manifest).is_err());
        assert!(parse_manifest(b"<html>", &manifest).is_err());
    }

    #[test]
    fn release_text_gives_height_and_size() {
        assert_eq!(height_in("Torrentio\n4k DV | HDR"), Some(2160));
        assert_eq!(height_in("Movie.2019.1080p.BluRay"), Some(1080));
        assert_eq!(height_in("Movie 720P WEB"), Some(720));
        assert_eq!(height_in("no quality"), None);
        assert_eq!(
            size_in("👤 365 💾 18.45 GB ⚙️ Rutracker"),
            Some(18_450_000_000)
        );
        assert_eq!(size_in("700 MB"), Some(700_000_000));
        assert_eq!(size_in("1,5 GiB"), Some(1_610_612_736));
        assert_eq!(seeders_in("👤 365 💾 18 GB"), Some(365));
    }

    #[test]
    fn results_are_sorted_into_playable_and_external() {
        let reply = r#"{"streams":[
            {"name":"Torrentio\n4k HDR","title":"The.Matrix.1999.2160p.UHD\n👤 117 💾 35.09 GB","infoHash":"03DD34FEA0FF15A451C1723062A901AA3A0AD458","sources":["tracker:udp://t.example:80","dht:x"],"behaviorHints":{"filename":"The.Matrix.mkv"}},
            {"name":"Debrid 1080p","title":"Matrix.1999.1080p.WEB\n2.1 GB","url":"https://cdn.example/v/matrix.mp4","behaviorHints":{"proxyHeaders":{"request":{"Referer":"https://cdn.example/"}}},"subtitles":[{"url":"https://subs.example/en.srt","lang":"eng"}]},
            {"name":"Debrid","title":"Matrix.1999.2160p.REMUX","url":"https://cdn.example/v/matrix.mkv"},
            {"name":"Debrid","title":"Matrix.1999.1080p.XviD","url":"https://cdn.example/v/matrix.avi"},
            {"name":"HLS","url":"https://cdn.example/v/master.m3u8"},
            {"name":"YouTube trailer","ytId":"abc"},
            {"name":"broken","url":42}
        ]}"#
        .as_bytes();
        let found = sort(reply).unwrap();
        assert_eq!(found.streams.len(), 3);
        let mp4 = &found.streams[0];
        assert_eq!(
            (mp4.kind, mp4.height, mp4.size_bytes, mp4.label.as_str()),
            (
                StreamKind::Mp4,
                Some(1080),
                Some(2_100_000_000),
                "Matrix.1999.1080p.WEB"
            )
        );
        assert_eq!(
            mp4.headers.get("Referer").map(String::as_str),
            Some("https://cdn.example/")
        );
        assert_eq!(mp4.subtitles[0].lang.as_deref(), Some("en"));
        assert_eq!(
            (found.streams[1].kind, found.streams[1].height),
            (StreamKind::Matroska, Some(2160))
        );
        assert_eq!(found.streams[2].kind, StreamKind::Hls);
        assert_eq!(found.external.len(), 2);
        let torrent = &found.external[0];
        assert_eq!(
            (torrent.kind, torrent.height, torrent.seeders),
            (ExternalKind::Torrent, Some(2160), Some(117))
        );
        assert_eq!(
            torrent.link,
            "magnet:?xt=urn:btih:03dd34fea0ff15a451c1723062a901aa3a0ad458&dn=The.Matrix.mkv&tr=udp%3A%2F%2Ft.example%3A80"
        );
        assert_eq!(
            (found.external[1].kind, found.external[1].height),
            (ExternalKind::File, Some(1080))
        );
    }

    #[test]
    fn titles_map_to_stremio_ids() {
        let movie = serde_json::json!({"kind":"movie","imdb":"tt0133093"});
        assert_eq!(stremio_id(&movie), Some(("movie", "tt0133093".to_string())));
        let episode =
            serde_json::json!({"kind":"episode","imdb":"tt0903747","season":1,"episode":2});
        assert_eq!(
            stremio_id(&episode),
            Some(("series", "tt0903747:1:2".to_string()))
        );
        assert_eq!(stremio_id(&serde_json::json!({"kind":"movie"})), None);
        assert_eq!(
            stremio_id(&serde_json::json!({"kind":"movie","imdb":"tt12/../x"})),
            None
        );
    }

    mod hostile {
        use proptest::prelude::*;

        use super::super::*;
        use crate::media_ext::fuzz_support::{finishes, json};

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(256))]

            #[test]
            fn stream_lists_never_panic_or_hang(streams in prop::collection::vec(json(), 0..12), raw in prop::collection::vec(any::<u8>(), 0..256)) {
                let body = serde_json::json!({ "streams": streams }).to_string().into_bytes();
                finishes(move || {
                    let _ = sort(&body);
                    let _ = sort(&raw);
                });
            }

            #[test]
            fn manifests_never_panic(value in json(), text in any::<String>()) {
                let body = value.to_string().into_bytes();
                finishes(move || {
                    let base = Url::parse("https://addon.tld/manifest.json").unwrap();
                    let _ = parse_manifest(&body, &base);
                    let _ = manifest_url(&text);
                    let _ = height_in(&text);
                    let _ = size_in(&text);
                });
            }
        }
    }
}
