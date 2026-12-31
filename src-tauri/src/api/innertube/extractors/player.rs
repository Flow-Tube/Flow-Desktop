use crate::api::innertube::InnertubeClient;
use crate::api::innertube::core::botguard::{forget_po_token, generate_po_token};
use crate::api::innertube::core::client_versions;
use crate::api::innertube::core::clients;
use crate::api::innertube::core::gate_tracker::{self, is_gated};
use crate::api::innertube::core::page_token;
use crate::api::innertube::core::playback_session::{
    new_cpn, take_reload_token, with_session_params,
};
use crate::api::innertube::core::player_js;
use crate::api::innertube::core::player_requests::{PlaybackPriority, PlayerFlights};
use crate::api::innertube::core::remote_decoder;
use crate::api::innertube::core::signatures::{SOLVERS, Solver};
use crate::api::innertube::core::stream_client::{self, StreamClient, StreamUse};
use crate::api::innertube::core::utils::watch_next_body;
use crate::api::innertube::extractors::playability::{
    LadderReport, Refusal, check_playability_status, ends_the_ladder, is_better_report,
    is_bot_wall, map_playability_error,
};
use crate::api::innertube::extractors::sabr::{build_sabr_metadata, has_session, server_abr_url};
use crate::api::innertube::extractors::watch_next;
use crate::api::innertube::json::loudness::loudness_db;
use crate::api::innertube::json::text::text_of;
use crate::api::innertube::json::thumbnail::thumbnail_url_from_array;
use crate::api::innertube::json::xtags::decode_xtags;
use crate::errors::{AppError, AppResult};
use crate::models::video::{
    AudioTrack, CaptionTrack, RelatedPage, StreamInfo, StreamVariant, VideoBasics, VideoDetails,
};
use crate::streaming::sabr::{Renewal, SabrSessionDescriptor};
use serde_json::Value;
use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tracing::{debug, info, warn};

/// How long any single client gets before the ladder moves on. A stuck client
/// must not hold up first frame when the next one down would have answered.
const PER_CLIENT_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(6000);

/// How long a resolved `player` response stays reusable.
///
/// Opening one video asks for the same response more than once: playback
/// resolves it, the metadata around the player asks again, and the prefetch
/// fired on click makes a third. The URLs it carries stay valid for hours, so a
/// window this short only ever collapses the requests belonging to a single
/// open — it is not a content cache.
const PLAYER_RESPONSE_TTL: Duration = Duration::from_secs(120);

/// Cap on retained responses. A player response is a large JSON document and
/// nothing beyond the few videos currently in flight is ever asked for again.
const PLAYER_RESPONSE_CACHE_CAPACITY: usize = 12;

/// How long video details wait for the `next` response (likes, views, publish
/// date) before returning without them.

/// Web clients mint a PO token and solve `n` before their SABR session can
/// start, so they get the longer budget Flow for Android gives them.
const WEB_PLAYER_TIMEOUT: Duration = Duration::from_secs(10);

/// Client ladder for playback, in Flow for Android's order.
///
/// 1. `VISIONOS`: direct URLs with neither a PO token nor an `n` parameter, so it
///    reaches first frame fastest. It needs `visitorData` on the request; without
///    it the answer is a bot wall.
/// 2. `MWEB`, then `WEB`: a `BotGuard` token on the request buys a SABR session, which
///    is playable once its endpoint's `n` is solved from the player script.
/// 3. The `ANDROID_VR` builds, newest first: unattested direct URLs that still
///    answer some videos the others are walled on, though googlevideo can stop
///    serving them partway in.
/// 4. `ANDROID`: last resort. It usually answers with ciphered formats only, which
///    the playability check below skips without paying for them.
const PLAYER_CLIENT_LADDER: &[&clients::YouTubeClient] = &[
    &clients::VISIONOS,
    &clients::MWEB,
    &clients::WEB,
    // Past the walls the gated clients below stop at a minute, and the source
    // for label and kids videos the app clients refuse (Flow for Android #921, #1292).
    &clients::TV_TIZEN,
    &clients::ANDROID_VR_1_65_10,
    &clients::ANDROID_VR,
    &clients::ANDROID_VR_NO_AUTH,
    &clients::ANDROID_VR_1_43_32,
    &clients::ANDROID,
];

/// The order to ask `ladder`'s clients in: demoted clients last. With VISIONOS demoted the
/// visitor is walled, and the web clients' SABR sessions stop at the same minute, so `TV_TIZEN`,
/// the measured way past that wall, goes first (Flow for Android #921).
fn walk_order(
    ladder: &[&'static clients::YouTubeClient],
    gated: impl Fn(&str) -> bool,
) -> Vec<&'static clients::YouTubeClient> {
    type Client = &'static clients::YouTubeClient;
    let (open, demoted): (Vec<Client>, Vec<Client>) = ladder
        .iter()
        .copied()
        .partition(|client| !gated(client.name));
    let mut order: Vec<Client> = open.into_iter().chain(demoted).collect();
    if gated(clients::VISIONOS.name)
        && let Some(index) = order
            .iter()
            .position(|client| client.name == clients::TV_TIZEN.name && !gated(client.name))
    {
        let tizen = order.remove(index);
        order.insert(0, tizen);
    }
    order
}

/// `order` with the client the user picked in front. One googlevideo has just refused keeps the
/// place its demotion gave it, or every re-resolve would return the links that failed.
fn chosen_first(
    mut order: Vec<&'static clients::YouTubeClient>,
    choice: StreamClient,
    gated: impl Fn(&str) -> bool,
) -> Vec<&'static clients::YouTubeClient> {
    if let Some(chosen) = choice.client().filter(|client| !gated(client.name)) {
        order.retain(|client| (client.name, client.version) != (chosen.name, chosen.version));
        order.insert(0, chosen);
    }
    order
}

/// A direct ladder that tops out below this height likely has its higher rungs
/// served only over SABR, so the web clients are asked too (Flow for Android's
/// `SabrRoutingPolicy`).
const SABR_UPGRADE_FLOOR: u64 = 720;
/// The longest a portrait or square upload runs and is still made a Short.
const SHORT_FRAME_MAX_SECONDS: u64 = 180;
/// How long a playable direct answer waits on that upgrade before it is used
/// as it is: the upgrade mints a token and may fetch the player script first.
const SABR_UPGRADE_BUDGET: Duration = Duration::from_secs(3);
const SABR_UPGRADE_CLIENTS: &[&clients::YouTubeClient] = &[&clients::MWEB, &clients::WEB];

/// Clients asked for a live broadcast's HLS/DASH manifest when the winning
/// client returned none. A live stream plays from its manifest, so this only
/// needs a client that exposes one, not one with a usable direct ladder.
const LIVE_MANIFEST_CLIENTS: &[&clients::YouTubeClient] =
    &[&clients::ANDROID_VR_1_65_10, &clients::VISIONOS];

/// The winning client of a ladder walk, plus what it was attested with.
#[derive(Clone)]
struct PlayerAttempt {
    response: Value,
    client: &'static clients::YouTubeClient,
    po_token: Option<String>,
    /// The visitor identity the response was issued to; a SABR session must
    /// present the same one.
    visitor_data: Option<String>,
}

type AttemptKey = (StreamClient, String);

struct CachedPlayerAttempt {
    attempt: PlayerAttempt,
    resolved_at: Instant,
}

pub(crate) fn playback_priority() -> &'static PlaybackPriority {
    static PRIORITY: OnceLock<PlaybackPriority> = OnceLock::new();
    PRIORITY.get_or_init(PlaybackPriority::default)
}

/// Successful ladder walks, keyed by video and by the client the user wanted first, so a web
/// answer never reaches a caller that reads plain links. Only an `OK` response is stored,
/// so a restricted or unplayable video always walks the ladder again and keeps
/// reporting its own `AppError` variant rather than a cached generic failure.
fn player_response_cache() -> &'static Mutex<HashMap<AttemptKey, CachedPlayerAttempt>> {
    static CACHE: OnceLock<Mutex<HashMap<AttemptKey, CachedPlayerAttempt>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cached_player_attempt(key: &AttemptKey) -> Option<PlayerAttempt> {
    let mut cache = player_response_cache().lock().ok()?;
    let entry = cache.get(key)?;
    if entry.resolved_at.elapsed() >= PLAYER_RESPONSE_TTL {
        cache.remove(key);
        return None;
    }
    Some(entry.attempt.clone())
}

fn store_player_attempt(key: AttemptKey, attempt: &PlayerAttempt) {
    let Ok(mut cache) = player_response_cache().lock() else {
        return;
    };
    cache.retain(|_, entry| entry.resolved_at.elapsed() < PLAYER_RESPONSE_TTL);
    if cache.len() >= PLAYER_RESPONSE_CACHE_CAPACITY {
        if let Some(oldest) = cache
            .iter()
            .min_by_key(|(_, entry)| entry.resolved_at)
            .map(|(key, _)| key.clone())
        {
            cache.remove(&oldest);
        }
    }
    cache.insert(
        key,
        CachedPlayerAttempt {
            attempt: attempt.clone(),
            resolved_at: Instant::now(),
        },
    );
}

fn invalidate_player_response(key: &AttemptKey) {
    if let Ok(mut cache) = player_response_cache().lock() {
        cache.remove(key);
    }
}

fn check_needs_reload(val: &Value) -> bool {
    if let Some(status) = val["playabilityStatus"]["status"].as_str() {
        if status
            .to_ascii_lowercase()
            .contains("page needs to be reloaded")
        {
            return true;
        }
    }
    if let Some(reason) = val["playabilityStatus"]["reason"].as_str() {
        if reason
            .to_ascii_lowercase()
            .contains("page needs to be reloaded")
        {
            return true;
        }
    }
    false
}

fn validate_stream_url(stream_url: &str, video_id: &str) -> AppResult<String> {
    let parsed_url = reqwest::Url::parse(stream_url).map_err(|error| {
        AppError::Extractor(format!(
            "Failed to parse extracted stream URL for video {video_id}: {error}"
        ))
    })?;

    let has_throttling_parameter = parsed_url
        .query_pairs()
        .any(|(key, value)| key == "n" && !value.is_empty())
        && !remote_decoder::was_solved(stream_url);

    if has_throttling_parameter {
        return Err(AppError::Extractor(format!(
            "Stream URL for video {video_id} still requires throttling parameter deobfuscation"
        )));
    }

    Ok(parsed_url.into())
}

fn extract_stream_url_from_format(format: &Value, video_id: &str) -> AppResult<Option<String>> {
    if let Some(url) = format["url"].as_str() {
        return validate_stream_url(url, video_id).map(Some);
    }

    let Some(cipher_string) = format["cipher"]
        .as_str()
        .or_else(|| format["signatureCipher"].as_str())
    else {
        return Ok(None);
    };

    let query_url = reqwest::Url::parse(&format!("https://example.invalid/?{cipher_string}"))
        .map_err(|error| {
            AppError::Extractor(format!(
                "Failed to parse stream cipher for video {video_id}: {error}"
            ))
        })?;

    let mut base_url = None;
    let mut signature_parameter = None;
    let mut direct_signature = None;
    let mut encrypted_signature = None;

    for (key, value) in query_url.query_pairs() {
        match key.as_ref() {
            "url" => base_url = Some(value.into_owned()),
            "sp" => signature_parameter = Some(value.into_owned()),
            "sig" | "signature" => direct_signature = Some(value.into_owned()),
            "s" => encrypted_signature = Some(value.into_owned()),
            _ => {}
        }
    }

    let Some(base_url) = base_url else {
        return Err(AppError::Extractor(format!(
            "Cipher-protected format for video {video_id} is missing its base URL"
        )));
    };

    if let Some(signature) = direct_signature {
        let parameter_name = signature_parameter.unwrap_or_else(|| "signature".to_string());
        let mut parsed_url = reqwest::Url::parse(&base_url).map_err(|error| {
            AppError::Extractor(format!(
                "Failed to parse signed stream URL for video {video_id}: {error}"
            ))
        })?;

        parsed_url
            .query_pairs_mut()
            .append_pair(&parameter_name, &signature);

        return validate_stream_url(parsed_url.as_ref(), video_id).map(Some);
    }

    if encrypted_signature.is_some() {
        return Err(AppError::Extractor(format!(
            "Cipher-protected stream for video {video_id} still requires signature deobfuscation"
        )));
    }

    validate_stream_url(&base_url, video_id).map(Some)
}

/// The tallest video format a response lists, URL or not: a SABR answer lists
/// its formats without URLs.
fn max_video_height(streaming_data: &Value) -> u64 {
    ["formats", "adaptiveFormats"]
        .iter()
        .filter_map(|key| streaming_data[*key].as_array())
        .flatten()
        .filter(|format| {
            format["mimeType"]
                .as_str()
                .is_some_and(|mime| mime.starts_with("video/"))
        })
        .filter_map(quality_height)
        .max()
        .unwrap_or(0)
}

