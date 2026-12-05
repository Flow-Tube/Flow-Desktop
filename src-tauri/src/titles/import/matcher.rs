//! Finds each imported row on TMDB: by its ids first (TMDB, `IMDb`, `TheTVDB`, an anime's `AniList`
//! entry), then by name and year. A name match that agrees on both is sure; anything else is
//! offered as up to three candidates for the viewer to confirm (Q3).

use std::collections::HashMap;

use serde::Serialize;
use sqlx::SqlitePool;

use super::{ImportRow, RowKind};
use crate::titles::catalog::normalized;
use crate::titles::model::{TitleKind, TitleSummary};
use crate::titles::tmdb::Tmdb;

/// Rows looked up at once.
pub const AT_ONCE: usize = 6;
const CANDIDATES: usize = 3;

/// Where an imported row landed.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Matched {
    /// The row's place in the file's rows.
    pub row: usize,
    pub title: Option<TitleSummary>,
    pub sure: bool,
    /// For an unsure row: what it might be.
    pub candidates: Vec<TitleSummary>,
    /// One episode the row stands for (an `IMDb` episode).
    pub episode: Option<(u32, u32)>,
    /// An anime cour: its season in the show and how many of that season's episodes come first.
    pub cour: Option<(u32, u32)>,
}

/// Same name (either title) and a year at most one apart.
fn agrees(row: &ImportRow, found: &TitleSummary) -> bool {
    let wanted = normalized(&row.title);
    let named = !wanted.is_empty()
        && (normalized(&found.title) == wanted || normalized(&found.original_title) == wanted);
    let year = match (row.year, found.year) {
        (Some(want), Some(have)) => want.abs_diff(have) <= 1,
        (None, _) => true,
        _ => false,
    };
    named && year
}

fn kind_of(row: &ImportRow) -> TitleKind {
    match row.kind {
        Some(RowKind::Show | RowKind::Episode | RowKind::Anime { movie: false }) => TitleKind::Tv,
        _ => TitleKind::Movie,
    }
}

async fn by_tmdb(
    client: &Tmdb,
    pool: &SqlitePool,
    kind: TitleKind,
    id: u64,
) -> Option<TitleSummary> {
    match kind {
        TitleKind::Movie => client.movie(pool, id).await.ok().map(|m| m.summary),
        TitleKind::Tv => client.show(pool, id).await.ok().map(|s| s.summary),
    }
}

async fn by_name(client: &Tmdb, pool: &SqlitePool, row: &ImportRow, out: &mut Matched) {
    if row.title.is_empty() {
        return;
    }
    let kind = kind_of(row);
    let mut results = client
        .search_kind(pool, &row.title, kind, row.year)
        .await
        .unwrap_or_default();
    // Release years differ between sites; a search held to one year can miss.
    if results.is_empty() && row.year.is_some() {
        results = client
            .search_kind(pool, &row.title, kind, None)
            .await
            .unwrap_or_default();
    }
    if let Some(sure) = results.iter().find(|r| agrees(row, r)) {
        out.title = Some(sure.clone());
        out.sure = true;
        return;
    }
    out.candidates = results.into_iter().take(CANDIDATES).collect();
}

/// One row, with `anilist` the `AniList` ids of the file's `MyAnimeList` entries.
pub async fn match_row(
    client: &Tmdb,
    pool: &SqlitePool,
    index: usize,
    row: &ImportRow,
    anilist: &HashMap<u64, u64, impl std::hash::BuildHasher>,
) -> Matched {
    let mut out = Matched {
        row: index,
        ..Matched::default()
    };
    let kind = kind_of(row);
    if row.kind == Some(RowKind::Episode) {
        if let Some(imdb) = &row.ids.imdb
            && let Ok(Some((show, season, episode))) = client.find_episode(pool, imdb).await
            && let Some(found) = by_tmdb(client, pool, TitleKind::Tv, show).await
        {
            out.title = Some(found);
            out.sure = true;
            out.episode = Some((season, episode));
        }
        return out;
    }
    if let Some(id) = row.ids.tmdb
        && let Some(found) = by_tmdb(client, pool, kind, id).await
    {
        out.title = Some(found);
        out.sure = true;
        return out;
    }
    if let Some(imdb) = &row.ids.imdb
        && let Ok(Some(found)) = client.find(pool, "imdb_id", imdb).await
    {
        out.title = Some(found);
        out.sure = true;
        return out;
    }
    if let Some(RowKind::Anime { movie: false }) = row.kind {
        let entry = row
            .ids
            .anilist
            .or_else(|| row.ids.mal.and_then(|m| anilist.get(&m).copied()));
        if let Some((tvdb, season, before)) = entry.and_then(crate::titles::anime::anilist_position)
            && let Ok(Some(found)) = client.find(pool, "tvdb_id", &tvdb.to_string()).await
        {
            out.title = Some(found);
            out.sure = true;
            out.cour = Some((season, before));
            return out;
        }
    }
    if let Some(tvdb) = row.ids.tvdb.filter(|_| kind == TitleKind::Tv)
        && let Ok(Some(found)) = client.find(pool, "tvdb_id", &tvdb.to_string()).await
    {
        out.title = Some(found);
        out.sure = true;
        return out;
    }
    by_name(client, pool, row, &mut out).await;
    // An anime cour found by name is a whole show; which season it is stays unknown, so its
    // episodes aren't marked and the viewer confirms it.
    if matches!(row.kind, Some(RowKind::Anime { movie: false })) && out.cour.is_none() && out.sure {
        out.sure = false;
        out.candidates = out.title.take().into_iter().collect();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(title: &str, year: u16) -> TitleSummary {
        TitleSummary {
            id: "title:m1".into(),
            kind: TitleKind::Movie,
            tmdb: 1,
            title: title.into(),
            original_title: title.into(),
            year: Some(year),
            overview: String::new(),
            poster: None,
            backdrop: None,
            rating: None,
        }
    }

    #[test]
    fn a_sure_match_needs_the_name_and_a_close_year() {
        let row = ImportRow::kind_of(RowKind::Movie, "Amélie", Some(2001));
        assert!(agrees(&row, &found("Amelie", 2001)) || agrees(&row, &found("Amélie", 2001)));
        assert!(agrees(&row, &found("Amélie", 2002)));
        assert!(!agrees(&row, &found("Amélie", 2004)));
        assert!(!agrees(&row, &found("Amélie Poulain", 2001)));
    }
}
