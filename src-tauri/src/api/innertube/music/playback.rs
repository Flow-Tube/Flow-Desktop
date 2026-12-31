//! Multi-client audio stream resolver for YouTube Music.
//!
//! This is the desktop counterpart of `FlowApp_mobile`'s
//! `MusicPlayerUtils.fetchPlaybackData`: it walks an ordered list of InnerTube
//! clients ([`clients::DIRECT_AUDIO_CLIENTS`]) until one returns a directly
//! playable audio stream. Unlike mobile, the desktop has no JS cipher/n-sig
//! solver, so the loop only accepts formats that expose a clean `url` (no
//! unsolved `n` throttle parameter); clients that only return `signatureCipher`
//! are skipped and the loop falls through to the next one — "trying every client
//! so all music is fetched".
//!
//! It is completely independent of the video extractor's `get_stream_info`.

use std::time::Duration;

use crate::api::innertube::json::loudness::music_loudness_db;
use serde_json::Value;
use tracing::{debug, info, warn};

use super::clients;
use crate::api::innertube::InnertubeClient;
use crate::api::innertube::core::botguard::generate_po_token;
use crate::api::innertube::core::gate_tracker::gated_last;
use crate::api::innertube::extractors::playability::{
    Refusal, ends_the_ladder, is_better_report, is_bot_wall, map_playability_error,
};
use crate::api::innertube::extractors::player::playback_priority;
use crate::api::innertube::json::xtags::decode_xtags;
use crate::errors::{AppError, AppResult};
use crate::models::music_stream::{MusicAudioQuality, MusicCodec, MusicStreamInfo};

/// How long one client gets before the resolver moves on. Without it a single
/// stalled request left the player spinning for as long as the socket lived.
const MUSIC_CLIENT_TIMEOUT: Duration = Duration::from_secs(6);

/// What one client answered for a track.
enum ClientAnswer {
    Playable(Box<MusicStreamInfo>),
    Refused(Refusal),
    Unusable,
}

impl InnertubeClient {
    /// Resolve a playable, audio-only stream for a music `video_id` by trying
    /// each direct-audio client in turn. Returns the raw upstream URL + the
    /// User-Agent that must fetch it; the command layer proxies it.
    ///
    /// Follows the video ladder's rules: the first bot wall is retried once
    /// under a fresh visitor identity, and a refusal that belongs to the track
    /// itself (region, privacy, removal) ends the walk, since every client would
    /// give the same answer.
    ///
    /// `codec` asks for AAC or Opus where a client offers both.
    pub(crate) async fn resolve_music_stream(
        &self,
        video_id: &str,
        audio_quality: MusicAudioQuality,
        codec: MusicCodec,
    ) -> AppResult<MusicStreamInfo> {
        let video_id = video_id.trim();
        if video_id.is_empty() {
            return Err(AppError::Validation("Video ID cannot be empty".into()));
        }

        // Bulk metadata lookups wait while a track is being resolved.
        let _priority = playback_priority().start_stream();
        self.renew_walled_identity().await;
        let mut visitor = self.fetch_visitor_data().await;
        let mut identity_refreshed = false;
        let mut reported: Option<Refusal> = None;

        for client in gated_last(clients::DIRECT_AUDIO_CLIENTS, |client| client.name) {
            let mut answer = self
                .ask_music_client(client, video_id, audio_quality, codec, visitor.as_deref())
                .await;
            if !identity_refreshed
                && matches!(&answer, ClientAnswer::Refused(refusal) if is_bot_wall(&refusal.playability))
            {
                identity_refreshed = true;
                if let Some(fresh) = self.refresh_visitor_data(visitor.as_deref()).await {
                    info!(
                        client = client.name,
                        "Music bot wall; retrying under a fresh visitor identity"
                    );
                    visitor = Some(fresh);
                    answer = self
                        .ask_music_client(
                            client,
                            video_id,
                            audio_quality,
                            codec,
                            visitor.as_deref(),
                        )
                        .await;
                }
            }

            match answer {
                ClientAnswer::Playable(info) => return Ok(*info),
                ClientAnswer::Refused(refusal) => {
                    warn!(
                        client = client.name,
                        reason = %music_refusal_error(&refusal.playability),
                        "non-OK music playability"
                    );
                    let ends = ends_the_ladder(&refusal);
                    if is_better_report(reported.as_ref(), &refusal) {
                        reported = Some(refusal);
                    }
                    if ends {
                        break;
                    }
                }
                ClientAnswer::Unusable => {}
            }
        }

        Err(reported.map_or_else(
            || {
                AppError::Extractor(format!(
                    "Failed to resolve music stream for {video_id} after trying all clients"
                ))
            },
            |refusal| music_refusal_error(&refusal.playability),
        ))
    }