/// Whether a video is a Short, from its frame: every upload of three minutes or
/// less that is portrait or square is made a Short, and `VISIONOS` says nothing
/// else about it. `None` when no video format gives its size.
fn is_short_by_frame(streaming_data: &Value, duration_seconds: Option<u64>) -> Option<bool> {
    let (width, height) = ["formats", "adaptiveFormats"]
        .iter()
        .filter_map(|key| streaming_data[*key].as_array())
        .flatten()
        .filter(|format| {
            format["mimeType"]
                .as_str()
                .is_some_and(|mime| mime.starts_with("video/"))
        })
        .find_map(|format| Some((format["width"].as_u64()?, format["height"].as_u64()?)))?;
    if height < width {
        return Some(false);
    }
    duration_seconds.map(|seconds| seconds <= SHORT_FRAME_MAX_SECONDS)
}

fn quality_height(format: &Value) -> Option<u64> {
    format["height"].as_u64().or_else(|| {
        format["qualityLabel"].as_str().and_then(|label| {
            let digits = label
                .chars()
                .take_while(|c| c.is_ascii_digit())
                .collect::<String>();
            digits.parse::<u64>().ok()
        })
    })
}

pub(super) fn parse_range_value(range: &Value) -> (Option<u64>, Option<u64>) {
    (
        range["start"]
            .as_str()
            .and_then(|value| value.parse::<u64>().ok()),
        range["end"]
            .as_str()
            .and_then(|value| value.parse::<u64>().ok()),
    )
}

pub(super) fn parse_approx_duration_ms(format: &Value) -> Option<u64> {
    format["approxDurationMs"]
        .as_str()
        .and_then(|value| value.parse::<u64>().ok())
}

pub(super) fn parse_content_length(format: &Value) -> Option<u64> {
    format["contentLength"]
        .as_str()
        .and_then(|value| value.parse::<u64>().ok())
        .or_else(|| format["contentLength"].as_u64())
}

fn append_or_replace_query_param(raw_url: &str, key: &str, value: &str) -> Option<String> {
    let mut url = reqwest::Url::parse(raw_url).ok()?;
    let query_pairs: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(existing_key, _)| existing_key != key)
        .map(|(existing_key, existing_value)| {
            (existing_key.into_owned(), existing_value.into_owned())
        })
        .collect();
    url.query_pairs_mut()
        .clear()
        .extend_pairs(query_pairs)
        .append_pair(key, value);
    Some(url.to_string())
}

fn caption_url(base_url: &str, translated_language_code: Option<&str>) -> Option<String> {
    let url = if let Some(language_code) = translated_language_code {
        append_or_replace_query_param(base_url, "tlang", language_code)?
    } else {
        base_url.to_string()
    };
    append_or_replace_query_param(&url, "fmt", "vtt")
}

/// The sphere layout of a 360 video, read from its video formats' `projectionType`.
/// Any equirectangular format makes the video one, since some formats of a 360
/// upload are listed as rectangular.
fn stream_projection(streaming_data: &Value) -> Option<String> {
    let video_formats = ["adaptiveFormats", "formats"]
        .iter()
        .filter_map(|key| streaming_data[*key].as_array())
        .flatten()
        .filter(|format| {
            format["mimeType"]
                .as_str()
                .is_some_and(|mime| mime.starts_with("video/"))
        });
    let mut projection = None;
    for format in video_formats {
        match format["projectionType"].as_str() {
            Some("EQUIRECTANGULAR") => return Some("equirectangular".to_string()),
            Some("EQUIRECTANGULAR_THREED_TOP_BOTTOM") => {
                projection = Some("equirectangular_top_bottom".to_string());
            }
            _ => {}
        }
    }
    projection
}

fn format_is_video(format: &Value) -> bool {
    format["mimeType"]
        .as_str()
        .map(|mime| mime.starts_with("video/"))
        .unwrap_or(false)
        && format["qualityLabel"].as_str().is_some()
}

fn build_stream_variant_from_format(
    format: &Value,
    video_id: &str,
    is_progressive: bool,
) -> AppResult<Option<StreamVariant>> {
    if !format_is_video(format) {
        return Ok(None);
    }

    let itag = format["itag"]
        .as_i64()
        .map(|value| value.to_string())
        .unwrap_or_else(|| format["quality"].as_str().unwrap_or("unknown").to_string());
    let height = quality_height(format);
    let quality_label = format["qualityLabel"]
        .as_str()
        .map(ToOwned::to_owned)
        .or_else(|| height.map(|h| format!("{h}p")))
        .unwrap_or_else(|| "Auto".to_string());

    let local_url = extract_stream_url_from_format(format, video_id)?.unwrap_or_default();
    let is_playable = !local_url.is_empty();
    let (init_range_start, init_range_end) = parse_range_value(&format["initRange"]);
    let (index_range_start, index_range_end) = parse_range_value(&format["indexRange"]);

    Ok(Some(StreamVariant {
        id: itag,
        local_url,
        quality_label,
        mime_type: format["mimeType"].as_str().map(ToOwned::to_owned),
        width: format["width"].as_u64(),
        height,
        fps: format["fps"].as_u64(),
        bitrate: format["bitrate"].as_u64(),
        content_length: parse_content_length(format),
        is_default: false,
        is_playable,
        has_audio: is_progressive,
        is_video_only: !is_progressive,
        delivery_method: if is_progressive {
            "progressive"
        } else {
            "adaptive"
        }
        .to_string(),
        init_range_start,
        init_range_end,
        index_range_start,
        index_range_end,
        approx_duration_ms: parse_approx_duration_ms(format),
    }))
}

pub(super) fn collect_stream_variants(
    streaming_data: &Value,
    video_id: &str,
) -> (Vec<StreamVariant>, Option<AppError>) {
    let mut variants = Vec::new();
    let mut last_error = None;

    if let Some(formats) = streaming_data["formats"].as_array() {
        for format in formats {
            match build_stream_variant_from_format(format, video_id, true) {
                Ok(Some(variant)) => variants.push(variant),
                Ok(None) => {}
                Err(error) => last_error = Some(error),
            }
        }
    }

    if let Some(adaptive_formats) = streaming_data["adaptiveFormats"].as_array() {
        for format in adaptive_formats {
            if format_is_video(format) {
                match build_stream_variant_from_format(format, video_id, false) {
                    Ok(Some(variant)) => variants.push(variant),
                    Ok(None) => {}
                    Err(error) => last_error = Some(error),
                }
            }
        }
    }

    variants.sort_by(|a, b| {
        b.height
            .unwrap_or(0)
            .cmp(&a.height.unwrap_or(0))
            .then_with(|| b.is_playable.cmp(&a.is_playable))
            .then_with(|| b.bitrate.unwrap_or(0).cmp(&a.bitrate.unwrap_or(0)))
    });

    let mut seen = std::collections::HashSet::new();
    variants.retain(|variant| {
        let key = format!(
            "{}:{}:{}:{}:{}",
            variant.quality_label,
            variant.fps.unwrap_or(0),
            variant.is_playable,
            variant.mime_type.as_deref().unwrap_or_default(),
            variant.delivery_method,
        );
        seen.insert(key)
    });

    if let Some(default_index) = variants.iter().position(|variant| variant.is_playable) {
        if let Some(default) = variants.get_mut(default_index) {
            default.is_default = true;
        }
    }

    (variants, last_error)
}

fn is_speech_track(track: &Value) -> bool {
    track["kind"]
        .as_str()
        .is_some_and(|kind| kind.eq_ignore_ascii_case("asr"))
        || track["vssId"]
            .as_str()
            .is_some_and(|id| id.starts_with("a."))
}

// The speech track, as the official apps ask for a translation: timedtext
// refuses translations of an authored track more often. An auto-dub's speech
// track is passed over, since translating it would translate the dub.
fn translation_source(tracks: &[Value]) -> Option<&Value> {
    let translatable: Vec<&Value> = tracks
        .iter()
        .filter(|track| {
            track["isTranslatable"].as_bool().unwrap_or(false)
                && track["baseUrl"].as_str().is_some()
        })
        .collect();
    let is_dub_transcript = |track: &Value| {
        track["baseUrl"]
            .as_str()
            .is_some_and(|url| url.contains("variant=timing-optimized"))
    };
    translatable
        .iter()
        .find(|track| is_speech_track(track) && !is_dub_transcript(track))
        .or_else(|| translatable.iter().find(|track| !is_speech_track(track)))
        .or_else(|| translatable.first())
        .copied()
}

fn collect_caption_tracks(response: &Value) -> Vec<CaptionTrack> {
    let renderer = &response["captions"]["playerCaptionsTracklistRenderer"];
    let Some(tracks) = renderer["captionTracks"].as_array() else {
        return Vec::new();
    };

    let mut captions = Vec::new();
    let mut native_language_codes = HashSet::new();

    for (index, track) in tracks.iter().enumerate() {
        let Some(base_url) = track["baseUrl"].as_str() else {
            continue;
        };
        let language_code = track["languageCode"].as_str().unwrap_or("und").to_string();
        native_language_codes.insert(language_code.clone());
        let label = text_of(&track["name"]).unwrap_or_else(|| language_code.clone());
        let is_auto_generated = is_speech_track(track);
        let Some(url) = caption_url(base_url, None) else {
            continue;
        };

        captions.push(CaptionTrack {
            id: format!("caption-{index}-{language_code}"),
            label,
            language_code,
            url,
            is_auto_generated,
            is_translation: false,
        });
    }

    if let Some(track) = translation_source(tracks) {
        let base_url = track["baseUrl"].as_str().unwrap_or_default();
        if let Some(translation_languages) = renderer["translationLanguages"].as_array() {
            let mut seen_translations = HashSet::new();
            for language in translation_languages {
                let Some(language_code) = language["languageCode"].as_str() else {
                    continue;
                };
                if native_language_codes.contains(language_code)
                    || !seen_translations.insert(language_code.to_string())
                {
                    continue;
                }
                let Some(url) = caption_url(base_url, Some(language_code)) else {
                    continue;
                };
                let label =
                    text_of(&language["languageName"]).unwrap_or_else(|| language_code.to_string());

                captions.push(CaptionTrack {
                    id: format!("caption-translated-{language_code}"),
                    label,
                    language_code: language_code.to_string(),
                    url,
                    is_auto_generated: true,
                    is_translation: true,
                });
            }
        }
    }

    captions
}

// Build the audio track list from a player response's `adaptiveFormats`. The PO
// token is never appended to these GVS media URLs (it belongs only on the player
// request body and the SABR `StreamerContext`); a stale/wrong `&pot=` 403s.
/// One audio format plus the signals used to choose between duplicates of it.
///
/// Needed because a client can return the same itag more than once: VISIONOS
/// ships a plain copy and an `xtags`-tagged variant (descriptive/dubbed content)
/// of every audio itag, and both carry identical identity fields, so they collide
/// on the same dedup key.
struct AudioCandidate {
    track: AudioTrack,
    /// `audioIsDefault` as the response stated it, if it stated anything at all.
    declared_default: Option<bool>,
    is_auto_dubbed: bool,
    /// The dynamic-range compressed copy (`xtags` `drc=1` or `isDrc`).
    is_drc: bool,
    has_xtags: bool,
}

impl AudioCandidate {
    /// Preference order between two formats that share an identity key, best last.
    ///
    /// The normal copy outranks its DRC twin, whose bitrate differs by a few
    /// bytes a second, so bitrate alone picked the loudness-flattened one;
    /// with Stable volume on, the DRC twin is the one asked for. A
    /// plain twin then outranks a tagged one: googlevideo refused sustained
    /// playback on some tagged variants, so a higher bitrate there bought a
    /// stream that died partway in.
    fn rank(&self, stable_volume: bool) -> (bool, bool, bool, bool, u64) {
        (
            self.is_drc == stable_volume,
            self.declared_default.unwrap_or(false),
            !self.is_auto_dubbed,
            !self.has_xtags,
            self.track.bitrate.unwrap_or(0),
        )
    }
}

/// How much louder than the site's target the video plays, for normalising
/// volume across videos.
fn stream_loudness_db(player: &Value, streaming_data: &Value) -> Option<f64> {
    let audio_format = streaming_data["adaptiveFormats"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|format| {
            format["mimeType"]
                .as_str()
                .is_some_and(|mime| mime.starts_with("audio/"))
                && format["loudnessDb"].is_number()
        })
        .unwrap_or(&Value::Null);
    loudness_db(&player["playerConfig"]["audioConfig"], audio_format)
}

