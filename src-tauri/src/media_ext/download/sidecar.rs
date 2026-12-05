//! An extension's extra audio track (G29) saved beside the video as `<name>.<lang>.mp3`, the way
//! media servers name external audio. It is fetched whole, before the video, through a session
//! made from the stream's own headers. Flow can't put MP3 inside its MP4 files: `WebKit` won't play
//! MP3 in MP4, and there is no encoder to turn it into AAC.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use super::job::{self, Checkpoints, Control, Failure, Meter, Saved};
use super::paths;
use super::request::DownloadRequest;
use crate::media_ext::language::primary_language;
use crate::media_ext::playback::{AudioTrack, Stream};
use crate::media_ext::resolve::Candidate;

/// Audio file types a sidecar may have; anything else is saved as `.mp3`.
const AUDIO_EXTENSIONS: [&str; 5] = ["mp3", "m4a", "aac", "ogg", "opus"];

/// A saved extra track.
pub struct Extra {
    pub lang: Option<String>,
    pub path: PathBuf,
    pub size: u64,
}

/// The extra track to save: the chosen language, when the video's own audio (`own`: the stream's
/// languages, or the HLS rendition picked) isn't in it.
pub fn extra_track<'a>(
    stream: &'a Stream,
    request: &DownloadRequest,
    own: &[String],
) -> Option<&'a AudioTrack> {
    let wanted = primary_language(request.audio_langs.as_deref()?.first()?);
    if own.iter().any(|l| primary_language(l) == wanted) {
        return None;
    }
    stream
        .audio_tracks
        .iter()
        .find(|t| t.lang.as_deref().map(primary_language).as_deref() == Some(wanted.as_str()))
}

fn extension(url: &str) -> &'static str {
    let path = url.split(['?', '#']).next().unwrap_or_default();
    let ext = path.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
    AUDIO_EXTENSIONS
        .into_iter()
        .find(|known| ext.as_deref() == Some(*known))
        .unwrap_or("mp3")
}

/// Where a track is saved: `<stem>.<lang>.<ext>`.
pub fn path_for(stem: &Path, track: &AudioTrack) -> PathBuf {
    let lang = track
        .lang
        .as_deref()
        .map(primary_language)
        .filter(|l| is_lang_part(l))
        .unwrap_or_else(|| "audio".into());
    paths::with_extension(stem, &format!("{lang}.{}", extension(&track.url)))
}

/// The middle of `<name>.<lang>.<ext>`: a language code, or `audio` when it had none.
fn is_lang_part(part: &str) -> bool {
    part == "audio"
        || ((2..=3).contains(&part.len()) && part.bytes().all(|b| b.is_ascii_lowercase()))
}

/// Audio files named after `stem` (a path without its extension): `(lang, path, finished)`,
/// where unfinished ones end in the part suffix.
fn named_after(stem: &Path) -> Vec<(String, PathBuf, bool)> {
    let (Some(dir), Some(stem)) = (stem.parent(), stem.file_name().and_then(|s| s.to_str())) else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found: Vec<(String, PathBuf, bool)> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let rest = name.strip_prefix(stem)?.strip_prefix('.')?;
            let (rest, finished) = match rest.strip_suffix(paths::PART_SUFFIX) {
                Some(part) => (part.strip_suffix('.')?, false),
                None => (rest, true),
            };
            let (lang, ext) = rest.split_once('.')?;
            let audio = AUDIO_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str());
            (audio && is_lang_part(lang)).then(|| (lang.to_string(), entry.path(), finished))
        })
        .collect();
    found.sort();
    found
}

/// The audio files saved beside `file`, with their languages.
pub fn beside(file: &Path) -> Vec<(String, PathBuf)> {
    named_after(&file.with_extension(""))
        .into_iter()
        .filter(|(_, _, finished)| *finished)
        .map(|(lang, path, _)| (lang, path))
        .collect()
}

/// Removes what a stopped download saved beside `stem`: half-saved audio always, finished audio
/// unless it is in `keep`, the language a saved copy under the same name plays with it.
pub async fn remove_after_cancel(stem: &Path, keep: Option<&str>) {
    for (lang, path, finished) in named_after(stem) {
        if !finished || keep != Some(lang.as_str()) {
            let _ = tokio::fs::remove_file(path).await;
        }
    }
}

/// A sidecar keeps no resume state of its own: its part file is the state.
struct NoCheckpoints;

impl Checkpoints for NoCheckpoints {
    fn save(&self, _saved: &Saved) -> futures_util::future::BoxFuture<'_, ()> {
        Box::pin(async {})
    }

    fn settled_on(&self, _request: &DownloadRequest) -> futures_util::future::BoxFuture<'_, ()> {
        Box::pin(async {})
    }
}

