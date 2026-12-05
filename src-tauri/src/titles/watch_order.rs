//! An anime's watch order (4.4): `AniList`'s prequel and sequel links walked from the title both
//! ways into one list, with the side stories of each entry after it, marked optional. One request
//! per entry, cached for a week, at most `MAX_STEPS` of them.

use std::collections::{HashMap, HashSet};

use futures_util::StreamExt as _;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::anilist::{ENDPOINT, Media, graphql, reference};
use super::catalog::match_title;
use super::model::TitleSummary;
use super::tmdb::Tmdb;
use crate::errors::AppResult;

const MAX_STEPS: usize = 25;
const CACHE_FOR_SECS: i64 = 7 * 24 * 3_600;
const MATCHES_AT_ONCE: usize = 4;

fn node_query() -> String {
    let entry = "id format seasonYear startDate { year } title { romaji english native } synonyms";
    format!(
        "query ($id: Int) {{ Media(id: $id, type: ANIME) {{ {entry}
  relations {{ edges {{ relationType node {{ type {entry} }} }} }} }} }}"
    )
}

#[derive(Deserialize)]
struct Reply {
    data: Option<Data>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Data {
    media: Option<Node>,
}

#[derive(Deserialize)]
struct Node {
    #[serde(flatten)]
    media: Media,
    relations: Option<Edges>,
}

#[derive(Deserialize)]
struct Edges {
    #[serde(default)]
    edges: Vec<Edge>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Edge {
    relation_type: Option<String>,
    node: EdgeNode,
}

#[derive(Deserialize)]
struct EdgeNode {
    #[serde(rename = "type")]
    kind: Option<String>,
    #[serde(flatten)]
    media: Media,
}

impl Node {
    /// The anime linked by `relation` (`PREQUEL`, `SEQUEL`, `SIDE_STORY`).
    fn linked(&self, relation: &str) -> impl Iterator<Item = &Media> {
        self.relations
            .iter()
            .flat_map(|r| r.edges.iter())
            .filter(move |e| {
                e.relation_type.as_deref() == Some(relation)
                    && e.node.kind.as_deref() == Some("ANIME")
            })
            .map(|e| &e.node.media)
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OrderEntry {
    pub anilist: u64,
    pub name: String,
    /// `AniList`'s format: `TV`, `MOVIE`, `OVA`, `ONA`, `SPECIAL`, `TV_SHORT`.
    pub format: Option<String>,
    pub year: Option<u16>,
    /// A side story, not needed to follow the main story.
    pub optional: bool,
    /// The entry whose page this is.
    pub current: bool,
    /// Its TMDB title, when one matches; several cours of a show are often one TMDB show.
    pub title: Option<TitleSummary>,
}

async fn node(pool: &SqlitePool, id: u64) -> AppResult<Option<Node>> {
    let body = serde_json::json!({ "query": node_query(), "variables": { "id": id } });
    let text = graphql(
        pool,
        &format!("{ENDPOINT}#order/{id}"),
        CACHE_FOR_SECS,
        &body,
    )
    .await?;
    Ok(serde_json::from_str::<Reply>(&text)?
        .data
        .and_then(|d| d.media))
}

/// The main story's ids in order, and the side stories hanging off each, from the nodes read.
fn order(chain: &[u64], nodes: &HashMap<u64, Node>) -> Vec<(u64, bool)> {
    let mut seen: HashSet<u64> = chain.iter().copied().collect();
    let mut out = Vec::new();
    for id in chain {
        out.push((*id, false));
        if let Some(node) = nodes.get(id) {
            let mut sides: Vec<&Media> = node
                .linked("SIDE_STORY")
                .filter(|m| seen.insert(m.id))
                .collect();
            sides.sort_by_key(|m| m.season_year.or(m.start_date.as_ref().and_then(|d| d.year)));
            out.extend(sides.into_iter().map(|m| (m.id, true)));
        }
    }
    out.truncate(MAX_STEPS);
    out
}

/// Walks from `start` along `relation` until the chain ends, loops or the step budget runs out.
async fn walk(
    pool: &SqlitePool,
    nodes: &mut HashMap<u64, Node>,
    start: u64,
    relation: &str,
    budget: &mut usize,
) -> AppResult<Vec<u64>> {
    let mut found = Vec::new();
    let mut current = start;
    loop {
        let next = nodes
            .get(&current)
            .and_then(|n| n.linked(relation).next())
            .map(|m| m.id);
        let Some(next) =
            next.filter(|id| *id != start && !found.contains(id) && !nodes.contains_key(id))
        else {
            break;
        };
        if *budget == 0 {
            break;
        }
        *budget -= 1;
        let Some(read) = node(pool, next).await? else {
            break;
        };
        nodes.insert(next, read);
        found.push(next);
        current = next;
    }
    Ok(found)
}

/// The watch order of the anime `anilist`; empty when it has no prequel or sequel.
pub async fn watch_order(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    anilist: u64,
) -> AppResult<Vec<OrderEntry>> {
    let Some(root) = node(pool, anilist).await? else {
        return Ok(Vec::new());
    };
    let mut nodes = HashMap::from([(anilist, root)]);
    let mut budget = MAX_STEPS - 1;
    let mut before = walk(pool, &mut nodes, anilist, "PREQUEL", &mut budget).await?;
    let after = walk(pool, &mut nodes, anilist, "SEQUEL", &mut budget).await?;
    if before.is_empty() && after.is_empty() {
        return Ok(Vec::new());
    }
    before.reverse();
    let chain: Vec<u64> = before
        .into_iter()
        .chain(std::iter::once(anilist))
        .chain(after)
        .collect();
    // A side story is only known from the edge pointing at it, so its fields come from there.
    let mut media: HashMap<u64, &Media> = HashMap::new();
    for node in nodes.values() {
        media.insert(node.media.id, &node.media);
        for side in node.linked("SIDE_STORY") {
            media.entry(side.id).or_insert(side);
        }
    }
    let entries: Vec<(u64, bool, super::catalog::Reference, String, Option<String>)> =
        order(&chain, &nodes)
            .into_iter()
            .filter_map(|(id, optional)| {
                let m = media.get(&id)?;
                let reference = reference(m);
                let name = reference.title.clone();
                Some((id, optional, reference, name, m.format.clone()))
            })
            .collect();
    Ok(futures_util::stream::iter(entries)
        .map(|(id, optional, reference, name, format)| async move {
            let title = match_title(tmdb, pool, &reference).await;
            OrderEntry {
                anilist: id,
                name,
                format,
                year: reference.year,
                optional,
                current: id == anilist,
                title,
            }
        })
        .buffered(MATCHES_AT_ONCE)
        .collect()
        .await)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(id: u64, edges: &[(&str, u64, u16)]) -> Node {
        serde_json::from_value(serde_json::json!({
            "id": id, "title": {"romaji": format!("Entry {id}")},
            "relations": {"edges": edges.iter().map(|(relation, to, year)| serde_json::json!({
                "relationType": relation,
                "node": {"type": "ANIME", "id": to, "seasonYear": year, "title": {"romaji": format!("Entry {to}")}}
            })).collect::<Vec<_>>()}
        }))
        .unwrap()
    }

    #[test]
    fn side_stories_follow_their_entry_once_in_date_order() {
        let nodes = HashMap::from([
            (
                1,
                node(
                    1,
                    &[
                        ("SEQUEL", 2, 2020),
                        ("SIDE_STORY", 11, 2021),
                        ("SIDE_STORY", 10, 2019),
                    ],
                ),
            ),
            (
                2,
                node(
                    2,
                    &[
                        ("PREQUEL", 1, 2019),
                        ("SIDE_STORY", 10, 2019),
                        ("SPIN_OFF", 30, 2022),
                    ],
                ),
            ),
        ]);
        assert_eq!(
            order(&[1, 2], &nodes),
            [(1, false), (10, true), (11, true), (2, false)]
        );
    }

    #[test]
    fn the_order_stops_at_the_step_budget() {
        let chain: Vec<u64> = (1..=40).collect();
        assert_eq!(order(&chain, &HashMap::new()).len(), MAX_STEPS);
    }
}