/// The `audio_track_type` an `xtags` `acont` names, when it names one.
fn track_type_from_acont(acont: &str) -> Option<&'static str> {
    match acont {
        "original" => Some("original"),
        "dubbed" => Some("dubbed"),
        "dubbed-auto" => Some("dubbed-auto"),
        _ => None,
    }
}

/// Resolve the audio tracks a player response offers, one per audio identity.
///
/// Public so `tests/audio_tracks.rs` can exercise the duplicate-resolution rules
/// against real response shapes; nothing outside extraction calls it.
pub fn collect_audio_tracks(streaming_data: &Value, user_agent: &str) -> Vec<AudioTrack> {
    collect_audio_tracks_preferring(
        streaming_data,
        user_agent,
        super::audio_preference::prefers_stable_volume(),
    )
}

/// [`collect_audio_tracks`] with the stable-volume preference given, not read
/// from the setting.
pub fn collect_audio_tracks_preferring(
    streaming_data: &Value,
    user_agent: &str,
    stable_volume: bool,
) -> Vec<AudioTrack> {
    // Keyed by identity and volume, so a stable-volume copy never costs its normal twin.
    let mut candidates_by_key: HashMap<(String, bool), AudioCandidate> = HashMap::new();

    if let Some(adaptive_formats) = streaming_data["adaptiveFormats"].as_array() {
        for format in adaptive_formats {
            let Some(mime) = format["mimeType"].as_str() else {
                continue;
            };
            if !mime.starts_with("audio/") {
                continue;
            }

            let audio_track = &format["audioTrack"];
            let itag = format["itag"]
                .as_i64()
                .map(|itag| itag.to_string())
                .unwrap_or_else(|| "unknown".to_string());
            let id = audio_track["id"]
                .as_str()
                .map(ToOwned::to_owned)
                .or_else(|| format["itag"].as_i64().map(|itag| format!("itag-{itag}")))
                .unwrap_or_else(|| "default".to_string());
            let language_code = audio_track_language_code(audio_track, &id);
            let label = audio_track["displayName"]
                .as_str()
                .filter(|value| !value.is_empty())
                .map(ToOwned::to_owned)
                .or_else(|| language_code.clone())
                .unwrap_or_else(|| "Original audio".to_string());
            let local_url = match extract_stream_url_from_format(format, "audio-track") {
                Ok(Some(url)) => url,
                Ok(None) => continue,
                Err(_) => continue,
            };

            let bitrate = format["bitrate"]
                .as_u64()
                .or_else(|| format["averageBitrate"].as_u64());
            let (init_range_start, init_range_end) = parse_range_value(&format["initRange"]);
            let (index_range_start, index_range_end) = parse_range_value(&format["indexRange"]);
            let is_auto_dubbed = audio_track["isAutoDubbed"].as_bool().unwrap_or(false);
            // Only the response's own claim — never position in the list. Deriving
            // it positionally meant the flag could be silently dropped when a later
            // duplicate replaced the entry holding it, leaving no default at all.
            let declared_default = audio_track["audioIsDefault"].as_bool();
            let raw_xtags = format["xtags"].as_str().filter(|value| !value.is_empty());
            let has_xtags = raw_xtags.is_some();
            let xtags = raw_xtags.map(decode_xtags).unwrap_or_default();
            let is_drc = format["isDrc"].as_bool().unwrap_or(false)
                || xtags.get("drc").is_some_and(|value| value == "1");
            let tagged_type = xtags
                .get("acont")
                .and_then(|acont| track_type_from_acont(acont));
            let is_default = declared_default.unwrap_or(false);
            let mime_type = format["mimeType"].as_str().map(ToOwned::to_owned);
            let track_key = audio_track_identity_key(
                audio_track,
                &id,
                language_code.as_deref(),
                mime_type.as_deref(),
            );
            let candidate = AudioCandidate {
                track: AudioTrack {
                    id: format!("{id}-{itag}"),
                    label,
                    language_code,
                    audio_track_type: Some(
                        tagged_type
                            .unwrap_or(if is_default { "original" } else { "alternate" })
                            .to_string(),
                    ),
                    local_url,
                    mime_type,
                    bitrate,
                    content_length: parse_content_length(format),
                    is_default,
                    available: is_default,
                    init_range_start,
                    init_range_end,
                    index_range_start,
                    index_range_end,
                    approx_duration_ms: parse_approx_duration_ms(format),
                    user_agent: Some(user_agent.to_string()),
                    is_stable: is_drc,
                    other_volume: None,
                },
                declared_default,
                is_auto_dubbed,
                is_drc,
                has_xtags,
            };

            let track_key = (track_key, is_drc);
            match candidates_by_key.get(&track_key) {
                Some(existing) if existing.rank(stable_volume) >= candidate.rank(stable_volume) => {
                }
                _ => {
                    candidates_by_key.insert(track_key, candidate);
                }
            }
        }
    }

    let (preferred, others): (HashMap<_, _>, HashMap<_, _>) = candidates_by_key
        .into_iter()
        .partition(|((_, is_drc), _)| *is_drc == stable_volume);
    let mut candidates_by_identity: HashMap<String, AudioCandidate> = preferred
        .into_iter()
        .map(|((identity, _), candidate)| (identity, candidate))
        .collect();
    for ((identity, _), other) in others {
        match candidates_by_identity.entry(identity) {
            Entry::Occupied(mut preferred) => {
                preferred.get_mut().track.other_volume = Some(Box::new(other.track));
            }
            Entry::Vacant(only_copy) => {
                only_copy.insert(other);
            }
        }
    }

    let mut candidates: Vec<AudioCandidate> = candidates_by_identity.into_values().collect();
    candidates.sort_by_key(|candidate| std::cmp::Reverse(candidate.rank(stable_volume)));

    // Many responses never flag a default at all — VISIONOS omits `audioTrack`
    // entirely on videos with no dubs. Promote the best candidate rather than
    // returning a list with no default: `build_synthetic_dash_manifest` selects on
    // that flag, and with nothing marked it emits no manifest, which degrades
    // playback to a video-only stream with no audio at all.
    if !candidates
        .iter()
        .any(|candidate| candidate.track.is_default)
    {
        if let Some(best) = candidates.first_mut() {
            best.track.is_default = true;
            best.track.available = true;
            best.track.audio_track_type = Some("original".to_string());
        }
    }

    let mut tracks: Vec<AudioTrack> = candidates
        .into_iter()
        .map(|candidate| candidate.track)
        .collect();
    for track in &mut tracks {
        track.name_other_volume();
    }
    tracks.sort_by(|a, b| {
        b.is_default
            .cmp(&a.is_default)
            .then_with(|| a.label.cmp(&b.label))
            .then_with(|| b.bitrate.unwrap_or(0).cmp(&a.bitrate.unwrap_or(0)))
    });

    tracks
}

pub fn select_playable_audio_tracks(tracks: &[AudioTrack]) -> Vec<AudioTrack> {
    let language_key = |track: &AudioTrack| -> String {
        track
            .language_code
            .clone()
            .unwrap_or_else(|| track.label.clone())
    };
    let container = |track: &AudioTrack| -> String {
        track
            .mime_type
            .as_deref()
            .and_then(|mime| mime.split(';').next())
            .unwrap_or_default()
            .to_string()
    };

    // What the original track resolves to when it is the only one considered.
    let preferred_container = tracks
        .iter()
        .filter(|track| track.is_default)
        .max_by_key(|track| track.bitrate.unwrap_or(0))
        .map(container);

    let mut by_language: Vec<(String, AudioTrack)> = Vec::new();
    for track in tracks {
        let key = language_key(track);
        let in_preferred_container = preferred_container
            .as_ref()
            .is_none_or(|preferred| container(track) == *preferred);
        // (container matches, default, bitrate) — a language that cannot offer the shared
        // container still gets its best format rather than vanishing from the menu. The default
        // goes before bitrate, or a bigger surround copy would leave the list without one.
        let rank = (
            in_preferred_container,
            track.is_default,
            track.bitrate.unwrap_or(0),
        );

        match by_language
            .iter_mut()
            .find(|(existing, _)| *existing == key)
        {
            Some((_, existing)) => {
                let existing_rank = (
                    preferred_container
                        .as_ref()
                        .is_none_or(|preferred| container(existing) == *preferred),
                    existing.is_default,
                    existing.bitrate.unwrap_or(0),
                );
                if rank > existing_rank {
                    *existing = track.clone();
                }
            }
            None => by_language.push((key, track.clone())),
        }
    }

    let mut selected: Vec<AudioTrack> = by_language
        .into_iter()
        .map(|(_, track)| track)
        .map(|mut track| {
            // Surround copies only come in the normal volume, so one that won on bitrate takes
            // the stable-volume copy of the stereo track.
            if track.other_volume.is_none() {
                let other = tracks
                    .iter()
                    .flat_map(AudioTrack::copies)
                    .filter(|copy| {
                        copy.is_stable != track.is_stable
                            && copy.label == track.label
                            && language_key(copy) == language_key(&track)
                            && container(copy) == container(&track)
                    })
                    .max_by_key(|copy| copy.bitrate.unwrap_or(0));
                track.other_volume = other.map(|copy| {
                    Box::new(AudioTrack {
                        other_volume: None,
                        ..copy.clone()
                    })
                });
                track.name_other_volume();
            }
            // Every surviving track carries a direct URL that googlevideo serves,
            // so all of them are offerable; `available` only ever marks a track the
            // player must refuse.
            track.available = true;
            track
        })
        .collect();

    selected.sort_by(|a, b| {
        b.is_default
            .cmp(&a.is_default)
            .then_with(|| a.label.cmp(&b.label))
    });

    selected
}

fn audio_track_language_code(audio_track: &Value, id: &str) -> Option<String> {
    if let Some(language_code) = audio_track["languageCode"]
        .as_str()
        .filter(|value| !value.is_empty())
    {
        return Some(language_code.to_string());
    }

    let suffix = id
        .rsplit_once('_')
        .map(|(_, suffix)| suffix)
        .filter(|value| looks_like_language_code(value));
    if let Some(language_code) = suffix {
        return Some(language_code.to_string());
    }

    let prefix = id
        .split_once('.')
        .map(|(prefix, _)| prefix)
        .filter(|value| looks_like_language_code(value));
    if let Some(language_code) = prefix {
        return Some(language_code.to_string());
    }

    id.rsplit_once('.')
        .map(|(_, suffix)| suffix)
        .filter(|value| looks_like_language_code(value))
        .map(ToOwned::to_owned)
}

fn audio_track_identity_key(
    audio_track: &Value,
    id: &str,
    language_code: Option<&str>,
    mime_type: Option<&str>,
) -> String {
    let identity = audio_track["displayName"]
        .as_str()
        .filter(|value| !value.is_empty())
        .map(|value| format!("name:{value}"))
        .or_else(|| language_code.map(|value| format!("lang:{value}")))
        .unwrap_or_else(|| format!("id:{id}"));
    format!("{identity}|{}", mime_type.unwrap_or_default())
}

fn looks_like_language_code(value: &str) -> bool {
    (2..=12).contains(&value.len())
        && value
            .chars()
            .all(|c| c.is_ascii_alphabetic() || c == '-' || c == '_')
        && value.chars().any(|c| c.is_ascii_alphabetic())
}

fn extract_duration_seconds_from_player_response(response: &Value) -> Option<u64> {
    response["videoDetails"]["lengthSeconds"]
        .as_str()
        .and_then(|value| value.parse::<u64>().ok())
        .or_else(|| {
            response["microformat"]["playerMicroformatRenderer"]["lengthSeconds"]
                .as_str()
                .and_then(|value| value.parse::<u64>().ok())
        })
        .or_else(|| {
            response["streamingData"]["adaptiveFormats"]
                .as_array()
                .and_then(|formats| formats.first())
                .and_then(|format| format["approxDurationMs"].as_str())
                .and_then(|value| value.parse::<u64>().ok())
                .map(|duration_ms| duration_ms / 1000)
        })
}

/// The uploader's tags, without repeats.
fn keyword_tags(details: &Value) -> Vec<String> {
    let mut tags: Vec<String> = Vec::new();
    for keyword in details["keywords"].as_array().into_iter().flatten() {
        if let Some(keyword) = keyword.as_str().map(str::trim).filter(|k| !k.is_empty())
            && !tags.iter().any(|known| known == keyword)
        {
            tags.push(keyword.to_string());
        }
    }
    tags
}

