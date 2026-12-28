//! Daily Mixes — Spotify-style auto-playlists built locally by clustering the user's
//! favorite artists on the **co-occurrence graph** (artists they actually listen to
//! together), then handing each cluster's representative tracks to the frontend to fill
//! out via YouTube Music's related endpoint. No genre taxonomy, no backend, no models —
//! the structure comes from the user's own listening.

use std::collections::HashSet;

use serde::Serialize;

use super::model::{MusicBrain, pair_key};
use super::rank::base_level_activation;

/// How many top artists are eligible to anchor/join a mix.
const MAX_CANDIDATE_ARTISTS: usize = 25;
/// Max artists pulled into one cluster (anchor + neighbors).
const CLUSTER_MAX_ARTISTS: usize = 5;
/// Minimum co-occurrence weight for a neighbor to join a cluster.
const MIN_COOC_WEIGHT: f64 = 1.0;
/// Milliseconds per calendar day — mixes stay stable within one day and rotate on the next.
const DAY_MS: u64 = 86_400_000;
/// Top tracks per artist eligible to rotate as daily seeds.
const MAX_ARTIST_SEED_POOL: usize = 6;

/// Deterministic 64-bit hash mixing the calendar day with a key so each day picks a fresh
/// ordering while remaining stable for the rest of that day.
fn daily_hash(day_index: u64, key: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325 ^ day_index.wrapping_mul(0x9e3779b97f4a7c15);
    for b in key.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x100000001b3);
    }
    // SplitMix64 finalizer for uniform distribution across adjacent day indices.
    h ^= h >> 30;
    h = h.wrapping_mul(0xbf58476d1ce4e5b9);
    h ^= h >> 27;
    h = h.wrapping_mul(0x94d049bb133111eb);
    h ^ (h >> 31)
}

/// Deterministic float in `[0.0, 1.0)` derived from `(day_index, key)`.
fn daily_unit(day_index: u64, key: &str) -> f64 {
    let bits = daily_hash(day_index, key) >> 11;
    (bits as f64) / ((1u64 << 53) as f64)
}

/// A mix the frontend can realize: a display label plus seed track ids to expand.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyMixSeed {
    pub label: String,
    pub seed_track_ids: Vec<String>,
}

/// Clusters the user's favorite artists on the co-occurrence graph and returns up to
/// `max_mixes` seed sets. Empty until there is enough cross-session listening to form a
/// co-occurrence graph (so new users simply don't get this shelf).
pub fn daily_mixes(
    brain: &MusicBrain,
    now_ms: u64,
    max_mixes: usize,
    seeds_per_mix: usize,
) -> Vec<DailyMixSeed> {
    if brain.artist_cooc.is_empty() || brain.track_meta.is_empty() {
        return Vec::new();
    }

    // Only artists we hold at least one seed track for can anchor a mix.
    let artists_with_tracks: HashSet<&str> = brain
        .track_meta
        .values()
        .map(|m| m.artist_key.as_str())
        .filter(|k| !k.is_empty())
        .collect();

    let day_index = now_ms / DAY_MS;

    let raw_candidates: Vec<String> = brain
        .top_artists(MAX_CANDIDATE_ARTISTS)
        .into_iter()
        .map(|(k, _)| k)
        .filter(|k| artists_with_tracks.contains(k.as_str()))
        // Never seed a Daily Mix from a hard-blocked artist.
        .filter(|k| !brain.is_artist_blocked(k))
        .collect();

    // Rotate anchor priority daily while keeping top-affinity artists prominent.
    let mut scored_candidates: Vec<(String, f64)> = raw_candidates
        .into_iter()
        .enumerate()
        .map(|(rank, artist)| {
            let rank_score = 1.0 / (1.0 + (rank as f64) * 0.25);
            let jitter = 0.55 + 0.90 * daily_unit(day_index, &artist);
            (artist, rank_score * jitter)
        })
        .collect();
    scored_candidates.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.0.cmp(&b.0))
    });
    let candidates: Vec<String> = scored_candidates.into_iter().map(|(k, _)| k).collect();

    let mut assigned: HashSet<String> = HashSet::new();
    let mut mixes: Vec<DailyMixSeed> = Vec::new();

    for anchor in &candidates {
        if mixes.len() >= max_mixes {
            break;
        }
        if assigned.contains(anchor) {
            continue;
        }
        assigned.insert(anchor.clone());

        // Pull in the anchor's strongest co-occurring (still-unassigned) neighbors with mild
        // daily variation so clusters stay cohesive yet fresh each day.
        let mut neighbors: Vec<(String, f64)> = candidates
            .iter()
            .filter(|c| c.as_str() != anchor.as_str() && !assigned.contains(*c))
            .filter_map(|c| {
                brain
                    .artist_cooc
                    .get(&pair_key(anchor, c))
                    .filter(|w| **w >= MIN_COOC_WEIGHT)
                    .map(|w| {
                        let salt = format!("{anchor}|{c}");
                        let daily_weight = *w * (0.75 + 0.50 * daily_unit(day_index, &salt));
                        (c.clone(), daily_weight)
                    })
            })
            .collect();
        neighbors.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.0.cmp(&b.0))
        });

        let mut cluster = vec![anchor.clone()];
        for (neighbor, _) in neighbors.into_iter().take(CLUSTER_MAX_ARTISTS - 1) {
            assigned.insert(neighbor.clone());
            cluster.push(neighbor);
        }

        if cluster.len() < 2 {
            continue; // a "mix" needs at least two artists
        }

        // One seed track per cluster artist (rotated daily across its top-activated tracks),
        // labelled by the anchor's display name.
        let mut seeds: Vec<String> = Vec::new();
        let mut label = String::new();
        for artist in &cluster {
            if let Some((track_id, display)) =
                seed_track_for_artist_on_day(brain, artist, now_ms, day_index)
            {
                if label.is_empty() && !display.is_empty() {
                    label = display;
                }
                seeds.push(track_id);
                if seeds.len() >= seeds_per_mix {
                    break;
                }
            }
        }

        if seeds.is_empty() {
            continue;
        }
        if label.is_empty() {
            label = "Daily".to_string();
        }
        mixes.push(DailyMixSeed {
            label,
            seed_track_ids: seeds,
        });
    }

    mixes
}

