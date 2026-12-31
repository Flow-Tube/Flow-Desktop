//! Facts about an artist from the `MusicBrainz` web service, which needs no account. Requests carry
//! only the artist's name, channel or `MusicBrainz` id.

use std::time::Duration;

use reqwest::header::USER_AGENT;
use reqwest::{StatusCode, Url};
use serde_json::Value;
use tokio::sync::Mutex;
use tokio::time::{Instant, sleep_until};
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

use super::http::shared_client;
use crate::errors::{AppError, AppResult};
use crate::models::music::{ArtistFacts, ArtistFactsLink};

const BASE_URL: &str = "https://musicbrainz.org/ws/2";
const ATTEMPTS: u32 = 3;
const SEARCH_HITS: &str = "5";
/// `MusicBrainz` answers one request a second from each client.
const INTERVAL: Duration = Duration::from_secs(1);
const MAX_GENRES: usize = 5;
const MAX_LINKS: usize = 4;
/// Most telling first, which is the order the links are kept in.
const LINK_KINDS: [&str; 4] = [
    "official homepage",
    "social network",
    "bandcamp",
    "soundcloud",
];

/// When the next request may go out.
static NEXT_REQUEST: Mutex<Option<Instant>> = Mutex::const_new(None);

/// `None` when no artist there has this channel or goes by this name.
pub async fn artist_facts(channel_id: &str, name: &str) -> AppResult<Option<ArtistFacts>> {
    let Some(id) = artist_id(channel_id, name).await? else {
        return Ok(None);
    };
    let artist = get(
        &format!("{BASE_URL}/artist/{id}"),
        &[("inc", "url-rels+genres")],
    )
    .await?;
    Ok(Some(parse_artist(&artist)))
}

/// The artist linked to the channel, which can't be a namesake, else the one with this name.
async fn artist_id(channel_id: &str, name: &str) -> AppResult<Option<String>> {
    let music = format!("https://music.youtube.com/channel/{channel_id}");
    let main = format!("https://www.youtube.com/channel/{channel_id}");
    let links = get(
        &format!("{BASE_URL}/url"),
        &[
            ("resource", music.as_str()),
            ("resource", main.as_str()),
            ("inc", "artist-rels"),
        ],
    )
    .await?;
    if let Some(id) = linked_id(&links, name) {
        return Ok(Some(id.to_owned()));
    }
    let query = format!("artist:\"{}\"", name.replace(['"', '\\'], ""));
    let hits = get(
        &format!("{BASE_URL}/artist"),
        &[("query", query.as_str()), ("limit", SEARCH_HITS)],
    )
    .await?;
    Ok(matching_id(&hits, name).map(str::to_owned))
}

/// The service answers 503 whenever it is busy, which is often, so that is worth asking again.
async fn get(url: &str, query: &[(&str, &str)]) -> AppResult<Value> {
    let url = Url::parse_with_params(url, query.iter().chain(&[("fmt", "json")]))
        .map_err(|error| AppError::Internal(error.to_string()))?;
    let mut attempt = 1;
    loop {
        wait_for_turn().await;
        let response = shared_client()
            .get(url.clone())
            .header(USER_AGENT, user_agent())
            .send()
            .await
            .map_err(|error| AppError::Network(error.without_url().to_string()))?;
        if response.status() == StatusCode::SERVICE_UNAVAILABLE && attempt < ATTEMPTS {
            attempt += 1;
            continue;
        }
        return response
            .error_for_status()
            .map_err(|error| AppError::Network(error.without_url().to_string()))?
            .json()
            .await
            .map_err(|error| AppError::Network(error.without_url().to_string()));
    }
}

async fn wait_for_turn() {
    let mut next = NEXT_REQUEST.lock().await;
    if let Some(at) = *next {
        sleep_until(at).await;
    }
    *next = Some(Instant::now() + INTERVAL);
}

/// `MusicBrainz` asks each app to name itself and where to reach it.
fn user_agent() -> String {
    format!(
        "FlowDesktop/{} ( {} )",
        env!("CARGO_PKG_VERSION"),
        "https://github.com/Flow-Tube/Flow-Desktop"
    )
}

/// The artist the channel's links point to. A channel several artists share goes to its namesake.
fn linked_id<'a>(links: &'a Value, name: &str) -> Option<&'a str> {
    let artists: Vec<&Value> = links["urls"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|url| url["relations"].as_array())
        .flatten()
        .filter_map(|relation| relation.get("artist"))
        .collect();
    let first = artists.first()?["id"].as_str()?;
    if artists.iter().all(|artist| artist["id"] == first) {
        return Some(first);
    }
    let wanted = match_key(name);
    artists.into_iter().find(|artist| {
        artist["name"]
            .as_str()
            .is_some_and(|n| match_key(n) == wanted)
    })?["id"]
        .as_str()
}