    async fn ask_music_client(
        &self,
        client: &clients::MusicClient,
        video_id: &str,
        audio_quality: MusicAudioQuality,
        codec: MusicCodec,
        visitor: Option<&str>,
    ) -> ClientAnswer {
        // Only a client Flow can attest gets a token, and it is bound to the same
        // visitor data the request carries.
        let po_token = if client.use_web_po_tokens {
            generate_po_token(visitor.unwrap_or(video_id)).await
        } else {
            None
        };
        let sts = client.signature_timestamp();

        let res = match tokio::time::timeout(
            MUSIC_CLIENT_TIMEOUT,
            self.music_player(client, video_id, sts, po_token.as_deref(), visitor),
        )
        .await
        {
            Ok(Ok(res)) => res,
            Ok(Err(error)) => {
                debug!(client = client.name, %error, "music client request failed");
                return ClientAnswer::Unusable;
            }
            Err(_) => {
                warn!(client = client.name, "music client request timed out");
                return ClientAnswer::Unusable;
            }
        };

        let status = res["playabilityStatus"]["status"].as_str().unwrap_or("");
        if !status.eq_ignore_ascii_case("OK") {
            return ClientAnswer::Refused(Refusal::of(&res));
        }

        let streaming = &res["streamingData"];
        let Some((format, url)) = pick_audio_format(streaming, audio_quality, codec) else {
            debug!(client = client.name, "no clean direct audio format");
            return ClientAnswer::Unusable;
        };

        let mime_type = format["mimeType"]
            .as_str()
            .unwrap_or("audio/webm")
            .to_string();
        let itag = format["itag"]
            .as_u64()
            .and_then(|v| u32::try_from(v).ok())
            .unwrap_or(0);
        let bitrate = format["bitrate"]
            .as_u64()
            .or_else(|| format["averageBitrate"].as_u64());
        let approx_duration_ms = format["approxDurationMs"]
            .as_str()
            .and_then(|s| s.parse::<u64>().ok());
        let audio_config = &res["playerConfig"]["audioConfig"];
        let loudness_db = music_loudness_db(audio_config, &format);
        let perceptual_loudness_db = audio_config["perceptualLoudnessDb"].as_f64();
        let expires_in_seconds = streaming["expiresInSeconds"]
            .as_str()
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(21600);

        info!(
            client = client.name,
            itag,
            ?bitrate,
            audio_quality = audio_quality.as_str(),
            codec = codec.as_str(),
            "music stream resolved"
        );

        ClientAnswer::Playable(Box::new(MusicStreamInfo {
            video_id: video_id.to_string(),
            audio_url: url,
            mime_type,
            itag,
            bitrate,
            approx_duration_ms,
            loudness_db,
            perceptual_loudness_db,
            expires_in_seconds,
            used_client: client.name.to_string(),
            user_agent: client.user_agent.to_string(),
        }))
    }
}

/// True when the URL has no unsolved `n` throttling parameter (desktop cannot
/// deobfuscate it, so such URLs would be throttled to uselessness).
fn url_is_clean(url: &str) -> bool {
    reqwest::Url::parse(url)
        .map(|u| !u.query_pairs().any(|(k, v)| k == "n" && !v.is_empty()))
        .unwrap_or(false)
}

#[derive(Debug, Clone)]
struct AudioCandidate {
    format: Value,
    url: String,
    bitrate: u64,
    score: i64,
    is_original: bool,
    /// A dynamic-range compressed copy or an auto-dubbed track: only played
    /// when nothing else is on offer.
    is_fallback_copy: bool,
}

/// The dynamic-range compressed copy of a track, or an auto-dubbed one.
fn is_fallback_copy(format: &Value) -> bool {
    let xtags = format["xtags"]
        .as_str()
        .map(decode_xtags)
        .unwrap_or_default();
    format["isDrc"].as_bool().unwrap_or(false)
        || xtags.get("drc").is_some_and(|value| value == "1")
        || xtags
            .get("acont")
            .is_some_and(|value| value == "dubbed-auto")
        || format["audioTrack"]["isAutoDubbed"]
            .as_bool()
            .unwrap_or(false)
}

fn format_bitrate(format: &Value) -> u64 {
    format["averageBitrate"]
        .as_u64()
        .filter(|b| *b > 0)
        .or_else(|| format["bitrate"].as_u64())
        .unwrap_or(0)
}

fn format_is_original_audio(format: &Value) -> bool {
    let track = &format["audioTrack"];
    track.is_null() || track["audioIsDefault"].as_bool() == Some(true)
}

