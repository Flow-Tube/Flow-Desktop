//! Matching a title from somewhere else (a source's browse row) to TMDB: by TMDB, `IMDb` or
//! `AniList` id first, then by name. A name match must agree on the title or the year; anything
//! less certain is left out rather than shown as the wrong title.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use sqlx::SqlitePool;

use super::model::{TitleKind, TitleSummary};
use super::tmdb::Tmdb;

/// What is known about a title before it is matched.
#[derive(Debug, Clone, Default)]
pub struct Reference {
    pub kind: Option<TitleKind>,
    pub title: String,
    pub alt_titles: Vec<String>,
    pub year: Option<u16>,
    pub tmdb: Option<u64>,
    pub imdb: Option<String>,
    pub anilist: Option<u64>,
}

const MAX_NAMES_TRIED: usize = 3;
const MAX_REMEMBERED: usize = 4_000;

/// Matches already made this session, including misses, so a row seen again costs nothing.
static MATCHES: LazyLock<Mutex<HashMap<String, Option<TitleSummary>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Letters and digits only, lower case: "Re:Zero - Starting Life" and "re zero starting life" agree.
pub fn normalized(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// The first result named like the reference, else the first one from the same year (±1).
pub fn best_result(reference: &Reference, results: &[TitleSummary]) -> Option<TitleSummary> {
    let names: Vec<String> = std::iter::once(&reference.title)
        .chain(&reference.alt_titles)
        .map(|n| normalized(n))
        .filter(|n| !n.is_empty())
        .collect();
    let is_named = |r: &TitleSummary| {
        names.contains(&normalized(&r.title)) || names.contains(&normalized(&r.original_title))
    };
    let same_year = |r: &TitleSummary| match (reference.year, r.year) {
        (Some(want), Some(have)) => want.abs_diff(have) <= 1,
        _ => false,
    };
    results
        .iter()
        .find(|r| is_named(r))
        .or_else(|| results.iter().find(|r| same_year(r)))
        .cloned()
}

fn key(reference: &Reference) -> String {
    format!(
        "{:?}|{}|{:?}|{:?}|{:?}|{:?}",
        reference.kind,
        normalized(&reference.title),
        reference.year,
        reference.tmdb,
        reference.imdb,
        reference.anilist
    )
}

async fn by_ids(tmdb: &Tmdb, pool: &SqlitePool, reference: &Reference) -> Option<TitleSummary> {
    if let (Some(number), Some(kind)) = (reference.tmdb, reference.kind) {
        let found = match kind {
            TitleKind::Movie => tmdb.movie(pool, number).await.map(|m| m.summary),
            TitleKind::Tv => tmdb.show(pool, number).await.map(|s| s.summary),
        };
        if let Ok(summary) = found {
            return Some(summary);
        }
    }
    if let Some(imdb) = reference.imdb.as_deref().filter(|i| i.starts_with("tt"))
        && let Ok(Some(found)) = tmdb.find(pool, "imdb_id", imdb).await
    {
        return Some(found);
    }
    let show = reference.anilist.and_then(super::anime::tvdb_for_anilist)?;
    tmdb.find(pool, "tvdb_id", &show.to_string())
        .await
        .ok()
        .flatten()
}

async fn by_name(tmdb: &Tmdb, pool: &SqlitePool, reference: &Reference) -> Option<TitleSummary> {
    let kind = reference.kind.unwrap_or(TitleKind::Tv);
    let names = std::iter::once(&reference.title)
        .chain(&reference.alt_titles)
        .filter(|n| !n.trim().is_empty());
    for name in names.take(MAX_NAMES_TRIED) {
        if let Ok(results) = tmdb.search_kind(pool, name, kind, None).await
            && let Some(found) = best_result(reference, &results)
        {
            return Some(found);
        }
    }
    None
}

/// The TMDB title a reference stands for, or `None` when nothing matches with confidence.
pub async fn match_title(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    reference: &Reference,
) -> Option<TitleSummary> {
    let key = key(reference);
    if let Some(known) = MATCHES
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get(&key)
    {
        return known.clone();
    }
    let found = match by_ids(tmdb, pool, reference).await {
        Some(found) => Some(found),
        None => by_name(tmdb, pool, reference).await,
    };
    let mut matches = MATCHES
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if matches.len() >= MAX_REMEMBERED {
        matches.clear();
    }
    matches.insert(key, found.clone());
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn summary(title: &str, original: &str, year: u16) -> TitleSummary {
        TitleSummary {
            id: "title:t1".into(),
            kind: TitleKind::Tv,
            tmdb: 1,
            title: title.into(),
            original_title: original.into(),
            year: Some(year),
            overview: String::new(),
            poster: None,
            backdrop: None,
            rating: None,
        }
    }

    #[test]
    fn a_name_match_beats_order_and_an_unrelated_result_is_left_out() {
        let reference = Reference {
            title: "Blue Box 2".into(),
            alt_titles: vec!["Ao no Hako 2".into()],
            year: Some(2026),
            ..Reference::default()
        };
        let results = [
            summary("Blue Lock", "Blue Lock", 2022),
            summary("Blue Box", "アオのハコ", 2024),
            summary("Ao no Hako 2", "アオのハコ 2", 2026),
        ];
        assert_eq!(
            best_result(&reference, &results).unwrap().title,
            "Ao no Hako 2"
        );
        let unrelated = Reference {
            title: "Tank Chair".into(),
            year: Some(2026),
            ..Reference::default()
        };
        assert!(best_result(&unrelated, &[summary("Tanks", "Tanks", 2010)]).is_none());
        assert_eq!(
            normalized("Re:Zero - Starting Life"),
            normalized("re zero starting life")
        );
    }
}
