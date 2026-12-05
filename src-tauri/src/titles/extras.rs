//! The rest of a title's TMDB details: people, logo, trailer, companies, keywords, collection and
//! where it streams. One details request carries all of it (`append_to_response`).

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use super::model::{TitleKind, TitleSummary, image, raw::ListItem};

const CAST_KEPT: usize = 60;
const CREW_KEPT: usize = 60;
const SIMILAR_KEPT: usize = 20;
const KEYWORDS_KEPT: usize = 20;

/// Someone in the cast: their character, and for a show how many episodes they were in.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CastCredit {
    pub id: u64,
    pub name: String,
    pub character: String,
    pub profile: Option<String>,
    pub episodes: Option<u32>,
}

/// Someone behind the camera, once per job.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CrewCredit {
    pub id: u64,
    pub name: String,
    pub job: String,
    pub department: String,
    pub profile: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Company {
    pub id: u64,
    pub name: String,
    pub logo: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Keyword {
    pub id: u64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: u64,
    pub name: String,
    pub poster: Option<String>,
    pub backdrop: Option<String>,
}

/// A `YouTube` video the trailer button opens in the `YouTube` player.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Trailer {
    pub key: String,
    pub name: String,
}

/// A service the title is on in the content country (`JustWatch` data).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WatchProvider {
    pub id: u64,
    pub name: String,
    pub logo: Option<String>,
}

/// Where the title can be watched in the content country, by TMDB's tiers; TMDB's terms ask
/// for `JustWatch` to be credited wherever this is shown.
#[derive(Debug, Clone, Serialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct WhereToWatch {
    /// TMDB's watch page for the title in that country.
    pub link: Option<String>,
    pub stream: Vec<WatchProvider>,
    pub free: Vec<WatchProvider>,
    pub ads: Vec<WatchProvider>,
    /// Rent and buy together, a service offering both listed once.
    pub rent_or_buy: Vec<WatchProvider>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct TitleExtras {
    pub cast: Vec<CastCredit>,
    pub crew: Vec<CrewCredit>,
    /// The title's logo in the viewer's language, else English, else one without text.
    pub logo: Option<String>,
    pub trailer: Option<Trailer>,
    pub companies: Vec<Company>,
    pub networks: Vec<Company>,
    pub spoken_languages: Vec<String>,
    pub countries: Vec<String>,
    pub budget: Option<u64>,
    pub revenue: Option<u64>,
    pub collection: Option<Collection>,
    pub keywords: Vec<Keyword>,
    pub watch: WhereToWatch,
    pub similar: Vec<TitleSummary>,
    pub season_count: Option<u32>,
    pub last_air_date: Option<String>,
    pub vote_count: Option<u32>,
}

pub mod raw {
    use super::{Deserialize, HashMap};
    use crate::titles::model::raw::ListItem;

    #[derive(Deserialize)]
    pub struct Role {
        #[serde(default)]
        pub character: String,
        #[serde(default)]
        pub episode_count: u32,
    }

    #[derive(Deserialize)]
    pub struct Job {
        #[serde(default)]
        pub job: String,
    }

    /// A cast member from `credits` (movies) or `aggregate_credits` (shows, with `roles`).
    #[derive(Deserialize)]
    pub struct Cast {
        pub id: u64,
        #[serde(default)]
        pub name: String,
        #[serde(default)]
        pub character: String,
        pub profile_path: Option<String>,
        #[serde(default)]
        pub roles: Vec<Role>,
        pub total_episode_count: Option<u32>,
    }

    #[derive(Deserialize)]
    pub struct Crew {
        pub id: u64,
        #[serde(default)]
        pub name: String,
        #[serde(default)]
        pub job: String,
        #[serde(default)]
        pub jobs: Vec<Job>,
        #[serde(default)]
        pub department: String,
        pub profile_path: Option<String>,
    }

    #[derive(Deserialize, Default)]
    pub struct Credits {
        #[serde(default)]
        pub cast: Vec<Cast>,
        #[serde(default)]
        pub crew: Vec<Crew>,
    }

    #[derive(Deserialize)]
    pub struct Creator {
        pub id: u64,
        #[serde(default)]
        pub name: String,
        pub profile_path: Option<String>,
    }

    #[derive(Deserialize)]
    pub struct Logo {
        #[serde(default)]
        pub file_path: String,
        pub iso_639_1: Option<String>,
        #[serde(default)]
        pub vote_average: f32,
    }

    #[derive(Deserialize, Default)]
    pub struct Images {
        #[serde(default)]
        pub logos: Vec<Logo>,
    }