fn codec_bonus(format: &Value) -> i64 {
    let mime = format["mimeType"].as_str().unwrap_or("");
    if mime.contains("webm") || mime.contains("opus") {
        10_240
    } else {
        0
    }
}

/// Quality score: bitrate, with a bonus for Opus/WebM and a large bonus for the
/// original (non-dubbed) track. Mirrors mobile's `audioQualityScore` plus an
/// original-language preference.
fn audio_score(format: &Value) -> i64 {
    let bitrate = i64::try_from(format_bitrate(format)).unwrap_or(0);
    let original_bonus = if format_is_original_audio(format) {
        1_000_000
    } else {
        0
    };
    bitrate + codec_bonus(format) + original_bonus
}

fn better_targeted_candidate(
    candidate: &AudioCandidate,
    current: &AudioCandidate,
    target_bitrate: u64,
    max_preferred_bitrate: u64,
) -> bool {
    let candidate_in_cap = candidate.bitrate > 0 && candidate.bitrate <= max_preferred_bitrate;
    let current_in_cap = current.bitrate > 0 && current.bitrate <= max_preferred_bitrate;

    match (candidate_in_cap, current_in_cap) {
        (true, false) => true,
        (false, true) => false,
        (false, false) => {
            if candidate.bitrate == current.bitrate {
                candidate.score > current.score
            } else if candidate.bitrate == 0 {
                false
            } else if current.bitrate == 0 {
                true
            } else {
                candidate.bitrate < current.bitrate
            }
        }
        (true, true) => {
            let candidate_distance = candidate.bitrate.abs_diff(target_bitrate);
            let current_distance = current.bitrate.abs_diff(target_bitrate);
            candidate_distance < current_distance
                || (candidate_distance == current_distance && candidate.score > current.score)
        }
    }
}

fn pick_targeted_quality(
    candidates: &[AudioCandidate],
    target_bitrate: u64,
    max_preferred_bitrate: u64,
) -> Option<&AudioCandidate> {
    let mut preferred: Vec<&AudioCandidate> = candidates.iter().filter(|c| c.is_original).collect();
    if preferred.is_empty() {
        preferred = candidates.iter().collect();
    }

    preferred
        .into_iter()
        .fold(None, |best, candidate| match best {
            None => Some(candidate),
            Some(current)
                if better_targeted_candidate(
                    candidate,
                    current,
                    target_bitrate,
                    max_preferred_bitrate,
                ) =>
            {
                Some(candidate)
            }
            Some(current) => Some(current),
        })
}

/// Surround (EC-3, AC-3, DTS:X), IAMF and xHE-AAC: the webviews Flow runs in can't decode them,
/// and Auto would rank a 384 kbps EC-3 track above every stereo one.
fn is_unsupported_browser_codec(mime: &str) -> bool {
    let lower = mime.to_ascii_lowercase();
    lower.contains("ec-3")
        || lower.contains("ac-3")
        || lower.contains("dtse")
        || lower.contains("iamf")
        || lower.contains("mp4a.40.42")
}

fn is_opus(format: &Value) -> bool {
    format["mimeType"]
        .as_str()
        .is_some_and(|mime| mime.contains("webm") || mime.contains("opus"))
}

fn is_aac(format: &Value) -> bool {
    format["mimeType"].as_str().is_some_and(|mime| {
        mime.starts_with("audio/mp4")
            && !is_unsupported_browser_codec(mime)
            && !mime.to_ascii_lowercase().contains("opus")
    })
}

/// Opus gets the same 10 kbps head start as in `audio_score`. Ranked by bitrate alone, a song
/// whose Opus copy averages a few kbps below its AAC copy played as AAC, which `WebKitGTK` in
/// the Flatpak and the AppImage refused for a reporter (#972) while Opus played.
fn high_rank(candidate: &AudioCandidate) -> (i64, i64) {
    let bitrate = i64::try_from(candidate.bitrate).unwrap_or(i64::MAX);
    (
        bitrate.saturating_add(codec_bonus(&candidate.format)),
        candidate.score,
    )
}