/// The best hit whose name, or one of its other names, is `name`. The top hit always scores
/// full marks, so the score says nothing about whether it is the same artist.
fn matching_id<'a>(hits: &'a Value, name: &str) -> Option<&'a str> {
    let wanted = match_key(name);
    let named = |value: &Value| {
        value["name"]
            .as_str()
            .is_some_and(|n| match_key(n) == wanted)
    };
    let artists = hits["artists"].as_array()?;
    artists.iter().find(|artist| named(artist)).or_else(|| {
        artists.iter().find(|artist| {
            artist["aliases"]
                .as_array()
                .is_some_and(|aliases| aliases.iter().any(named))
        })
    })?["id"]
        .as_str()
}

/// A name without its case, accents and spare spaces.
fn match_key(name: &str) -> String {
    let plain: String = name
        .to_lowercase()
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect();
    plain.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_artist(artist: &Value) -> ArtistFacts {
    let text = |value: &Value| value.as_str().filter(|s| !s.is_empty()).map(str::to_owned);
    let mut genres: Vec<(i64, &str)> = artist["genres"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|genre| {
            Some((
                genre["count"].as_i64().unwrap_or(0),
                genre["name"].as_str()?,
            ))
        })
        .collect();
    genres.sort_by_key(|(count, _)| std::cmp::Reverse(*count));

    let mut links: Vec<(usize, ArtistFactsLink)> = artist["relations"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|relation| relation["ended"] != true)
        .filter_map(|relation| {
            let kind = relation["type"].as_str()?;
            let rank = LINK_KINDS.iter().position(|known| *known == kind)?;
            let url = relation["url"]["resource"].as_str()?;
            url.starts_with("http").then(|| {
                let link = ArtistFactsLink {
                    url: url.to_string(),
                    official_site: rank == 0,
                };
                (rank, link)
            })
        })
        .collect();
    links.sort_by_key(|(rank, _)| *rank);

    ArtistFacts {
        is_person: artist["type"] == "Person",
        place: text(&artist["begin-area"]["name"]).or_else(|| text(&artist["area"]["name"])),
        begin_date: text(&artist["life-span"]["begin"]),
        genres: genres
            .into_iter()
            .take(MAX_GENRES)
            .map(|(_, name)| name.to_string())
            .collect(),
        links: links
            .into_iter()
            .take(MAX_LINKS)
            .map(|(_, link)| link)
            .collect(),
        ..ArtistFacts::default()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn only_an_artist_of_that_name_matches() {
        let hits = json!({ "artists": [
            { "id": "other", "name": "Beyond", "score": 100 },
            { "id": "alias", "name": "B", "aliases": [{ "name": "Queen  Bey" }] },
            { "id": "right", "name": "Beyonc\u{e9}" }
        ] });
        assert_eq!(matching_id(&hits, "BEYONCE "), Some("right"));
        assert_eq!(matching_id(&hits, "Queen Bey"), Some("alias"));
        assert_eq!(matching_id(&hits, "Nobody"), None);
        assert_eq!(matching_id(&json!({}), "Beyond"), None);
    }

    #[test]
    fn a_linked_channel_names_its_artist() {
        let artist = |id: &str, name: &str| json!({ "artist": { "id": id, "name": name } });
        let links = |artists: Vec<Value>| json!({ "urls": [{ "relations": artists }] });
        let one = links(vec![artist("a", "Any"), artist("a", "Any")]);
        assert_eq!(linked_id(&one, "Other spelling"), Some("a"));
        let shared = links(vec![artist("a", "Label"), artist("b", "Token")]);
        assert_eq!(linked_id(&shared, "token"), Some("b"));
        assert_eq!(linked_id(&shared, "Nobody"), None);
        assert_eq!(linked_id(&json!({ "urls": [] }), "token"), None);
    }

    #[test]
    fn facts_keep_the_top_genres_and_live_official_links() {
        let facts = parse_artist(&json!({
            "type": "Person",
            "area": { "name": "United States" },
            "begin-area": { "name": "St. Joseph" },
            "life-span": { "begin": "1972-10-17" },
            "genres": [{ "name": "rap", "count": 2 }, { "name": "hip hop", "count": 9 }],
            "relations": [
                { "type": "social network", "url": { "resource": "https://x.com/a" } },
                { "type": "social network", "ended": true, "url": { "resource": "https://old.example" } },
                { "type": "discogs", "url": { "resource": "https://discogs.example" } },
                { "type": "official homepage", "url": { "resource": "https://a.example" } }
            ]
        }));
        assert!(facts.is_person);
        assert_eq!(facts.place.as_deref(), Some("St. Joseph"));
        assert_eq!(facts.begin_date.as_deref(), Some("1972-10-17"));
        assert_eq!(facts.genres, ["hip hop", "rap"]);
        let urls: Vec<_> = facts.links.iter().map(|link| link.url.as_str()).collect();
        assert_eq!(urls, ["https://a.example", "https://x.com/a"]);
        assert!(facts.links[0].official_site && !facts.links[1].official_site);
    }
}