    #[derive(Deserialize)]
    pub struct Video {
        #[serde(default)]
        pub key: String,
        #[serde(default)]
        pub name: String,
        #[serde(default)]
        pub site: String,
        #[serde(default, rename = "type")]
        pub kind: String,
        #[serde(default)]
        pub official: bool,
        #[serde(default)]
        pub iso_639_1: String,
    }

    #[derive(Deserialize, Default)]
    pub struct Videos {
        #[serde(default)]
        pub results: Vec<Video>,
    }

    #[derive(Deserialize)]
    pub struct Company {
        pub id: u64,
        #[serde(default)]
        pub name: String,
        pub logo_path: Option<String>,
    }

    #[derive(Deserialize)]
    pub struct Language {
        #[serde(default)]
        pub english_name: String,
        #[serde(default)]
        pub name: String,
    }

    #[derive(Deserialize)]
    pub struct Country {
        #[serde(default)]
        pub name: String,
    }

    #[derive(Deserialize)]
    pub struct Keyword {
        pub id: u64,
        #[serde(default)]
        pub name: String,
    }

    /// Movies list them under `keywords`, shows under `results`.
    #[derive(Deserialize, Default)]
    pub struct Keywords {
        #[serde(default, alias = "results")]
        pub keywords: Vec<Keyword>,
    }

    #[derive(Deserialize)]
    pub struct Collection {
        pub id: u64,
        #[serde(default)]
        pub name: String,
        pub poster_path: Option<String>,
        pub backdrop_path: Option<String>,
    }

    #[derive(Deserialize)]
    pub struct Provider {
        pub provider_id: u64,
        #[serde(default)]
        pub provider_name: String,
        pub logo_path: Option<String>,
        #[serde(default)]
        pub display_priority: i64,
    }

    #[derive(Deserialize, Default)]
    pub struct CountryProviders {
        pub link: Option<String>,
        #[serde(default)]
        pub flatrate: Vec<Provider>,
        #[serde(default)]
        pub free: Vec<Provider>,
        #[serde(default)]
        pub ads: Vec<Provider>,
        #[serde(default)]
        pub rent: Vec<Provider>,
        #[serde(default)]
        pub buy: Vec<Provider>,
    }

    #[derive(Deserialize, Default)]
    pub struct Providers {
        #[serde(default)]
        pub results: HashMap<String, CountryProviders>,
    }

    #[derive(Deserialize, Default)]
    pub struct Similar {
        #[serde(default)]
        pub results: Vec<ListItem>,
    }

    /// The fields of a details response this module reads.
    #[derive(Deserialize, Default)]
    #[serde(default)]
    pub struct Extras {
        pub credits: Credits,
        pub aggregate_credits: Option<Credits>,
        pub created_by: Vec<Creator>,
        pub images: Images,
        pub videos: Videos,
        pub production_companies: Vec<Company>,
        pub networks: Vec<Company>,
        pub spoken_languages: Vec<Language>,
        pub production_countries: Vec<Country>,
        pub budget: Option<u64>,
        pub revenue: Option<u64>,
        pub belongs_to_collection: Option<Collection>,
        pub keywords: Keywords,
        #[serde(rename = "watch/providers")]
        pub watch_providers: Providers,
        pub similar: Similar,
        pub number_of_seasons: Option<u32>,
        pub last_air_date: Option<String>,
        pub vote_count: Option<u32>,
    }
}

/// The two-letter language part of a TMDB language (`pt-BR` → `pt`).
pub fn base_language(language: &str) -> &str {
    language.split('-').next().unwrap_or(language)
}

fn non_empty(text: &str) -> Option<String> {
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_string())
}

impl raw::Extras {
    fn cast(&self) -> Vec<CastCredit> {
        let credits = self.aggregate_credits.as_ref().unwrap_or(&self.credits);
        let mut seen = HashSet::new();
        credits
            .cast
            .iter()
            .filter(|c| seen.insert(c.id))
            .filter_map(|c| {
                let name = non_empty(&c.name)?;
                // A show's roles are listed with the most episodes first.
                let character = c
                    .roles
                    .iter()
                    .max_by_key(|r| r.episode_count)
                    .map_or(c.character.as_str(), |r| r.character.as_str());
                Some(CastCredit {
                    id: c.id,
                    name,
                    character: character.trim().to_string(),
                    profile: image(c.profile_path.as_deref(), "w185"),
                    episodes: c.total_episode_count.filter(|n| *n > 0),
                })
            })
            .take(CAST_KEPT)
            .collect()
    }

