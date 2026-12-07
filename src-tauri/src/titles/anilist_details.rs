//! What `AniList` adds to an anime's page (score, studios, source, characters and their Japanese
//! voices, related entries) and its staff pages. Requests are cached for a day in `titles_cache`.

use std::collections::HashSet;

use futures_util::StreamExt as _;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::anilist::{ENDPOINT, Media, graphql, reference};
use super::catalog::match_title;
use super::model::TitleSummary;
use super::tmdb::Tmdb;
use crate::errors::{AppError, AppResult};

const CACHE_FOR_SECS: i64 = 24 * 3_600;
const CHARACTERS: u32 = 25;
const ROLES: u32 = 50;
const TAGS_SHOWN: usize = 10;
const TAG_MIN_RANK: u32 = 60;
const RELATIONS_MATCHED: usize = 8;
const MATCHES_AT_ONCE: usize = 4;

const ENTRY: &str =
    "id format seasonYear startDate { year } title { romaji english native } synonyms";

fn media_query() -> String {
    format!(
        "query ($id: Int, $characters: Int) {{ Media(id: $id, type: ANIME) {{
  {ENTRY} idMal status episodes duration season source averageScore popularity siteUrl
  studios(isMain: true) {{ nodes {{ name }} }}
  tags {{ name rank isMediaSpoiler isGeneralSpoiler }}
  relations {{ edges {{ relationType node {{ type {ENTRY} }} }} }}
  characters(sort: [ROLE, RELEVANCE], perPage: $characters) {{ edges {{ role
    node {{ id name {{ full }} image {{ large }} }}
    voiceActors(language: JAPANESE, sort: [RELEVANCE]) {{ id name {{ full native }} image {{ large }} }} }} }}
}} }}"
    )
}

fn movie_query() -> String {
    format!(
        "query ($search: String) {{ Page(perPage: 5) {{ media(search: $search, type: ANIME, format: MOVIE, isAdult: false) {{ {ENTRY} }} }} }}"
    )
}

fn staff_query() -> String {
    format!(
        "query ($id: Int, $roles: Int) {{ Staff(id: $id) {{
  id name {{ full native alternative }} image {{ large }} description primaryOccupations
  dateOfBirth {{ year month day }} dateOfDeath {{ year month day }} age homeTown yearsActive siteUrl
  characterMedia(sort: [START_DATE_DESC], perPage: $roles) {{ edges {{ characterRole
    node {{ type coverImage {{ large }} {ENTRY} }}
    characters {{ name {{ full }} image {{ large }} }} }} }}
}} }}"
    )
}

fn entry_query() -> String {
    format!("query ($id: Int) {{ Media(id: $id, type: ANIME) {{ {ENTRY} }} }}")
}

mod raw {
    use super::{Deserialize, Media};

    #[derive(Deserialize)]
    pub struct Name {
        pub full: Option<String>,
        pub native: Option<String>,
        #[serde(default)]
        pub alternative: Vec<String>,
    }

    #[derive(Deserialize)]
    pub struct Image {
        pub large: Option<String>,
    }

    #[derive(Deserialize)]
    pub struct Named {
        pub name: String,
    }

    #[derive(Deserialize)]
    pub struct Nodes {
        #[serde(default)]
        pub nodes: Vec<Named>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Tag {
        pub name: String,
        #[serde(default)]
        pub rank: u32,
        #[serde(default)]
        pub is_media_spoiler: bool,
        #[serde(default)]
        pub is_general_spoiler: bool,
    }

    #[derive(Deserialize)]
    pub struct RelatedNode {
        #[serde(rename = "type")]
        pub kind: Option<String>,
        #[serde(flatten)]
        pub media: Media,
        #[serde(rename = "coverImage")]
        pub cover: Option<Image>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Relation {
        pub relation_type: Option<String>,
        pub node: RelatedNode,
    }

    #[derive(Deserialize)]
    pub struct Edges<T> {
        #[serde(default = "Vec::new")]
        pub edges: Vec<T>,
    }

    #[derive(Deserialize)]
    pub struct Person {
        pub id: u64,
        pub name: Name,
        pub image: Option<Image>,
    }

