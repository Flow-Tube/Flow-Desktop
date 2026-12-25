//! Live streams in the music player and where only their sound is played, such as 24/7 radios.
//!
//! `YouTube` lists audio formats for a live stream too, but each of their links holds only a few seconds.
//! What plays is the live playlist, and in it the rendition that is sound alone.

use serde_json::Value;

use crate::api::http::shared_client;
use crate::models::music_stream::MusicStreamInfo;
use crate::streaming::proxy::StreamingManager;

pub const PLAYLIST_TYPE: &str = "application/vnd.apple.mpegurl";

/// Whether `url` points at an HLS playlist rather than a media segment.
pub fn is_playlist_url(url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return url.contains(".m3u8");
    };
    let path = parsed.path();
    parsed.host_str() == Some("manifest.googlevideo.com")
        || path.ends_with(".m3u8")
        || path.contains("/hls_playlist/")
        || path.contains("/hls_variant/")
}

fn proxy_url(proxy_base: &str, base: Option<&reqwest::Url>, raw: &str) -> Option<String> {
    let resolved = match base {
        Some(base) => base.join(raw).ok()?,
        None => reqwest::Url::parse(raw).ok()?,
    };
    if !matches!(resolved.scheme(), "http" | "https") {
        return None;
    }
    let mut local = reqwest::Url::parse(proxy_base).ok()?;
    local.query_pairs_mut().append_pair("url", resolved.as_str());
    Some(local.to_string())
}

fn rewrite_tag_uris(line: &str, base: Option<&reqwest::Url>, proxy_base: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(pos) = rest.find("URI=\"") {
        let value_start = pos + 5;
        let after = &rest[value_start..];
        let Some(end_rel) = after.find('"') else {
            break;
        };
        let raw_uri = &after[..end_rel];
        out.push_str(&rest[..value_start]);
        match proxy_url(proxy_base, base, raw_uri) {
            Some(rewritten) => out.push_str(&rewritten),
            None => out.push_str(raw_uri),
        }
        out.push('"');
        rest = &after[end_rel + 1..];
    }
    out.push_str(rest);
    out
}

/// Rewrites every segment and sub-playlist URI in an HLS manifest to go through the local proxy so
/// WKWebView's `media-src` CSP and WebAudio CORS both allow playback.
pub fn rewrite_playlist(playlist: &str, base_url: &str, proxy_base: &str) -> String {
    let base = reqwest::Url::parse(base_url).ok();
    let mut out = String::with_capacity(playlist.len() + 256);
    for line in playlist.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            out.push('\n');
        } else if trimmed.starts_with('#') {
            if trimmed.contains("URI=\"") {
                out.push_str(&rewrite_tag_uris(trimmed, base.as_ref(), proxy_base));
            } else {
                out.push_str(trimmed);
            }
            out.push('\n');
        } else if let Some(rewritten) = proxy_url(proxy_base, base.as_ref(), trimmed) {
            out.push_str(&rewritten);
            out.push('\n');
        } else {
            out.push_str(trimmed);
            out.push('\n');
        }
    }
    out
}

/// Fetches an upstream HLS playlist (decompressed) and rewrites its segment/rendition URIs to `proxy_base`.
pub async fn fetch_rewritten_playlist(
    url: &str,
    user_agent: &str,
    proxy_base: &str,
) -> Result<Vec<u8>, u16> {
    let mut req = shared_client().get(url);
    if !user_agent.is_empty() {
        req = req.header("User-Agent", user_agent);
    }
    let response = req.send().await.map_err(|error| {
        tracing::warn!(error = %error.without_url(), "failed to fetch live HLS playlist");
        502u16
    })?;
    let status = response.status();
    if !status.is_success() {
        tracing::warn!(status = status.as_u16(), "upstream rejected live HLS playlist");
        return Err(status.as_u16());
    }
    let text = response.text().await.map_err(|error| {
        tracing::warn!(error = %error.without_url(), "failed to read live HLS playlist");
        502u16
    })?;
    Ok(rewrite_playlist(&text, url, proxy_base).into_bytes())
}

/// The live playlist of a player answer, or `None` for anything that is not on air.
pub fn live_manifest(answer: &Value) -> Option<&str> {
    if answer["videoDetails"]["isLive"].as_bool() != Some(true) {
        return None;
    }
    answer["streamingData"]["hlsManifestUrl"].as_str().filter(|url| !url.is_empty())
}

/// The last sound-only rendition of a master playlist; `YouTube` lists the better one last.
fn sound_rendition(master: &str) -> Option<&str> {
    master
        .lines()
        .filter(|line| line.starts_with("#EXT-X-MEDIA:") && line.contains("TYPE=AUDIO"))
        .filter_map(|line| line.split_once("URI=\"")?.1.split('"').next())
        .next_back()
}