    fn crew(&self) -> Vec<CrewCredit> {
        let mut out: Vec<CrewCredit> = self
            .created_by
            .iter()
            .filter_map(|c| {
                Some(CrewCredit {
                    id: c.id,
                    name: non_empty(&c.name)?,
                    job: "Creator".into(),
                    department: "Writing".into(),
                    profile: image(c.profile_path.as_deref(), "w185"),
                })
            })
            .collect();
        let credits = self.aggregate_credits.as_ref().unwrap_or(&self.credits);
        for c in &credits.crew {
            let jobs: Vec<&str> = if c.jobs.is_empty() {
                vec![c.job.as_str()]
            } else {
                c.jobs.iter().map(|j| j.job.as_str()).collect()
            };
            for job in jobs {
                let (Some(name), Some(job)) = (non_empty(&c.name), non_empty(job)) else {
                    continue;
                };
                if out.iter().any(|o| o.id == c.id && o.job == job) {
                    continue;
                }
                out.push(CrewCredit {
                    id: c.id,
                    name,
                    job,
                    department: c.department.clone(),
                    profile: image(c.profile_path.as_deref(), "w185"),
                });
            }
        }
        // Key jobs first, so a short crew list still names the director and writers.
        out.sort_by_key(|c| crew_rank(&c.job));
        out.truncate(CREW_KEPT);
        out
    }

    fn logo(&self, language: &str) -> Option<String> {
        let lang = base_language(language);
        let rank = |logo: &raw::Logo| match logo.iso_639_1.as_deref() {
            Some(l) if l == lang => 0,
            Some("en") => 1,
            None => 2,
            Some(_) => 3,
        };
        self.images
            .logos
            .iter()
            .filter(|l| l.file_path.starts_with('/') && rank(l) < 3)
            .min_by(|a, b| {
                rank(a)
                    .cmp(&rank(b))
                    .then(b.vote_average.total_cmp(&a.vote_average))
            })
            .and_then(|l| image(Some(&l.file_path), "w500"))
    }

    fn trailer(&self, language: &str) -> Option<Trailer> {
        let lang = base_language(language);
        let rank = |v: &raw::Video| {
            (
                v.kind != "Trailer",
                v.iso_639_1 != lang && v.iso_639_1 != "en",
                v.iso_639_1 != lang,
                !v.official,
            )
        };
        self.videos
            .results
            .iter()
            .filter(|v| {
                v.site == "YouTube"
                    && matches!(v.kind.as_str(), "Trailer" | "Teaser")
                    && crate::security::validation::validate_video_id(&v.key).is_ok()
            })
            .min_by_key(|v| rank(v))
            .map(|v| Trailer {
                key: v.key.clone(),
                name: v.name.trim().to_string(),
            })
    }

    pub fn build(self, kind: TitleKind, language: &str, country: &str) -> TitleExtras {
        let companies = |list: &[raw::Company]| {
            list.iter()
                .filter_map(|c| {
                    Some(Company {
                        id: c.id,
                        name: non_empty(&c.name)?,
                        logo: image(c.logo_path.as_deref(), "w185"),
                    })
                })
                .collect()
        };
        let watch = self
            .watch_providers
            .results
            .get(country)
            .map(where_to_watch)
            .unwrap_or_default();
        TitleExtras {
            cast: self.cast(),
            crew: self.crew(),
            logo: self.logo(language),
            trailer: self.trailer(language),
            companies: companies(&self.production_companies),
            networks: companies(&self.networks),
            spoken_languages: self
                .spoken_languages
                .iter()
                .filter_map(|l| non_empty(&l.english_name).or_else(|| non_empty(&l.name)))
                .collect(),
            countries: self
                .production_countries
                .iter()
                .filter_map(|c| non_empty(&c.name))
                .collect(),
            budget: self.budget.filter(|b| *b > 0),
            revenue: self.revenue.filter(|r| *r > 0),
            collection: self.belongs_to_collection.as_ref().and_then(|c| {
                Some(Collection {
                    id: c.id,
                    name: non_empty(&c.name)?,
                    poster: image(c.poster_path.as_deref(), "w342"),
                    backdrop: image(c.backdrop_path.as_deref(), "w1280"),
                })
            }),
            keywords: self
                .keywords
                .keywords
                .iter()
                .filter_map(|k| {
                    Some(Keyword {
                        id: k.id,
                        name: non_empty(&k.name)?,
                    })
                })
                .take(KEYWORDS_KEPT)
                .collect(),
            watch,
            similar: self
                .similar
                .results
                .iter()
                .filter_map(|item: &ListItem| item.summary(Some(kind)))
                .take(SIMILAR_KEPT)
                .collect(),
            season_count: self.number_of_seasons.filter(|n| *n > 0),
            last_air_date: self.last_air_date.filter(|d| !d.is_empty()),
            vote_count: self.vote_count.filter(|n| *n > 0),
        }
    }
}