/// Choose a directly-playable audio-only format. Returns `(format, url)`.
fn pick_audio_format(
    streaming: &Value,
    audio_quality: MusicAudioQuality,
    codec: MusicCodec,
) -> Option<(Value, String)> {
    let formats = streaming["adaptiveFormats"].as_array()?;
    let mut candidates: Vec<AudioCandidate> = Vec::new();

    for format in formats {
        let mime = format["mimeType"].as_str().unwrap_or("");
        if !mime.starts_with("audio/") {
            continue;
        }
        let Some(url) = format["url"].as_str() else {
            continue; // ciphered-only — skip (no solver on desktop)
        };
        if !url_is_clean(url) {
            continue;
        }

        candidates.push(AudioCandidate {
            format: format.clone(),
            url: url.to_string(),
            bitrate: format_bitrate(format),
            score: audio_score(format),
            is_original: format_is_original_audio(format),
            is_fallback_copy: is_fallback_copy(format),
        });
    }
    // The DRC twin differs from the normal copy by a few bytes a second, so
    // ranking by bitrate alone could pick the loudness-flattened one.
    if candidates
        .iter()
        .any(|candidate| !candidate.is_fallback_copy)
    {
        candidates.retain(|candidate| !candidate.is_fallback_copy);
    }
    let decodable = |candidate: &AudioCandidate| {
        candidate.format["mimeType"]
            .as_str()
            .is_some_and(|mime| !is_unsupported_browser_codec(mime))
    };
    if candidates.iter().any(decodable) {
        candidates.retain(decodable);
    }
    let wanted = |candidate: &AudioCandidate| match codec {
        MusicCodec::Any => true,
        MusicCodec::Aac => is_aac(&candidate.format),
        MusicCodec::Opus => is_opus(&candidate.format),
    };
    if candidates.iter().any(wanted) {
        candidates.retain(wanted);
    }

    let selected = match audio_quality {
        MusicAudioQuality::Auto => candidates.iter().max_by_key(|candidate| candidate.score),
        MusicAudioQuality::High => candidates
            .iter()
            .filter(|candidate| candidate.is_original)
            .max_by_key(|candidate| high_rank(candidate))
            .or_else(|| {
                candidates
                    .iter()
                    .max_by_key(|candidate| high_rank(candidate))
            }),
        MusicAudioQuality::Medium => pick_targeted_quality(&candidates, 128_000, 160_000),
        MusicAudioQuality::Low => pick_targeted_quality(&candidates, 64_000, 96_000),
    }?;

    Some((selected.format.clone(), selected.url.clone()))
}

