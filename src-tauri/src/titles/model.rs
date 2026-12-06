//! TMDB responses (`raw`) and the shapes the frontend gets.

use serde::{Deserialize, Serialize};

use super::extras::TitleExtras;
use super::id::TitleId;

const IMAGE_BASE: &str = "https://image.tmdb.org/t/p/";
const RECOMMENDATIONS_SHOWN: usize = 20;
/// TMDB's genre id for Animation, the same for movies and shows.
const ANIMATION_GENRE: u32 = 16;

pub(super) fn image(path: Option<&str>, size: &str) -> Option<String> {
    path.filter(|p| p.starts_with('/'))
        .map(|p| format!("{IMAGE_BASE}{size}{p}"))
}

fn year(date: Option<&str>) -> Option<u16> {
    date.and_then(|d| d.get(..4)).and_then(|y| y.parse().ok())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TitleKind {
    Movie,
    Tv,
}

impl TitleKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Movie => "movie",
            Self::Tv => "tv",
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TitleSummary {
    pub id: String,
    pub kind: TitleKind,
    pub tmdb: u64,
    pub title: String,
    pub original_title: String,
    pub year: Option<u16>,
    pub overview: String,
    pub poster: Option<String>,
    pub backdrop: Option<String>,
    pub rating: Option<f32>,
}

/// A title in another language or script, for sites that list it under that name (G13, G17).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct AltTitle {
    pub lang: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovieDetails {
    #[serde(flatten)]
    pub summary: TitleSummary,
    pub tagline: String,
    pub release_date: Option<String>,
    /// When it opens in cinemas in the content country, which the calendar and release
    /// reminders go by; often later than `release_date`, the first anywhere.
    pub local_release: Option<String>,
    pub runtime_min: Option<u32>,
    pub genres: Vec<String>,
    pub imdb: Option<String>,
    pub original_language: String,
    pub origin_countries: Vec<String>,
    pub titles: Vec<AltTitle>,
    /// Japanese animation, as for a show.
    pub anime: bool,
    /// The age rating for the content country, or the US one when that country has none.
    pub certification: Option<String>,
    /// The rating is above the viewer's age limit (Q8).
    pub above_limit: bool,
    pub recommendations: Vec<TitleSummary>,
    #[serde(flatten)]
    pub extras: TitleExtras,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeasonSummary {
    pub number: u32,
    pub name: String,
    pub episode_count: u32,
    pub air_date: Option<String>,
    pub poster: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowDetails {
    #[serde(flatten)]
    pub summary: TitleSummary,
    pub tagline: String,
    pub first_air_date: Option<String>,
    pub status: String,
    pub genres: Vec<String>,
    pub imdb: Option<String>,
    pub original_language: String,
    pub origin_countries: Vec<String>,
    pub seasons: Vec<SeasonSummary>,
    pub titles: Vec<AltTitle>,
    pub certification: Option<String>,
    /// The rating is above the viewer's age limit (Q8).
    pub above_limit: bool,
    pub recommendations: Vec<TitleSummary>,
    pub episode_count: Option<u32>,
    pub next_episode: Option<NextEpisode>,
    /// The newest episode that has aired.
    pub last_episode: Option<NextEpisode>,
    /// `TheTVDB` id, which the offline anime mapping lists key on (G17).
    pub tvdb: Option<u64>,
    /// Japanese animation, which anime sites number per cour (G17).
    pub anime: bool,
    #[serde(flatten)]
    pub extras: TitleExtras,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NextEpisode {
    pub season: u32,
    pub episode: u32,
    pub air_date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Episode {
    pub id: String,
    pub number: u32,
    pub name: String,
    pub overview: String,
    pub still: Option<String>,
    pub air_date: Option<String>,
    pub runtime_min: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Season {
    pub show: u64,
    pub number: u32,
    pub name: String,
    pub overview: String,
    pub poster: Option<String>,
    pub episodes: Vec<Episode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    pub items: Vec<TitleSummary>,
    pub page: u32,
    pub total_pages: u32,
}

pub mod raw {
    use serde::Deserialize;

    #[derive(Deserialize)]
    pub struct ListItem {
        pub id: u64,
        pub media_type: Option<String>,
        pub title: Option<String>,
        pub name: Option<String>,
        pub original_title: Option<String>,
        pub original_name: Option<String>,
        pub release_date: Option<String>,
        pub first_air_date: Option<String>,
        #[serde(default)]
        pub overview: String,
        pub poster_path: Option<String>,
        pub backdrop_path: Option<String>,
        pub vote_average: Option<f32>,
        #[serde(default)]
        pub adult: bool,
    }

    /// `/find/{id}`: what another catalog's id is on TMDB.
    #[derive(Deserialize, Default)]
    pub struct Found {
        #[serde(default)]
        pub movie_results: Vec<ListItem>,
        #[serde(default)]
        pub tv_results: Vec<ListItem>,
        #[serde(default)]
        pub tv_episode_results: Vec<FoundEpisode>,
    }

    #[derive(Deserialize)]
    pub struct FoundEpisode {
        pub show_id: u64,
        pub season_number: u32,
        pub episode_number: u32,
    }

    #[derive(Deserialize)]
    pub struct ListPage {
        #[serde(default)]
        pub results: Vec<ListItem>,
        #[serde(default)]
        pub page: u32,
        #[serde(default)]
        pub total_pages: u32,
        #[serde(default)]
        pub total_results: u32,
    }

    #[derive(Deserialize)]
    pub struct Genre {
        #[serde(default)]
        pub id: u32,
        #[serde(default)]
        pub name: String,
    }

    #[derive(Deserialize, Default)]
    pub struct ExternalIds {
        pub imdb_id: Option<String>,
        pub tvdb_id: Option<u64>,
    }

    #[derive(Deserialize, Default)]
    pub struct Recommendations {
        #[serde(default)]
        pub results: Vec<ListItem>,
    }

    #[derive(Deserialize)]
    pub struct ReleaseDate {
        #[serde(default)]
        pub certification: String,
        /// An ISO time, `2026-12-18T00:00:00.000Z`.
        #[serde(default)]
        pub release_date: String,
        #[serde(default, rename = "type")]
        pub kind: u8,
    }

    #[derive(Deserialize)]
    pub struct CountryReleases {
        #[serde(default)]
        pub iso_3166_1: String,
        #[serde(default)]
        pub release_dates: Vec<ReleaseDate>,
    }

    #[derive(Deserialize, Default)]
    pub struct ReleaseDates {
        #[serde(default)]
        pub results: Vec<CountryReleases>,
    }

    #[derive(Deserialize)]
    pub struct ContentRating {
        #[serde(default)]
        pub iso_3166_1: String,
        #[serde(default)]
        pub rating: String,
    }

    #[derive(Deserialize, Default)]
    pub struct ContentRatings {
        #[serde(default)]
        pub results: Vec<ContentRating>,
    }

    #[derive(Deserialize)]
    pub struct EpisodeAir {
        pub season_number: u32,
        pub episode_number: u32,
        pub air_date: Option<String>,
        pub runtime: Option<u32>,
    }

    impl EpisodeAir {
        pub fn next(&self) -> super::NextEpisode {
            super::NextEpisode {
                season: self.season_number,
                episode: self.episode_number,
                air_date: self.air_date.clone().filter(|d| !d.is_empty()),
            }
        }
    }

    #[derive(Deserialize)]
    pub struct AltTitle {
        #[serde(default)]
        pub iso_3166_1: String,
        #[serde(default)]
        pub title: String,
        #[serde(default, rename = "type")]
        pub kind: String,
    }

    /// Movies list them under `titles`, shows under `results`.
    #[derive(Deserialize, Default)]
    pub struct AltTitles {
        #[serde(default, alias = "results")]
        pub titles: Vec<AltTitle>,
    }

    #[derive(Deserialize, Default)]
    pub struct TranslationData {
        pub title: Option<String>,
        pub name: Option<String>,
    }

    #[derive(Deserialize)]
    pub struct Translation {
        #[serde(default)]
        pub iso_639_1: String,
        #[serde(default)]
        pub iso_3166_1: String,
        #[serde(default)]
        pub data: TranslationData,
    }

    #[derive(Deserialize, Default)]
    pub struct Translations {
        #[serde(default)]
        pub translations: Vec<Translation>,
    }

    #[derive(Deserialize)]
    pub struct SeasonRef {
        pub season_number: u32,
        #[serde(default)]
        pub name: String,
        #[serde(default)]
        pub episode_count: u32,
        pub air_date: Option<String>,
        pub poster_path: Option<String>,
    }

    #[derive(Deserialize)]
    pub struct Details {
        #[serde(flatten)]
        pub item: ListItem,
        #[serde(default)]
        pub tagline: String,
        pub runtime: Option<u32>,
        /// A show's usual episode lengths, in minutes.
        #[serde(default)]
        pub episode_run_time: Vec<u32>,
        #[serde(default)]
        pub genres: Vec<Genre>,
        #[serde(default)]
        pub original_language: String,
        #[serde(default)]
        pub origin_country: Vec<String>,
        pub number_of_episodes: Option<u32>,
        pub next_episode_to_air: Option<EpisodeAir>,
        pub last_episode_to_air: Option<EpisodeAir>,
        #[serde(default)]
        pub status: String,
        #[serde(default)]
        pub seasons: Vec<SeasonRef>,
        #[serde(default)]
        pub external_ids: ExternalIds,
        #[serde(default)]
        pub alternative_titles: AltTitles,
        #[serde(default)]
        pub translations: Translations,
        #[serde(default)]
        pub recommendations: Recommendations,
        #[serde(default)]
        pub release_dates: ReleaseDates,
        #[serde(default)]
        pub content_ratings: ContentRatings,
        #[serde(flatten)]
        pub extras: crate::titles::extras::raw::Extras,
    }

    #[derive(Deserialize)]
    pub struct EpisodeRef {
        pub episode_number: u32,
        #[serde(default)]
        pub name: String,
        #[serde(default)]
        pub overview: String,
        pub still_path: Option<String>,
        pub air_date: Option<String>,
        pub runtime: Option<u32>,
        #[serde(default)]
        pub vote_average: f32,
        #[serde(default)]
        pub vote_count: u32,
    }

    #[derive(Deserialize)]
    pub struct SeasonDetails {
        pub season_number: u32,
        #[serde(default)]
        pub name: String,
        #[serde(default)]
        pub overview: String,
        pub poster_path: Option<String>,
        #[serde(default)]
        pub episodes: Vec<EpisodeRef>,
    }
}

impl raw::ListItem {
    /// `None` for people, and for adult titles while they are turned off.
    pub fn summary(&self, kind: Option<TitleKind>) -> Option<TitleSummary> {
        let kind = match (kind, self.media_type.as_deref()) {
            (Some(kind), _) => kind,
            (None, Some("movie")) => TitleKind::Movie,
            (None, Some("tv")) => TitleKind::Tv,
            _ => return None,
        };
        if self.adult && !super::content_filter::show_adult() {
            return None;
        }
        let (title, original, date) = match kind {
            TitleKind::Movie => (&self.title, &self.original_title, &self.release_date),
            TitleKind::Tv => (&self.name, &self.original_name, &self.first_air_date),
        };
        let title = title.clone().filter(|t| !t.is_empty())?;
        let id = match kind {
            TitleKind::Movie => TitleId::Movie(self.id),
            TitleKind::Tv => TitleId::Show(self.id),
        };
        Some(TitleSummary {
            id: id.to_string(),
            kind,
            tmdb: self.id,
            original_title: original.clone().unwrap_or_else(|| title.clone()),
            title,
            year: year(date.as_deref()),
            overview: self.overview.clone(),
            poster: image(self.poster_path.as_deref(), "w342"),
            backdrop: image(self.backdrop_path.as_deref(), "w1280"),
            rating: self.vote_average.filter(|r| *r > 0.0),
        })
    }
}

impl raw::Details {
    /// The original title, then its translations, then alternative titles (romaji included),
    /// without repeats.
    fn titles(&self, summary: &TitleSummary) -> Vec<AltTitle> {
        let mut out: Vec<AltTitle> = Vec::new();
        let mut push = |lang: String, title: &str| {
            let title = title.trim();
            if !title.is_empty() && !out.iter().any(|t| t.title == title && t.lang == lang) {
                out.push(AltTitle {
                    lang,
                    title: title.to_string(),
                });
            }
        };
        push(self.original_language.clone(), &summary.original_title);
        for t in &self.translations.translations {
            let lang = if t.iso_3166_1.is_empty() {
                t.iso_639_1.clone()
            } else {
                format!("{}-{}", t.iso_639_1, t.iso_3166_1)
            };
            if let Some(title) = t.data.title.as_deref().or(t.data.name.as_deref()) {
                push(lang, title);
            }
        }
        for t in &self.alternative_titles.titles {
            let lang = if t.kind.to_ascii_lowercase().contains("romaji") {
                "ja-Latn".to_string()
            } else {
                format!("und-{}", t.iso_3166_1)
            };
            push(lang, &t.title);
        }
        out
    }

    /// The country's first cinema date (limited or wide), as `YYYY-MM-DD`.
    fn local_release(&self, country: &str) -> Option<String> {
        self.release_dates
            .results
            .iter()
            .find(|c| c.iso_3166_1 == country)?
            .release_dates
            .iter()
            .filter(|d| matches!(d.kind, 2 | 3))
            .filter_map(|d| d.release_date.get(..10))
            .min()
            .map(str::to_string)
    }

    /// The theatrical rating first, as TMDB lists several per country.
    fn movie_certification(&self, country: &str) -> Option<String> {
        let dates = &self
            .release_dates
            .results
            .iter()
            .find(|c| c.iso_3166_1 == country)?
            .release_dates;
        dates
            .iter()
            .filter(|d| !d.certification.trim().is_empty())
            .min_by_key(|d| d.kind != 3)
            .map(|d| d.certification.trim().to_string())
    }

    fn show_certification(&self, country: &str) -> Option<String> {
        self.content_ratings
            .results
            .iter()
            .find(|c| c.iso_3166_1 == country && !c.rating.trim().is_empty())
            .map(|c| c.rating.trim().to_string())
    }

    /// Japanese animation: TMDB's Animation genre, from Japan or in Japanese.
    fn is_anime(&self) -> bool {
        self.genres.iter().any(|g| g.id == ANIMATION_GENRE)
            && (self.origin_country.iter().any(|c| c == "JP") || self.original_language == "ja")
    }

    fn recommendations(&self, kind: TitleKind) -> Vec<TitleSummary> {
        self.recommendations
            .results
            .iter()
            .filter_map(|item| item.summary(Some(kind)))
            .take(RECOMMENDATIONS_SHOWN)
            .collect()
    }

    pub fn movie(self, language: &str, country: &str) -> Option<MovieDetails> {
        let summary = self.item.summary(Some(TitleKind::Movie))?;
        let anime = self.is_anime();
        let certification = self
            .movie_certification(country)
            .or_else(|| self.movie_certification("US"));
        Some(MovieDetails {
            anime,
            local_release: self.local_release(country),
            above_limit: super::content_filter::held_back(certification.as_deref()),
            certification,
            recommendations: self.recommendations(TitleKind::Movie),
            titles: self.titles(&summary),
            tagline: self.tagline,
            release_date: self.item.release_date.filter(|d| !d.is_empty()),
            runtime_min: self.runtime.filter(|r| *r > 0),
            genres: self.genres.into_iter().map(|g| g.name).collect(),
            imdb: self.external_ids.imdb_id.filter(|i| i.starts_with("tt")),
            original_language: self.original_language,
            origin_countries: self.origin_country,
            extras: self.extras.build(TitleKind::Movie, language, country),
            summary,
        })
    }

    pub fn show(self, language: &str, country: &str) -> Option<ShowDetails> {
        let summary = self.item.summary(Some(TitleKind::Tv))?;
        let anime = self.is_anime();
        let certification = self
            .show_certification(country)
            .or_else(|| self.show_certification("US"));
        Some(ShowDetails {
            above_limit: super::content_filter::held_back(certification.as_deref()),
            certification,
            recommendations: self.recommendations(TitleKind::Tv),
            episode_count: self.number_of_episodes.filter(|n| *n > 0),
            next_episode: self.next_episode_to_air.as_ref().map(raw::EpisodeAir::next),
            last_episode: self.last_episode_to_air.as_ref().map(raw::EpisodeAir::next),
            tvdb: self.external_ids.tvdb_id.filter(|id| *id > 0),
            anime,
            titles: self.titles(&summary),
            tagline: self.tagline,
            first_air_date: self.item.first_air_date.filter(|d| !d.is_empty()),
            status: self.status,
            genres: self.genres.into_iter().map(|g| g.name).collect(),
            imdb: self.external_ids.imdb_id.filter(|i| i.starts_with("tt")),
            original_language: self.original_language,
            origin_countries: self.origin_country,
            seasons: self
                .seasons
                .into_iter()
                .map(|s| SeasonSummary {
                    number: s.season_number,
                    name: s.name,
                    episode_count: s.episode_count,
                    air_date: s.air_date.filter(|d| !d.is_empty()),
                    poster: image(s.poster_path.as_deref(), "w342"),
                })
                .collect(),
            extras: self.extras.build(TitleKind::Tv, language, country),
            summary,
        })
    }
}

impl raw::SeasonDetails {
    pub fn season(self, show: u64) -> Season {
        Season {
            show,
            number: self.season_number,
            episodes: self
                .episodes
                .into_iter()
                .filter(|e| e.episode_number > 0)
                .map(|e| Episode {
                    id: TitleId::Episode {
                        show,
                        season: self.season_number,
                        episode: e.episode_number,
                    }
                    .to_string(),
                    number: e.episode_number,
                    name: e.name,
                    overview: e.overview,
                    still: image(e.still_path.as_deref(), "w300"),
                    air_date: e.air_date.filter(|d| !d.is_empty()),
                    runtime_min: e.runtime.filter(|r| *r > 0),
                })
                .collect(),
            name: self.name,
            overview: self.overview,
            poster: image(self.poster_path.as_deref(), "w342"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn list_items_skip_people_and_build_ids() {
        let page: raw::ListPage = serde_json::from_value(serde_json::json!({"page": 1, "total_pages": 3, "results": [
            {"id": 603, "media_type": "movie", "title": "The Matrix", "original_title": "The Matrix", "release_date": "1999-03-30", "poster_path": "/p.jpg", "vote_average": 8.2},
            {"id": 1399, "media_type": "tv", "name": "Game of Thrones", "first_air_date": "2011-04-17"},
            {"id": 7, "media_type": "person", "name": "Someone"}
        ]}))
        .unwrap();
        let items: Vec<_> = page
            .results
            .iter()
            .filter_map(|i| i.summary(None))
            .collect();
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].id, "title:m603");
        assert_eq!(items[0].year, Some(1999));
        assert_eq!(
            items[0].poster.as_deref(),
            Some("https://image.tmdb.org/t/p/w342/p.jpg")
        );
        assert_eq!(items[1].id, "title:t1399");
        assert_eq!(items[1].original_title, "Game of Thrones");
    }

    #[test]
    fn details_collect_alternative_titles_once() {
        let d: raw::Details = serde_json::from_value(serde_json::json!({
            "id": 1429, "name": "Attack on Titan", "original_name": "進撃の巨人", "original_language": "ja",
            "seasons": [{"season_number": 0, "episode_count": 5}, {"season_number": 1, "episode_count": 25}, {"season_number": 2, "episode_count": 12}],
            "external_ids": {"imdb_id": "tt2560140"},
            "alternative_titles": {"results": [{"iso_3166_1": "JP", "title": "Shingeki no Kyojin", "type": "Romaji"}]},
            "translations": {"translations": [{"iso_639_1": "it", "iso_3166_1": "IT", "data": {"name": "L'attacco dei giganti"}}, {"iso_639_1": "ja", "iso_3166_1": "", "data": {"name": "進撃の巨人"}}]}
        }))
        .unwrap();
        let show = d.show("en", "US").unwrap();
        assert_eq!(show.imdb.as_deref(), Some("tt2560140"));
        assert_eq!(
            show.titles,
            vec![
                AltTitle {
                    lang: "ja".into(),
                    title: "進撃の巨人".into()
                },
                AltTitle {
                    lang: "it-IT".into(),
                    title: "L'attacco dei giganti".into()
                },
                AltTitle {
                    lang: "ja-Latn".into(),
                    title: "Shingeki no Kyojin".into()
                },
            ]
        );
        assert_eq!(
            show.seasons.iter().map(|s| s.episode_count).sum::<u32>(),
            42
        );
    }

    #[test]
    fn details_pick_ratings_cast_and_anime() {
        let show = serde_json::from_value::<raw::Details>(serde_json::json!({
            "id": 1429, "name": "Attack on Titan", "original_language": "ja", "origin_country": ["JP"],
            "genres": [{"id": 16, "name": "Animation"}], "number_of_episodes": 94,
            "next_episode_to_air": {"season_number": 4, "episode_number": 29, "air_date": "2026-12-01"},
            "external_ids": {"imdb_id": "tt2560140", "tvdb_id": 267_440},
            "content_ratings": {"results": [{"iso_3166_1": "DE", "rating": "16"}, {"iso_3166_1": "US", "rating": "TV-MA"}]},
            "credits": {"cast": [{"id": 1, "name": "Yuki Kaji"}, {"id": 2, "name": " "}]},
            "recommendations": {"results": [{"id": 1, "name": "Other", "media_type": "tv"}, {"id": 2, "title": "Film", "media_type": "movie"}]}
        }))
        .unwrap()
        .show("ar", "SA")
        .unwrap();
        assert!(show.anime);
        assert_eq!(show.tvdb, Some(267_440));
        assert_eq!(show.certification.as_deref(), Some("TV-MA"));
        assert_eq!(
            show.extras
                .cast
                .iter()
                .map(|c| c.name.as_str())
                .collect::<Vec<_>>(),
            ["Yuki Kaji"]
        );
        assert_eq!(show.recommendations.len(), 1);
        assert_eq!(
            show.next_episode.map(|e| (e.season, e.episode)),
            Some((4, 29))
        );

        let movie = serde_json::from_value::<raw::Details>(serde_json::json!({
            "id": 603, "title": "The Matrix", "genres": [{"id": 16, "name": "Animation"}],
            "release_dates": {"results": [{"iso_3166_1": "DE", "release_dates": [
                {"certification": "", "type": 1, "release_date": "1999-03-01T00:00:00.000Z"},
                {"certification": "18", "type": 5, "release_date": "1999-11-02T00:00:00.000Z"},
                {"certification": "16", "type": 3, "release_date": "1999-06-17T00:00:00.000Z"},
                {"certification": "", "type": 2, "release_date": "1999-06-10T00:00:00.000Z"}
            ]}]}
        }))
        .unwrap()
        .movie("de", "DE")
        .unwrap();
        assert_eq!(movie.certification.as_deref(), Some("16"));
        // The first cinema date, limited or wide; premieres and home releases don't count.
        assert_eq!(movie.local_release.as_deref(), Some("1999-06-10"));
    }
}
