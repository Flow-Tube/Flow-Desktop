//! The studios and franchises shelf on the Movies & TV home (Q9): a hand-picked table of TMDB
//! studios, networks and collections, each read through the details cache for its name, logo or
//! backdrop. A card that can't be read is left out.

use futures_util::StreamExt as _;
use serde::Serialize;
use sqlx::SqlitePool;

use super::collection::collection;
use super::company::{CompanyKind, company};
use super::tmdb::Tmdb;

const AT_ONCE: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Pick {
    Company(u64),
    Network(u64),
    Collection(u64),
}

/// Studios first, then franchises, mixed so the first screen shows both.
const PICKS: [Pick; 16] = [
    Pick::Company(420),        // Marvel Studios
    Pick::Collection(10),      // Star Wars
    Pick::Company(3),          // Pixar
    Pick::Collection(1241),    // Harry Potter
    Pick::Company(10_342),     // Studio Ghibli
    Pick::Collection(119),     // The Lord of the Rings
    Pick::Company(41_077),     // A24
    Pick::Collection(9485),    // The Fast and the Furious
    Pick::Company(1),          // Lucasfilm
    Pick::Collection(645),     // James Bond
    Pick::Company(9993),       // DC
    Pick::Collection(87_359),  // Mission: Impossible
    Pick::Company(174),        // Warner Bros. Pictures
    Pick::Collection(404_609), // John Wick
    Pick::Company(882),        // Toho
    Pick::Network(49),         // HBO
];

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum BrandKind {
    Company,
    Network,
    Collection,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Brand {
    pub kind: BrandKind,
    pub id: u64,
    pub name: String,
    /// A studio's or network's logo.
    pub logo: Option<String>,
    /// A collection's backdrop.
    pub backdrop: Option<String>,
}

async fn card(tmdb: &Tmdb, pool: &SqlitePool, pick: Pick) -> Option<Brand> {
    let brand = match pick {
        Pick::Company(id) | Pick::Network(id) => {
            let (kind, brand) = if matches!(pick, Pick::Company(_)) {
                (CompanyKind::Company, BrandKind::Company)
            } else {
                (CompanyKind::Network, BrandKind::Network)
            };
            let c = company(tmdb, pool, kind, id).await.ok()?;
            c.logo.as_ref()?;
            Brand {
                kind: brand,
                id,
                name: c.name,
                logo: c.logo,
                backdrop: None,
            }
        }
        Pick::Collection(id) => {
            let c = collection(tmdb, pool, id).await.ok()?;
            c.backdrop.as_ref()?;
            Brand {
                kind: BrandKind::Collection,
                id,
                name: c.name,
                logo: None,
                backdrop: c.backdrop,
            }
        }
    };
    Some(brand).filter(|b| !b.name.trim().is_empty())
}

pub async fn brands(tmdb: &Tmdb, pool: &SqlitePool) -> Vec<Brand> {
    futures_util::stream::iter(PICKS)
        .map(|pick| card(tmdb, pool, pick))
        .buffered(AT_ONCE)
        .filter_map(|b| async move { b })
        .collect()
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_pick_is_listed_once() {
        let mut seen = std::collections::HashSet::new();
        assert!(PICKS.iter().all(|p| seen.insert(*p)));
    }
}
