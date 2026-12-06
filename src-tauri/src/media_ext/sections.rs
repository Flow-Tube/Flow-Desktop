//! Browse rows from sources (G27): a provider's `sections()` lists rows such as "latest dubbed
//! episodes". Each item is matched to its TMDB title; ones that can't be matched with confidence
//! are left out, so a row only ever opens real title pages.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt as _;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tokio::sync::Semaphore;

use super::manifest::Kind;
use super::repo::catalog::Loaded;
use super::resolve::Caller;
use super::sandbox::Entry;
use crate::titles::catalog::{Reference, match_title};
use crate::titles::model::{TitleKind, TitleSummary};
use crate::titles::tmdb::Tmdb;

const MAX_SECTIONS: usize = 8;
const MAX_ITEMS: usize = 24;
const CACHE_FOR: Duration = Duration::from_mins(30);
/// TMDB lookups running at once while rows are matched.
const MATCHES_AT_ONCE: usize = 6;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogItem {
    title: String,
    kind: String,
    #[serde(default)]
    alt_titles: Vec<String>,
    year: Option<u16>,
    tmdb: Option<u64>,
    imdb: Option<String>,
    anilist: Option<u64>,
    episode: Option<u32>,
    #[serde(default)]
    audio_langs: Vec<String>,
    #[serde(default)]
    sub_langs: Vec<String>,
}

