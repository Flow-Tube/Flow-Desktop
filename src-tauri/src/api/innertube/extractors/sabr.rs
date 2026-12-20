//! What a web client's `player` response needs to become a SABR session: its endpoint, its
//! formats and the choices the player can offer from them.

use serde_json::{Value, json};
use tracing::info;

use super::player::{
    collect_audio_tracks, collect_stream_variants, parse_approx_duration_ms, parse_content_length,
    parse_range_value, select_playable_audio_tracks,
};
use crate::api::innertube::core::clients::YouTubeClient;
use crate::models::video::{SabrStreamInfo, StreamVariant};
use crate::streaming::codec::VideoCodecFamily;
use crate::streaming::sabr::{
    ClientProfile, FORMAT_ADDRESS, SabrFormat, SabrSessionDescriptor, decode_b64_loose,
};

/// The quality a session plays.
const SESSION_HEIGHT: u64 = 480;

/// `streamingData.serverAbrStreamingUrl`, if present and non-empty.
pub fn server_abr_url(streaming_data: &Value) -> Option<String> {
    streaming_data["serverAbrStreamingUrl"]
        .as_str()
        .filter(|url| !url.is_empty())
        .map(ToOwned::to_owned)
}

/// `videoPlaybackUstreamerConfig`, decoded into raw protobuf bytes.
fn ustreamer_config(response: &Value) -> Vec<u8> {
    response["playerConfig"]["mediaCommonConfig"]["mediaUstreamerRequestConfig"]
        ["videoPlaybackUstreamerConfig"]
        .as_str()
        .filter(|config| !config.is_empty())
        .and_then(decode_b64_loose)
        .unwrap_or_default()
}

fn parse_format(format: &Value) -> Option<SabrFormat> {
    let mime_type = format["mimeType"]
        .as_str()
        .filter(|mime| !mime.is_empty())?;
    let is_audio = mime_type.starts_with("audio/");
    let track = &format["audioTrack"];
    Some(SabrFormat {
        itag: i32::try_from(format["itag"].as_i64()?).ok()?,
        last_modified: format["lastModified"]
            .as_str()
            .and_then(|value| value.parse().ok())
            .or_else(|| format["lastModified"].as_u64())
            .unwrap_or(0),
        xtags: format["xtags"].as_str().map(ToOwned::to_owned),
        mime_type: mime_type.to_string(),
        width: format["width"].as_u64().unwrap_or(0),
        height: format["height"].as_u64().unwrap_or(0),
        approx_duration_ms: parse_approx_duration_ms(format).unwrap_or(0),
        is_audio,
        audio_is_default: is_audio && track["audioIsDefault"].as_bool().unwrap_or(track.is_null()),
        head_len: parse_range_value(&format["indexRange"]).1? + 1,
        content_length: parse_content_length(format)?,
    })
}

/// The formats a session can serve as files, and the same formats as the player reads them, each
/// with an address that stands for its place in the list.
fn addressed_formats(streaming_data: &Value) -> (Vec<SabrFormat>, Value) {
    let (formats, addressed): (Vec<SabrFormat>, Vec<Value>) = streaming_data["adaptiveFormats"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|format| Some((parse_format(format)?, format.clone())))
        .enumerate()
        .map(|(at, (parsed, mut format))| {
            format["url"] = format!("{FORMAT_ADDRESS}{at}").into();
            (parsed, format)
        })
        .unzip();
    (formats, json!({ "adaptiveFormats": addressed }))
}

/// The one H.264 quality closest to [`SESSION_HEIGHT`].
fn session_variants(mut variants: Vec<StreamVariant>) -> Vec<StreamVariant> {
    variants.retain(|variant| {
        let mime = variant.mime_type.as_deref().unwrap_or_default();
        VideoCodecFamily::from_mime(mime) == VideoCodecFamily::H264
    });
    variants.sort_by_key(|variant| variant.height.unwrap_or(0).abs_diff(SESSION_HEIGHT));
    variants.truncate(1);
    for variant in &mut variants {
        variant.is_default = true;
    }
    variants
}

/// Whether `response` holds everything a SABR session is opened with, bar the token.
pub fn has_session(response: &Value) -> bool {
    let (formats, _) = addressed_formats(&response["streamingData"]);
    !ustreamer_config(response).is_empty()
        && formats.iter().any(|format| format.is_audio)
        && formats.iter().any(|format| !format.is_audio)
}

