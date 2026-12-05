//! A person's page from TMDB: who they are, what they are known for and everything they worked
//! on, acting and behind the camera. One request, cached like title details.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::model::{TitleSummary, image, raw::ListItem};
use super::tmdb::Tmdb;
use crate::errors::{AppError, AppResult};

const KNOWN_FOR: usize = 12;
const PHOTOS: usize = 12;
/// Talk shows, award shows and news list nearly everyone; they bury the real work.
const NOT_WORK: [u32; 3] = [10767, 10763, 10764];

#[derive(Deserialize)]
struct Credit {
    #[serde(flatten)]
    item: ListItem,
    #[serde(default)]
    character: String,
    #[serde(default)]
    job: String,
    #[serde(default)]
    department: String,
    #[serde(default)]
    popularity: f32,
    #[serde(default)]
    vote_count: u32,
    episode_count: Option<u32>,
    #[serde(default)]
    genre_ids: Vec<u32>,
}

#[derive(Deserialize, Default)]
struct Credits {
    #[serde(default)]
    cast: Vec<Credit>,
    #[serde(default)]
    crew: Vec<Credit>,
}

#[derive(Deserialize, Default)]
struct Ids {
    imdb_id: Option<String>,
    instagram_id: Option<String>,
}

#[derive(Deserialize)]
struct Photo {
    #[serde(default)]
    file_path: String,
}

#[derive(Deserialize, Default)]
struct Photos {
    #[serde(default)]
    profiles: Vec<Photo>,
}

#[derive(Deserialize)]
struct Raw {
    id: u64,
    #[serde(default)]
    name: String,
    #[serde(default)]
    biography: String,
    birthday: Option<String>,
    deathday: Option<String>,
    place_of_birth: Option<String>,
    #[serde(default)]
    known_for_department: String,
    #[serde(default)]
    also_known_as: Vec<String>,
    profile_path: Option<String>,
    #[serde(default)]
    combined_credits: Credits,
    #[serde(default)]
    external_ids: Ids,
    #[serde(default)]
    images: Photos,
}

/// One title they worked on, with what they did.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PersonCredit {
    pub title: TitleSummary,
    /// `Acting`, or the crew department.
    pub department: String,
    /// The character, or the jobs, joined.
    pub role: String,
    pub episodes: Option<u32>,
    /// The release or first air date, when known.
    pub date: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PersonPage {
    pub id: u64,
    pub name: String,
    pub biography: String,
    pub birthday: Option<String>,
    pub deathday: Option<String>,
    pub place_of_birth: Option<String>,
    pub known_for_department: String,
    pub also_known_as: Vec<String>,
    pub profile: Option<String>,
    pub photos: Vec<String>,
    pub imdb: Option<String>,
    pub instagram: Option<String>,
    pub known_for: Vec<TitleSummary>,
    /// Newest first; titles without a date (announced) lead.
    pub credits: Vec<PersonCredit>,
}

fn date_of(item: &ListItem) -> Option<String> {
    item.release_date
        .clone()
        .or_else(|| item.first_air_date.clone())
        .filter(|d| !d.is_empty())
}

fn work(credit: &Credit) -> bool {
    !credit.genre_ids.iter().any(|g| NOT_WORK.contains(g))
}

/// Credits grouped per title and department, so a director-writer shows once per department.
fn credits(raw: &Credits) -> Vec<PersonCredit> {
    let mut grouped: Vec<PersonCredit> = Vec::new();
    let mut index: HashMap<(String, String), usize> = HashMap::new();
    let acting = raw
        .cast
        .iter()
        .map(|c| (c, "Acting".to_string(), c.character.trim()));
    let crew = raw
        .crew
        .iter()
        .map(|c| (c, c.department.clone(), c.job.trim()));
    for (credit, department, role) in acting.chain(crew) {
        if !work(credit) {
            continue;
        }
        let Some(title) = credit.item.summary(None) else {
            continue;
        };
        let key = (title.id.clone(), department.clone());
        if let Some(&at) = index.get(&key) {
            let existing = &mut grouped[at];
            if !role.is_empty() && !existing.role.split(", ").any(|r| r == role) {
                if !existing.role.is_empty() {
                    existing.role.push_str(", ");
                }
                existing.role.push_str(role);
            }
            continue;
        }
        index.insert(key, grouped.len());
        grouped.push(PersonCredit {
            date: date_of(&credit.item),
            title,
            department,
            role: role.to_string(),
            episodes: credit.episode_count.filter(|n| *n > 0),
        });
    }
    grouped.sort_by(|a, b| match (&a.date, &b.date) {
        (None, Some(_)) => std::cmp::Ordering::Less,
        (Some(_), None) => std::cmp::Ordering::Greater,
        _ => b.date.cmp(&a.date),
    });
    grouped
}

