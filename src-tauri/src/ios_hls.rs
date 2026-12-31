//! An HLS master playlist over a video's separate H.264 and AAC streams, for iOS videos YouTube
//! answered without a playlist of its own.
//!
//! Why: without HLS an iPhone's player falls back to a video-only file plus a separate `<audio>` kept
//! in step from JavaScript (src/lib/nativeHls.ts says why). `WebKit` reads a fragmented MP4 to its end
//! before it reports anything, so such a video took long to start, and a seek into a part not yet read
//! stalled the picture while the audio stuttered. Served as HLS over the same bytes (one byte-range
//! segment per fragment, from each file's `sidx`, see streaming/hls.rs), both tracks play in sync,
//! start after the first fragment, seek by fetching only the segments needed, and switch quality.
//!
//! That playlist is the default and stays H.264. A quality picked in the player's menu, or a preferred
//! codec other than H.264, gets a playlist of its own over exactly the streams the page names
//! (`native_codec_playlist`): AV1 is served like H.264, VP9 through the remuxer in `ios_vp9.rs`.
//!
//! Compiled for iOS and for tests (see ios-player-hls.py).

use std::fmt::Write;

use futures_util::future::join_all;
use tauri::State;

use crate::models::video::{AudioTrack, StreamInfo, StreamVariant};
use crate::ios_vp9;
use crate::streaming::hls;
use crate::streaming::proxy::StreamingManager;

/// The default ladder is H.264, which every iPhone decodes in hardware and `YouTube` offers up to 1080p.
const MAX_HEIGHT: u64 = 1080;

/// The codecs string of a `mime_type` such as `video/mp4; codecs="avc1.640028"`.
fn codecs(mime_type: &str) -> Option<&str> {
    let start = mime_type.find("codecs=\"")? + "codecs=\"".len();
    let length = mime_type[start..].find('"')?;
    Some(&mime_type[start..start + length])
}

/// The quality tier (short side in pixels) of a video variant: 1080 for both 1920x1080 and 1080x1920.
fn short_side(variant: &StreamVariant) -> Option<u64> {
    match (variant.width, variant.height) {
        (Some(w), Some(h)) if w > 0 && h > 0 => Some(w.min(h)),
        (_, Some(h)) if h > 0 => Some(h),
        (Some(w), _) if w > 0 => Some(w),
        _ => None,
    }
}

fn is_avc_video(variant: &StreamVariant) -> bool {
    let mime = variant.mime_type.as_deref().unwrap_or_default();
    variant.is_playable
        && variant.is_video_only
        && !variant.local_url.is_empty()
        && mime.starts_with("video/mp4")
        && codecs(mime).is_some_and(|codec| codec.starts_with("avc1"))
        && short_side(variant).is_some_and(|side| side <= MAX_HEIGHT)
}

fn is_aac(track: &AudioTrack) -> bool {
    let mime = track.mime_type.as_deref().unwrap_or_default();
    track.available
        && !track.local_url.is_empty()
        && mime.starts_with("audio/mp4")
        && codecs(mime).is_some_and(|codec| codec.starts_with("mp4a"))
}

/// The proxy path of a loopback URL (`http://127.0.0.1:<port>/stream/<token>` → `/stream/<token>`).
fn proxy_path(local_url: &str, port: u16) -> Option<&str> {
    local_url.strip_prefix(&format!("http://127.0.0.1:{port}"))
}

/// Serves `playlist` from the proxy and returns its loopback URL.
fn serve(manager: &StreamingManager, playlist: String) -> String {
    let token = uuid::Uuid::new_v4().to_string();
    manager.register_inline_session(
        token.clone(),
        playlist.into_bytes(),
        "application/vnd.apple.mpegurl".into(),
    );
    format!("http://127.0.0.1:{}/stream/{token}", manager.get_port())
}

/// Whether `variant` is a picture-only stream this proxy can serve as HLS.
fn is_servable(variant: &StreamVariant) -> bool {
    let codec = codecs(variant.mime_type.as_deref().unwrap_or_default()).unwrap_or_default();
    variant.is_playable
        && variant.is_video_only
        && !variant.local_url.is_empty()
        && ["avc1", "av01", "vp09", "vp9"]
            .iter()
            .any(|family| codec.starts_with(family))
}

/// HLS names the dynamic range of a stream that isn't SDR; the codecs string carries it as the
/// transfer characteristics (`vp09.PP.LL.DD.CC.cp.tc...`, `av01.P.LLT.DD.M.CCC.cp.tc...`).
fn video_range(codecs: &str) -> Option<&'static str> {
    let index = if codecs.starts_with("av01") { 7 } else { 6 };
    match codecs.split('.').nth(index)?.parse::<u8>().ok()? {
        16 => Some("PQ"),
        18 => Some("HLG"),
        _ => None,
    }
}