/// Builds the frontend-facing [`SabrStreamInfo`] and the internal session descriptor from a
/// successful player response. `(None, None)` when the response has no SABR endpoint.
pub fn build_sabr_metadata(
    response: &Value,
    video_id: &str,
    visitor_data: Option<String>,
    po_token: Option<String>,
    client: &YouTubeClient,
) -> (Option<SabrStreamInfo>, Option<SabrSessionDescriptor>) {
    let streaming_data = &response["streamingData"];
    let Some(server_url) = server_abr_url(streaming_data) else {
        return (None, None);
    };
    let (formats, addressed) = addressed_formats(streaming_data);
    let variants = session_variants(collect_stream_variants(&addressed, video_id).0);
    let audio_tracks =
        select_playable_audio_tracks(&collect_audio_tracks(&addressed, client.user_agent));

    let present = |value: &Option<String>| value.as_deref().is_some_and(|v| !v.is_empty());
    let has_po_token = present(&po_token);
    let reason_unavailable = if !has_po_token {
        Some("SABR requires a PO token, which is unavailable for this client")
    } else if !present(&visitor_data) {
        Some("SABR requires visitor data, which is unavailable")
    } else if variants.is_empty() || audio_tracks.is_empty() {
        Some("missing audio or video adaptive formats")
    } else {
        None
    };
    info!(
        video_id = %video_id,
        client = %client.name,
        po_token_present = has_po_token,
        formats = formats.len(),
        audio_tracks = audio_tracks.len(),
        reason_unavailable,
        "sabr_capability_probe"
    );

    let info = SabrStreamInfo {
        available: reason_unavailable.is_none(),
        manifest_url: None,
        expires_in_seconds: streaming_data["expiresInSeconds"]
            .as_str()
            .and_then(|seconds| seconds.parse().ok()),
        requires_po_token: !has_po_token,
        reason_unavailable: reason_unavailable.map(ToOwned::to_owned),
    };
    let descriptor = info.available.then(|| SabrSessionDescriptor {
        video_id: video_id.to_string(),
        server_abr_streaming_url: server_url,
        visitor_data,
        po_token,
        ustreamer_config: ustreamer_config(response),
        client_profile: ClientProfile::from_client(client),
        formats,
        variants,
        audio_tracks,
    });
    (Some(info), descriptor)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::innertube::core::clients;

    fn format(itag: i64, mime: &str, extra: &Value) -> Value {
        let mut format = json!({
            "itag": itag, "mimeType": mime, "lastModified": "17", "bitrate": 1000,
            "initRange": { "start": "0", "end": "99" }, "indexRange": { "start": "100", "end": "199" },
            "contentLength": "5000", "approxDurationMs": "60000", "signatureCipher": "s=x&url=https%3A%2F%2Fa"
        });
        for (key, value) in extra.as_object().into_iter().flatten() {
            format[key] = value.clone();
        }
        format
    }

    fn video(itag: i64, mime: &str, height: u64) -> Value {
        let label = format!("{height}p");
        format(
            itag,
            mime,
            &json!({ "height": height, "qualityLabel": label }),
        )
    }

    fn response() -> Value {
        let dub = |name: &str, id: &str, xtags: &str, default: bool| {
            json!({ "xtags": xtags, "audioTrack": {
                "id": id, "displayName": name, "audioIsDefault": default } })
        };
        json!({
            "playerConfig": { "mediaCommonConfig": { "mediaUstreamerRequestConfig": {
                "videoPlaybackUstreamerConfig": "aGk" } } },
            "streamingData": {
                "serverAbrStreamingUrl": "https://rr1.googlevideo.com/videoplayback",
                "expiresInSeconds": "21540",
                "adaptiveFormats": [
                    video(137, "video/mp4; codecs=\"avc1.640028\"", 1080),
                    { "itag": 999, "mimeType": "video/mp4", "qualityLabel": "no index" },
                    video(135, "video/mp4; codecs=\"avc1.4D401E\"", 480),
                    video(244, "video/webm; codecs=\"vp9\"", 480),
                    format(251, "audio/webm; codecs=\"opus\"", &dub("English original", "en.4", "a", true)),
                    format(251, "audio/webm; codecs=\"opus\"", &dub("Français", "fr.3", "b", false)),
                ]
            }
        })
    }

    fn metadata(po_token: Option<&str>) -> (Option<SabrStreamInfo>, Option<SabrSessionDescriptor>) {
        build_sabr_metadata(
            &response(),
            "dQw4w9WgXcQ",
            Some("visitor".into()),
            po_token.map(ToOwned::to_owned),
            &clients::WEB,
        )
    }

    #[test]
    fn each_choice_is_addressed_by_its_formats_place() {
        let (info, descriptor) = metadata(Some("token"));
        assert!(info.unwrap().available);
        let descriptor = descriptor.unwrap();
        let at = |address: &str| {
            let place: usize = address
                .strip_prefix(FORMAT_ADDRESS)
                .unwrap()
                .parse()
                .unwrap();
            descriptor.formats[place].clone()
        };
        assert_eq!(
            descriptor.formats.len(),
            5,
            "a format without an index is left out"
        );
        assert_eq!(descriptor.formats[0].head_len, 200);
        assert_eq!(descriptor.variants.len(), 1);
        assert_eq!(at(&descriptor.variants[0].local_url).itag, 135);
        let dubs: Vec<_> = descriptor
            .audio_tracks
            .iter()
            .map(|track| (track.is_default, at(&track.local_url).xtags.unwrap()))
            .collect();
        assert_eq!(dubs, [(true, "a".to_string()), (false, "b".to_string())]);
    }

    #[test]
    fn a_session_needs_a_token_and_both_tracks() {
        let (info, descriptor) = metadata(None);
        assert!(info.unwrap().requires_po_token);
        assert!(descriptor.is_none());
        assert!(has_session(&response()));
        let mut silent = response();
        let formats = silent["streamingData"]["adaptiveFormats"].as_array_mut();
        formats.unwrap().truncate(4);
        assert!(!has_session(&silent));
        assert!(
            build_sabr_metadata(&Value::Null, "v", None, None, &clients::WEB)
                .0
                .is_none()
        );
    }
}