#[derive(Deserialize)]
struct RawSection {
    id: String,
    title: String,
    #[serde(default)]
    items: Vec<CatalogItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionItem {
    #[serde(flatten)]
    pub title: TitleSummary,
    /// The newest episode out, for "latest" rows.
    pub episode: Option<u32>,
    /// The version this row is: dubbed into these languages, or subtitled in these.
    pub audio_langs: Vec<String>,
    pub sub_langs: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSection {
    pub provider_id: String,
    pub provider_name: String,
    pub id: String,
    /// In the site's own language.
    pub title: String,
    pub items: Vec<SectionItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SectionsUpdate {
    pub sections: Vec<ProviderSection>,
    pub done: bool,
}

type CacheKey = (String, String);
/// Each provider's matched rows, with when they were made.
type Cached = HashMap<CacheKey, (Vec<ProviderSection>, Instant)>;
static CACHE: LazyLock<Mutex<Cached>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn reference(item: &CatalogItem) -> Reference {
    Reference {
        kind: Some(if item.kind == "movie" {
            TitleKind::Movie
        } else {
            TitleKind::Tv
        }),
        title: item.title.clone(),
        alt_titles: item.alt_titles.clone(),
        year: item.year,
        tmdb: item.tmdb,
        imdb: item.imdb.clone(),
        anilist: item.anilist,
    }
}

async fn matched(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    slots: &Semaphore,
    item: CatalogItem,
) -> Option<SectionItem> {
    let _slot = slots.acquire().await.ok()?;
    let title = match_title(tmdb, pool, &reference(&item)).await?;
    Some(SectionItem {
        title,
        episode: item.episode,
        audio_langs: item.audio_langs,
        sub_langs: item.sub_langs,
    })
}

/// One provider's rows, matched; from the cache while it is fresh.
async fn provider_sections(
    caller: &dyn Caller,
    loaded: &Loaded,
    tmdb: &Tmdb,
    pool: &SqlitePool,
    slots: &Semaphore,
) -> Vec<ProviderSection> {
    let manifest = &loaded.script.manifest;
    let key = (loaded.id.clone(), manifest.version.clone());
    if let Some((rows, at)) = CACHE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get(&key)
        && at.elapsed() < CACHE_FOR
    {
        return rows.clone();
    }
    let raw: Vec<RawSection> = match caller
        .call(loaded.script.clone(), Entry::Sections, "null".into())
        .await
    {
        Ok(output) => serde_json::from_str(&output).unwrap_or_default(),
        Err(error) => {
            tracing::info!(target: "flow_desktop::media_ext", provider = %loaded.id, %error, "a source's browse rows failed");
            return Vec::new();
        }
    };
    let mut rows = Vec::new();
    for section in raw.into_iter().take(MAX_SECTIONS) {
        let wanted = section.items.len().min(MAX_ITEMS);
        let found: Vec<SectionItem> =
            futures_util::stream::iter(section.items.into_iter().take(MAX_ITEMS))
                .map(|item| matched(tmdb, pool, slots, item))
                .buffered(MATCHES_AT_ONCE)
                .filter_map(|item| async move { item })
                .collect()
                .await;
        let mut seen = HashSet::new();
        let items: Vec<SectionItem> = found
            .into_iter()
            .filter(|i| seen.insert(i.title.id.clone()))
            .collect();
        tracing::info!(target: "flow_desktop::media_ext", provider = %loaded.id, row = %section.id, matched = items.len(), offered = wanted, "a source's browse row");
        if !items.is_empty() {
            rows.push(ProviderSection {
                provider_id: loaded.id.clone(),
                provider_name: manifest.name.clone(),
                id: section.id,
                title: section.title,
                items,
            });
        }
    }
    CACHE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .insert(key, (rows.clone(), Instant::now()));
    rows
}

/// Asks every enabled provider for its rows; `send` gets the rows so far after each one answers.
pub fn start(
    extensions: Vec<Loaded>,
    tmdb: Tmdb,
    pool: SqlitePool,
    caller: Arc<dyn Caller>,
    send: Arc<dyn Fn(SectionsUpdate) + Send + Sync>,
) {
    tokio::spawn(async move {
        let slots = Arc::new(Semaphore::new(MATCHES_AT_ONCE));
        let mut tasks = tokio::task::JoinSet::new();
        for loaded in extensions.into_iter().filter(|e| e.kind == Kind::Provider) {
            let (tmdb, pool, caller, slots) =
                (tmdb.clone(), pool.clone(), caller.clone(), slots.clone());
            tasks.spawn(async move {
                provider_sections(caller.as_ref(), &loaded, &tmdb, &pool, &slots).await
            });
        }
        let mut all = Vec::new();
        while let Some(joined) = tasks.join_next().await {
            let Ok(rows) = joined else { continue };
            if rows.is_empty() {
                continue;
            }
            all.extend(rows);
            send(SectionsUpdate {
                sections: all.clone(),
                done: false,
            });
        }
        send(SectionsUpdate {
            sections: all,
            done: true,
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media_ext::manifest::Manifest;
    use crate::media_ext::runtime::AppCaller;
    use crate::media_ext::sandbox::Script;
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[tokio::test]
    async fn rows_keep_only_titles_that_match() {
        let server = MockServer::start().await;
        Mock::given(path("/tv/1399"))
            .respond_with(ResponseTemplate::new(200).set_body_string(
                r#"{"id":1399,"name":"Game of Thrones","first_air_date":"2011-04-17"}"#,
            ))
            .mount(&server)
            .await;
        Mock::given(path("/search/tv"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_string(r#"{"page":1,"total_pages":1,"results":[]}"#),
            )
            .mount(&server)
            .await;
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let manifest: Manifest = serde_json::from_value(serde_json::json!({
            "id": "dev.t.provider.rows", "name": "Rows", "version": "1.0.0", "api": "0.2", "kind": "provider",
            "permissions": {"hosts": ["site.tld"]}
        }))
        .unwrap();
        let source = r#"export default {
            async resolve() { return []; },
            async sections() { return [
                { id: "latest-dub", title: "Latest dubbed", items: [
                    { title: "Game of Thrones", kind: "show", tmdb: 1399, episode: 3, audioLangs: ["it"] },
                    { title: "Nothing Like It", kind: "show", year: 2026 },
                ] },
                { id: "empty", title: "Empty", items: [{ title: "Also Unknown", kind: "show" }] },
            ]; },
        };"#;
        let loaded = Loaded {
            id: "dev.t.provider.rows".into(),
            kind: Kind::Provider,
            priority: 0,
            status: None,
            script: Arc::new(Script::new(
                manifest,
                source.into(),
                &std::collections::BTreeMap::default(),
            )),
        };
        let tmdb = Tmdb::for_tests(server.uri(), Some("token"));
        let rows = provider_sections(&AppCaller, &loaded, &tmdb, &pool, &Semaphore::new(2)).await;
        assert_eq!(rows.len(), 1, "the row with nothing matched is left out");
        assert_eq!(
            (rows[0].id.as_str(), rows[0].items.len()),
            ("latest-dub", 1)
        );
        let item = &rows[0].items[0];
        assert_eq!(
            (item.title.tmdb, item.episode, item.audio_langs.clone()),
            (1399, Some(3), vec!["it".to_string()])
        );
    }
}
