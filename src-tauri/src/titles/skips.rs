//! Where a movie's or episode's intro, recap and credits are, for the player's skip button:
//! `AniSkip` for anime (by MAL id and the episode within its cour), `TheIntroDB` for everything
//! else and as a fallback. Optional data: any failure gives no marks. Answers are cached a day.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::anilist::{ENDPOINT, graphql};
use super::id::TitleId;
use super::media::media_for;
use super::tmdb::Tmdb;
use crate::db::titles as store;
use crate::errors::AppResult;

const ANISKIP: &str = "https://api.aniskip.com/v2/skip-times";
const INTRODB: &str = "https://api.theintrodb.org/v2/media";
const TIMEOUT: Duration = Duration::from_secs(8);
const CACHE_FOR_SECS: i64 = 24 * 3_600;
const MAL_CACHE_SECS: i64 = 30 * 24 * 3_600;
/// Marks this much past the stream's end belong to another cut of the episode.
const LENGTH_SLACK_MS: u64 = 5_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SkipKind {
    Intro,
    Recap,
    Credits,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkipMark {
    pub kind: SkipKind,
    pub start_ms: u64,
    /// `None` runs to the end (credits).
    pub end_ms: Option<u64>,
}

#[derive(Deserialize)]
struct Interval {
    #[serde(rename = "startTime")]
    start: f64,
    #[serde(rename = "endTime")]
    end: f64,
}

#[derive(Deserialize)]
struct AniSkipResult {
    interval: Interval,
    #[serde(rename = "skipType")]
    kind: String,
}

#[derive(Deserialize)]
struct AniSkipReply {
    #[serde(default)]
    found: bool,
    #[serde(default)]
    results: Vec<AniSkipResult>,
}

#[derive(Deserialize)]
struct Range {
    start_ms: Option<u64>,
    end_ms: Option<u64>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct IntroDbReply {
    intro: Vec<Range>,
    recap: Vec<Range>,
    credits: Vec<Range>,
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn ms(seconds: f64) -> u64 {
    (seconds.max(0.0) * 1000.0).round() as u64
}

fn aniskip_marks(body: &str) -> Vec<SkipMark> {
    let Ok(reply) = serde_json::from_str::<AniSkipReply>(body) else {
        return Vec::new();
    };
    if !reply.found {
        return Vec::new();
    }
    reply
        .results
        .into_iter()
        .filter_map(|r| {
            let kind = match r.kind.as_str() {
                "op" | "mixed-op" => SkipKind::Intro,
                "ed" | "mixed-ed" => SkipKind::Credits,
                "recap" => SkipKind::Recap,
                _ => return None,
            };
            (r.interval.end > r.interval.start).then(|| SkipMark {
                kind,
                start_ms: ms(r.interval.start),
                end_ms: Some(ms(r.interval.end)),
            })
        })
        .collect()
}

fn introdb_marks(body: &str) -> Vec<SkipMark> {
    let Ok(reply) = serde_json::from_str::<IntroDbReply>(body) else {
        return Vec::new();
    };
    [
        (SkipKind::Intro, reply.intro),
        (SkipKind::Recap, reply.recap),
        (SkipKind::Credits, reply.credits),
    ]
    .into_iter()
    .flat_map(|(kind, ranges)| {
        ranges.into_iter().filter_map(move |r| {
            let start_ms = r.start_ms.unwrap_or(0);
            // Only credits may run to the end; an open intro or recap says nothing.
            let end_ms = match (kind, r.end_ms) {
                (_, Some(end)) if end > start_ms => Some(end),
                (SkipKind::Credits, None) => None,
                _ => return None,
            };
            Some(SkipMark {
                kind,
                start_ms,
                end_ms,
            })
        })
    })
    .collect()
}

/// Leaves out marks that don't fit the stream playing (another cut of the episode), then keeps
/// the first of each kind: both services list their best-voted submission first.
fn fitting(marks: Vec<SkipMark>, duration_ms: Option<u64>) -> Vec<SkipMark> {
    let length = duration_ms.filter(|d| *d > 0);
    let mut kept: Vec<SkipMark> = Vec::new();
    for mark in marks {
        let fits = length.is_none_or(|length| {
            mark.start_ms < length
                && mark
                    .end_ms
                    .is_none_or(|end| end <= length + LENGTH_SLACK_MS)
        });
        if fits && !kept.iter().any(|k| k.kind == mark.kind) {
            kept.push(mark);
        }
    }
    kept
}

/// The JSON at `url`, from the cache while fresh; `None` on any failure.
async fn cached_get(pool: &SqlitePool, url: &str) -> Option<String> {
    cached_get_for(pool, url, CACHE_FOR_SECS).await
}

/// The JSON at `url`, from the cache while younger than `fresh_secs`; `None` on any failure.
pub(super) async fn cached_get_for(
    pool: &SqlitePool,
    url: &str,
    fresh_secs: i64,
) -> Option<String> {
    let now = chrono::Utc::now().timestamp();
    if let Ok(Some(hit)) = store::cache_get(pool, url).await
        && now - hit.fetched_at < fresh_secs
    {
        return Some(hit.body);
    }
    let response = crate::api::http::shared_client()
        .get(url)
        .timeout(TIMEOUT)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .ok()?;
    // Both services answer 404 for an episode nobody marked; that is an answer worth keeping.
    let status = response.status().as_u16();
    let body = if status == 404 {
        "{}".to_string()
    } else if response.status().is_success() {
        response.text().await.ok()?
    } else {
        return None;
    };
    let _ = store::cache_put(pool, url, &body, None, now).await;
    Some(body)
}

#[derive(Deserialize)]
struct MalMedia {
    #[serde(rename = "idMal")]
    id_mal: Option<u64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct MalData {
    media: Option<MalMedia>,
}

#[derive(Deserialize)]
struct MalReply {
    data: Option<MalData>,
}

pub(super) async fn mal_id(pool: &SqlitePool, anilist: u64) -> Option<u64> {
    let body = serde_json::json!({
        "query": "query ($id: Int) { Media(id: $id, type: ANIME) { idMal } }",
        "variables": { "id": anilist },
    });
    let text = graphql(
        pool,
        &format!("{ENDPOINT}#mal/{anilist}"),
        MAL_CACHE_SECS,
        &body,
    )
    .await
    .ok()?;
    serde_json::from_str::<MalReply>(&text)
        .ok()?
        .data?
        .media?
        .id_mal
}

/// Skip marks for a movie or episode, best source first; empty when nobody marked it.
pub async fn marks(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    id: TitleId,
    duration_ms: Option<u64>,
) -> AppResult<Vec<SkipMark>> {
    let (media, _) = media_for(tmdb, pool, id).await?;
    if let (Some(anilist), Some(episode)) = (media.anilist, media.anilist_episode)
        && let Some(mal) = mal_id(pool, anilist).await
    {
        let length = duration_ms.map_or(0, |d| d / 1000);
        let url = format!(
            "{ANISKIP}/{mal}/{episode}?types[]=op&types[]=ed&types[]=recap&types[]=mixed-op&types[]=mixed-ed&episodeLength={length}"
        );
        if let Some(body) = cached_get(pool, &url).await {
            let found = fitting(aniskip_marks(&body), duration_ms);
            if !found.is_empty() {
                return Ok(found);
            }
        }
    }
    let url = match id {
        TitleId::Movie(tmdb) => format!("{INTRODB}?tmdb_id={tmdb}"),
        TitleId::Episode {
            show,
            season,
            episode,
        } => format!("{INTRODB}?tmdb_id={show}&season={season}&episode={episode}"),
        TitleId::Show(_) => return Ok(Vec::new()),
    };
    Ok(cached_get(pool, &url)
        .await
        .map(|body| fitting(introdb_marks(&body), duration_ms))
        .unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aniskip_openings_and_endings_become_intro_and_credits() {
        let marks = aniskip_marks(
            r#"{"found":true,"results":[
                {"interval":{"startTime":3.221,"endTime":93.221},"skipType":"op"},
                {"interval":{"startTime":1417.135,"endTime":1507.135},"skipType":"ed"},
                {"interval":{"startTime":5,"endTime":5},"skipType":"recap"},
                {"interval":{"startTime":1,"endTime":2},"skipType":"preview"}
            ]}"#,
        );
        assert_eq!(
            marks,
            [
                SkipMark {
                    kind: SkipKind::Intro,
                    start_ms: 3_221,
                    end_ms: Some(93_221)
                },
                SkipMark {
                    kind: SkipKind::Credits,
                    start_ms: 1_417_135,
                    end_ms: Some(1_507_135)
                }
            ]
        );
        assert!(aniskip_marks(r#"{"found":false,"results":[]}"#).is_empty());
    }

    #[test]
    fn introdb_credits_may_run_to_the_end_but_intros_may_not() {
        let marks = introdb_marks(
            r#"{"intro":[{"start_ms":435985,"end_ms":535607},{"start_ms":10,"end_ms":null}],"credits":[{"start_ms":3629912,"end_ms":null}]}"#,
        );
        assert_eq!(
            marks.iter().map(|m| (m.kind, m.end_ms)).collect::<Vec<_>>(),
            [(SkipKind::Intro, Some(535_607)), (SkipKind::Credits, None)]
        );
        assert!(introdb_marks("{}").is_empty());
    }

    #[test]
    fn marks_past_the_streams_end_are_another_cut() {
        let mark = |start_ms, end_ms| SkipMark {
            kind: SkipKind::Intro,
            start_ms,
            end_ms,
        };
        let kept = fitting(
            vec![
                mark(1_000, Some(90_000)),
                mark(1_000, Some(3_000_000)),
                mark(2_000_000, None),
            ],
            Some(1_500_000),
        );
        assert_eq!(kept, [mark(1_000, Some(90_000))]);
        // A second submission of the same kind is left out.
        assert_eq!(
            fitting(vec![mark(1, Some(2)), mark(5, Some(9))], None),
            [mark(1, Some(2))]
        );
    }
}
