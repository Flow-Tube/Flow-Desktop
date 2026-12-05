//! Movies & TV commands (`titles_*`). The frontend only calls them while the Movies & TV
//! setting is on.

use serde::Serialize;
use sqlx::SqlitePool;
use tauri::State;

use crate::db::titles::{self as store, LibraryEntry, Progress};
use crate::errors::{AppError, ErrorResponse};
use crate::security::validation::search_query;
use crate::titles::anilist_details::{self, AnimeDetails, StaffPage};
use crate::titles::browse::{self, BrowsePage, Group, TitleRow};
use crate::titles::browse_filters::BrowseFilters;
use crate::titles::collection::{self, CollectionPage};
use crate::titles::continue_watching::{self, ContinueItem};
use crate::titles::hero::{self, HeroSlide};
use crate::titles::id::TitleId;
use crate::titles::model::{MovieDetails, Season, ShowDetails, TitleKind, TitleSummary};
use crate::titles::person::{self, PersonPage};
use crate::titles::search::{self as title_search, Genre, SearchFilters, SearchResults};
use crate::titles::skips::{self, SkipMark};
use crate::titles::tmdb::{self, Tmdb};
use crate::titles::tracking;

type CommandResult<T> = Result<T, ErrorResponse>;

const MAX_QUERY_CHARS: usize = 200;
const MAX_MARKED_AT_ONCE: usize = 2_000;

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TitlesStatus {
    has_key: bool,
}

#[tauri::command]
#[must_use]
pub fn titles_status() -> TitlesStatus {
    TitlesStatus {
        has_key: tmdb::has_token(),
    }
}