/// The served media playlist of one video stream and its full codecs string.
async fn video_playlist(manager: &StreamingManager, video: &StreamVariant) -> Option<(String, String)> {
    let mime = video.mime_type.as_deref().unwrap_or_default();
    if mime.starts_with("video/webm") {
        // The remuxer reads from this proxy only.
        proxy_path(&video.local_url, manager.get_port())?;
        return match ios_vp9::prepare(&video.local_url, mime, video.fps.unwrap_or(30)).await {
            Ok(prepared) => Some((
                format!("http://127.0.0.1:{}{}", manager.get_port(), prepared.playlist),
                prepared.codecs,
            )),
            Err(why) => {
                tracing::warn!(%why, height = video.height, "[ios-hls] a VP9 stream can't be remuxed");
                None
            }
        };
    }
    let url = media_playlist(manager, &video.local_url, video.index_range_end).await?;
    Some((url, codecs(mime).unwrap_or_default().to_string()))
}

/// The media playlist for the stream at `local_url`, served, or none when its file has no index.
async fn media_playlist(
    manager: &StreamingManager,
    local_url: &str,
    index_range_end: Option<u64>,
) -> Option<String> {
    let port = manager.get_port();
    let playlist =
        hls::aac_playlist_for_range(port, proxy_path(local_url, port)?, index_range_end).await?;
    Some(serve(manager, playlist))
}

/// Escapes quotes and newlines so an HLS quoted-string attribute stays valid.
fn hls_attr(value: &str) -> String {
    value
        .replace(['\r', '\n'], " ")
        .replace('"', "'")
        .trim()
        .to_string()
}

/// Picks the highest-bitrate AAC track for each distinct audio track (keyed by language code and
/// label so dubbed/descriptive tracks are preserved alongside the original), default first.
fn distinct_aac_tracks(tracks: &[AudioTrack]) -> Vec<&AudioTrack> {
    let mut candidates: Vec<&AudioTrack> = tracks.iter().filter(|track| is_aac(track)).collect();
    // Prefer default first, then highest bitrate so deduping keeps the best stream per track.
    candidates.sort_by(|a, b| {
        let key_a = (
            a.language_code.as_deref().unwrap_or("").to_lowercase(),
            a.label.trim().to_lowercase(),
        );
        let key_b = (
            b.language_code.as_deref().unwrap_or("").to_lowercase(),
            b.label.trim().to_lowercase(),
        );
        key_a
            .cmp(&key_b)
            .then_with(|| b.is_default.cmp(&a.is_default))
            .then_with(|| b.bitrate.unwrap_or(0).cmp(&a.bitrate.unwrap_or(0)))
    });
    candidates.dedup_by(|a, b| {
        a.language_code.as_deref().unwrap_or("").eq_ignore_ascii_case(b.language_code.as_deref().unwrap_or(""))
            && a.label.trim().eq_ignore_ascii_case(b.label.trim())
    });
    // Put the default track first so `DEFAULT=YES` always appears cleanly at the top.
    candidates.sort_by(|a, b| {
        b.is_default
            .cmp(&a.is_default)
            .then_with(|| b.bitrate.unwrap_or(0).cmp(&a.bitrate.unwrap_or(0)))
    });
    candidates
}

/// Points `info.hls_manifest_url` at a master playlist over its H.264 qualities and all available
/// AAC audio tracks. YouTube's own playlist wins when there is one (it carries every audio
/// language), and a video without both kinds of stream stays as it is.
pub async fn attach_master(info: &mut StreamInfo, manager: &StreamingManager) {
    if info.is_live || info.hls_manifest_url.is_some() {
        return;
    }
    let mut videos: Vec<&StreamVariant> = info.variants.iter().filter(|v| is_avc_video(v)).collect();
    // One per quality tier (short side), the highest bitrate (60 fps over 30 at the same tier).
    videos.sort_by_key(|v| (short_side(v), std::cmp::Reverse(v.bitrate)));
    videos.dedup_by_key(|v| short_side(v));
    if let Some(url) = serve_master(manager, &videos, &info.audio_tracks).await {
        info.hls_manifest_url = Some(url);
    }
}

/// A master playlist over exactly these streams of a video, for a quality picked in the menu (one
/// stream) or a preferred codec (its whole ladder). None when they can't be served as HLS, so the page
/// stays with the default playlist.
#[tauri::command]
pub async fn native_codec_playlist(
    variants: Vec<StreamVariant>,
    audio_tracks: Vec<AudioTrack>,
    manager: State<'_, StreamingManager>,
) -> Result<Option<String>, String> {
    let videos: Vec<&StreamVariant> = variants.iter().filter(|v| is_servable(v)).collect();
    Ok(serve_master(&manager, &videos, &audio_tracks).await)
}

