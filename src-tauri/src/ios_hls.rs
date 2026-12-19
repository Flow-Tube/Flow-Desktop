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
//! Only compiled for iOS (see ios-player-hls.py).

use std::fmt::Write;

use futures_util::future::join_all;

use crate::models::video::{AudioTrack, StreamInfo, StreamVariant};
use crate::streaming::hls;
use crate::streaming::proxy::StreamingManager;

/// `AVFoundation` decodes VP9 and AV1 only on some devices and not from HLS, so the ladder stays H.264,
/// which YouTube offers up to 1080p.
const MAX_HEIGHT: u64 = 1080;

/// The codecs string of a `mime_type` such as `video/mp4; codecs="avc1.640028"`.
fn codecs(mime_type: &str) -> Option<&str> {
    let start = mime_type.find("codecs=\"")? + "codecs=\"".len();
    let length = mime_type[start..].find('"')?;
    Some(&mime_type[start..start + length])
}

fn is_avc_video(variant: &StreamVariant) -> bool {
    let mime = variant.mime_type.as_deref().unwrap_or_default();
    variant.is_playable
        && variant.is_video_only
        && !variant.local_url.is_empty()
        && mime.starts_with("video/mp4")
        && codecs(mime).is_some_and(|codec| codec.starts_with("avc1"))
        && variant.height.is_some_and(|height| height <= MAX_HEIGHT)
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

/// The media playlist for the stream at `local_url`, served, or none when its file has no index.
async fn media_playlist(manager: &StreamingManager, local_url: &str) -> Option<String> {
    let port = manager.get_port();
    let playlist = hls::aac_playlist(port, proxy_path(local_url, port)?).await?;
    Some(serve(manager, playlist))
}

/// Points `info.hls_manifest_url` at a master playlist over its H.264 qualities and the default AAC
/// track. YouTube's own playlist wins when there is one (it carries every audio language), and a
/// video without both kinds of stream stays as it is.
pub async fn attach_master(info: &mut StreamInfo, manager: &StreamingManager) {
    if info.is_live || info.hls_manifest_url.is_some() {
        return;
    }
    let Some(audio) = info
        .audio_tracks
        .iter()
        .filter(|track| is_aac(track))
        .max_by_key(|track| (track.is_default, track.bitrate.unwrap_or(0)))
    else {
        return;
    };
    let mut videos: Vec<&StreamVariant> = info.variants.iter().filter(|v| is_avc_video(v)).collect();
    // One per height, the highest bitrate (60 fps over 30 at the same height).
    videos.sort_by_key(|v| (v.height, std::cmp::Reverse(v.bitrate)));
    videos.dedup_by_key(|v| v.height);
    if videos.is_empty() {
        return;
    }

    let audio_codecs = codecs(audio.mime_type.as_deref().unwrap_or_default()).unwrap_or("mp4a.40.2");
    let audio_bitrate = audio.bitrate.unwrap_or(128_000);
    let (audio_url, video_urls) = futures_util::join!(
        media_playlist(manager, &audio.local_url),
        join_all(videos.iter().map(|v| media_playlist(manager, &v.local_url)))
    );
    let Some(audio_url) = audio_url else {
        tracing::warn!("[ios-hls] the audio has no fragment index; playing the files directly");
        return;
    };

    let mut master = format!(
        "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n\
         #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"audio\",NAME=\"Audio\",DEFAULT=YES,AUTOSELECT=YES,URI=\"{audio_url}\"\n"
    );
    let mut levels = 0;
    for (video, url) in videos.iter().zip(video_urls) {
        let Some(url) = url else { continue };
        let video_codecs = codecs(video.mime_type.as_deref().unwrap_or_default()).unwrap_or_default();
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
        let _ = write!(master, "\n{url}\n");
        levels += 1;
    }
    if levels == 0 {
        tracing::warn!("[ios-hls] no video has a fragment index; playing the files directly");
        return;
    }
    tracing::info!(levels, "[ios-hls] serving the video as HLS");
    info.hls_manifest_url = Some(serve(manager, master));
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
    fn takes_the_path_of_a_loopback_url() {
        assert_eq!(proxy_path("http://127.0.0.1:4000/stream/abc", 4000), Some("/stream/abc"));
        assert_eq!(proxy_path("http://127.0.0.1:4001/stream/abc", 4000), None);
    }
}