/// The rows of one section of the Movies & TV page.
#[tauri::command]
pub async fn titles_browse(
    group: Group,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<TitleRow>> {
    Ok(browse::group(&Tmdb::from_settings(), &pool, group).await?)
}

/// The rows like what was watched or saved lately.
#[tauri::command]
pub async fn titles_for_you(pool: State<'_, SqlitePool>) -> CommandResult<Vec<TitleRow>> {
    Ok(browse::for_you(&Tmdb::from_settings(), &pool).await?)
}

/// The continue watching shelf: the episode or movie each title was left on, or the next episode
/// (past anime filler with `skip_filler`).
#[tauri::command]
pub async fn titles_continue(
    skip_filler: Option<bool>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<ContinueItem>> {
    Ok(
        continue_watching::items(&Tmdb::from_settings(), &pool, skip_filler.unwrap_or(false))
            .await?,
    )
}

/// What comes out between two days (`YYYY-MM-DD`, at most 62 days), the viewer's titles marked.
#[tauri::command]
pub async fn titles_calendar(
    from: String,
    to: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<crate::titles::calendar::CalendarRange> {
    let range = crate::titles::calendar::Range::parse(&from, &to)?;
    Ok(crate::titles::calendar::calendar(&Tmdb::from_settings(), &pool, range).await?)
}

/// The next episode of every show the viewer is Watching (past anime filler with `skip_filler`).
#[tauri::command]
pub async fn titles_up_next(
    skip_filler: Option<bool>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<ContinueItem>> {
    Ok(
        continue_watching::up_next(&Tmdb::from_settings(), &pool, skip_filler.unwrap_or(false))
            .await?,
    )
}

/// Takes a title off the continue watching shelf until it is played again.
#[tauri::command]
pub async fn titles_dismiss_continue(
    kind: TitleKind,
    tmdb: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    Ok(store::dismiss_continue(&pool, kind, tmdb, now_ms()).await?)
}

/// The slides at the top of the Movies & TV page.
#[tauri::command]
pub async fn titles_hero(pool: State<'_, SqlitePool>) -> CommandResult<Vec<HeroSlide>> {
    Ok(hero::slides(&Tmdb::from_settings(), &pool).await?)
}

/// A page of the full list behind a row's See all.
#[tauri::command]
pub async fn titles_browse_page(
    key: String,
    page: Option<u32>,
    filters: Option<BrowseFilters>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<BrowsePage> {
    if key.len() > 64 {
        return Err(AppError::Validation("That list name is too long".into()).into());
    }
    let filters = filters.unwrap_or_default();
    filters.validate()?;
    Ok(browse::page(
        &Tmdb::from_settings(),
        &pool,
        &key,
        page.unwrap_or(1),
        &filters,
    )
    .await?)
}

/// Titles and people while typing in the top bar's Movies & TV scope.
#[tauri::command]
pub async fn titles_search_suggest(
    query: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<SearchResults> {
    let query = search_query(&query, MAX_QUERY_CHARS)?;
    Ok(title_search::suggest(&Tmdb::from_settings(), &pool, &query).await?)
}

/// Genres for the Search page's filter.
#[tauri::command]
pub async fn titles_genres(pool: State<'_, SqlitePool>) -> CommandResult<Vec<Genre>> {
    Ok(title_search::genres(&Tmdb::from_settings(), &pool).await?)
}

/// A page of the Search page's Movies & TV results.
#[tauri::command]
pub async fn titles_search(
    query: String,
    filters: Option<SearchFilters>,
    page: Option<u32>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<SearchResults> {
    let query = search_query(&query, MAX_QUERY_CHARS)?;
    let filters = filters.unwrap_or_default();
    if filters.genres.len() > 32 || filters.language.as_ref().is_some_and(|l| l.len() > 8) {
        return Err(AppError::Validation("Too many search filters".into()).into());
    }
    Ok(title_search::search(
        &Tmdb::from_settings(),
        &pool,
        &query,
        &filters,
        page.unwrap_or(1),
    )
    .await?)
}

#[tauri::command]
pub async fn titles_movie(tmdb: u64, pool: State<'_, SqlitePool>) -> CommandResult<MovieDetails> {
    Ok(Tmdb::from_settings().movie(&pool, tmdb).await?)
}

#[tauri::command]
pub async fn titles_show(tmdb: u64, pool: State<'_, SqlitePool>) -> CommandResult<ShowDetails> {
    Ok(Tmdb::from_settings().show(&pool, tmdb).await?)
}

/// A movie collection's parts in release order.
#[tauri::command]
pub async fn titles_collection(
    id: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<CollectionPage> {
    Ok(collection::collection(&Tmdb::from_settings(), &pool, id).await?)
}

#[tauri::command]
pub async fn titles_season(
    tmdb: u64,
    season: u32,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Season> {
    Ok(Tmdb::from_settings().season(&pool, tmdb, season).await?)
}

/// Every aired episode's TMDB rating for the show's regular seasons, for the ratings grid.
#[tauri::command]
pub async fn titles_episode_ratings(
    tmdb: u64,
    seasons: Vec<u32>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<crate::titles::episode_ratings::SeasonRatings>> {
    Ok(
        crate::titles::episode_ratings::ratings(&Tmdb::from_settings(), &pool, tmdb, &seasons)
            .await?,
    )
}

/// The streaming services TMDB lists for the content country, to pick "My streaming services".
#[tauri::command]
pub async fn titles_services(
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<crate::titles::extras::WatchProvider>> {
    Ok(crate::titles::services::services(&Tmdb::from_settings(), &pool).await?)
}

/// Runtime, genres, companies and streaming services of saved movies and shows, by title id, for
/// Pick for me and dynamic lists.
#[tauri::command]
pub async fn titles_facts(
    ids: Vec<String>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<std::collections::HashMap<String, crate::titles::facts::TitleFacts>> {
    if ids.len() > crate::titles::facts::MAX_TITLES {
        return Err(AppError::Validation("Too many titles at once".into()).into());
    }
    let ids: Vec<TitleId> = ids.iter().filter_map(|id| TitleId::parse(id)).collect();
    Ok(crate::titles::facts::facts(&Tmdb::from_settings(), &pool, &ids, now_ms()).await?)
}

/// What `AniList` adds to an anime's page, or nothing for a title that isn't anime or isn't
/// found there. A show goes through the bundled map; a movie is searched by name and year.
#[tauri::command]
pub async fn titles_anime_details(
    kind: TitleKind,
    tmdb: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Option<AnimeDetails>> {
    let client = Tmdb::from_settings();
    let (anilist, own) = match kind {
        TitleKind::Tv => {
            let show = client.show(&pool, tmdb).await?;
            let anilist = show
                .tvdb
                .filter(|_| show.anime)
                .and_then(crate::titles::anime::first_anilist);
            (anilist, show.summary.id)
        }
        TitleKind::Movie => {
            let movie = client.movie(&pool, tmdb).await?;
            let anilist = if movie.original_language == "ja" {
                let names = [
                    movie.summary.original_title.as_str(),
                    movie.summary.title.as_str(),
                ];
                anilist_details::movie_entry(&pool, &names, movie.summary.year).await?
            } else {
                None
            };
            (anilist, movie.summary.id)
        }
    };
    let Some(anilist) = anilist else {
        return Ok(None);
    };
    Ok(anilist_details::details(&client, &pool, anilist, &own).await?)
}

/// A person's page from TMDB.
#[tauri::command]
pub async fn titles_person(id: u64, pool: State<'_, SqlitePool>) -> CommandResult<PersonPage> {
    Ok(person::person(&Tmdb::from_settings(), &pool, id).await?)
}

/// A voice actor's page from `AniList`.
#[tauri::command]
pub async fn titles_anilist_staff(
    id: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<StaffPage> {
    Ok(anilist_details::staff(&pool, id).await?)
}

/// The TMDB title of an `AniList` entry, or nothing when TMDB doesn't have it.
#[tauri::command]
pub async fn titles_match_anilist(
    id: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Option<TitleSummary>> {
    Ok(anilist_details::match_entry(&Tmdb::from_settings(), &pool, id).await?)
}

/// Where a movie's or episode's intro, recap and credits are; empty when nobody marked them.
#[tauri::command]
pub async fn titles_skips(
    id: String,
    duration_ms: Option<u64>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<SkipMark>> {
    let title =
        TitleId::parse(&id).ok_or_else(|| AppError::Validation("Invalid title ID".into()))?;
    Ok(skips::marks(&Tmdb::from_settings(), &pool, title, duration_ms).await?)
}

/// Which of a season's anime episodes are filler or a recap, by episode id; empty for anything
/// else or when `MyAnimeList` can't be reached.
#[tauri::command]
pub async fn titles_episode_flags(
    tmdb: u64,
    season: u32,
    pool: State<'_, SqlitePool>,
) -> CommandResult<std::collections::BTreeMap<String, crate::titles::filler::EpisodeFlag>> {
    Ok(crate::titles::filler::season_flags(&Tmdb::from_settings(), &pool, tmdb, season).await?)
}

/// Every poster TMDB has for a movie or show, most liked first, for the poster picker.
#[tauri::command]
pub async fn titles_poster_choices(
    kind: TitleKind,
    tmdb: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<crate::titles::images::PosterChoice>> {
    Ok(crate::titles::images::posters(&Tmdb::from_settings(), &pool, kind, tmdb).await?)
}

/// The posters the viewer picked, as URLs by `kind:tmdb`.
#[tauri::command]
pub async fn titles_picked_posters(
    pool: State<'_, SqlitePool>,
) -> CommandResult<std::collections::HashMap<String, String>> {
    Ok(crate::titles::images::picked(&pool).await?)
}

/// Picks a poster (a TMDB image path) for a movie or show; `null` goes back to TMDB's own.
#[tauri::command]
pub async fn titles_pick_poster(
    kind: TitleKind,
    tmdb: u64,
    path: Option<String>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    Ok(crate::titles::images::pick(&pool, kind, tmdb, path.as_deref()).await?)
}

/// Every tracked title. Titles played before the tracker existed are added on the way.
#[tauri::command]
pub async fn titles_library(pool: State<'_, SqlitePool>) -> CommandResult<Vec<LibraryEntry>> {
    if let Err(error) = tracking::adopt_played(&Tmdb::from_settings(), &pool, now_ms()).await {
        tracing::warn!(%error, "[titles] adding played titles to the tracker failed");
    }
    Ok(store::library(&pool).await?)
}

#[tauri::command]
pub async fn titles_library_set(
    entry: LibraryEntry,
    saved: bool,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    Ok(store::set_saved(&pool, &entry, saved, now_ms()).await?)
}

#[tauri::command]
pub async fn titles_progress(
    kind: TitleKind,
    tmdb: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<Progress>> {
    Ok(store::progress_for(&pool, kind, tmdb).await?)
}

#[tauri::command]
pub async fn titles_set_watched(
    ids: Vec<String>,
    watched: bool,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    if ids.len() > MAX_MARKED_AT_ONCE {
        return Err(AppError::Validation("Too many titles at once".into()).into());
    }
    let parsed = ids
        .iter()
        .map(|id| TitleId::parse(id).ok_or_else(|| AppError::Validation("Invalid title ID".into())))
        .collect::<Result<Vec<_>, _>>()?;
    let now = now_ms();
    let changed = store::set_watched(&pool, &parsed, watched, now).await?;
    if !watched {
        // A mark taken back takes its diary line with it; lines from playing stay.
        return Ok(crate::db::title_diary::diary_remove_manual(&pool, &changed).await?);
    }
    if let Err(error) = tracking::after_marks(&Tmdb::from_settings(), &pool, &changed, now).await {
        tracing::warn!(%error, "[titles] updating the tracker after marking failed");
    }
    Ok(())
}

/// Where the Movies & TV player got to; returns whether the title now counts as watched.
#[tauri::command]
pub async fn titles_save_progress(
    id: String,
    position_ms: i64,
    duration_ms: i64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<bool> {
    let id = TitleId::parse(&id).ok_or_else(|| AppError::Validation("Invalid title ID".into()))?;
    let now = now_ms();
    let saved = store::save_progress(&pool, id, position_ms, duration_ms, now).await?;
    // The position is saved either way; the tracker catches up on the next save if this fails.
    if let Err(error) =
        tracking::after_progress(&Tmdb::from_settings(), &pool, id, position_ms, saved, now).await
    {
        tracing::warn!(%error, media = %id, "[titles] updating the tracker after a save failed");
    }
    Ok(saved.watched)
}

/// An anime's prequels, sequels and side stories in watch order, matched to TMDB titles.
#[tauri::command]
pub async fn titles_anime_watch_order(
    anilist: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<crate::titles::watch_order::OrderEntry>> {
    Ok(crate::titles::watch_order::watch_order(&Tmdb::from_settings(), &pool, anilist).await?)
}

/// The Movies & TV part of Recap for "2026-11", "2026" or "all".
#[tauri::command]
pub async fn titles_recap(
    period: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<crate::titles::recap::TitlesRecap> {
    let period = crate::recap::summary::RecapPeriod::parse(&period)
        .ok_or_else(|| AppError::Validation("Invalid recap period".into()))?;
    Ok(crate::titles::recap::recap(&Tmdb::from_settings(), &pool, &period).await?)
}

/// The studios and franchises shelf on the home page.
#[tauri::command]
pub async fn titles_brands(
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<crate::titles::brands::Brand>> {
    Ok(crate::titles::brands::brands(&Tmdb::from_settings(), &pool).await)
}

/// A studio's or network's header for its page.
#[tauri::command]
pub async fn titles_company(
    kind: crate::titles::company::CompanyKind,
    id: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<crate::titles::company::CompanyPage> {
    Ok(crate::titles::company::company(&Tmdb::from_settings(), &pool, kind, id).await?)
}

/// How many movies a studio has released, or shows a network has aired, for "X of Y watched".
#[tauri::command]
pub async fn titles_company_count(
    kind: crate::titles::company::CompanyKind,
    id: u64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<u32> {
    Ok(crate::titles::company::released_count(&Tmdb::from_settings(), &pool, kind, id).await?)
}

/// The content country's movie ratings, youngest first, for the age limit setting (Q8).
#[tauri::command]
pub async fn titles_certifications(
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<crate::titles::tmdb::Certification>> {
    Ok(Tmdb::from_settings().certifications(&pool).await?)
}

/// A season's anime chart (this season when none is named), sent in batches as titles are matched.
#[tauri::command]
pub async fn titles_anime_chart(
    season: Option<String>,
    year: Option<u16>,
    on_update: tauri::ipc::Channel<crate::titles::anime_chart::SeasonChart>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    let (season, year) = crate::titles::anime_chart::pick(season.as_deref(), year)?;
    crate::titles::anime_chart::chart(&Tmdb::from_settings(), &pool, season, year, |update| {
        let _ = on_update.send(update);
    })
    .await?;
    Ok(())
}

/// Anime rows from `AniList`, matched to TMDB titles; they arrive on `on_update` row by row.
#[tauri::command]
pub async fn titles_anime_rows(
    on_update: tauri::ipc::Channel<crate::titles::anilist::AnimeRowsUpdate>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    let tmdb = Tmdb::from_settings();
    crate::titles::anilist::rows(&tmdb, &pool, |update| {
        let _ = on_update.send(update);
    })
    .await?;
    Ok(())
}