/// Saves the extra track the request asks for, if any, unless an earlier attempt finished it; a
/// half-saved one carries on from where it stopped. The job's meter shows it, then starts over
/// for the video.
pub async fn save_wanted(
    candidate: &Candidate,
    request: &DownloadRequest,
    own: &[String],
    stem: &Path,
    control: &Control,
    meter: &Meter,
) -> Result<Option<Extra>, Failure> {
    let Some(track) = extra_track(&candidate.stream, request, own) else {
        return Ok(None);
    };
    let lang = track.lang.as_deref().map(primary_language);
    let path = path_for(stem, track);
    if let Ok(meta) = tokio::fs::metadata(&path).await {
        return Ok(Some(Extra {
            lang,
            path,
            size: meta.len(),
        }));
    }
    let mut stream = candidate.stream.clone();
    stream.url.clone_from(&track.url);
    // The hook rewrites playlists; a plain audio file has none.
    if let Some(playback) = stream.playback.as_mut() {
        playback.hook = None;
    }
    let session = crate::media_ext::playback::fetch::session(
        &stream,
        candidate.producer.allow.clone(),
        None,
        crate::media_ext::playback::Fixes::default(),
    )
    .map_err(|e| Failure::Unsupported(e.to_string()))?;
    let part = paths::with_extension(&path, paths::PART_SUFFIX);
    let size = job::save_file(&session, &part, None, control, meter, &NoCheckpoints).await?;
    meter.bytes.store(0, Ordering::Relaxed);
    meter.total.store(0, Ordering::Relaxed);
    tokio::fs::rename(&part, &path)
        .await
        .map_err(|e| Failure::Disk(e.to_string()))?;
    Ok(Some(Extra { lang, path, size }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stream(own: &[&str], tracks: &[(&str, &str)]) -> Stream {
        serde_json::from_value(serde_json::json!({
            "url": "https://cdn.example/v.m3u8", "kind": "hls", "label": "x", "audioLangs": own,
            "audioTracks": tracks.iter().map(|(url, lang)| serde_json::json!({"url": url, "lang": lang})).collect::<Vec<_>>(),
        }))
        .unwrap()
    }

    fn request(audio: &[&str]) -> DownloadRequest {
        serde_json::from_value(serde_json::json!({
            "mediaId": "title:m603", "info": {"title": "The Matrix"},
            "search": {"maxHeight": 1080, "audio": "original", "hevc": false, "av1": false},
            "maxHeight": 1080, "audioLangs": audio,
        }))
        .unwrap()
    }

    #[test]
    fn a_language_only_an_extra_track_has_is_saved_beside_the_video() {
        let gupload = stream(&["de"], &[("https://a.example/en.mp3?t=1", "en")]);
        let own = gupload.audio_langs.clone();
        let track = extra_track(&gupload, &request(&["en"]), &own).unwrap();
        assert_eq!(
            path_for(Path::new("/m/The Matrix (1999)"), track),
            Path::new("/m/The Matrix (1999).en.mp3")
        );
        // The stream's own language, or one nobody has: the video's own audio.
        assert!(extra_track(&gupload, &request(&["de"]), &own).is_none());
        assert!(extra_track(&gupload, &request(&["fr"]), &own).is_none());
        assert!(extra_track(&gupload, &request(&[]), &own).is_none());
        // An HLS rendition in English was picked: the video has it.
        assert!(extra_track(&gupload, &request(&["en"]), &["en-US".into()]).is_none());
    }

    #[test]
    fn odd_track_names_and_types_stay_safe() {
        let odd = AudioTrack {
            url: "https://a.example/track.M4A".into(),
            lang: Some("../x".into()),
        };
        assert_eq!(
            path_for(Path::new("/m/T"), &odd),
            Path::new("/m/T.audio.m4a")
        );
        assert_eq!(extension("https://a.example/play?id=1"), "mp3");
    }

    #[test]
    fn finds_the_audio_saved_beside_a_file() {
        let dir = std::env::temp_dir().join(format!("flow-sidecar-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for name in [
            "T (1999).mp4",
            "T (1999).en.mp3",
            "T (1999).en.srt",
            "T (1999).it.m4a",
            "T (1999).Part2.mp3",
            "T (1999).fr.mp3.flowtitlepart",
            "Other.en.mp3",
        ] {
            std::fs::write(dir.join(name), b"x").unwrap();
        }
        let found: Vec<String> = beside(&dir.join("T (1999).mp4"))
            .into_iter()
            .map(|(l, _)| l)
            .collect();
        assert_eq!(found, ["en", "it"]);
        let all: Vec<(String, bool)> = named_after(&dir.join("T (1999)"))
            .into_iter()
            .map(|(l, _, done)| (l, done))
            .collect();
        assert_eq!(
            all,
            [
                ("en".into(), true),
                ("fr".into(), false),
                ("it".into(), true)
            ]
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