/// Builds the master playlist text from already-served audio and video media playlists.
/// Returns `(playlist, video_levels, audio_entries)` or `None` when either side has no entries.
fn build_master_playlist(
    audios: &[&AudioTrack],
    audio_urls: Vec<Option<String>>,
    videos: &[&StreamVariant],
    video_urls: Vec<Option<(String, String)>>,
) -> Option<(String, usize, usize)> {
    let served_audios: Vec<(&AudioTrack, String)> = audios
        .iter()
        .copied()
        .zip(audio_urls)
        .filter_map(|(track, url)| url.map(|u| (track, u)))
        .collect();
    let (primary_audio, _) = served_audios.first()?;
    let audio_codecs =
        codecs(primary_audio.mime_type.as_deref().unwrap_or_default()).unwrap_or("mp4a.40.2");
    let audio_bitrate = primary_audio.bitrate.unwrap_or(128_000);

    let mut master = String::from("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n");
    let mut used_names: Vec<String> = Vec::new();
    for (index, (track, url)) in served_audios.iter().enumerate() {
        let is_default = index == 0;
        let base_name = if track.label.trim().is_empty() {
            track
                .language_code
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .map(hls_attr)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Audio".to_string())
        } else {
            hls_attr(&track.label)
        };
        // HLS requires unique NAME values within the same GROUP-ID.
        let name = if used_names.iter().any(|n| n.eq_ignore_ascii_case(&base_name)) {
            format!("{base_name} ({})", index + 1)
        } else {
            base_name
        };
        used_names.push(name.clone());
        let default_str = if is_default { "YES" } else { "NO" };
        let _ = write!(
            master,
            "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"audio\",NAME=\"{name}\""
        );
        if let Some(lang) = track.language_code.as_deref().filter(|s| !s.trim().is_empty()) {
            let lang_escaped = hls_attr(lang);
            let _ = write!(master, ",LANGUAGE=\"{lang_escaped}\"");
        }
        let _ = writeln!(
            master,
            ",DEFAULT={default_str},AUTOSELECT={default_str},URI=\"{url}\""
        );
    }

    let mut levels = 0;
    for (video, served) in videos.iter().zip(video_urls) {
        let Some((url, video_codecs)) = served else { continue };
        let bandwidth = video.bitrate.unwrap_or(1_000_000) + audio_bitrate;
        let _ = write!(
            master,
            "#EXT-X-STREAM-INF:BANDWIDTH={bandwidth},CODECS=\"{video_codecs},{audio_codecs}\",AUDIO=\"audio\""
        );
        if let (Some(width), Some(height)) = (video.width, video.height) {
            let _ = write!(master, ",RESOLUTION={width}x{height}");
        }
        if let Some(fps) = video.fps {
            let _ = write!(master, ",FRAME-RATE={fps}");
        }
        if let Some(range) = video_range(&video_codecs) {
            let _ = write!(master, ",VIDEO-RANGE={range}");
        }
        let _ = write!(master, "\n{url}\n");
        levels += 1;
    }
    if levels == 0 {
        return None;
    }
    Some((master, levels, served_audios.len()))
}

