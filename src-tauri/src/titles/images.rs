//! Posters to pick from for a movie or show: every one TMDB has, in all languages, and the ones
//! the viewer picked.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::model::{TitleKind, image};
use super::tmdb::Tmdb;
use crate::db::title_posters;
use crate::errors::{AppError, AppResult};

/// The size posters are drawn at, as in title summaries.
const POSTER_SIZE: &str = "w342";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PosterChoice {
    /// TMDB's image path, what a pick stores.
    pub path: String,
    pub url: String,
    /// The language of its text; `None` for a poster without words.
    pub language: Option<String>,
    pub votes: f64,
}

#[derive(Deserialize)]
struct RawImage {
    file_path: String,
    iso_639_1: Option<String>,
    #[serde(default)]
    vote_average: f64,
    #[serde(default)]
    vote_count: u32,
}

#[derive(Deserialize)]
struct RawImages {
    #[serde(default)]
    posters: Vec<RawImage>,
}

/// A TMDB image path as it appears in its replies: `/` then letters, digits, `_` or `-`, and an
/// image extension. Anything else is refused before it reaches the database.
pub fn valid_path(path: &str) -> bool {
    let Some(name) = path.strip_prefix('/') else {
        return false;
    };
    let Some((stem, extension)) = name.rsplit_once('.') else {
        return false;
    };
    !stem.is_empty()
        && stem.len() <= 64
        && stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        && matches!(extension, "jpg" | "jpeg" | "png" | "webp")
}

/// The posters in a TMDB images reply, most liked first.
fn choices(body: &str) -> Vec<PosterChoice> {
    let Ok(raw) = serde_json::from_str::<RawImages>(body) else {
        return Vec::new();
    };
    let mut posters: Vec<RawImage> = raw
        .posters
        .into_iter()
        .filter(|p| valid_path(&p.file_path))
        .collect();
    posters.sort_by(|a, b| {
        b.vote_average
            .total_cmp(&a.vote_average)
            .then(b.vote_count.cmp(&a.vote_count))
    });
    posters
        .into_iter()
        .filter_map(|p| {
            Some(PosterChoice {
                url: image(Some(&p.file_path), POSTER_SIZE)?,
                path: p.file_path,
                language: p.iso_639_1.filter(|l| !l.is_empty()),
                votes: p.vote_average,
            })
        })
        .collect()
}

/// Every poster TMDB has for the title.
pub async fn posters(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    kind: TitleKind,
    id: u64,
) -> AppResult<Vec<PosterChoice>> {
    Ok(choices(&tmdb.images(pool, kind, id).await?))
}

/// The picked posters, as URLs by `kind:tmdb`.
pub async fn picked(pool: &SqlitePool) -> AppResult<HashMap<String, String>> {
    Ok(title_posters::all(pool)
        .await?
        .into_iter()
        .filter_map(|(kind, id, path)| {
            Some((
                format!("{}:{id}", kind.as_str()),
                image(Some(&path), POSTER_SIZE)?,
            ))
        })
        .collect())
}

/// Picks a poster for the title, or goes back to TMDB's with `None`.
pub async fn pick(
    pool: &SqlitePool,
    kind: TitleKind,
    id: u64,
    path: Option<&str>,
) -> AppResult<()> {
    if path.is_some_and(|p| !valid_path(p)) {
        return Err(AppError::Validation("Not a TMDB poster".into()));
    }
    title_posters::set(pool, kind, id, path, chrono::Utc::now().timestamp()).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn posters_come_most_liked_first_with_their_language() {
        let list = choices(
            r#"{"id":603,"backdrops":[],"posters":[
                {"file_path":"/low.jpg","iso_639_1":"en","vote_average":5.1,"vote_count":3},
                {"file_path":"/blank.jpg","iso_639_1":null,"vote_average":5.5,"vote_count":9},
                {"file_path":"/top.jpg","iso_639_1":"fr","vote_average":5.5,"vote_count":12},
                {"file_path":"../evil.jpg","iso_639_1":"en","vote_average":9.0}
            ]}"#,
        );
        assert_eq!(
            list.iter().map(|p| p.path.as_str()).collect::<Vec<_>>(),
            ["/top.jpg", "/blank.jpg", "/low.jpg"]
        );
        assert_eq!(list[0].url, "https://image.tmdb.org/t/p/w342/top.jpg");
        assert_eq!(list[1].language, None);
        assert_eq!(list[0].language.as_deref(), Some("fr"));
        assert!(choices("nonsense").is_empty());
    }

    #[test]
    fn only_tmdb_image_paths_are_kept() {
        assert!(valid_path("/8Y43POKjjKDGI9MH89NW0NAzzp8.jpg"));
        assert!(valid_path("/a-b_c.png"));
        for bad in [
            "",
            "/",
            "a.jpg",
            "/.jpg",
            "/a.exe",
            "/../a.jpg",
            "/a/b.jpg",
            "/a.jpg?x=1",
        ] {
            assert!(!valid_path(bad), "{bad}");
        }
    }
}
