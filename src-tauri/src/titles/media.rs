//! A movie or episode described the way source extensions take it (`flow-ext.d.ts` `Media`).
//! For an episode, `tmdb`, `imdb`, `title` and `year` are the show's (host-api-gaps G13).

use serde::Serialize;
use sqlx::SqlitePool;

use super::id::TitleId;
use super::model::{AltTitle, ShowDetails};
use super::tmdb::Tmdb;
use crate::errors::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Movie,
    Episode,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Media {
    pub kind: MediaKind,
    pub tmdb: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imdb: Option<String>,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub season: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episode: Option<u32>,
    pub titles: Vec<AltTitle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub absolute_episode: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anilist: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anilist_episode: Option<u32>,
}

/// The episode's number counted across the regular seasons, for sites that keep a long show as
/// one entry. Specials (season 0) have none.
fn absolute_episode(show: &ShowDetails, season: u32, episode: u32) -> Option<u32> {
    (season > 0).then(|| {
        show.seasons
            .iter()
            .filter(|s| s.number > 0 && s.number < season)
            .map(|s| s.episode_count)
            .sum::<u32>()
            + episode
    })
}

pub fn episode_media(show: &ShowDetails, season: u32, episode: u32) -> Media {
    let anilist = show
        .anime
        .then_some(show.tvdb)
        .flatten()
        .and_then(|tvdb| super::anime::anilist_episode(tvdb, season, episode));
    Media {
        kind: MediaKind::Episode,
        tmdb: show.summary.tmdb,
        imdb: show.imdb.clone(),
        title: show.summary.title.clone(),
        year: show.summary.year,
        season: Some(season),
        episode: Some(episode),
        titles: show.titles.clone(),
        absolute_episode: absolute_episode(show, season, episode),
        anilist: anilist.map(|(id, _)| id),
        anilist_episode: anilist.map(|(_, number)| number),
    }
}

/// What extensions are asked to find for a movie or episode id, and the title's original
/// language (ISO 639-1), which the ranker prefers for audio.
pub async fn media_for(tmdb: &Tmdb, pool: &SqlitePool, id: TitleId) -> AppResult<(Media, String)> {
    match id {
        TitleId::Movie(number) => {
            let movie = tmdb.movie(pool, number).await?;
            let original = movie.original_language.clone();
            Ok((
                Media {
                    kind: MediaKind::Movie,
                    tmdb: number,
                    imdb: movie.imdb,
                    title: movie.summary.title,
                    year: movie.summary.year,
                    season: None,
                    episode: None,
                    titles: movie.titles,
                    absolute_episode: None,
                    anilist: None,
                    anilist_episode: None,
                },
                original,
            ))
        }
        TitleId::Episode {
            show,
            season,
            episode,
        } => {
            let show = tmdb.show(pool, show).await?;
            Ok((
                episode_media(&show, season, episode),
                show.original_language.clone(),
            ))
        }
        TitleId::Show(_) => Err(AppError::Validation(
            "Pick an episode to play, not the whole show".into(),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::titles::model::raw;

    #[test]
    fn an_anime_episode_gets_its_absolute_number_and_cour() {
        let show = serde_json::from_value::<raw::Details>(serde_json::json!({
            "id": 1429, "name": "Attack on Titan", "original_name": "進撃の巨人", "original_language": "ja",
            "first_air_date": "2013-04-07", "origin_country": ["JP"], "genres": [{"id": 16, "name": "Animation"}],
            "seasons": [{"season_number": 0, "episode_count": 37}, {"season_number": 1, "episode_count": 25},
                        {"season_number": 2, "episode_count": 12}, {"season_number": 3, "episode_count": 22}],
            "external_ids": {"imdb_id": "tt2560140", "tvdb_id": 267_440}
        }))
        .unwrap()
        .show("en", "US")
        .unwrap();
        let media = episode_media(&show, 3, 13);
        assert_eq!(media.absolute_episode, Some(25 + 12 + 13));
        assert_eq!(
            (media.anilist, media.anilist_episode),
            (Some(104_578), Some(1))
        );
        let json = serde_json::to_value(&media).unwrap();
        assert_eq!(json["kind"], "episode");
        assert_eq!(json["tmdb"], 1429);
        assert_eq!(json["absoluteEpisode"], 50);
        assert_eq!(json["year"], 2013);
        let special = serde_json::to_value(episode_media(&show, 0, 2)).unwrap();
        assert!(special.get("absoluteEpisode").is_none() && special.get("anilist").is_none());
    }
}
