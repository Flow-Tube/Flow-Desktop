//! Orders a title's streams: closest to the quality cap without going over, then the viewer's
//! language, the faster-starting format, and sources that have worked before.

use crate::media_ext::language::primary_language as primary;
use crate::media_ext::playback::{Fixes, Stream, StreamKind};

#[derive(Debug, Clone)]
pub struct Prefs {
    /// The tallest picture wanted; taller ones still play, ranked below.
    pub max_height: u32,
    /// Wanted audio languages, most wanted first (primary subtags): the title's original language,
    /// or the viewer's when they prefer dubs.
    pub audio: Vec<String>,
    /// Wanted subtitle languages, most wanted first.
    pub subtitles: Vec<String>,
    /// The first audio language is the title's original. Sites rarely label original audio,
    /// so an unlabelled stream is then more likely right than one labelled with a dub.
    pub prefer_original: bool,
    /// The speed playback last measured on this device, in bits per second, when known.
    pub connection_bps: Option<u64>,
}

/// A stream may use this share of the connection; the player keeps the same headroom when it
/// picks a starting quality (`bandwidth.ts`), so the buffer fills while it plays.
const CONNECTION_SHARE: f64 = 0.7;

/// The stream's estimated bitrate is more than the connection can carry with headroom.
#[allow(clippy::cast_precision_loss)]
pub fn too_heavy(bitrate: Option<u64>, prefs: &Prefs) -> bool {
    match (bitrate, prefs.connection_bps) {
        (Some(bitrate), Some(speed)) => bitrate as f64 > speed as f64 * CONNECTION_SHARE,
        _ => false,
    }
}

/// The weight of the first-choice language: a heavy stream in the viewer's language falls to an
/// unlabelled one's place, below the streams that fit in that language but above any in a
/// language the viewer doesn't want. It stays listed, since an estimate can be wrong.
pub fn heavy_penalty(heavy: bool) -> f64 {
    if heavy { -30.0 } else { 0.0 }
}

/// What the ranker knows about where a stream came from.
pub struct Origin {
    /// The provider's place in the user's order, 0 first.
    pub priority: usize,
    pub successes: i64,
    pub failures: i64,
    /// The list's advisory health is `blocked` or `error`.
    pub unhealthy: bool,
}

fn language_score(langs: impl Iterator<Item = String>, wanted: &[String]) -> Option<f64> {
    let langs: Vec<String> = langs.map(|l| primary(&l)).collect();
    if langs.is_empty() {
        return None;
    }
    #[allow(clippy::cast_precision_loss)]
    Some(
        wanted
            .iter()
            .position(|want| langs.contains(want))
            .map_or(-1.0, |rank| 1.0 / (rank as f64 + 1.0)),
    )
}

/// Places in the source order that still lower a stream's score.
const MAX_ORDER_STEPS: usize = 6;

/// Higher is better. Deterministic for equal inputs.
#[allow(clippy::cast_precision_loss)]
pub fn score(stream: &Stream, origin: &Origin, prefs: &Prefs) -> f64 {
    let cap = f64::from(prefs.max_height.max(144));
    let quality = stream.height.map_or(-12.0, |height| {
        let height = f64::from(height);
        if height <= cap {
            -40.0 * (cap - height) / cap
        } else {
            -15.0 - 20.0 * (height - cap) / cap
        }
    });
    let format = match stream.kind {
        StreamKind::Hls => 6.0,
        StreamKind::Mp4 => 4.0,
        // Remuxed on the fly: every segment is rebuilt, so a ready-made format goes first.
        StreamKind::Dash | StreamKind::Matroska => 2.0,
    };
    // An extra audio track in a language counts as that language (G29).
    let labelled: Vec<String> = stream
        .all_audio_langs()
        .iter()
        .map(|l| primary(l))
        .collect();
    let audio = match prefs.audio.iter().position(|want| labelled.contains(want)) {
        _ if labelled.is_empty() => {
            if prefs.prefer_original {
                10.0
            } else {
                0.0
            }
        }
        Some(0) => 30.0,
        Some(_) if prefs.prefer_original => 0.0,
        Some(rank) => 30.0 / (rank as f64 + 1.0),
        None => -10.0,
    };
    // Soft subtitle tracks and subtitles burned into the picture both count.
    let subtitles = language_score(
        stream
            .subtitles
            .iter()
            .filter_map(|s| s.lang.clone())
            .chain(stream.sub_langs.iter().cloned()),
        &prefs.subtitles,
    )
    .filter(|found| *found > 0.0)
    .map_or(0.0, |found| 8.0 * found);
    let rate =
        (origin.successes as f64 + 1.0) / ((origin.successes + origin.failures) as f64 + 2.0);
    let track_record = 20.0 * (rate - 0.5);
    // A tie-breaker: with dozens of sources, an uncapped place in the list would outweigh the
    // viewer's language and the picture.
    let order = -1.5 * origin.priority.min(MAX_ORDER_STEPS) as f64;
    let health = if origin.unhealthy { -10.0 } else { 0.0 };
    // Only separates equal heights: smaller files start and seek faster.
    let size = stream
        .size_bytes
        .map_or(0.0, |bytes| -(bytes as f64 / 1e9).min(20.0) * 0.1);
    quality + format + audio + subtitles + track_record + order + health + size
}