/// What the music player gets for a live stream. Without a rendition of its own the whole playlist plays, and
/// an audio element leaves its pictures out.
pub async fn stream_info(video_id: &str, manifest: &str, client: &str, user_agent: &str) -> MusicStreamInfo {
    let master = async {
        let answer = shared_client().get(manifest).header("User-Agent", user_agent).send().await?;
        answer.error_for_status()?.text().await
    };
    let audio_url = match master.await {
        Ok(master) => sound_rendition(&master).unwrap_or(manifest).to_string(),
        Err(error) => {
            tracing::warn!(error = %error.without_url(), "could not read a live playlist");
            manifest.to_string()
        }
    };
    MusicStreamInfo {
        video_id: video_id.to_string(),
        audio_url,
        mime_type: PLAYLIST_TYPE.to_string(),
        itag: 0,
        bitrate: None,
        approx_duration_ms: None,
        loudness_db: None,
        perceptual_loudness_db: None,
        expires_in_seconds: 3600,
        used_client: client.to_string(),
        user_agent: user_agent.to_string(),
    }
}

/// The local address of a live stream's playlist, or `None` when `info` is an ordinary song.
pub fn local_playlist(info: &MusicStreamInfo, manager: &StreamingManager) -> Option<String> {
    if info.mime_type != PLAYLIST_TYPE {
        return None;
    }
    let token = uuid::Uuid::new_v4().to_string();
    manager.register_session(token.clone(), info.audio_url.clone(), PLAYLIST_TYPE.to_string(), info.user_agent.clone());
    Some(format!("http://127.0.0.1:{}/proxy/{token}", manager.get_port()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_stream_on_air_has_a_live_playlist() {
        let answer = |live: bool| json!({"videoDetails": {"isLive": live}, "streamingData": {"hlsManifestUrl": "https://m"}});
        assert_eq!(live_manifest(&answer(true)), Some("https://m"));
        assert_eq!(live_manifest(&answer(false)), None);
        assert_eq!(live_manifest(&json!({"videoDetails": {"isLive": true}})), None);
    }

    #[test]
    fn the_better_sound_only_rendition_is_taken() {
        let master = "#EXTM3U\n\
            #EXT-X-MEDIA:URI=\"https://low\",TYPE=AUDIO,GROUP-ID=\"233\"\n\
            #EXT-X-MEDIA:URI=\"https://high\",TYPE=AUDIO,GROUP-ID=\"234\"\n\
            #EXT-X-MEDIA:URI=\"https://words\",TYPE=SUBTITLES,GROUP-ID=\"s\"\n\
            #EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO=\"233\"\nhttps://video\n";
        assert_eq!(sound_rendition(master), Some("https://high"));
        assert_eq!(sound_rendition("#EXTM3U\nhttps://video\n"), None);
    }

    #[test]
    fn identifies_hls_playlist_urls_vs_segments() {
        assert!(is_playlist_url(
            "https://manifest.googlevideo.com/api/manifest/hls_playlist/expire/1/file/index.m3u8"
        ));
        assert!(is_playlist_url(
            "https://manifest.googlevideo.com/api/manifest/hls_variant/expire/1"
        ));
        assert!(is_playlist_url("https://example.com/live/stream.m3u8?token=abc"));
        assert!(!is_playlist_url(
            "https://rr1---sn-abc.googlevideo.com/videoplayback/id/1/itag/234/sq/99"
        ));
    }

    #[test]
    fn rewrites_manifest_segments_and_tag_uris_to_local_proxy() {
        let base = "https://manifest.googlevideo.com/api/manifest/hls_playlist/a/index.m3u8";
        let proxy = "http://127.0.0.1:4567/proxy/tok-1";
        let input = "#EXTM3U\n\
            #EXT-X-VERSION:7\n\
            #EXT-X-MAP:URI=\"https://rr1.googlevideo.com/init?a=1&b=2\"\n\
            #EXTINF:2.0,\n\
            https://rr1.googlevideo.com/seg1.m4s?sq=1\n\
            #EXTINF:2.0,\n\
            seg2.m4s\n";
        let out = rewrite_playlist(input, base, proxy);
        let lines: Vec<&str> = out.lines().collect();
        assert_eq!(lines[0], "#EXTM3U");
        assert_eq!(lines[1], "#EXT-X-VERSION:7");
        assert_eq!(
            lines[2],
            "#EXT-X-MAP:URI=\"http://127.0.0.1:4567/proxy/tok-1?url=https%3A%2F%2Frr1.googlevideo.com%2Finit%3Fa%3D1%26b%3D2\""
        );
        assert_eq!(
            lines[4],
            "http://127.0.0.1:4567/proxy/tok-1?url=https%3A%2F%2Frr1.googlevideo.com%2Fseg1.m4s%3Fsq%3D1"
        );
        assert_eq!(
            lines[6],
            "http://127.0.0.1:4567/proxy/tok-1?url=https%3A%2F%2Fmanifest.googlevideo.com%2Fapi%2Fmanifest%2Fhls_playlist%2Fa%2Fseg2.m4s"
        );
    }
}