// The watch page's owner is the channel people see: a music video's player
// response can name a hidden VEVO channel, which would then sit beside the real
// channel's avatar and subscribers. Name and id come from one side so they
// never point at two channels.
fn video_channel(details: &Value, owner: &watch_next::WatchOwner) -> (String, Option<String>) {
    let author = details["author"]
        .as_str()
        .filter(|author| !author.is_empty());
    if let Some(owner_id) = owner
        .channel_id
        .as_deref()
        .filter(|id| id.starts_with("UC"))
    {
        let name = owner
            .name
            .as_deref()
            .filter(|name| !name.is_empty())
            .or(author)
            .unwrap_or_default();
        return (name.to_owned(), Some(owner_id.to_owned()));
    }
    let name = author
        .or_else(|| owner.name.as_deref().filter(|name| !name.is_empty()))
        .unwrap_or_default();
    let channel_id = details["channelId"]
        .as_str()
        .filter(|id| !id.is_empty())
        .or(owner.channel_id.as_deref());
    (name.to_owned(), channel_id.map(ToOwned::to_owned))
}

/// What one client's `player` request came back with.
enum ClientOutcome {
    /// Playable, with streams Flow can actually fetch.
    Won(PlayerAttempt),
    /// A non-OK playability status, kept so the most specific restriction can be
    /// reported once the ladder is exhausted.
    Refused(Refusal),
    /// No answer, or an `OK` with nothing fetchable (ciphered-only formats, an
    /// unsolvable `n`, a missing PO token).
    Unusable,
    /// Google's unusual-traffic page. Every client shares the blocked address.
    Blocked(String),
}

impl ClientOutcome {
    fn is_bot_wall(&self) -> bool {
        matches!(self, Self::Refused(refusal) if is_bot_wall(&refusal.playability))
    }
}

/// What a failed `player` request means for the client that sent it.
fn failed_request(error: AppError) -> ClientOutcome {
    match error {
        AppError::NetworkWall(message) => ClientOutcome::Blocked(message),
        _ => ClientOutcome::Unusable,
    }
}

/// Whether a direct-URL response carries a stream the proxy can fetch as is:
/// a muxed format, or a video-only one with a separate audio track beside it.
fn has_playable_direct_streams(streaming_data: &Value, video_id: &str) -> bool {
    let (variants, _) = collect_stream_variants(streaming_data, video_id);
    let has_separate_audio = !collect_audio_tracks(streaming_data, "").is_empty();
    variants
        .iter()
        .any(|variant| variant.is_playable && (variant.has_audio || has_separate_audio))
}

/// How long googlevideo holds a response's streams behind its pre-roll: an
/// answer with a start ad is refused on every byte until about 0.8 of the ad's
/// skip offset has passed, at most 8 seconds (measured by Flow for Android on
/// `TV_TIZEN`).
fn preroll_wait(ad_placements: &Value) -> Duration {
    const MAX_MS: u64 = 8_000;
    ad_placements
        .as_array()
        .into_iter()
        .flatten()
        .map(|placement| &placement["adPlacementRenderer"])
        .filter(|renderer| {
            renderer["config"]["adPlacementConfig"]["kind"] == "AD_PLACEMENT_KIND_START"
        })
        .map(|renderer| {
            let offset = &renderer["renderer"]["instreamVideoAdRenderer"]["skipOffsetMilliseconds"];
            offset
                .as_u64()
                .or_else(|| offset.as_str().and_then(|value| value.parse().ok()))
                .map_or(MAX_MS, |ms| ms * 4 / 5)
        })
        .max()
        .map_or(Duration::ZERO, |ms| Duration::from_millis(ms.min(MAX_MS)))
}

/// Rewrite every format of `response` into a URL googlevideo serves: signed
/// formats get their solved signature, and every URL its `n` solved. A format
/// either step could not solve is left as it was, which the stream collector
/// then skips.
async fn solve_formats(response: &mut Value, solver: &Solver) {
    let streaming = &mut response["streamingData"];
    let formats = || {
        ["formats", "adaptiveFormats"]
            .iter()
            .filter_map(|key| streaming[*key].as_array())
            .flatten()
    };
    let signatures: Vec<String> = formats()
        .filter_map(signed_format)
        .map(|cipher| cipher.signature)
        .collect();
    let challenges: Vec<String> = formats()
        .filter_map(|format| match signed_format(format) {
            Some(cipher) => query_param(&cipher.base_url, "n"),
            None => query_param(format["url"].as_str()?, "n"),
        })
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let solved = solver.solve(&signatures, &challenges).await;
    let urls: Vec<Option<String>> = formats()
        .map(|format| match signed_format(format) {
            Some(cipher) => solved
                .signatures
                .get(&cipher.signature)
                .and_then(|signature| cipher.signed_url(signature)),
            None => format["url"].as_str().map(ToOwned::to_owned),
        })
        .collect();

    let mut urls = urls.into_iter();
    for key in ["formats", "adaptiveFormats"] {
        let Some(formats) = streaming[key].as_array_mut() else {
            continue;
        };
        for format in formats {
            let Some(url) = urls.next().flatten() else {
                continue;
            };
            let Some(url) = with_solved_n(&url, &solved.n) else {
                continue;
            };
            format["url"] = Value::String(url);
            if let Some(object) = format.as_object_mut() {
                object.remove("signatureCipher");
                object.remove("cipher");
            }
        }
    }
}

/// What one `player` request carries besides the client's own profile.
#[derive(Clone, Copy)]
struct PlayerAsk<'a> {
    visitor_data: Option<&'a str>,
    po_token: Option<&'a str>,
    referer: Option<&'a str>,
    cpn: Option<&'a str>,
    /// That of the player the answer's signatures will be solved with.
    signature_timestamp: Option<i64>,
}

struct SignedFormat {
    base_url: String,
    signature: String,
    parameter: String,
}

impl SignedFormat {
    fn signed_url(&self, signature: &str) -> Option<String> {
        let mut url = reqwest::Url::parse(&self.base_url).ok()?;
        url.query_pairs_mut()
            .append_pair(&self.parameter, signature);
        Some(url.into())
    }
}

fn signed_format(format: &Value) -> Option<SignedFormat> {
    let cipher = format["signatureCipher"]
        .as_str()
        .or_else(|| format["cipher"].as_str())?;
    let parsed = reqwest::Url::parse(&format!("https://example.invalid/?{cipher}")).ok()?;
    let mut base_url = None;
    let mut signature = None;
    let mut parameter = None;
    for (key, value) in parsed.query_pairs() {
        match key.as_ref() {
            "url" => base_url = Some(value.into_owned()),
            "s" => signature = Some(value.into_owned()),
            "sp" => parameter = Some(value.into_owned()),
            _ => {}
        }
    }
    Some(SignedFormat {
        base_url: base_url?,
        signature: signature?,
        parameter: parameter.unwrap_or_else(|| "signature".to_string()),
    })
}

fn query_param(url: &str, key: &str) -> Option<String> {
    reqwest::Url::parse(url)
        .ok()?
        .query_pairs()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value.into_owned())
}

/// `url` with its `n` swapped for the solved one, and remembered as solved. A
/// URL without `n` is returned as is; None when its `n` was not solved, since
/// googlevideo throttles it.
fn with_solved_n(url: &str, solved_n: &HashMap<String, String>) -> Option<String> {
    let mut parsed = reqwest::Url::parse(url).ok()?;
    let pairs: Vec<(String, String)> = parsed
        .query_pairs()
        .map(|(key, value)| (key.into_owned(), value.into_owned()))
        .collect();
    if !pairs.iter().any(|(key, _)| key == "n") {
        return Some(url.to_string());
    }
    let mut query = parsed.query_pairs_mut();
    query.clear();
    for (key, value) in pairs {
        if key == "n" {
            query.append_pair("n", solved_n.get(&value)?);
        } else {
            query.append_pair(&key, &value);
        }
    }
    drop(query);
    remote_decoder::note_solved_url(parsed.as_str());
    Some(parsed.into())
}

/// The manifest under `key`. One whose URL still has its `n` to solve is left out: googlevideo
/// refuses every segment it lists, as with the web clients' and `TVHTML5_SIMPLY`'s.
fn playable_manifest<'a>(streaming_data: &'a Value, key: &str) -> Option<&'a str> {
    streaming_data[key]
        .as_str()
        .filter(|url| !url.contains("/n/"))
}

/// Whether a response is a live or just-ended stream played from its manifest:
/// it says it is live or post-live DVR, carries live streamability, or offers a
/// manifest with no adaptive formats beside it. Clients such as `VISIONOS` also
/// send an HLS manifest for plain videos, which keep their adaptive formats.
fn has_live_manifest(response: &Value) -> bool {
    let streaming_data = &response["streamingData"];
    let has_manifest = playable_manifest(streaming_data, "hlsManifestUrl").is_some()
        || playable_manifest(streaming_data, "dashManifestUrl").is_some();
    let says_live = is_live_response(response);
    let no_adaptive = streaming_data["adaptiveFormats"]
        .as_array()
        .is_none_or(Vec::is_empty);
    has_manifest && (says_live || no_adaptive)
}

/// A broadcast on air right now, whichever field this client reports that in.
fn is_on_air(response: &Value) -> bool {
    response["videoDetails"]["isLive"]
        .as_bool()
        .unwrap_or(false)
        || response["microformat"]["playerMicroformatRenderer"]["liveBroadcastDetails"]["isLiveNow"]
            .as_bool()
            .unwrap_or(false)
}

/// A broadcast on air reports how long it has run so far as its length, which
/// would make it a finished upload; it has no length until it ends.
fn basics_from_player(response: &Value) -> VideoBasics {
    let details = &response["videoDetails"];
    let is_live = is_on_air(response);
    let duration_seconds = details["lengthSeconds"]
        .as_str()
        .and_then(|seconds| seconds.parse().ok())
        .filter(|_| !is_live);
    VideoBasics {
        channel_id: details["channelId"].as_str().map(ToOwned::to_owned),
        duration_seconds,
        is_short: is_short_by_frame(&response["streamingData"], duration_seconds),
        is_live,
    }
}

/// A response to play as live: on air, or just ended and still served as live.
fn is_live_response(response: &Value) -> bool {
    is_on_air(response)
        || response["videoDetails"]["isPostLiveDvr"]
            .as_bool()
            .unwrap_or(false)
        || response["playabilityStatus"]["liveStreamability"].is_object()
}

impl InnertubeClient {
    /// The playback ladder walk every caller for a given video shares.
    ///
    /// Playback and the metadata around it need the same `player` response, and
    /// they ask for it within moments of each other. Going through here means
    /// the second ask is answered from memory instead of paying a second walk
    /// that would compete with the first buffer for the same connection pool.
    async fn resolve_player_attempt(
        &self,
        video_id: &str,
        stream_use: StreamUse,
        deferred_restriction: &mut Option<AppError>,
        refresh: bool,
    ) -> Option<PlayerAttempt> {
        static FLIGHTS: OnceLock<PlayerFlights<(Option<PlayerAttempt>, Option<LadderReport>)>> =
            OnceLock::new();
        // A refresh replaces URLs that already failed, so it must never be
        // answered by a normal walk that started before them.
        let choice = stream_client::chosen(stream_use);
        let key: AttemptKey = (choice, video_id.to_string());
        let kind = if refresh { "refresh" } else { "resolve" };
        let flight_key = format!("{kind}:{choice:?}:{video_id}");
        let flight = FLIGHTS
            .get_or_init(PlayerFlights::default)
            .for_video(&flight_key);
        let outcome = flight
            .get_or_init(|| async {
                if refresh {
                    invalidate_player_response(&key);
                } else if let Some(cached) = cached_player_attempt(&key) {
                    debug!(
                        video_id,
                        client = cached.client.name,
                        "Reusing cached player response"
                    );
                    return (Some(cached), None);
                }
                self.renew_walled_identity().await;
                let visitor_data = self.fetch_visitor_data().await;
                let mut restriction = None;
                let attempt = self
                    .try_player_ladder(
                        video_id,
                        chosen_first(walk_order(PLAYER_CLIENT_LADDER, is_gated), choice, is_gated),
                        visitor_data,
                        &mut restriction,
                    )
                    .await;
                let attempt = match attempt {
                    Some(direct) => Some(self.upgrade_to_sabr(video_id, direct).await),
                    None => None,
                };
                if let Some(attempt) = attempt.as_ref() {
                    store_player_attempt(key, attempt);
                }
                (attempt, restriction)
            })
            .await;
        if let Some(report) = outcome.1.as_ref() {
            *deferred_restriction = Some(report.to_error());
        }
        outcome.0.clone()
    }

    /// googlevideo walls the visitor, not the client: once it refused VISIONOS links, a fresh
    /// identity is served on them again, so the demotions go with the old identity (Flow for
    /// Android #921). Within the re-roll budget only; past it the ladder walks around the wall.
    pub(crate) async fn renew_walled_identity(&self) {
        if !gate_tracker::take_identity_walled() {
            return;
        }
        let walled = self.fetch_visitor_data().await;
        if self.refresh_visitor_data(walled.as_deref()).await.is_some() {
            gate_tracker::forget_gates();
            info!("Visitor walled on VISIONOS; new identity, client demotions lifted");
        }
    }