/// The video ladder's classification, plus the Premium wording the music
/// service uses that the video path does not look for.
fn music_refusal_error(playability: &Value) -> AppError {
    let reason = playability["reason"].as_str().unwrap_or_default();
    if reason.to_ascii_lowercase().contains("premium") {
        return AppError::MusicPremium("This track requires YouTube Music Premium".into());
    }
    map_playability_error(playability)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn music_loudness_takes_the_perceptual_value_before_the_others() {
        let top =
            json!({ "loudnessDb": 1.5, "perceptualLoudnessDb": -9.0, "loudnessTargetLkfs": -14.0 });
        assert_eq!(
            music_loudness_db(&top, &json!({ "loudnessDb": 3.0 })),
            Some(5.0)
        );

        let visionos = json!({ "perceptualLoudnessDb": -10.59, "loudnessTargetLkfs": -14.0 });
        let perceptual = music_loudness_db(&visionos, &json!({ "loudnessDb": 1.0 })).unwrap();
        assert!((perceptual - 3.41).abs() < 1e-9);

        assert_eq!(
            music_loudness_db(&json!({ "loudnessDb": 1.5 }), &json!({ "loudnessDb": 3.0 })),
            Some(1.5)
        );
        assert_eq!(music_loudness_db(&json!({}), &json!({})), None);
    }

    #[test]
    fn the_drc_copy_is_never_picked_over_the_normal_one() {
        let format = |bitrate: u64, drc: bool| {
            json!({
                "itag": 251,
                "mimeType": "audio/webm; codecs=\"opus\"",
                "bitrate": bitrate,
                "isDrc": drc,
                "url": format!("https://rr1.googlevideo.com/videoplayback?itag=251&b={bitrate}"),
            })
        };
        let streaming =
            json!({ "adaptiveFormats": [format(140_000, false), format(140_005, true)] });
        let (picked, _) =
            pick_audio_format(&streaming, MusicAudioQuality::High, MusicCodec::Any).unwrap();
        assert_eq!(picked["isDrc"], false);
        let only_drc = json!({ "adaptiveFormats": [format(140_005, true)] });
        assert!(pick_audio_format(&only_drc, MusicAudioQuality::High, MusicCodec::Any).is_some());
    }

    #[test]
    fn premium_wording_is_reported_as_music_premium() {
        let playability = json!({
            "status": "UNPLAYABLE",
            "reason": "This track is only available to Music Premium members",
        });
        assert!(matches!(
            music_refusal_error(&playability),
            AppError::MusicPremium(_)
        ));
    }

    #[test]
    fn region_and_removal_keep_their_own_kinds() {
        let region = json!({
            "status": "UNPLAYABLE",
            "reason": "This video is not available in your country",
        });
        assert!(matches!(
            music_refusal_error(&region),
            AppError::GeographicRestriction(_)
        ));
        let removed = json!({ "status": "ERROR", "reason": "This video is unavailable" });
        assert!(matches!(
            music_refusal_error(&removed),
            AppError::ContentNotAvailable(_)
        ));
        assert!(ends_the_ladder(&Refusal {
            playability: removed,
            has_video_details: false,
        }));
    }

    #[test]
    fn audio_picker_skips_throttled_and_ciphered_formats() {
        let streaming = json!({
            "adaptiveFormats": [
                { "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "bitrate": 150_000,
                  "url": "https://rr1.googlevideo.com/videoplayback?n=abc" },
                { "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 130_000,
                  "signatureCipher": "s=x&url=y" },
                { "itag": 139, "mimeType": "audio/mp4; codecs=\"mp4a.40.5\"", "bitrate": 50000,
                  "url": "https://rr1.googlevideo.com/videoplayback?c=VISIONOS" },
            ],
        });
        let (format, _) = pick_audio_format(&streaming, MusicAudioQuality::Auto, MusicCodec::Any)
            .expect("one clean format");
        assert_eq!(format["itag"], 139);
    }

    #[test]
    fn a_decoder_retry_takes_aac_when_it_is_offered() {
        let streaming = json!({
            "adaptiveFormats": [
                { "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "bitrate": 150_000,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=251" },
                { "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 130_000,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=140" },
            ],
        });
        let (opus, _) =
            pick_audio_format(&streaming, MusicAudioQuality::Auto, MusicCodec::Any).unwrap();
        assert_eq!(opus["itag"], 251);
        let (aac, _) =
            pick_audio_format(&streaming, MusicAudioQuality::Auto, MusicCodec::Aac).unwrap();
        assert_eq!(aac["itag"], 140);

        let opus_only = json!({ "adaptiveFormats": [streaming["adaptiveFormats"][0].clone()] });
        let (fallback, _) =
            pick_audio_format(&opus_only, MusicAudioQuality::Auto, MusicCodec::Aac).unwrap();
        assert_eq!(fallback["itag"], 251);
    }

    #[test]
    fn a_decoder_retry_after_aac_failed_takes_opus() {
        let streaming = json!({
            "adaptiveFormats": [
                { "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "averageBitrate": 129_544,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=140" },
                { "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "averageBitrate": 125_258,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=251" },
            ],
        });
        for quality in [MusicAudioQuality::Auto, MusicAudioQuality::High] {
            let (opus, _) = pick_audio_format(&streaming, quality, MusicCodec::Opus).unwrap();
            assert_eq!(opus["itag"], 251);
        }
    }

    #[test]
    fn high_quality_takes_opus_over_aac_a_few_kbps_ahead() {
        // zkngq4iXPC4 from #972: AAC averages 4 kbps more than Opus.
        let streaming = json!({
            "adaptiveFormats": [
                { "itag": 139, "mimeType": "audio/mp4; codecs=\"mp4a.40.5\"", "averageBitrate": 48_838,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=139" },
                { "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "averageBitrate": 129_544,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=140" },
                { "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "averageBitrate": 125_258,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=251" },
            ],
        });
        let (picked, _) =
            pick_audio_format(&streaming, MusicAudioQuality::High, MusicCodec::Any).unwrap();
        assert_eq!(picked["itag"], 251);

        // A clearly higher AAC copy still wins.
        let mut premium = streaming.clone();
        premium["adaptiveFormats"][1]["averageBitrate"] = json!(256_000);
        let (picked, _) =
            pick_audio_format(&premium, MusicAudioQuality::High, MusicCodec::Any).unwrap();
        assert_eq!(picked["itag"], 140);
    }

    #[test]
    fn audio_picker_skips_surround_and_xhe_aac_when_standard_codecs_exist() {
        let streaming = json!({
            "adaptiveFormats": [
                { "itag": 328, "mimeType": "audio/mp4; codecs=\"ec-3\"", "bitrate": 384_000,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=328" },
                { "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 128_000,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=140" },
                { "itag": 774, "mimeType": "audio/mp4; codecs=\"opus\"", "bitrate": 256_000,
                  "url": "https://rr1.googlevideo.com/videoplayback?itag=774" },
            ],
        });
        let (picked, _) =
            pick_audio_format(&streaming, MusicAudioQuality::Auto, MusicCodec::Aac).unwrap();
        assert_eq!(picked["itag"], 140);
    }
}
