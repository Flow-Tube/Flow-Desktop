//! Which anime episodes are filler or a recap, from `MyAnimeList`'s episode list through Jikan
//! (by the MAL id and the episode within its cour, as skip marks find them). Optional data: a
//! show that isn't anime, or any failure, gives no flags.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::media::episode_media;
use super::skips::{cached_get_for, mal_id};
use super::tmdb::Tmdb;
use crate::db::titles as store;
use crate::errors::AppResult;

const JIKAN: &str = "https://api.jikan.moe/v4/anime";
/// Jikan lists this many episodes a page.
const PAGE_SIZE: u32 = 100;
const ENDED_CACHE_SECS: i64 = 7 * 24 * 3_600;
const AIRING_CACHE_SECS: i64 = 24 * 3_600;
/// Jikan allows a few requests a second; pages it hasn't cached are asked one at a time.
const BETWEEN_PAGES: Duration = Duration::from_millis(400);
/// After Jikan fails to answer it is left alone this long, so Up next and autoplay don't wait on
/// a timeout for every anime; pages already cached are still read.
const REST_AFTER_FAILURE_SECS: i64 = 600;
static FAILED_AT: AtomicI64 = AtomicI64::new(i64::MIN);

const fn resting(failed_at: i64, now: i64) -> bool {
    now.saturating_sub(failed_at) < REST_AFTER_FAILURE_SECS
}

/// A page of Jikan's episode list: asked while Jikan is answering, else only from the cache.
async fn jikan_page(pool: &SqlitePool, url: &str, fresh: i64) -> Option<String> {
    let now = chrono::Utc::now().timestamp();
    if resting(FAILED_AT.load(Ordering::Relaxed), now) {
        return store::cache_get(pool, url)
            .await
            .ok()
            .flatten()
            .map(|hit| hit.body);
    }
    let body = cached_get_for(pool, url, fresh).await;
    if body.is_none() {
        FAILED_AT.store(now, Ordering::Relaxed);
    }
    body
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EpisodeFlag {
    Filler,
    Recap,
}

#[derive(Deserialize)]
struct JikanEpisode {
    mal_id: u32,
    #[serde(default)]
    filler: bool,
    #[serde(default)]
    recap: bool,
}

#[derive(Deserialize)]
struct JikanPage {
    #[serde(default)]
    data: Vec<JikanEpisode>,
}

/// Flagged episode numbers on one page of Jikan's list; filler wins over recap.
fn page_flags(body: &str) -> BTreeMap<u32, EpisodeFlag> {
    serde_json::from_str::<JikanPage>(body)
        .map(|page| {
            page.data
                .into_iter()
                .filter_map(|e| {
                    let flag = if e.filler {
                        EpisodeFlag::Filler
                    } else if e.recap {
                        EpisodeFlag::Recap
                    } else {
                        return None;
                    };
                    Some((e.mal_id, flag))
                })
                .collect()
        })
        .unwrap_or_default()
}

const fn page_of(episode: u32) -> u32 {
    episode.saturating_sub(1) / PAGE_SIZE + 1
}

/// The season's flagged episodes, by episode id; empty for a show that isn't anime.
pub async fn season_flags(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    show_id: u64,
    season: u32,
) -> AppResult<BTreeMap<String, EpisodeFlag>> {
    let show = tmdb.show(pool, show_id).await?;
    if !show.anime {
        return Ok(BTreeMap::new());
    }
    let episodes = tmdb.season(pool, show_id, season).await?.episodes;
    // Each episode's AniList entry and number in it; a season can span two cours.
    let mut wanted: BTreeMap<u64, Vec<(String, u32)>> = BTreeMap::new();
    for episode in &episodes {
        let media = episode_media(&show, season, episode.number);
        if let (Some(anilist), Some(number)) = (media.anilist, media.anilist_episode) {
            wanted
                .entry(anilist)
                .or_default()
                .push((episode.id.clone(), number));
        }
    }
    let fresh = if show.status == "Ended" || show.status == "Canceled" {
        ENDED_CACHE_SECS
    } else {
        AIRING_CACHE_SECS
    };
    let mut flags = BTreeMap::new();
    for (anilist, list) in wanted {
        let Some(mal) = mal_id(pool, anilist).await else {
            continue;
        };
        let pages: BTreeSet<u32> = list.iter().map(|(_, n)| page_of(*n)).collect();
        let mut found = BTreeMap::new();
        for (index, page) in pages.into_iter().enumerate() {
            if index > 0 {
                tokio::time::sleep(BETWEEN_PAGES).await;
            }
            let url = format!("{JIKAN}/{mal}/episodes?page={page}");
            if let Some(body) = jikan_page(pool, &url, fresh).await {
                found.extend(page_flags(&body));
            }
        }
        for (id, number) in list {
            if let Some(flag) = found.get(&number) {
                flags.insert(id, *flag);
            }
        }
    }
    Ok(flags)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_lists_its_filler_and_recap_episodes() {
        let flags = page_flags(
            r#"{"pagination":{"last_visible_page":3,"has_next_page":true},"data":[
                {"mal_id":25,"title":"A","filler":false,"recap":false},
                {"mal_id":26,"title":"B","filler":true,"recap":false},
                {"mal_id":27,"title":"C","filler":false,"recap":true},
                {"mal_id":28,"title":"D","filler":true,"recap":true},
                {"mal_id":29,"title":"E"}
            ]}"#,
        );
        assert_eq!(
            flags.into_iter().collect::<Vec<_>>(),
            [
                (26, EpisodeFlag::Filler),
                (27, EpisodeFlag::Recap),
                (28, EpisodeFlag::Filler)
            ]
        );
        assert!(page_flags("not json").is_empty());
        assert!(page_flags("{}").is_empty());
    }

    #[test]
    fn jikan_rests_ten_minutes_after_a_failure() {
        assert!(!resting(i64::MIN, 1_000));
        assert!(resting(1_000, 1_000));
        assert!(resting(1_000, 1_599));
        assert!(!resting(1_000, 1_600));
    }

    #[test]
    fn episodes_fall_on_pages_of_a_hundred() {
        assert_eq!(page_of(1), 1);
        assert_eq!(page_of(100), 1);
        assert_eq!(page_of(101), 2);
        assert_eq!(page_of(0), 1);
    }
}