    /// `direct`, or a web SABR answer for the same video when `direct` tops out
    /// below [`SABR_UPGRADE_FLOOR`] and the SABR answer is taller. The web
    /// clients are asked within [`SABR_UPGRADE_BUDGET`] and under the same
    /// visitor, never a fresh one: a video that already plays is not worth a new
    /// identity.
    async fn upgrade_to_sabr(&self, video_id: &str, direct: PlayerAttempt) -> PlayerAttempt {
        if direct.client.is_web_sabr() || is_live_response(&direct.response) {
            return direct;
        }
        let direct_height = max_video_height(&direct.response["streamingData"]);
        if direct_height >= SABR_UPGRADE_FLOOR {
            return direct;
        }
        let visitor_data = direct.visitor_data.clone();
        let upgrade = tokio::time::timeout(SABR_UPGRADE_BUDGET, async {
            // An upgrade is optional, so a demoted web client isn't asked at all.
            for client in SABR_UPGRADE_CLIENTS
                .iter()
                .copied()
                .filter(|client| !is_gated(client.name))
            {
                if let ClientOutcome::Won(attempt) = self
                    .attempt_client(video_id, client, visitor_data.as_deref())
                    .await
                {
                    return Some(attempt);
                }
            }
            None
        })
        .await
        .ok()
        .flatten();
        match upgrade {
            Some(sabr) if max_video_height(&sabr.response["streamingData"]) > direct_height => {
                info!(video_id = %video_id, direct = direct.client.name, sabr = sabr.client.name, direct_height, "Direct ladder capped; using SABR");
                sabr
            }
            _ => direct,
        }
    }

    /// Walk `order`, returning the first client that answers with
    /// streams Flow can fetch.
    ///
    /// The first bot wall gets one retry of that client under a freshly issued
    /// visitor identity, which every later client then inherits: a stale or
    /// flagged visitorData walls every client alike, so walking on with it only
    /// spends the ladder. A content-level refusal (region, privacy, membership,
    /// age, removal) ends the walk at once and is recorded in
    /// `deferred_restriction`, so the caller surfaces that specific reason
    /// instead of a generic failure.
    async fn try_player_ladder(
        &self,
        video_id: &str,
        order: Vec<&'static clients::YouTubeClient>,
        visitor_data: Option<String>,
        deferred_restriction: &mut Option<LadderReport>,
    ) -> Option<PlayerAttempt> {
        let mut visitor_data = visitor_data;
        let mut identity_refreshed = false;
        let mut fresh_identity_walled = false;
        for client in order {
            let mut outcome = self
                .attempt_client(video_id, client, visitor_data.as_deref())
                .await;
            // A web client is asked as its own page's visitor, already renewed once.
            if !identity_refreshed && !client.is_web_sabr() && outcome.is_bot_wall() {
                identity_refreshed = true;
                if let Some(fresh) = self.refresh_visitor_data(visitor_data.as_deref()).await {
                    info!(video_id = %video_id, client = client.name, "Bot wall; retrying under a fresh visitor identity");
                    visitor_data = Some(fresh);
                    outcome = self
                        .attempt_client(video_id, client, visitor_data.as_deref())
                        .await;
                    fresh_identity_walled = outcome.is_bot_wall();
                }
            }

            match outcome {
                ClientOutcome::Won(attempt) => {
                    info!(video_id = %video_id, client = client.name, version = client.current_version(), "Player ladder resolved");
                    return Some(attempt);
                }
                ClientOutcome::Refused(refusal) => {
                    warn!(
                        video_id = %video_id,
                        client = client.name,
                        version = client.current_version(),
                        reason = %map_playability_error(&refusal.playability),
                        "Player client refused, trying the next one"
                    );
                    let ends = ends_the_ladder(&refusal);
                    if is_better_report(
                        deferred_restriction
                            .as_ref()
                            .and_then(LadderReport::refusal),
                        &refusal,
                    ) {
                        *deferred_restriction = Some(LadderReport::Refused {
                            refusal,
                            fresh_identity_walled,
                        });
                    }
                    if ends {
                        return None;
                    }
                }
                ClientOutcome::Blocked(message) => {
                    warn!(video_id = %video_id, client = client.name, "Google is blocking this network; ending the ladder");
                    *deferred_restriction = Some(LadderReport::Blocked(message));
                    return None;
                }
                ClientOutcome::Unusable => {}
            }
        }
        None
    }

    /// One client's turn on the ladder.
    ///
    /// Web clients are only served with a `BotGuard` token on the request. One
    /// from the site's own page lasts the whole video, and is used with the
    /// visitor that page was served for; a walled page is replaced once. Without
    /// one, a token for the session's visitor still buys the first minute. Every
    /// other family is attested by a runtime Flow cannot run, and a `BotGuard`
    /// token on those is a claim googlevideo validates and refuses.
    async fn attempt_client(
        &self,
        video_id: &str,
        client: &'static clients::YouTubeClient,
        visitor_data: Option<&str>,
    ) -> ClientOutcome {
        if !client.is_web_sabr() {
            return self.ask_client(video_id, client, visitor_data, None).await;
        }
        // Read while the page opens; the request below waits for it.
        client_versions::read_soon(client);
        let mut walled = None;
        for _ in 0..2 {
            let Some(page) = page_token::mint(client.name, video_id).await else {
                break;
            };
            let outcome = self
                .ask_client(
                    video_id,
                    client,
                    Some(&page.visitor_data),
                    Some(page.po_token),
                )
                .await;
            if !outcome.is_bot_wall() {
                return outcome;
            }
            info!(video_id = %video_id, client = client.name, "Bot wall; the next token comes from a new page");
            page_token::discard(client.name);
            walled = Some(outcome);
        }
        if let Some(walled) = walled {
            return walled;
        }
        let Some(token) = generate_po_token(video_id).await else {
            warn!(video_id = %video_id, client = client.name, "No PO token; skipping web client");
            return ClientOutcome::Unusable;
        };
        self.ask_client(video_id, client, visitor_data, Some(token))
            .await
    }

    /// A new answer for a SABR session the server won't go on with, from the client that opened
    /// it. It also replaces the kept one, whose links the session has used up.
    pub async fn renew_sabr(&self, renewal: &Renewal) -> Option<SabrSessionDescriptor> {
        let client = clients::by_name(renewal.client_name).filter(|client| client.is_web_sabr())?;
        let video_id = &renewal.video_id;
        if renewal.new_page {
            page_token::discard(client.name);
            forget_po_token(video_id).await;
        }
        let visitor_data = self.fetch_visitor_data().await;
        let ClientOutcome::Won(attempt) = self
            .attempt_client(video_id, client, visitor_data.as_deref())
            .await
        else {
            return None;
        };
        store_player_attempt(
            (stream_client::chosen(StreamUse::Watch), video_id.to_owned()),
            &attempt,
        );
        build_sabr_metadata(
            &attempt.response,
            video_id,
            attempt.visitor_data,
            attempt.po_token,
            client,
        )
        .1
    }

    /// One client's answer. A client whose formats are signed is asked again for
    /// the next solver when one can't solve them, since each solver is tied to
    /// its own version of the player.
    async fn ask_client(
        &self,
        video_id: &str,
        client: &'static clients::YouTubeClient,
        visitor_data: Option<&str>,
        po_token: Option<String>,
    ) -> ClientOutcome {
        if !client.signed_formats {
            return self
                .ask_with(video_id, client, visitor_data, po_token, None)
                .await;
        }
        for kind in SOLVERS {
            let Some(solver) = Solver::open(kind).await else {
                debug!(video_id = %video_id, client = client.name, ?kind, "Signature solver unavailable");
                continue;
            };
            let outcome = self
                .ask_with(
                    video_id,
                    client,
                    visitor_data,
                    po_token.clone(),
                    Some(&solver),
                )
                .await;
            if !matches!(outcome, ClientOutcome::Unusable) {
                return outcome;
            }
        }
        ClientOutcome::Unusable
    }

    /// One `player` request, its answer judged by what Flow can actually play
    /// rather than by its status alone.
    async fn ask_with(
        &self,
        video_id: &str,
        client: &'static clients::YouTubeClient,
        visitor_data: Option<&str>,
        po_token: Option<String>,
        solver: Option<&Solver>,
    ) -> ClientOutcome {
        let web_client = client.is_web_sabr();
        if web_client {
            client_versions::ready(client).await;
        }
        let cpn = web_client.then(new_cpn);
        let ask = PlayerAsk {
            visitor_data,
            po_token: po_token.as_deref(),
            cpn: cpn.as_deref(),
            signature_timestamp: solver.and_then(Solver::signature_timestamp),
            referer: None,
        };
        let mut response = match self.first_player_request(video_id, client, ask).await {
            Ok(value) => value,
            Err(error) => return failed_request(error),
        };

        // A `needs reload` response clears if the request looks like it came
        // from the short link rather than the watch page.
        if check_needs_reload(&response) {
            let referer = format!("https://youtu.be/{video_id}");
            let ask = PlayerAsk {
                referer: Some(&referer),
                ..ask
            };
            match self.request_player(video_id, client, ask).await {
                Ok(retry) => response = retry,
                Err(error) => return failed_request(error),
            }
        }

        let status = response["playabilityStatus"]["status"]
            .as_str()
            .unwrap_or_default();
        if !status.eq_ignore_ascii_case("OK") {
            return ClientOutcome::Refused(Refusal::of(&response));
        }

        if let Some(solver) = solver {
            solve_formats(&mut response, solver).await;
        }

        // A broadcast plays from its manifest, and a web client's can't be played. The clients
        // after it have one that can.
        let playable = if web_client {
            !is_live_response(&response)
                && self
                    .prepare_sabr_endpoint(video_id, client, &mut response, cpn.as_deref())
                    .await
        } else if has_live_manifest(&response) {
            true
        } else {
            has_playable_direct_streams(&response["streamingData"], video_id)
        };
        if !playable {
            warn!(video_id = %video_id, client = client.name, "Player client answered OK with nothing Flow can fetch");
            return ClientOutcome::Unusable;
        }
        let preroll = preroll_wait(&response["adPlacements"]);
        if !preroll.is_zero() {
            debug!(video_id = %video_id, client = client.name, ?preroll, "Waiting out the pre-roll before the streams are served");
            tokio::time::sleep(preroll).await;
        }

        ClientOutcome::Won(PlayerAttempt {
            response,
            client,
            po_token,
            visitor_data: visitor_data.map(ToOwned::to_owned),
        })
    }

    /// [`Self::request_player`], sent twice for the lead client: a cold DNS/TLS
    /// handshake can eat the whole first budget. A block page is not asked again.
    async fn first_player_request(
        &self,
        video_id: &str,
        client: &'static clients::YouTubeClient,
        ask: PlayerAsk<'_>,
    ) -> AppResult<Value> {
        let first = self.request_player(video_id, client, ask).await;
        match first {
            Err(error)
                if !matches!(error, AppError::NetworkWall(_))
                    && std::ptr::eq(client, PLAYER_CLIENT_LADDER[0]) =>
            {
                self.request_player(video_id, client, ask).await
            }
            result => result,
        }
    }

    /// A web client's response is SABR-only: playable once its SABR endpoint
    /// carries a solved `n`, which googlevideo otherwise refuses outright. The
    /// solved URL is written back so every later reader of the response uses it.
    async fn prepare_sabr_endpoint(
        &self,
        video_id: &str,
        client: &clients::YouTubeClient,
        response: &mut Value,
        cpn: Option<&str>,
    ) -> bool {
        let Some(server_url) = server_abr_url(&response["streamingData"]) else {
            return false;
        };
        if !has_session(response) {
            return false;
        }
        let Some(solved) = player_js::solve_n_in_url(&server_url).await else {
            warn!(video_id = %video_id, client = client.name, "Could not solve n for the SABR endpoint");
            return false;
        };
        let solved = cpn.map_or_else(|| solved.clone(), |cpn| with_session_params(&solved, cpn));
        response["streamingData"]["serverAbrStreamingUrl"] = Value::String(solved);
        true
    }