/// Below every stream that plays as it is. A retagged `hev1` stream starts, but `WebKit`'s
/// decoder fails on its RASL frames whenever playback begins or resumes mid-file, so it is a last
/// resort.
pub fn fixes_penalty(fixes: Fixes) -> f64 {
    if fixes.retag_hev1 { -60.0 } else { 0.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stream(height: Option<u32>, kind: &str, audio: &[&str]) -> Stream {
        serde_json::from_value(serde_json::json!({
            "url": "https://cdn.example/a", "kind": kind, "label": "x", "height": height, "audioLangs": audio
        }))
        .unwrap()
    }

    fn origin(priority: usize) -> Origin {
        Origin {
            priority,
            successes: 0,
            failures: 0,
            unhealthy: false,
        }
    }

    fn prefs() -> Prefs {
        Prefs {
            max_height: 1080,
            audio: vec!["it".into(), "en".into()],
            subtitles: vec!["it".into()],
            prefer_original: false,
            connection_bps: None,
        }
    }

    #[test]
    fn an_extra_audio_track_counts_as_its_language() {
        let mut german: Stream = serde_json::from_value(serde_json::json!({
            "url": "https://cdn.example/a", "kind": "hls", "label": "x", "height": 1080, "audioLangs": ["de"]
        }))
        .unwrap();
        let wants_english = Prefs {
            audio: vec!["en".into()],
            ..prefs()
        };
        let without = score(&german, &origin(0), &wants_english);
        german
            .audio_tracks
            .push(crate::media_ext::playback::AudioTrack {
                url: "https://cdn.example/eng.mp3".into(),
                lang: Some("en".into()),
            });
        assert!(score(&german, &origin(0), &wants_english) > without + 30.0);
    }

    #[test]
    fn the_cap_wins_over_taller_and_shorter_pictures() {
        let at_cap = score(&stream(Some(1080), "hls", &[]), &origin(0), &prefs());
        let over = score(&stream(Some(2160), "hls", &[]), &origin(0), &prefs());
        let under = score(&stream(Some(720), "hls", &[]), &origin(0), &prefs());
        assert!(at_cap > under && under > over, "{at_cap} {under} {over}");
        assert!(
            score(&stream(Some(1080), "hls", &[]), &origin(0), &prefs())
                > score(&stream(Some(1080), "dash", &[]), &origin(0), &prefs())
        );
    }

    #[test]
    fn the_viewers_language_beats_a_little_more_picture() {
        let italian = score(&stream(Some(720), "hls", &["it"]), &origin(0), &prefs());
        let japanese = score(&stream(Some(1080), "hls", &["ja"]), &origin(0), &prefs());
        let english = score(&stream(Some(720), "hls", &["en-US"]), &origin(0), &prefs());
        assert!(
            italian > english && english > japanese,
            "{italian} {english} {japanese}"
        );
    }

    #[test]
    fn the_original_audio_beats_a_dub_when_that_is_the_preference() {
        let original = Prefs {
            max_height: 1080,
            audio: vec!["ko".into(), "en".into()],
            subtitles: vec!["en".into()],
            prefer_original: true,
            connection_bps: None,
        };
        let korean = score(
            &stream(Some(720), "hls", &["ko", "en"]),
            &origin(0),
            &original,
        );
        let unlabelled = score(&stream(Some(1080), "hls", &[]), &origin(0), &original);
        let dub = score(&stream(Some(1080), "hls", &["en"]), &origin(0), &original);
        assert!(
            korean > dub && unlabelled > dub,
            "{korean} {unlabelled} {dub}"
        );
    }

    #[test]
    fn a_reliable_first_source_ranks_above_a_failing_later_one() {
        let s = stream(Some(1080), "hls", &[]);
        let good = Origin {
            successes: 20,
            ..origin(0)
        };
        let bad = Origin {
            failures: 20,
            unhealthy: true,
            ..origin(3)
        };
        assert!(score(&s, &good, &prefs()) > score(&s, &bad, &prefs()) + 20.0);
    }

    #[test]
    fn a_retagged_hevc_stream_comes_after_plain_ones() {
        let hevc = score(&stream(Some(1080), "dash", &["en"]), &origin(0), &prefs())
            + fixes_penalty(Fixes { retag_hev1: true });
        let plain = score(&stream(Some(360), "mp4", &[]), &origin(5), &prefs());
        assert!(plain > hevc, "{plain} {hevc}");
    }

    #[test]
    fn the_original_language_from_a_late_source_beats_a_dub_from_an_early_one() {
        let original = Prefs {
            max_height: 1080,
            audio: vec!["ko".into(), "en".into()],
            subtitles: vec!["en".into()],
            prefer_original: true,
            connection_bps: None,
        };
        let dub = score(
            &stream(Some(720), "hls", &["es-419"]),
            &origin(0),
            &original,
        );
        let korean = score(&stream(None, "hls", &["ko"]), &origin(30), &original);
        assert!(korean > dub, "{korean} {dub}");
    }

    #[test]
    fn a_stream_too_heavy_for_the_connection_falls_below_ones_that_fit() {
        let slow = Prefs {
            connection_bps: Some(2_000_000),
            ..prefs()
        };
        assert!(too_heavy(Some(3_800_000), &slow));
        assert!(!too_heavy(Some(1_200_000), &slow));
        // Nothing known: ranked as before.
        assert!(!too_heavy(None, &slow));
        assert!(!too_heavy(Some(3_800_000), &prefs()));
        let heavy =
            score(&stream(Some(1080), "hls", &["it"]), &origin(0), &slow) + heavy_penalty(true);
        let fits = score(&stream(Some(720), "hls", &["it"]), &origin(3), &slow);
        let unwanted = score(&stream(Some(1080), "hls", &["de"]), &origin(0), &slow);
        assert!(fits > heavy, "{fits} {heavy}");
        assert!(heavy > unwanted, "{heavy} {unwanted}");
    }
}