/// Picks one of the artist's top-activated tracks deterministically for `day_index`, returned as
/// `(track_id, display_name)`.
fn seed_track_for_artist_on_day(
    brain: &MusicBrain,
    artist_key: &str,
    now_ms: u64,
    day_index: u64,
) -> Option<(String, String)> {
    let mut tracks: Vec<(String, String, f64)> = brain
        .track_meta
        .iter()
        .filter(|(_, m)| m.artist_key == artist_key)
        .map(|(id, m)| {
            (
                id.clone(),
                m.artist.clone(),
                base_level_activation(brain, id, now_ms),
            )
        })
        .collect();
    if tracks.is_empty() {
        return None;
    }
    tracks.sort_by(|a, b| {
        b.2.partial_cmp(&a.2)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.0.cmp(&b.0))
    });
    let pool_len = tracks.len().min(MAX_ARTIST_SEED_POOL);
    let pick = (daily_hash(day_index, artist_key) as usize) % pool_len;
    let (id, display, _) = tracks.swap_remove(pick);
    Some((id, display))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::music_brain::learn::{MusicSignal, apply_music_signal, newly_crossed};

    fn listen(brain: &mut MusicBrain, track: &str, artist: &str, display: &str, now: u64) {
        let sig = MusicSignal {
            track_id: track.to_string(),
            artist_key: artist.to_string(),
            genre: None,
            is_explicit_like: false,
            title: Some(format!("{display} song")),
            artist_display: Some(display.to_string()),
            thumbnail: None,
        };
        apply_music_signal(brain, &sig, &newly_crossed(0.0, 1.0), now, None);
    }

    #[test]
    fn empty_graph_yields_no_mixes() {
        let brain = MusicBrain::default();
        assert!(daily_mixes(&brain, 10_000, 4, 4).is_empty());
    }

    #[test]
    fn clusters_co_occurring_artists_into_a_mix() {
        let mut brain = MusicBrain::default();
        // Two artists the user plays and that co-occur in sessions.
        listen(&mut brain, "t_a", "artistA", "Artist A", 1_000);
        listen(&mut brain, "t_b", "artistB", "Artist B", 2_000);
        brain
            .artist_cooc
            .insert(pair_key("artistA", "artistB"), 4.0);

        let mixes = daily_mixes(&brain, 10_000, 4, 4);
        assert_eq!(mixes.len(), 1);
        let mix = &mixes[0];
        assert!(mix.seed_track_ids.len() >= 2);
        assert!(!mix.label.is_empty());
    }

    #[test]
    fn stays_stable_within_same_day_and_rotates_across_days() {
        let mut brain = MusicBrain::default();
        for (artist, display) in [
            ("artistA", "Artist A"),
            ("artistB", "Artist B"),
            ("artistC", "Artist C"),
            ("artistD", "Artist D"),
        ] {
            for idx in 0..4 {
                listen(
                    &mut brain,
                    &format!("{artist}_t{idx}"),
                    artist,
                    display,
                    1_000 + (idx as u64) * 500,
                );
            }
        }
        brain.artist_cooc.insert(pair_key("artistA", "artistB"), 5.0);
        brain.artist_cooc.insert(pair_key("artistA", "artistC"), 4.0);
        brain.artist_cooc.insert(pair_key("artistB", "artistD"), 4.0);
        brain.artist_cooc.insert(pair_key("artistC", "artistD"), 3.5);

        let day0_morning = 100 * DAY_MS + 3_600_000;
        let day0_evening = 100 * DAY_MS + 72_000_000;
        let first = daily_mixes(&brain, day0_morning, 3, 4);
        let same_day = daily_mixes(&brain, day0_evening, 3, 4);
        assert_eq!(
            first.iter().map(|m| (&m.label, &m.seed_track_ids)).collect::<Vec<_>>(),
            same_day.iter().map(|m| (&m.label, &m.seed_track_ids)).collect::<Vec<_>>()
        );

        let distinct_days: HashSet<Vec<String>> = (0..7)
            .map(|offset| {
                daily_mixes(&brain, (100 + offset) * DAY_MS + 3_600_000, 3, 4)
                    .into_iter()
                    .flat_map(|m| m.seed_track_ids)
                    .collect::<Vec<_>>()
            })
            .collect();
        assert!(
            distinct_days.len() > 1,
            "expected Daily Mix seeds to vary across days"
        );
    }
}