    /// One `player` request as `client`, carrying whatever that client's profile
    /// asks for: signature timestamp, embed URL, PO token.
    async fn request_player(
        &self,
        video_id: &str,
        client: &clients::YouTubeClient,
        ask: PlayerAsk<'_>,
    ) -> AppResult<Value> {
        let PlayerAsk {
            visitor_data,
            po_token,
            referer,
            cpn,
            signature_timestamp,
        } = ask;
        let mut payload = client.player_body(video_id, visitor_data, po_token);
        if client.use_signature_timestamp {
            let timestamp = match signature_timestamp {
                Some(timestamp) => timestamp,
                None => player_js::signature_timestamp()
                    .await
                    .unwrap_or(clients::DEFAULT_SIGNATURE_TIMESTAMP),
            };
            let watch_url = format!("https://www.youtube.com/watch?v={video_id}");
            let mut content = serde_json::json!({
                "referer": referer.unwrap_or(if client.is_web_sabr() {
                    &watch_url
                } else {
                    "https://www.youtube.com"
                }),
                "signatureTimestamp": timestamp,
                "html5Preference": "HTML5_PREF_WANTS"
            });
            // The web player's own context, which a SABR session is checked against.
            if client.is_web_sabr() {
                content["vis"] = serde_json::json!(0);
                content["splay"] = serde_json::json!(false);
                content["lactMilliseconds"] = serde_json::json!("-1");
            }
            payload["playbackContext"] = serde_json::json!({ "contentPlaybackContext": content });
            if client.is_web_sabr()
                && let Some(token) = take_reload_token(video_id)
            {
                payload["playbackContext"]["reloadPlaybackContext"] =
                    serde_json::json!({ "reloadPlaybackParams": { "token": token } });
            }
        }
        if let Some(cpn) = cpn {
            payload["cpn"] = serde_json::json!(cpn);
        }

        let budget = if client.is_web_sabr() || client.signed_formats {
            WEB_PLAYER_TIMEOUT
        } else {
            PER_CLIENT_TIMEOUT
        };
        match tokio::time::timeout(budget, self.post_player(client, &mut payload, referer)).await {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(error)) => {
                warn!(video_id = %video_id, client = client.name, %error, "Player request failed");
                Err(error)
            }
            Err(_) => {
                warn!(video_id = %video_id, client = client.name, "Player request timed out");
                Err(AppError::Network(format!(
                    "player request as {} timed out",
                    client.name
                )))
            }
        }
    }
}

impl InnertubeClient {
    /// Channel and duration for a listed video, from one VISIONOS `player`
    /// request on the shared connection.
    ///
    /// Feeds fill these in for dozens of videos at a time. Doing it with the
    /// full details lookup cost a ladder walk plus a `next` request each, on the
    /// connection reserved for playback, and on a slow link that bulk traffic
    /// delayed whatever the user was trying to play. This waits while a stream
    /// is resolving and gives up quickly instead of walking the ladder.
    pub async fn get_video_basics(&self, video_id: &str) -> AppResult<VideoBasics> {
        let video_id = video_id.trim();
        if video_id.is_empty() {
            return Err(AppError::Validation("Video ID cannot be empty".into()));
        }

        let _priority = playback_priority().start_metadata().await;
        let visitor_data = self.fetch_visitor_data().await;
        let mut payload = serde_json::json!({
            "context": clients::VISIONOS.context_in(visitor_data.as_deref(), None, "en"),
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true,
        });
        let response = tokio::time::timeout(
            PER_CLIENT_TIMEOUT,
            self.post_innertube("player", &clients::VISIONOS, &mut payload),
        )
        .await
        .map_err(|_| AppError::Extractor(format!("Basics lookup timed out for {video_id}")))??;

        check_playability_status(&response["playabilityStatus"])?;
        Ok(basics_from_player(&response))
    }

    pub async fn get_video_details(&self, video_id: &str) -> AppResult<VideoDetails> {
        let video_id_trimmed = video_id.trim();
        if video_id_trimmed.is_empty() {
            return Err(AppError::Validation("Video ID cannot be empty".into()));
        }

        let _priority = playback_priority().start_metadata().await;

        let mut deferred_restriction: Option<AppError> = None;
        // Details need no streams, so they never wait for a web client's token.
        let watched = (
            stream_client::chosen(StreamUse::Watch),
            video_id_trimmed.to_owned(),
        );
        let attempt = match cached_player_attempt(&watched) {
            Some(attempt) => Some(attempt),
            None => {
                self.resolve_player_attempt(
                    video_id_trimmed,
                    StreamUse::PlainLinks,
                    &mut deferred_restriction,
                    false,
                )
                .await
            }
        };

        let res = match attempt {
            Some(attempt) => attempt.response,
            None => {
                return Err(deferred_restriction.unwrap_or_else(|| {
                    AppError::Extractor(format!(
                        "No client could load details for video {video_id_trimmed}"
                    ))
                }));
            }
        };

        check_playability_status(&res["playabilityStatus"])?;

        let details = &res["videoDetails"];
        if details.is_null() {
            return Err(AppError::Extractor(
                "Failed to fetch video details from Innertube".into(),
            ));
        }

        let id = details["videoId"]
            .as_str()
            .unwrap_or(video_id_trimmed)
            .to_string();
        let duration_seconds = extract_duration_seconds_from_player_response(&res);
        // Views, likes, dates and the owner block are optional: a deep link waits
        // on this call before it starts playback, so a slow or failed watch answer
        // leaves them out instead of failing the details.
        let next = self.watch_next(&id).await.ok();
        let next = next.as_deref().unwrap_or(&Value::Null);
        let primary = watch_next::primary(next);
        let owner = watch_next::owner(next);
        let (channel_name, channel_id) = video_channel(details, &owner);

        // The TV client's details carry neither title, author nor description;
        // the watch answer fills them in.
        let description = details["shortDescription"]
            .as_str()
            .map(ToString::to_string)
            .or_else(|| watch_next::description(next));
        let (mut chapters, auto_chapters) =
            watch_next::chapters(next, duration_seconds.unwrap_or(0));
        if chapters.is_empty()
            && let Some(description) = description.as_deref()
        {
            chapters = watch_next::description_chapters(description, duration_seconds.unwrap_or(0));
        }

        let description_rich = watch_next::description_rich(next, &id);
        Ok(VideoDetails {
            title: details["title"]
                .as_str()
                .filter(|title| !title.is_empty())
                .map(ToOwned::to_owned)
                .or(primary.title)
                .unwrap_or_default(),
            channel_name,
            channel_id,
            description,
            thumbnail_url: thumbnail_url_from_array(&details["thumbnail"]["thumbnails"]),
            duration_seconds,
            like_count_text: primary.like_count_text,
            view_count_text: primary.view_count_text,
            published_text: primary
                .published_text
                .or_else(|| primary.relative_published_text.clone()),
            relative_published_text: primary.relative_published_text,
            chapters,
            auto_chapters,
            heatmap: watch_next::heatmap(next),
            is_live: is_on_air(&res),
            category: res["microformat"]["playerMicroformatRenderer"]["category"]
                .as_str()
                .map(str::to_string),
            channel_avatar_url: owner.avatar_url,
            subscriber_count_text: owner.subscriber_count_text,
            channel_badge: owner.badge.map(ToOwned::to_owned),
            collaborators: owner.collaborators,
            hashtags: primary.hashtags,
            tags: keyword_tags(details),
            badges: primary.badges,
            autoplay_video_id: watch_next::autoplay_video_id(next),
            has_chat_replay: watch_next::chat_seed(next).is_some_and(|(_, replay)| replay),
            description_rich,
            description_extras: watch_next::description_extras(next, &id),
            id,
        })
    }

    pub async fn get_related_videos(&self, video_id: &str) -> AppResult<RelatedPage> {
        let video_id_trimmed = video_id.trim();
        if video_id_trimmed.is_empty() {
            return Err(AppError::Validation("Video ID cannot be empty".into()));
        }
        let next = self.watch_next(video_id_trimmed).await?;
        Ok(watch_next::related_page(&next))
    }

    /// The related lane of a video that is not being watched, for the home
    /// feed. A cached watch answer is used when there is one, but this never
    /// fills the cache or takes a playback connection: feeds ask for many
    /// videos, and would push out the one on screen.
    pub async fn get_feed_related_videos(&self, video_id: &str) -> AppResult<RelatedPage> {
        if let Some(next) = watch_next::cached(video_id) {
            return Ok(watch_next::related_page(&next));
        }
        let mut payload = watch_next_body(video_id);
        let next = self
            .post_innertube("next", &clients::WEB, &mut payload)
            .await?;
        Ok(watch_next::related_page(&next))
    }

    /// The related lane's next page.
    pub async fn get_more_related_videos(&self, continuation: &str) -> AppResult<RelatedPage> {
        let mut payload = serde_json::json!({ "continuation": continuation });
        let next = self
            .post_innertube("next", &clients::WEB, &mut payload)
            .await?;
        Ok(watch_next::related_page(&next))
    }

    pub async fn get_stream_info(
        &self,
        video_id: &str,
        stream_use: StreamUse,
        refresh: bool,
    ) -> AppResult<StreamInfo> {
        let video_id_trimmed = video_id.trim();
        if video_id_trimmed.is_empty() {
            return Err(AppError::Validation("Video ID cannot be empty".into()));
        }

        let _priority = playback_priority().start_stream();

        // Walk the client ladder; the first playable response wins.
        let mut deferred_restriction: Option<AppError> = None;
        let attempt = self
            .resolve_player_attempt(
                video_id_trimmed,
                stream_use,
                &mut deferred_restriction,
                refresh,
            )
            .await;
        let visitor_data_for_sabr = attempt
            .as_ref()
            .and_then(|attempt| attempt.visitor_data.clone());

        let winning_client = attempt
            .as_ref()
            .map_or(&clients::VISIONOS, |attempt| attempt.client);
        let po_token_used = attempt
            .as_ref()
            .and_then(|attempt| attempt.po_token.clone());
        let res = match attempt {
            Some(attempt) => Ok(attempt.response),
            None => Err(deferred_restriction.take().unwrap_or_else(|| {
                AppError::Extractor(format!(
                    "No client could resolve a stream for video {video_id_trimmed}"
                ))
            })),
        };

        let res = res?;
        let playability = &res["playabilityStatus"];
        check_playability_status(playability)?;
        debug!(video_id = %video_id_trimmed, ?playability, "Resolved playback playability status");

        let streaming_data = &res["streamingData"];
        if streaming_data.is_null() {
            if let Some(restriction) = deferred_restriction.take() {
                return Err(restriction);
            }
            return Err(AppError::Extractor(format!(
                "No streaming data found. Playability: {} (Status: {})",
                playability["reason"]
                    .as_str()
                    .unwrap_or("Unknown playability reason"),
                playability["status"].as_str().unwrap_or("UNKNOWN")
            )));
        }

        // The manifest may come from another client below, and googlevideo wants
        // it fetched as that client. The direct streams stay the winner's.
        let mut manifest_client = winning_client;
        let is_live = is_live_response(&res);
        let mut hls_manifest_url =
            playable_manifest(streaming_data, "hlsManifestUrl").map(ToOwned::to_owned);
        let mut dash_manifest_url =
            playable_manifest(streaming_data, "dashManifestUrl").map(ToOwned::to_owned);

        // Live broadcasts play from the HLS/DASH manifest, not a progressive variant.
        // When the winning client exposed none, ask the clients that reliably do.
        // A restriction seen here is discarded: the video already resolved, so a
        // missing manifest is not the reason to fail it.
        if is_live && hls_manifest_url.is_none() {
            let mut discarded: Option<LadderReport> = None;
            if let Some(live) = self
                .try_player_ladder(
                    video_id_trimmed,
                    walk_order(LIVE_MANIFEST_CLIENTS, is_gated),
                    visitor_data_for_sabr.clone(),
                    &mut discarded,
                )
                .await
            {
                if let Some(hls) =
                    playable_manifest(&live.response["streamingData"], "hlsManifestUrl")
                {
                    hls_manifest_url = Some(hls.to_string());
                    manifest_client = live.client;
                }
                if dash_manifest_url.is_none() {
                    if let Some(dash) =
                        playable_manifest(&live.response["streamingData"], "dashManifestUrl")
                    {
                        dash_manifest_url = Some(dash.to_string());
                        manifest_client = live.client;
                    }
                }
            }
        }

        let (variants, mut last_stream_error) =
            collect_stream_variants(streaming_data, video_id_trimmed);
        let mut stream_url = variants
            .iter()
            .find(|variant| variant.is_playable)
            .map(|variant| variant.local_url.clone());

        // Fallback: search adaptive formats (video only or audio only)
        if stream_url.is_none() {
            if let Some(adaptive_formats) = streaming_data["adaptiveFormats"].as_array() {
                for format in adaptive_formats {
                    match extract_stream_url_from_format(format, video_id_trimmed) {
                        Ok(Some(url)) => {
                            stream_url = Some(url);
                            break;
                        }
                        Ok(None) => {}
                        Err(error) => {
                            last_stream_error = Some(error);
                        }
                    }
                }
            }
        }

        let has_sabr_url = !streaming_data["serverAbrStreamingUrl"]
            .as_str()
            .unwrap_or_default()
            .is_empty();
        let local_url = match stream_url {
            Some(url) => url,
            None => {
                // A live broadcast plays from its manifest, and a SABR-only response
                // (e.g. the in-page WEB recovery) plays from the SABR engine — so a
                // missing progressive URL is fine in both cases.
                if (is_live && (hls_manifest_url.is_some() || dash_manifest_url.is_some()))
                    || has_sabr_url
                {
                    String::new()
                } else if let Some(restriction) = deferred_restriction.take() {
                    return Err(restriction);
                } else {
                    return Err(last_stream_error.unwrap_or_else(|| {
                        AppError::Extractor("No playable stream URLs found for this video".into())
                    }));
                }
            }
        };

        let expires_in_seconds = streaming_data["expiresInSeconds"]
            .as_str()
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(21600); // Default 6 hours

        // Return expiration time and user-agent string joined by | delimiter
        let composite_expires_at = format!("{}|{}", expires_in_seconds, manifest_client.user_agent);

        // Offer every dubbed language alongside the original. VISIONOS serves these
        // as direct URLs googlevideo streams in full — the earlier iPadOS-sourced
        // dubs were the ones it refused, and those are no longer how they are
        // fetched.
        let download_audio_tracks = collect_audio_tracks(streaming_data, winning_client.user_agent);
        let audio_tracks = select_playable_audio_tracks(&download_audio_tracks);
        debug!(
            video_id = %video_id_trimmed,
            languages = audio_tracks.len(),
            "Resolved selectable audio tracks"
        );

        // Extract SABR metadata (safe: never fails the request, only annotates).
        // SABR is retained only as the original-audio bot-wall fallback.
        let duration_seconds = extract_duration_seconds_from_player_response(&res);
        let (sabr, sabr_descriptor) = build_sabr_metadata(
            &res,
            video_id_trimmed,
            visitor_data_for_sabr,
            po_token_used,
            winning_client,
        );

        Ok(StreamInfo {
            stream_id: video_id_trimmed.to_string(),
            local_url,
            expires_at: composite_expires_at,
            variants,
            captions: collect_caption_tracks(&res),
            audio_tracks,
            download_audio_tracks,
            hls_manifest_url,
            dash_manifest_url,
            is_live,
            loudness_db: stream_loudness_db(&res, streaming_data),
            storyboard: super::storyboard::parse_storyboard(&res, duration_seconds),
            projection: stream_projection(streaming_data),
            sabr,
            sabr_descriptor,
        })
    }
}