    #[derive(Deserialize)]
    pub struct Character {
        pub name: Name,
        pub image: Option<Image>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct CharacterEdge {
        pub role: Option<String>,
        pub node: Character,
        #[serde(default)]
        pub voice_actors: Vec<Person>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Details {
        #[serde(flatten)]
        pub media: Media,
        pub id_mal: Option<u64>,
        pub status: Option<String>,
        pub episodes: Option<u32>,
        pub duration: Option<u32>,
        pub season: Option<String>,
        pub source: Option<String>,
        pub average_score: Option<u32>,
        pub popularity: Option<u32>,
        pub site_url: Option<String>,
        pub studios: Option<Nodes>,
        #[serde(default)]
        pub tags: Vec<Tag>,
        pub relations: Option<Edges<Relation>>,
        pub characters: Option<Edges<CharacterEdge>>,
    }

    #[derive(Deserialize)]
    pub struct Date {
        pub year: Option<i32>,
        pub month: Option<u32>,
        pub day: Option<u32>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct RoleEdge {
        pub character_role: Option<String>,
        pub node: RelatedNode,
        #[serde(default)]
        pub characters: Vec<Character>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Staff {
        pub id: u64,
        pub name: Name,
        pub image: Option<Image>,
        pub description: Option<String>,
        #[serde(default)]
        pub primary_occupations: Vec<String>,
        pub date_of_birth: Option<Date>,
        pub date_of_death: Option<Date>,
        pub age: Option<u32>,
        pub home_town: Option<String>,
        #[serde(default)]
        pub years_active: Vec<i32>,
        pub site_url: Option<String>,
        pub character_media: Option<Edges<RoleEdge>>,
    }
}

#[derive(Deserialize)]
struct Reply<T> {
    data: Option<T>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct MediaData<T> {
    media: Option<T>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct StaffData {
    staff: Option<raw::Staff>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct PageData {
    page: Option<PageMedia>,
}

#[derive(Deserialize)]
struct PageMedia {
    #[serde(default)]
    media: Vec<Media>,
}

/// A voice actor, opening an `AniList` staff page.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Voice {
    pub id: u64,
    pub name: String,
    pub native: Option<String>,
    pub image: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Character {
    pub name: String,
    pub image: Option<String>,
    /// `MAIN`, `SUPPORTING` or `BACKGROUND`.
    pub role: String,
    pub voice: Option<Voice>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Related {
    /// `PREQUEL`, `SEQUEL`, `SIDE_STORY`, `SPIN_OFF`, `ALTERNATIVE` or `PARENT`.
    pub relation: String,
    pub title: TitleSummary,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnimeDetails {
    pub anilist: u64,
    pub mal: Option<u64>,
    pub format: Option<String>,
    pub status: Option<String>,
    pub episodes: Option<u32>,
    pub duration_min: Option<u32>,
    pub season: Option<String>,
    pub season_year: Option<u16>,
    pub source: Option<String>,
    /// 0–100.
    pub score: Option<u32>,
    pub popularity: Option<u32>,
    pub studios: Vec<String>,
    pub tags: Vec<String>,
    pub characters: Vec<Character>,
    pub related: Vec<Related>,
    pub url: Option<String>,
}

/// A role a voice actor played, matched to TMDB only when opened.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceRole {
    pub anilist: u64,
    pub title: String,
    pub cover: Option<String>,
    pub year: Option<u16>,
    pub format: Option<String>,
    pub character: String,
    pub character_image: Option<String>,
    /// `MAIN`, `SUPPORTING` or `BACKGROUND`.
    pub role: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StaffPage {
    pub id: u64,
    pub name: String,
    pub native: Option<String>,
    pub also_known_as: Vec<String>,
    pub image: Option<String>,
    pub biography: String,
    pub occupations: Vec<String>,
    /// `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, as much as `AniList` knows.
    pub born: Option<String>,
    pub died: Option<String>,
    pub age: Option<u32>,
    pub home_town: Option<String>,
    pub years_active: Vec<i32>,
    pub roles: Vec<VoiceRole>,
    pub url: Option<String>,
}

fn text(value: Option<&String>) -> Option<String> {
    value
        .map(|v| v.trim())
        .filter(|v| !v.is_empty())
        .map(str::to_string)
}

fn large(image: Option<&raw::Image>) -> Option<String> {
    image
        .and_then(|i| i.large.as_deref())
        .filter(|u| u.starts_with("https://"))
        .map(str::to_string)
}

fn title_of(media: &Media) -> String {
    [
        &media.title.english,
        &media.title.romaji,
        &media.title.native,
    ]
    .into_iter()
    .find_map(|t| text(t.as_ref()))
    .unwrap_or_default()
}

fn date(date: Option<&raw::Date>) -> Option<String> {
    let date = date?;
    let year = date.year?;
    Some(match (date.month, date.day) {
        (Some(m), Some(d)) => format!("{year:04}-{m:02}-{d:02}"),
        (Some(m), None) => format!("{year:04}-{m:02}"),
        _ => format!("{year:04}"),
    })
}

/// `AniList` descriptions in plain text: spoilers left out, links and emphasis unwrapped, tags
/// removed, `<br>` as line breaks.
pub fn plain_text(source: &str) -> String {
    let mut out = String::with_capacity(source.len());
    let mut rest = source;
    while let Some(start) = rest.find("~!") {
        out.push_str(&rest[..start]);
        rest = rest[start + 2..]
            .find("!~")
            .map_or("", |end| &rest[start + 2 + end + 2..]);
    }
    out.push_str(rest);
    let out = out
        .replace("<br>", "\n")
        .replace("<br/>", "\n")
        .replace("<br />", "\n");
    let mut plain = String::with_capacity(out.len());
    let mut in_tag = false;
    for ch in out.chars() {
        match ch {
            '<' => in_tag = true,
            '>' if in_tag => in_tag = false,
            _ if !in_tag => plain.push(ch),
            _ => {}
        }
    }
    // [text](link) keeps the text.
    let mut unlinked = String::with_capacity(plain.len());
    let mut rest = plain.as_str();
    while let Some(open) = rest.find('[') {
        let Some(close) = rest[open..].find("](").map(|c| open + c) else {
            break;
        };
        let Some(end) = rest[close..].find(')').map(|e| close + e) else {
            break;
        };
        unlinked.push_str(&rest[..open]);
        unlinked.push_str(&rest[open + 1..close]);
        rest = &rest[end + 1..];
    }
    unlinked.push_str(rest);
    let unlinked = unlinked.replace("__", "").replace("**", "");
    let lines: Vec<&str> = unlinked.lines().map(str::trim_end).collect();
    let mut joined = lines.join("\n");
    while joined.contains("\n\n\n") {
        joined = joined.replace("\n\n\n", "\n\n");
    }
    joined.trim().to_string()
}

async fn query<T: for<'de> Deserialize<'de>>(
    pool: &SqlitePool,
    key: &str,
    query: &str,
    variables: serde_json::Value,
) -> AppResult<Option<T>> {
    let body = serde_json::json!({ "query": query, "variables": variables });
    let text = graphql(pool, &format!("{ENDPOINT}#{key}"), CACHE_FOR_SECS, &body).await?;
    Ok(serde_json::from_str::<Reply<T>>(&text)?.data)
}

/// The `AniList` entry of an anime movie, by its names and a year at most one apart.
pub async fn movie_entry(
    pool: &SqlitePool,
    names: &[&str],
    year: Option<u16>,
) -> AppResult<Option<u64>> {
    let mut tried = HashSet::new();
    for name in names.iter().map(|n| n.trim()).filter(|n| !n.is_empty()) {
        if !tried.insert(name.to_lowercase()) {
            continue;
        }
        let page: Option<PageData> = query(
            pool,
            &format!("movie/{}", name.to_lowercase()),
            &movie_query(),
            serde_json::json!({ "search": name }),
        )
        .await?;
        let found = page
            .and_then(|p| p.page)
            .map(|p| p.media)
            .unwrap_or_default()
            .into_iter()
            .find(|m| {
                let at = m.season_year.or(m.start_date.as_ref().and_then(|d| d.year));
                match (at, year) {
                    (Some(a), Some(b)) => a.abs_diff(b) <= 1,
                    _ => false,
                }
            });
        if let Some(found) = found {
            return Ok(Some(found.id));
        }
    }
    Ok(None)
}

fn characters(edges: Vec<raw::CharacterEdge>) -> Vec<Character> {
    edges
        .into_iter()
        .filter_map(|edge| {
            let name = text(edge.node.name.full.as_ref())?;
            let voice = edge.voice_actors.into_iter().find_map(|p| {
                Some(Voice {
                    id: p.id,
                    name: text(p.name.full.as_ref())?,
                    native: text(p.name.native.as_ref()),
                    image: large(p.image.as_ref()),
                })
            });
            Some(Character {
                name,
                image: large(edge.node.image.as_ref()),
                role: edge.role.unwrap_or_default(),
                voice,
            })
        })
        .collect()
}

fn tags(tags: Vec<raw::Tag>) -> Vec<String> {
    tags.into_iter()
        .filter(|t| t.rank >= TAG_MIN_RANK && !t.is_media_spoiler && !t.is_general_spoiler)
        .map(|t| t.name)
        .take(TAGS_SHOWN)
        .collect()
}

const RELATIONS: [&str; 6] = [
    "PREQUEL",
    "SEQUEL",
    "PARENT",
    "SIDE_STORY",
    "SPIN_OFF",
    "ALTERNATIVE",
];

/// Related anime that are other TMDB titles (several cours of one show are one TMDB show).
async fn related(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    edges: Vec<raw::Relation>,
    own: &str,
) -> Vec<Related> {
    let candidates: Vec<(String, Media)> = edges
        .into_iter()
        .filter(|e| e.node.kind.as_deref() == Some("ANIME"))
        .filter_map(|e| {
            let relation = e.relation_type?;
            RELATIONS
                .contains(&relation.as_str())
                .then_some((relation, e.node.media))
        })
        .take(RELATIONS_MATCHED)
        .collect();
    let found: Vec<Related> = futures_util::stream::iter(candidates)
        .map(|(relation, media)| async move {
            let title = match_title(tmdb, pool, &reference(&media)).await?;
            Some(Related { relation, title })
        })
        .buffered(MATCHES_AT_ONCE)
        .filter_map(|r| async move { r })
        .collect()
        .await;
    let mut seen = HashSet::from([own.to_string()]);
    found
        .into_iter()
        .filter(|r| seen.insert(r.title.id.clone()))
        .collect()
}

/// `own` is the page's TMDB title id, left out of the related entries.
pub async fn details(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    anilist: u64,
    own: &str,
) -> AppResult<Option<AnimeDetails>> {
    let data: Option<MediaData<raw::Details>> = query(
        pool,
        &format!("media/{anilist}"),
        &media_query(),
        serde_json::json!({ "id": anilist, "characters": CHARACTERS }),
    )
    .await?;
    let Some(d) = data.and_then(|d| d.media) else {
        return Ok(None);
    };
    let related = related(
        tmdb,
        pool,
        d.relations.map(|r| r.edges).unwrap_or_default(),
        own,
    )
    .await;
    Ok(Some(AnimeDetails {
        anilist: d.media.id,
        mal: d.id_mal,
        format: d.media.format.clone(),
        status: d.status,
        episodes: d.episodes.filter(|n| *n > 0),
        duration_min: d.duration.filter(|n| *n > 0),
        season: d.season,
        season_year: d
            .media
            .season_year
            .or(d.media.start_date.as_ref().and_then(|s| s.year)),
        source: d.source,
        score: d.average_score.filter(|s| *s > 0),
        popularity: d.popularity.filter(|p| *p > 0),
        studios: d
            .studios
            .map(|s| s.nodes.into_iter().map(|n| n.name).collect())
            .unwrap_or_default(),
        tags: tags(d.tags),
        characters: characters(d.characters.map(|c| c.edges).unwrap_or_default()),
        related,
        url: text(d.site_url.as_ref()),
    }))
}

pub async fn staff(pool: &SqlitePool, id: u64) -> AppResult<StaffPage> {
    let data: Option<StaffData> = query(
        pool,
        &format!("staff/{id}"),
        &staff_query(),
        serde_json::json!({ "id": id, "roles": ROLES }),
    )
    .await?;
    let s = data
        .and_then(|d| d.staff)
        .ok_or_else(|| AppError::ContentNotAvailable("AniList has no such person".into()))?;
    let name = text(s.name.full.as_ref())
        .ok_or_else(|| AppError::ContentNotAvailable("AniList has no name for them".into()))?;
    let roles = s
        .character_media
        .map(|c| c.edges)
        .unwrap_or_default()
        .into_iter()
        .filter(|e| e.node.kind.as_deref() == Some("ANIME"))
        .flat_map(|edge| {
            let media = &edge.node.media;
            let title = title_of(media);
            let year = media
                .season_year
                .or(media.start_date.as_ref().and_then(|d| d.year));
            let cover = large(edge.node.cover.as_ref());
            let role = edge.character_role.clone().unwrap_or_default();
            edge.characters
                .iter()
                .filter_map(|c| {
                    Some(VoiceRole {
                        anilist: media.id,
                        title: title.clone(),
                        cover: cover.clone(),
                        year,
                        format: media.format.clone(),
                        character: text(c.name.full.as_ref())?,
                        character_image: large(c.image.as_ref()),
                        role: role.clone(),
                    })
                })
                .collect::<Vec<_>>()
        })
        .filter(|r| !r.title.is_empty())
        .collect();
    Ok(StaffPage {
        id: s.id,
        native: text(s.name.native.as_ref()).filter(|n| *n != name),
        also_known_as: s
            .name
            .alternative
            .iter()
            .filter_map(|a| text(Some(a)))
            .collect(),
        name,
        image: large(s.image.as_ref()),
        biography: s.description.as_deref().map(plain_text).unwrap_or_default(),
        occupations: s.primary_occupations,
        born: date(s.date_of_birth.as_ref()),
        died: date(s.date_of_death.as_ref()),
        age: s.age,
        home_town: text(s.home_town.as_ref()),
        years_active: s.years_active,
        roles,
        url: text(s.site_url.as_ref()),
    })
}

/// The TMDB title of an `AniList` entry, for opening a voice actor's role.
pub async fn match_entry(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    anilist: u64,
) -> AppResult<Option<TitleSummary>> {
    let data: Option<MediaData<Media>> = query(
        pool,
        &format!("entry/{anilist}"),
        &entry_query(),
        serde_json::json!({ "id": anilist }),
    )
    .await?;
    let Some(media) = data.and_then(|d| d.media) else {
        return Ok(None);
    };
    Ok(match_title(tmdb, pool, &reference(&media)).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn descriptions_become_plain_text_without_spoilers() {
        assert_eq!(
            plain_text(
                "__Height:__ 160 cm<br><br><br>Voices [Frieren](https://anilist.co/character/1). ~!She dies.!~ <i>Loves</i> grimoires."
            ),
            "Height: 160 cm\n\nVoices Frieren.  Loves grimoires."
        );
        assert_eq!(plain_text("An unclosed ~!spoiler"), "An unclosed");
        assert_eq!(plain_text("[not a link"), "[not a link");
    }

    #[test]
    fn details_keep_safe_tags_and_voiced_characters() {
        let d: raw::Details = serde_json::from_value(serde_json::json!({
            "id": 154_587, "format": "TV", "seasonYear": 2023,
            "title": {"romaji": "Sousou no Frieren", "english": "Frieren: Beyond Journey's End"},
            "idMal": 52991, "averageScore": 89,
            "tags": [
                {"name": "Elf", "rank": 95},
                {"name": "Twist", "rank": 90, "isMediaSpoiler": true},
                {"name": "Minor", "rank": 20}
            ],
            "characters": {"edges": [
                {"role": "MAIN", "node": {"id": 1, "name": {"full": "Frieren"}, "image": {"large": "https://s4.anilist.co/f.png"}},
                 "voiceActors": [{"id": 95_869, "name": {"full": "Atsumi Tanezaki", "native": "種﨑敦美"}, "image": {"large": "http://insecure"}}]},
                {"role": "SUPPORTING", "node": {"id": 2, "name": {"full": " "}}}
            ]}
        }))
        .unwrap();
        assert_eq!(d.id_mal, Some(52991));
        assert_eq!(tags(d.tags), ["Elf"]);
        let chars = characters(d.characters.unwrap().edges);
        assert_eq!(chars.len(), 1);
        let voice = chars[0].voice.as_ref().unwrap();
        assert_eq!(
            (voice.id, voice.native.as_deref(), voice.image.as_deref()),
            (95_869, Some("種﨑敦美"), None)
        );
        assert_eq!(title_of(&d.media), "Frieren: Beyond Journey's End");
    }

    #[test]
    fn partial_dates_read_as_far_as_known() {
        let full = raw::Date {
            year: Some(1990),
            month: Some(3),
            day: Some(7),
        };
        let year = raw::Date {
            year: Some(1990),
            month: None,
            day: None,
        };
        assert_eq!(date(Some(&full)).as_deref(), Some("1990-03-07"));
        assert_eq!(date(Some(&year)).as_deref(), Some("1990"));
        assert_eq!(date(None), None);
    }
}