/// Lower is shown first.
fn crew_rank(job: &str) -> u8 {
    match job {
        "Creator" => 0,
        "Director" => 1,
        "Screenplay" | "Writer" | "Teleplay" => 2,
        "Story" | "Novel" | "Original Story" | "Comic Book" | "Characters" => 3,
        "Original Music Composer" | "Music" => 4,
        "Director of Photography" => 5,
        "Producer" | "Executive Producer" => 6,
        "Editor" => 7,
        _ => 9,
    }
}

/// TMDB's tiers for one country, each in TMDB's display order, rent and buy merged.
fn where_to_watch(country: &raw::CountryProviders) -> WhereToWatch {
    let tier = |lists: &[&Vec<raw::Provider>]| {
        let mut all: Vec<&raw::Provider> = lists.iter().flat_map(|l| l.iter()).collect();
        all.sort_by_key(|p| p.display_priority);
        let mut seen = std::collections::HashSet::new();
        all.into_iter()
            .filter(|p| seen.insert(p.provider_id))
            .filter_map(|p| {
                Some(WatchProvider {
                    id: p.provider_id,
                    name: non_empty(&p.provider_name)?,
                    logo: image(p.logo_path.as_deref(), "w92"),
                })
            })
            .collect()
    };
    WhereToWatch {
        link: country
            .link
            .clone()
            .filter(|l| l.starts_with("https://www.themoviedb.org/")),
        stream: tier(&[&country.flatrate]),
        free: tier(&[&country.free]),
        ads: tier(&[&country.ads]),
        rent_or_buy: tier(&[&country.rent, &country.buy]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn extras(json: serde_json::Value) -> raw::Extras {
        serde_json::from_value(json).unwrap()
    }

    #[test]
    fn movie_people_logo_and_trailer() {
        let out = extras(serde_json::json!({
            "credits": {
                "cast": [
                    {"id": 1, "name": "Keanu Reeves", "character": "Neo", "profile_path": "/k.jpg"},
                    {"id": 1, "name": "Keanu Reeves", "character": "Neo again"},
                    {"id": 2, "name": " ", "character": "Nobody"}
                ],
                "crew": [
                    {"id": 9, "name": "Bill Pope", "job": "Director of Photography", "department": "Camera"},
                    {"id": 3, "name": "Lana Wachowski", "job": "Director", "department": "Directing"},
                    {"id": 3, "name": "Lana Wachowski", "job": "Writer", "department": "Writing"}
                ]
            },
            "images": {"logos": [
                {"file_path": "/de.png", "iso_639_1": "de", "vote_average": 9.0},
                {"file_path": "/en-low.png", "iso_639_1": "en", "vote_average": 1.0},
                {"file_path": "/en.png", "iso_639_1": "en", "vote_average": 5.0}
            ]},
            "videos": {"results": [
                {"key": "aaaaaaaaaaa", "name": "Teaser", "site": "YouTube", "type": "Teaser", "official": true, "iso_639_1": "en"},
                {"key": "bbbbbbbbbbb", "name": "Fan cut", "site": "YouTube", "type": "Trailer", "official": false, "iso_639_1": "en"},
                {"key": "ccccccccccc", "name": "Official Trailer", "site": "YouTube", "type": "Trailer", "official": true, "iso_639_1": "en"},
                {"key": "short", "name": "Bad key", "site": "YouTube", "type": "Trailer", "official": true, "iso_639_1": "en"},
                {"key": "ddddddddddd", "name": "Vimeo", "site": "Vimeo", "type": "Trailer", "official": true, "iso_639_1": "en"}
            ]},
            "budget": 0,
            "revenue": 467_000_000u64,
            "belongs_to_collection": {"id": 2344, "name": "The Matrix Collection", "poster_path": "/p.jpg"},
            "keywords": {"keywords": [{"id": 4565, "name": "dystopia"}]},
            "watch/providers": {"results": {"US": {
                "link": "https://www.themoviedb.org/movie/603-the-matrix/watch?locale=US",
                "flatrate": [{"provider_id": 8, "provider_name": "Netflix", "logo_path": "/n.png"}],
                "ads": [{"provider_id": 73, "provider_name": "Tubi", "logo_path": "/t.png"}],
                "rent": [{"provider_id": 2, "provider_name": "Apple TV", "display_priority": 4}, {"provider_id": 3, "provider_name": "Google Play", "display_priority": 9}],
                "buy": [{"provider_id": 3, "provider_name": "Google Play", "display_priority": 9}, {"provider_id": 10, "provider_name": "Amazon", "display_priority": 1}]
            }}}
        }))
        .build(TitleKind::Movie, "en-US", "US");
        assert_eq!(
            out.cast
                .iter()
                .map(|c| (c.id, c.character.as_str()))
                .collect::<Vec<_>>(),
            [(1, "Neo")]
        );
        assert_eq!(
            out.cast[0].profile.as_deref(),
            Some("https://image.tmdb.org/t/p/w185/k.jpg")
        );
        assert_eq!(
            out.crew.iter().map(|c| c.job.as_str()).collect::<Vec<_>>(),
            ["Director", "Writer", "Director of Photography"]
        );
        assert_eq!(
            out.logo.as_deref(),
            Some("https://image.tmdb.org/t/p/w500/en.png")
        );
        assert_eq!(out.trailer.unwrap().key, "ccccccccccc");
        assert_eq!((out.budget, out.revenue), (None, Some(467_000_000)));
        assert_eq!(out.collection.unwrap().id, 2344);
        assert_eq!(out.keywords[0].name, "dystopia");
        assert_eq!(out.watch.stream[0].name, "Netflix");
        assert_eq!(out.watch.ads[0].name, "Tubi");
        assert!(out.watch.free.is_empty());
        let rent_or_buy: Vec<&str> = out
            .watch
            .rent_or_buy
            .iter()
            .map(|p| p.name.as_str())
            .collect();
        assert_eq!(rent_or_buy, ["Amazon", "Apple TV", "Google Play"]);
        assert!(
            out.watch
                .link
                .as_deref()
                .is_some_and(|l| l.contains("/watch?locale=US"))
        );
    }

    #[test]
    fn show_cast_comes_from_all_seasons_with_creators_first() {
        let out = extras(serde_json::json!({
            "credits": {"cast": [{"id": 5, "name": "Only latest season"}]},
            "aggregate_credits": {
                "cast": [{"id": 7, "name": "Adam Scott", "roles": [
                    {"character": "Mark S.", "episode_count": 2},
                    {"character": "Mark Scout", "episode_count": 17}
                ], "total_episode_count": 19}],
                "crew": [{"id": 8, "name": "Ben Stiller", "department": "Directing", "jobs": [{"job": "Director"}, {"job": "Executive Producer"}]}]
            },
            "created_by": [{"id": 6, "name": "Dan Erickson"}],
            "networks": [{"id": 2552, "name": "Apple TV", "logo_path": "/a.png"}],
            "keywords": {"results": [{"id": 1, "name": "office"}]},
            "number_of_seasons": 2
        }))
        .build(TitleKind::Tv, "ar", "EG");
        assert_eq!(out.cast.len(), 1);
        assert_eq!(
            (out.cast[0].character.as_str(), out.cast[0].episodes),
            ("Mark Scout", Some(19))
        );
        assert_eq!(
            out.crew
                .iter()
                .map(|c| (c.name.as_str(), c.job.as_str()))
                .collect::<Vec<_>>(),
            [
                ("Dan Erickson", "Creator"),
                ("Ben Stiller", "Director"),
                ("Ben Stiller", "Executive Producer")
            ]
        );
        assert_eq!(out.networks[0].name, "Apple TV");
        assert_eq!(out.keywords[0].name, "office");
        assert_eq!(out.season_count, Some(2));
        assert!(
            out.logo.is_none() && out.trailer.is_none() && out.watch == WhereToWatch::default()
        );
    }

    #[test]
    fn a_logo_in_another_language_is_never_used() {
        let out = extras(serde_json::json!({
            "images": {"logos": [
                {"file_path": "/ja.png", "iso_639_1": "ja", "vote_average": 9.0},
                {"file_path": "/none.png", "iso_639_1": null, "vote_average": 1.0}
            ]}
        }))
        .build(TitleKind::Tv, "fr-FR", "FR");
        assert_eq!(
            out.logo.as_deref(),
            Some("https://image.tmdb.org/t/p/w500/none.png")
        );
    }
}