#[cfg(test)]
mod walk_order_tests {
    use super::*;

    fn names(order: &[&clients::YouTubeClient]) -> Vec<&'static str> {
        order.iter().map(|client| client.name).collect()
    }

    #[test]
    fn the_ladder_keeps_its_order_while_nothing_is_demoted() {
        let order = walk_order(PLAYER_CLIENT_LADDER, |_| false);
        assert_eq!(order.len(), PLAYER_CLIENT_LADDER.len());
        assert_eq!(order[0].name, "VISIONOS");
        assert_eq!(order[1].name, "MWEB");
    }

    #[test]
    fn a_walled_visitor_goes_to_tv_tizen_before_the_web_clients() {
        let order = walk_order(PLAYER_CLIENT_LADDER, |name| name == "VISIONOS");
        let order = names(&order);
        assert_eq!(&order[..3], ["TVHTML5", "MWEB", "WEB"]);
        assert_eq!(order.last(), Some(&"VISIONOS"));
    }

    #[test]
    fn web_clients_whose_attestation_ran_out_go_last() {
        let order = walk_order(PLAYER_CLIENT_LADDER, |name| {
            matches!(name, "VISIONOS" | "MWEB" | "WEB")
        });
        let order = names(&order);
        assert_eq!(order[0], "TVHTML5");
        assert_eq!(&order[order.len() - 3..], ["VISIONOS", "MWEB", "WEB"]);
    }

    #[test]
    fn the_picked_client_goes_first_and_is_asked_once() {
        let order = chosen_first(
            walk_order(PLAYER_CLIENT_LADDER, |_| false),
            StreamClient::Web,
            |_| false,
        );
        assert_eq!(&names(&order)[..3], ["WEB", "VISIONOS", "MWEB"]);
        assert_eq!(order.len(), PLAYER_CLIENT_LADDER.len());
    }

    #[test]
    fn a_picked_client_outside_the_ladder_is_added() {
        let order = chosen_first(
            walk_order(PLAYER_CLIENT_LADDER, |_| false),
            StreamClient::VisionOsExperimental,
            |_| false,
        );
        assert_eq!(order[0].version, clients::VISIONOS_1_06.version);
        assert_eq!(order[1].version, clients::VISIONOS.version);
    }

    #[test]
    fn a_picked_client_googlevideo_refused_waits_its_turn() {
        let refused = |name: &str| name == "ANDROID_VR";
        let order = chosen_first(
            walk_order(PLAYER_CLIENT_LADDER, refused),
            StreamClient::AndroidVr,
            refused,
        );
        assert_eq!(order[0].name, "VISIONOS");
    }

    #[test]
    fn a_demoted_tv_tizen_isnt_brought_forward() {
        let order = walk_order(PLAYER_CLIENT_LADDER, |name| {
            matches!(name, "VISIONOS" | "TVHTML5")
        });
        assert_eq!(order[0].name, "MWEB");
    }
}

#[cfg(test)]
mod ladder_decisions {
    use super::*;
    use serde_json::json;

    fn adaptive(mime: &str, url: Option<&str>) -> Value {
        let mut format = json!({ "itag": 137, "mimeType": mime, "bitrate": 1000 });
        if mime.starts_with("video/") {
            format["qualityLabel"] = json!("1080p");
            format["height"] = json!(1080);
        }
        if let Some(url) = url {
            format["url"] = json!(url);
        }
        format
    }

    #[test]
    fn ciphered_only_formats_are_not_a_win() {
        // ANDROID's usual answer: OK, but nothing carries a fetchable URL.
        let streaming_data = json!({
            "adaptiveFormats": [adaptive("video/mp4; codecs=\"avc1\"", None), adaptive("audio/mp4; codecs=\"mp4a\"", None)],
        });
        assert!(!has_playable_direct_streams(&streaming_data, "video"));
    }

    #[test]
    fn a_live_manifest_with_an_unsolved_n_is_not_played() {
        let live = |url: &str| {
            json!({
                "videoDetails": { "isLive": true },
                "streamingData": { "hlsManifestUrl": url, "adaptiveFormats": [{}] },
            })
        };
        let host = "https://manifest.googlevideo.com/api/manifest/hls_variant/expire/1";
        assert!(has_live_manifest(&live(&format!(
            "{host}/id/a/file/index.m3u8"
        ))));
        assert!(!has_live_manifest(&live(&format!(
            "{host}/id/a/n/abc/file/index.m3u8"
        ))));
    }

    #[test]
    fn unsolved_n_urls_are_not_a_win() {
        let throttled = "https://rr1.googlevideo.com/videoplayback?expire=1&n=abc";
        let streaming_data = json!({
            "adaptiveFormats": [
                adaptive("video/mp4; codecs=\"avc1\"", Some(throttled)),
                adaptive("audio/mp4; codecs=\"mp4a\"", Some(throttled)),
            ],
        });
        assert!(!has_playable_direct_streams(&streaming_data, "video"));
    }

    #[test]
    fn direct_video_with_separate_audio_is_a_win() {
        let clean = "https://rr1.googlevideo.com/videoplayback?expire=1&c=VISIONOS";
        let streaming_data = json!({
            "adaptiveFormats": [
                adaptive("video/mp4; codecs=\"avc1\"", Some(clean)),
                adaptive("audio/mp4; codecs=\"mp4a\"", Some(clean)),
            ],
        });
        assert!(has_playable_direct_streams(&streaming_data, "video"));
    }

    #[test]
    fn video_without_any_audio_is_not_a_win() {
        let clean = "https://rr1.googlevideo.com/videoplayback?expire=1&c=VISIONOS";
        let streaming_data = json!({
            "adaptiveFormats": [adaptive("video/mp4; codecs=\"avc1\"", Some(clean))],
        });
        assert!(!has_playable_direct_streams(&streaming_data, "video"));
    }

    #[test]
    fn a_just_ended_stream_plays_as_live_but_is_not_on_air() {
        let dvr = json!({ "videoDetails": { "isPostLiveDvr": true } });
        assert!(is_live_response(&dvr));
        assert!(!is_on_air(&dvr));
        let streamability = json!({ "playabilityStatus": { "liveStreamability": {} } });
        assert!(is_live_response(&streamability));
        assert!(!is_on_air(&streamability));
    }

    #[test]
    fn a_stream_on_air_has_no_length_and_an_upload_keeps_its_own() {
        let on_air = basics_from_player(&json!({
            "videoDetails": { "isLive": true, "lengthSeconds": "121601512", "channelId": "UC1" }
        }));
        assert!(on_air.is_live);
        assert_eq!(on_air.duration_seconds, None);
        let upload = basics_from_player(&json!({ "videoDetails": { "lengthSeconds": "213" } }));
        assert!(!upload.is_live);
        assert_eq!(upload.duration_seconds, Some(213));
    }

    #[test]
    fn either_field_means_on_air() {
        assert!(is_on_air(&json!({ "videoDetails": { "isLive": true } })));
        assert!(is_on_air(
            &json!({ "microformat": { "playerMicroformatRenderer": {
            "liveBroadcastDetails": { "isLiveNow": true }
        } } })
        ));
        assert!(!is_on_air(
            &json!({ "microformat": { "playerMicroformatRenderer": {
            "liveBroadcastDetails": { "isLiveNow": false }
        } } })
        ));
    }

    #[test]
    fn a_manifest_beside_adaptive_formats_needs_a_live_signal() {
        let vod = json!({ "streamingData": {
            "hlsManifestUrl": "https://manifest",
            "adaptiveFormats": [adaptive("video/mp4; codecs=\"avc1\"", None)]
        } });
        assert!(
            !has_live_manifest(&vod),
            "VISIONOS sends HLS for plain videos too"
        );
        let mut live = vod.clone();
        live["videoDetails"] = json!({ "isLive": true });
        assert!(has_live_manifest(&live));
        let mut dvr = vod.clone();
        dvr["videoDetails"] = json!({ "isPostLiveDvr": true });
        assert!(has_live_manifest(&dvr));
        let manifest_only = json!({ "streamingData": { "hlsManifestUrl": "https://manifest" } });
        assert!(has_live_manifest(&manifest_only));
    }
}

// Live checks of the client ladder against YouTube. Ignored by default; run with:
//   FLOW_LADDER_VIDEO=eWKY0OnPByg cargo test --lib ladder_live -- --ignored --nocapture
#[cfg(test)]
mod ladder_live {
    use super::*;
    use crate::streaming::sabr::engine::SabrEngine;

    fn video_id() -> String {
        std::env::var("FLOW_LADDER_VIDEO").unwrap_or_else(|_| "eWKY0OnPByg".to_string())
    }

    fn fresh_client() -> InnertubeClient {
        InnertubeClient::new()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "hits the network"]
    async fn ladder_live_cold_start_resolves() {
        let client = fresh_client();
        let info = client
            .get_stream_info(&video_id(), StreamUse::Watch, false)
            .await
            .expect("a cold start must resolve");
        println!(
            "variants={} audio={} sabr_available={:?}",
            info.variants.len(),
            info.audio_tracks.len(),
            info.sabr.as_ref().map(|sabr| sabr.available)
        );
        assert!(
            info.variants.iter().any(|variant| variant.is_playable)
                || info.sabr.as_ref().is_some_and(|sabr| sabr.available)
        );
    }