/// Their best-known work in their own department, by how many people rated it.
fn known_for(raw: &Credits, department: &str) -> Vec<TitleSummary> {
    let pool: Vec<&Credit> = if department == "Acting" || department.is_empty() {
        raw.cast.iter().collect()
    } else {
        raw.crew
            .iter()
            .filter(|c| c.department == department)
            .collect()
    };
    let mut ranked: Vec<&Credit> = pool
        .into_iter()
        .filter(|c| work(c) && c.item.poster_path.is_some())
        // A one-episode guest spot isn't what anyone knows them for.
        .filter(|c| c.episode_count.is_none_or(|n| n > 1))
        .collect();
    ranked.sort_by(|a, b| {
        b.vote_count
            .cmp(&a.vote_count)
            .then(b.popularity.total_cmp(&a.popularity))
    });
    let mut seen = std::collections::HashSet::new();
    ranked
        .into_iter()
        .filter_map(|c| c.item.summary(None))
        .filter(|t| seen.insert(t.id.clone()))
        .take(KNOWN_FOR)
        .collect()
}

fn page(raw: Raw) -> AppResult<PersonPage> {
    let name = raw.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::ContentNotAvailable(
            "TMDB has no name for them".into(),
        ));
    }
    Ok(PersonPage {
        id: raw.id,
        known_for: known_for(&raw.combined_credits, &raw.known_for_department),
        credits: credits(&raw.combined_credits),
        name,
        biography: raw.biography.trim().to_string(),
        birthday: raw.birthday.filter(|d| !d.is_empty()),
        deathday: raw.deathday.filter(|d| !d.is_empty()),
        place_of_birth: raw.place_of_birth.filter(|p| !p.trim().is_empty()),
        known_for_department: raw.known_for_department,
        also_known_as: raw.also_known_as,
        profile: image(raw.profile_path.as_deref(), "h632"),
        photos: raw
            .images
            .profiles
            .iter()
            .filter_map(|p| image(Some(&p.file_path), "w342"))
            .take(PHOTOS)
            .collect(),
        imdb: raw.external_ids.imdb_id.filter(|i| i.starts_with("nm")),
        instagram: raw.external_ids.instagram_id.filter(|i| {
            !i.is_empty()
                && i.chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.')
        }),
    })
}

pub async fn person(tmdb: &Tmdb, pool: &SqlitePool, id: u64) -> AppResult<PersonPage> {
    let body = tmdb
        .details_json(
            pool,
            &format!("/person/{id}?append_to_response=combined_credits,external_ids,images"),
        )
        .await?;
    page(serde_json::from_str(&body)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credits_group_jobs_and_leave_out_talk_shows() {
        let raw: Raw = serde_json::from_value(serde_json::json!({
            "id": 137_427, "name": "Denis Villeneuve", "known_for_department": "Directing",
            "external_ids": {"imdb_id": "nm0898288", "instagram_id": "bad id!"},
            "combined_credits": {
                "cast": [
                    {"id": 1, "media_type": "tv", "name": "The Tonight Show", "genre_ids": [10767], "character": "Himself"}
                ],
                "crew": [
                    {"id": 438_631, "media_type": "movie", "title": "Dune", "release_date": "2021-09-15", "job": "Director", "department": "Directing", "vote_count": 12_000, "poster_path": "/d.jpg"},
                    {"id": 438_631, "media_type": "movie", "title": "Dune", "release_date": "2021-09-15", "job": "Screenplay", "department": "Writing"},
                    {"id": 438_631, "media_type": "movie", "title": "Dune", "release_date": "2021-09-15", "job": "Producer", "department": "Production"},
                    {"id": 1_170_608, "media_type": "movie", "title": "Dune: Part Three", "job": "Director", "department": "Directing"},
                    {"id": 329_865, "media_type": "movie", "title": "Arrival", "release_date": "2016-09-02", "job": "Director", "department": "Directing", "vote_count": 17_000, "poster_path": "/a.jpg"}
                ]
            }
        }))
        .unwrap();
        let page = page(raw).unwrap();
        assert_eq!(
            page.credits
                .iter()
                .map(|c| (c.title.tmdb, c.department.as_str()))
                .collect::<Vec<_>>(),
            [
                (1_170_608, "Directing"),
                (438_631, "Directing"),
                (438_631, "Writing"),
                (438_631, "Production"),
                (329_865, "Directing")
            ]
        );
        assert_eq!(
            page.known_for.iter().map(|t| t.tmdb).collect::<Vec<_>>(),
            [329_865, 438_631]
        );
        assert_eq!(page.imdb.as_deref(), Some("nm0898288"));
        assert!(page.instagram.is_none());
    }

    #[test]
    fn a_character_played_twice_is_one_credit() {
        let raw: Credits = serde_json::from_value(serde_json::json!({
            "cast": [
                {"id": 5, "media_type": "tv", "name": "Show", "character": "Mark", "episode_count": 9},
                {"id": 5, "media_type": "tv", "name": "Show", "character": "Mark"},
                {"id": 5, "media_type": "tv", "name": "Show", "character": "Narrator"}
            ]
        }))
        .unwrap();
        let out = credits(&raw);
        assert_eq!(out.len(), 1);
        assert_eq!(
            (out[0].role.as_str(), out[0].episodes),
            ("Mark, Narrator", Some(9))
        );
    }
}
