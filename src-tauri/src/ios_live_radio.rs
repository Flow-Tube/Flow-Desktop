//! Live streams in the music player and where only their sound is played, such as 24/7 radios.
//!
//! `YouTube` lists audio formats for a live stream too, but each of their links holds only a few seconds.
//! What plays is the live playlist, and in it the rendition that is sound alone.

use serde_json::Value;

use crate::api::http::shared_client;
use crate::models::music_stream::MusicStreamInfo;
use crate::streaming::proxy::StreamingManager;

const PLAYLIST_TYPE: &str = "application/vnd.apple.mpegurl";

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
}
