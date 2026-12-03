//! Subtitles from `OpenSubtitles` through its public Stremio add-on (no key, no account). Listing
//! gives choices only; a file is fetched, converted to `WebVTT` and served from memory when the
//! viewer picks it. Only files a listing offered can be opened, so this is never an open fetcher.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use reqwest::Url;
use serde::{Deserialize, Serialize};

use super::playback::{OpenedSubtitle, SubtitleFormat, register_inline, subtitles::to_vtt};
use super::stremio::{self, RawSubtitle};

const ADDON: &str = "https://opensubtitles-v3.strem.io";
const LIST_TIMEOUT: Duration = Duration::from_secs(8);
const FILE_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_CHOICES: usize = 80;
/// Offered files kept for opening; older listings are forgotten past this.
const MAX_OFFERED: usize = 2_000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleChoice {
    /// Opens the file with `open`.
    pub id: String,
    /// A primary language subtag (`en`, `pt`), or empty when unknown.
    pub lang: String,
}

#[derive(Deserialize)]
struct Listing {
    #[serde(default)]
    subtitles: Vec<RawSubtitle>,
}

static OFFERED: LazyLock<Mutex<HashMap<String, (String, SubtitleFormat)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn remember(url: String, format: SubtitleFormat) -> String {
    let id = uuid::Uuid::new_v4().simple().to_string();
    let mut offered = OFFERED
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if offered.len() >= MAX_OFFERED {
        offered.clear();
    }
    offered.insert(id.clone(), (url, format));
    id
}

/// `OpenSubtitles`' own language codes, as standard ones.
fn own_code(lang: &str) -> String {
    match lang {
        "pob" | "pb" => "pt-BR".into(),
        "zht" | "zhs" | "zhe" | "ze" => "zh".into(),
        "mne" => "sr".into(),
        other => other.to_string(),
    }
}

fn choices(bytes: &[u8]) -> Vec<(String, SubtitleFormat, String)> {
    let Ok(listing) = serde_json::from_slice::<Listing>(bytes) else {
        return Vec::new();
    };
    listing
        .subtitles
        .into_iter()
        .map(|mut raw| {
            raw.lang = raw.lang.map(|lang| own_code(&lang));
            raw
        })
        .filter_map(stremio::subtitle)
        .take(MAX_CHOICES)
        .map(|s| (s.url, s.format, s.lang.unwrap_or_default()))
        .collect()
}

/// The files `OpenSubtitles` has for a title's `Media` JSON; nothing without an `IMDb` id.
pub async fn list(media: &str) -> Vec<SubtitleChoice> {
    let Ok(media) = serde_json::from_str::<serde_json::Value>(media) else {
        return Vec::new();
    };
    let Some((kind, id)) = stremio::stremio_id(&media) else {
        return Vec::new();
    };
    let Ok(url) = Url::parse(&format!("{ADDON}/subtitles/{kind}/{id}.json")) else {
        return Vec::new();
    };
    match stremio::fetch(&url, LIST_TIMEOUT).await {
        Ok(bytes) => choices(&bytes)
            .into_iter()
            .map(|(url, format, lang)| SubtitleChoice {
                id: remember(url, format),
                lang,
            })
            .collect(),
        Err(error) => {
            tracing::info!(target: "flow_desktop::media_ext", %error, "OpenSubtitles didn't list subtitles");
            Vec::new()
        }
    }
}

/// An offered file as `WebVTT` text.
pub async fn fetch_vtt(id: &str) -> Option<String> {
    let (url, format) = OFFERED
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get(id)
        .cloned()?;
    let bytes = stremio::fetch(&Url::parse(&url).ok()?, FILE_TIMEOUT)
        .await
        .ok()?;
    to_vtt(&bytes, format)
}

/// Serves `WebVTT` text to the player.
fn serve(vtt: String, label: Option<String>, proxy_port: u16) -> OpenedSubtitle {
    let token = register_inline(vtt.into_bytes(), "text/vtt; charset=utf-8");
    OpenedSubtitle {
        url: format!("http://127.0.0.1:{proxy_port}/mext/{token}"),
        lang: None,
        label,
        default: false,
        forced: false,
    }
}

/// Fetches an offered file and serves it to the player as `WebVTT`.
pub async fn open(id: &str, proxy_port: u16) -> Option<OpenedSubtitle> {
    Some(serve(fetch_vtt(id).await?, None, proxy_port))
}

/// A subtitle file the viewer added, already read and decoded, served as `WebVTT` under its name;
/// none when it holds no cues.
pub fn open_local(
    text: &str,
    format: SubtitleFormat,
    name: &str,
    proxy_port: u16,
) -> Option<OpenedSubtitle> {
    let vtt = to_vtt(text.as_bytes(), format)?;
    Some(serve(vtt, Some(name.to_string()), proxy_port))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_local_file_becomes_a_named_webvtt_track() {
        let opened = open_local(
            "1\r\n00:00:01,000 --> 00:00:02,500\r\nHello\r\n",
            SubtitleFormat::Srt,
            "Movie.en.srt",
            4242,
        )
        .unwrap();
        assert!(opened.url.starts_with("http://127.0.0.1:4242/mext/"));
        assert_eq!(opened.label.as_deref(), Some("Movie.en.srt"));
        assert!(open_local("no cues here", SubtitleFormat::Srt, "empty.srt", 4242).is_none());
    }

    #[test]
    fn listings_keep_web_files_with_their_language() {
        let found = choices(
            br#"{"subtitles":[
                {"id":"1","url":"https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file/1","lang":"eng"},
                {"id":"2","url":"ftp://bad","lang":"fre"},
                {"id":"3","url":"https://subs5.strem.io/x.vtt","lang":"por"},
                {"id":"4","url":"https://subs5.strem.io/y","lang":"pob"}
            ]}"#,
        );
        assert_eq!(
            found
                .iter()
                .map(|(_, f, l)| (*f, l.as_str()))
                .collect::<Vec<_>>(),
            [
                (SubtitleFormat::Srt, "en"),
                (SubtitleFormat::Vtt, "pt"),
                (SubtitleFormat::Srt, "pt")
            ]
        );
        assert!(choices(b"not json").is_empty());
    }

    #[test]
    fn only_offered_files_open() {
        let id = remember("https://subs5.strem.io/x.srt".into(), SubtitleFormat::Srt);
        assert!(OFFERED.lock().unwrap().contains_key(&id));
        let runtime = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        assert!(runtime.block_on(open("not-offered", 1)).is_none());
    }
}