    /// The proxy swaps a refused `VISIONOS` link for `TV_TIZEN`'s link to the same itag, `lmt` and
    /// `clen`, which only works while both clients are handed the same encodes.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "hits the network + nsig sidecar + remote signature decoder"]
    async fn swap_twins_live() {
        let client = fresh_client();
        let video_id = video_id();
        let visitor_data = client.fetch_visitor_data().await;
        let mut files = Vec::new();
        for candidate in [&clients::VISIONOS, &clients::TV_TIZEN] {
            let ClientOutcome::Won(attempt) = client
                .attempt_client(&video_id, candidate, visitor_data.as_deref())
                .await
            else {
                panic!("{} did not resolve {video_id}", candidate.name);
            };
            let formats = attempt.response["streamingData"]["adaptiveFormats"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            files.push(
                formats
                    .iter()
                    .map(|format| {
                        (
                            format["itag"].as_u64().unwrap_or_default(),
                            format["lastModified"]
                                .as_str()
                                .unwrap_or_default()
                                .to_string(),
                            format["contentLength"]
                                .as_str()
                                .unwrap_or_default()
                                .to_string(),
                        )
                    })
                    .collect::<std::collections::HashSet<_>>(),
            );
        }
        let shared = files[0].intersection(&files[1]).count();
        println!(
            "VISIONOS {} files, TV_TIZEN {} files, {shared} identical",
            files[0].len(),
            files[1].len()
        );
        assert!(shared > 0, "no file is served to both clients");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "hits the network + botguard + nsig sidecars"]
    async fn ladder_live_each_client() {
        let _ = tracing_subscriber::fmt()
            .with_max_level(tracing::Level::DEBUG)
            .with_test_writer()
            .try_init();
        let client = fresh_client();
        let video_id = video_id();
        let visitor_data = client.fetch_visitor_data().await;
        for candidate in PLAYER_CLIENT_LADDER {
            let outcome = client
                .attempt_client(&video_id, candidate, visitor_data.as_deref())
                .await;
            let verdict = match &outcome {
                ClientOutcome::Won(_) => "playable".to_string(),
                ClientOutcome::Refused(refusal) => {
                    format!("refused: {}", map_playability_error(&refusal.playability))
                }
                ClientOutcome::Unusable => "unusable".to_string(),
                ClientOutcome::Blocked(message) => format!("blocked: {message}"),
            };
            println!("{:<16} {:<9} {verdict}", candidate.name, candidate.version);

            // A web client's win is a SABR session; prove media flows from it.
            let ClientOutcome::Won(attempt) = outcome else {
                continue;
            };
            if !candidate.is_web_sabr() {
                continue;
            }
            let (_, descriptor) = build_sabr_metadata(
                &attempt.response,
                &video_id,
                attempt.visitor_data.clone(),
                attempt.po_token.clone(),
                candidate,
            );
            let descriptor = descriptor.expect("a web win carries a SABR session");
            let video = descriptor
                .formats
                .iter()
                .position(|format| !format.is_audio)
                .expect("a video format");
            let after_the_head = descriptor.formats[video].head_len;
            let engine = SabrEngine::start(video_id.clone(), &descriptor, None);
            let first = engine.read(video, after_the_head).await;
            engine.cancel();
            assert!(first.is_ok(), "{} SABR must deliver media", candidate.name);
        }
    }
}

#[cfg(test)]
mod remote_signing {
    use super::*;
    use serde_json::json;

    fn start_ad(skip_offset: &Value) -> Value {
        json!({ "adPlacementRenderer": {
            "config": { "adPlacementConfig": { "kind": "AD_PLACEMENT_KIND_START" } },
            "renderer": { "instreamVideoAdRenderer": { "skipOffsetMilliseconds": skip_offset } }
        }})
    }

    #[test]
    fn a_start_ad_holds_the_streams_for_most_of_its_skip_offset() {
        assert_eq!(
            preroll_wait(&json!([start_ad(&json!(5000))])),
            Duration::from_millis(4000)
        );
        assert_eq!(
            preroll_wait(&json!([start_ad(&json!("5000"))])),
            Duration::from_millis(4000)
        );
        assert_eq!(
            preroll_wait(&json!([start_ad(&json!(60000))])),
            Duration::from_secs(8)
        );
        // An unskippable ad says no offset, so the full cap applies.
        assert_eq!(
            preroll_wait(&json!([start_ad(&Value::Null)])),
            Duration::from_secs(8)
        );
    }

    #[test]
    fn the_tallest_video_format_counts_with_or_without_a_url() {
        let streaming = json!({
            "formats": [{ "mimeType": "video/mp4", "height": 360, "url": "https://a" }],
            "adaptiveFormats": [
                { "mimeType": "video/webm", "height": 1080 },
                { "mimeType": "audio/webm", "height": 4320 }
            ]
        });
        assert_eq!(max_video_height(&streaming), 1080);
        assert_eq!(max_video_height(&Value::Null), 0);
    }

    #[test]
    fn a_short_is_portrait_or_square_and_three_minutes_at_most() {
        let frame = |width: u64, height: u64| {
            json!({ "adaptiveFormats": [
                { "mimeType": "audio/mp4" },
                { "mimeType": "video/mp4", "width": width, "height": height }
            ]})
        };
        assert_eq!(is_short_by_frame(&frame(1080, 1920), Some(170)), Some(true));
        assert_eq!(is_short_by_frame(&frame(720, 720), Some(45)), Some(true));
        assert_eq!(is_short_by_frame(&frame(1920, 1080), Some(45)), Some(false));
        assert_eq!(
            is_short_by_frame(&frame(1080, 1920), Some(181)),
            Some(false)
        );
        assert_eq!(is_short_by_frame(&frame(1080, 1920), None), None);
        assert_eq!(is_short_by_frame(&Value::Null, Some(45)), None);
    }

    #[test]
    fn only_start_ads_hold_the_streams() {
        let mid_roll = json!({ "adPlacementRenderer": {
            "config": { "adPlacementConfig": { "kind": "AD_PLACEMENT_KIND_MILLISECONDS" } }
        }});
        assert_eq!(preroll_wait(&json!([mid_roll])), Duration::ZERO);
        assert_eq!(preroll_wait(&Value::Null), Duration::ZERO);
    }

    #[test]
    fn a_signed_format_becomes_a_url_with_its_signature_and_solved_n() {
        let format = json!({
            "signatureCipher": "s=SIGNED&sp=sig&url=https%3A%2F%2Frr1.googlevideo.com%2Fvideoplayback%3Fitag%3D251%26n%3Draw%26expire%3D9"
        });
        let cipher = signed_format(&format).expect("cipher parses");
        assert_eq!(cipher.signature, "SIGNED");
        assert_eq!(cipher.parameter, "sig");
        let signed = cipher.signed_url("plain").expect("base URL parses");
        let solved_n = HashMap::from([("raw".to_string(), "solved".to_string())]);
        let url = with_solved_n(&signed, &solved_n).expect("n was solved");
        assert_eq!(
            url,
            "https://rr1.googlevideo.com/videoplayback?itag=251&n=solved&expire=9&sig=plain"
        );
        assert!(remote_decoder::was_solved(&url));
    }

    #[test]
    fn a_url_whose_n_was_not_solved_is_left_alone() {
        let url = "https://rr1.googlevideo.com/videoplayback?n=raw";
        assert!(with_solved_n(url, &HashMap::new()).is_none());
        let plain = "https://rr1.googlevideo.com/videoplayback?itag=18";
        assert_eq!(
            with_solved_n(plain, &HashMap::new()).as_deref(),
            Some(plain)
        );
        let format = json!({ "signatureCipher": "s=SIGNED&url=https%3A%2F%2Frr1.googlevideo.com%2Fvideoplayback" });
        assert_eq!(
            signed_format(&format).expect("cipher parses").parameter,
            "signature"
        );
    }
}

#[cfg(test)]
mod keyword_tag_tests {
    use super::*;

    #[test]
    fn keyword_tags_keep_the_uploaders_order_without_repeats_or_blanks() {
        let details = serde_json::json!({ "keywords": ["b", "a", "b", "  ", " c "] });
        assert_eq!(keyword_tags(&details), ["b", "a", "c"]);
        assert!(keyword_tags(&Value::Null).is_empty());
    }
}

#[cfg(test)]
mod projection_tests {
    use super::stream_projection;
    use serde_json::json;

    #[test]
    fn a_360_video_is_equirectangular_even_beside_rectangular_formats() {
        let data = json!({ "adaptiveFormats": [
            { "mimeType": "video/mp4; codecs=\"avc1\"", "projectionType": "RECTANGULAR" },
            { "mimeType": "video/webm; codecs=\"vp9\"", "projectionType": "EQUIRECTANGULAR" },
            { "mimeType": "audio/mp4", "projectionType": "EQUIRECTANGULAR_THREED_TOP_BOTTOM" },
        ]});
        assert_eq!(stream_projection(&data).as_deref(), Some("equirectangular"));
    }

    #[test]
    fn stereo_top_bottom_is_its_own_layout() {
        let data = json!({ "formats": [
            { "mimeType": "video/mp4", "projectionType": "EQUIRECTANGULAR_THREED_TOP_BOTTOM" },
        ]});
        assert_eq!(
            stream_projection(&data).as_deref(),
            Some("equirectangular_top_bottom")
        );
    }

    #[test]
    fn flat_and_cube_map_videos_have_none() {
        let flat = json!({ "adaptiveFormats": [{ "mimeType": "video/mp4", "projectionType": "RECTANGULAR" }] });
        let mesh =
            json!({ "adaptiveFormats": [{ "mimeType": "video/mp4", "projectionType": "MESH" }] });
        assert_eq!(stream_projection(&flat), None);
        assert_eq!(stream_projection(&mesh), None);
        assert_eq!(stream_projection(&json!({})), None);
    }
}

#[cfg(test)]
mod caption_translation_tests {
    use super::*;
    use serde_json::json;

    const BASE_URL: &str = "https://www.youtube.com/api/timedtext?v=x&lang=en";

    fn track(language: &str, kind: Option<&str>, url: &str) -> Value {
        let mut track = json!({
            "baseUrl": url,
            "languageCode": language,
            "isTranslatable": true,
        });
        if let Some(kind) = kind {
            track["kind"] = json!(kind);
        }
        track
    }

    fn translated_url(tracks: &[Value]) -> String {
        let response = json!({ "captions": { "playerCaptionsTracklistRenderer": {
            "captionTracks": tracks,
            "translationLanguages": [{ "languageCode": "ar", "languageName": { "simpleText": "Arabic" } }],
        } } });
        let translated = collect_caption_tracks(&response)
            .into_iter()
            .find(|caption| caption.is_translation)
            .expect("an Arabic translation is offered");
        assert!(translated.url.contains("tlang=ar"));
        translated.url
    }

    #[test]
    fn the_speech_track_is_translated_before_an_authored_one_as_youtubes_apps_do() {
        let url = translated_url(&[
            track("en", None, BASE_URL),
            track("en", Some("asr"), &format!("{BASE_URL}&kind=asr")),
        ]);
        assert!(
            url.contains("kind=asr"),
            "the asr track should be the source: {url}"
        );
        assert!(url.contains("fmt=vtt"));
    }

    #[test]
    fn an_auto_dub_transcript_is_not_the_translation_source() {
        let url = translated_url(&[
            track(
                "de",
                Some("asr"),
                &format!("{BASE_URL}&kind=asr&variant=timing-optimized"),
            ),
            track("en", Some("asr"), &format!("{BASE_URL}&kind=asr")),
        ]);
        assert!(!url.contains("variant=timing-optimized"), "{url}");
    }

    #[test]
    fn an_authored_track_is_the_source_when_only_a_dub_transcript_speaks() {
        let url = translated_url(&[
            track(
                "de",
                Some("asr"),
                &format!("{BASE_URL}&kind=asr&variant=timing-optimized"),
            ),
            track("en", None, &format!("{BASE_URL}&name=authored")),
        ]);
        assert!(url.contains("name=authored"), "{url}");
    }

    #[test]
    fn an_authored_only_source_is_still_asked_for_as_vtt() {
        let url = translated_url(&[track("en", None, BASE_URL)]);
        assert!(url.contains("fmt=vtt"));
        assert!(!url.contains("fmt=srv3"));
    }
}

#[cfg(test)]
mod video_channel_tests {
    use super::*;
    use serde_json::json;

    fn owner(id: Option<&str>, name: Option<&str>) -> watch_next::WatchOwner {
        watch_next::WatchOwner {
            channel_id: id.map(ToOwned::to_owned),
            name: name.map(ToOwned::to_owned),
            ..Default::default()
        }
    }

    #[test]
    fn the_watch_page_owner_beats_a_hidden_channel_in_the_player_response() {
        let details = json!({ "author": "CamilaCabelloVEVO", "channelId": "UCvevo" });
        let (name, id) = video_channel(&details, &owner(Some("UCreal"), Some("Camila Cabello")));
        assert_eq!(name, "Camila Cabello");
        assert_eq!(id.as_deref(), Some("UCreal"));
    }

    #[test]
    fn a_nameless_owner_keeps_its_id_and_borrows_the_author() {
        let details = json!({ "author": "Camila Cabello", "channelId": "UCvevo" });
        let (name, id) = video_channel(&details, &owner(Some("UCreal"), None));
        assert_eq!(name, "Camila Cabello");
        assert_eq!(id.as_deref(), Some("UCreal"));
    }

    #[test]
    fn the_player_response_stands_in_without_a_watch_page_owner() {
        let details = json!({ "author": "Rick Astley", "channelId": "UCuAXFkgsw1L7xaCfnd5JJOw" });
        let (name, id) = video_channel(&details, &owner(None, None));
        assert_eq!(name, "Rick Astley");
        assert_eq!(id.as_deref(), Some("UCuAXFkgsw1L7xaCfnd5JJOw"));

        let (name, id) = video_channel(&Value::Null, &owner(Some("UCreal"), Some("Real")));
        assert_eq!((name.as_str(), id.as_deref()), ("Real", Some("UCreal")));
    }
}