/// Serves a master playlist over `videos` and the AAC tracks among `tracks`.
async fn serve_master(
    manager: &StreamingManager,
    videos: &[&StreamVariant],
    tracks: &[AudioTrack],
) -> Option<String> {
    let audios = distinct_aac_tracks(tracks);
    if audios.is_empty() || videos.is_empty() {
        return None;
    }
    let (audio_urls, video_urls) = futures_util::join!(
        join_all(
            audios
                .iter()
                .map(|a| media_playlist(manager, &a.local_url, a.index_range_end))
        ),
        join_all(videos.iter().map(|v| video_playlist(manager, v)))
    );
    let Some((master, levels, audio_entries)) =
        build_master_playlist(&audios, audio_urls, videos, video_urls)
    else {
        tracing::warn!("[ios-hls] missing audio or video fragment index; playing the files directly");
        return None;
    };
    tracing::info!(levels, audio_entries, "[ios-hls] serving the video as HLS");
    Some(serve(manager, master))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_codecs_of_a_mime_type() {
        assert_eq!(codecs(r#"video/mp4; codecs="avc1.640028""#), Some("avc1.640028"));
        assert_eq!(codecs(r#"audio/mp4; codecs="mp4a.40.2""#), Some("mp4a.40.2"));
        assert_eq!(codecs("video/mp4"), None);
    }

    #[test]
    fn names_the_dynamic_range_of_hdr_streams_only() {
        assert_eq!(video_range("vp09.02.51.10.01.09.16.09.00"), Some("PQ"));
        assert_eq!(video_range("vp09.02.51.10.01.09.18.09.00"), Some("HLG"));
        assert_eq!(video_range("vp09.00.41.08.01.01.01.01.00"), None);
        assert_eq!(video_range("av01.0.13M.10.0.110.09.16.09.0"), Some("PQ"));
        assert_eq!(video_range("av01.0.09M.08"), None);
        assert_eq!(video_range("avc1.640028"), None);
    }

    fn variant(mime_type: &str, video_only: bool) -> StreamVariant {
        serde_json::from_value(serde_json::json!({
            "id": "1", "localUrl": "http://127.0.0.1:4000/stream/abc", "qualityLabel": "1080p",
            "mimeType": mime_type, "width": 1920, "height": 1080, "fps": 30, "bitrate": 1,
            "contentLength": 1, "isDefault": false, "isPlayable": true, "hasAudio": !video_only,
            "isVideoOnly": video_only, "deliveryMethod": "adaptive", "initRangeStart": null,
            "initRangeEnd": null, "indexRangeStart": null, "indexRangeEnd": null, "approxDurationMs": null
        }))
        .unwrap()
    }

    #[test]
    fn serves_every_codec_on_request_but_only_h264_by_default() {
        let av1 = variant(r#"video/mp4; codecs="av01.0.08M.08""#, true);
        let vp9 = variant(r#"video/webm; codecs="vp9""#, true);
        let avc = variant(r#"video/mp4; codecs="avc1.640028""#, true);
        for video in [&av1, &vp9, &avc] {
            assert!(is_servable(video));
        }
        assert!(is_avc_video(&avc));
        assert!(!is_avc_video(&av1));
        assert!(!is_avc_video(&vp9));
        assert!(!is_servable(&variant(r#"video/mp4; codecs="avc1.42001E, mp4a.40.2""#, false)));
        assert!(!is_servable(&variant(r#"video/webm; codecs="vp8""#, true)));
    }

    #[test]
    fn portrait_shorts_use_short_side_for_default_h264_ladder() {
        let mut short_1080 = variant(r#"video/mp4; codecs="avc1.640028""#, true);
        short_1080.width = Some(1080);
        short_1080.height = Some(1920);
        let mut short_720 = variant(r#"video/mp4; codecs="avc1.640020""#, true);
        short_720.width = Some(720);
        short_720.height = Some(1280);
        let mut short_1440 = variant(r#"video/mp4; codecs="avc1.640032""#, true);
        short_1440.width = Some(1440);
        short_1440.height = Some(2560);
        assert!(is_avc_video(&short_1080));
        assert!(is_avc_video(&short_720));
        assert!(!is_avc_video(&short_1440));
    }

    #[test]
    fn takes_the_path_of_a_loopback_url() {
        assert_eq!(proxy_path("http://127.0.0.1:4000/stream/abc", 4000), Some("/stream/abc"));
        assert_eq!(proxy_path("http://127.0.0.1:4001/stream/abc", 4000), None);
    }

    fn audio(label: &str, lang: Option<&str>, is_default: bool, mime: &str, bitrate: u64) -> AudioTrack {
        serde_json::from_value(serde_json::json!({
            "id": format!("a-{label}"),
            "label": label,
            "languageCode": lang,
            "isDefault": is_default,
            "isAutoDubbed": false,
            "available": true,
            "localUrl": "http://127.0.0.1:4000/stream/a",
            "mimeType": mime,
            "bitrate": bitrate,
            "contentLength": null,
            "initRangeStart": null,
            "initRangeEnd": null,
            "indexRangeStart": null,
            "indexRangeEnd": null
        }))
        .unwrap()
    }

    #[test]
    fn marks_first_served_audio_as_default_and_escapes_fallback_language_name() {
        let primary = audio("English", Some("en"), true, r#"audio/mp4; codecs="mp4a.40.5""#, 64_000);
        let fallback = audio("", Some("de\"\n"), false, r#"audio/mp4; codecs="mp4a.40.2""#, 128_000);
        let video = variant(r#"video/mp4; codecs="avc1.640028""#, true);
        let (playlist, levels, audio_entries) = build_master_playlist(
            &[&primary, &fallback],
            vec![None, Some("http://127.0.0.1:4000/stream/de".into())],
            &[&video],
            vec![Some(("http://127.0.0.1:4000/stream/v".into(), "avc1.640028".into()))],
        )
        .expect("should still build master playlist from second audio track");
        assert_eq!(levels, 1);
        assert_eq!(audio_entries, 1);
        assert!(playlist.contains("NAME=\"de'\",LANGUAGE=\"de'\",DEFAULT=YES,AUTOSELECT=YES"));
        assert!(playlist.contains("BANDWIDTH=128001,CODECS=\"avc1.640028,mp4a.40.2\""));
    }
}
