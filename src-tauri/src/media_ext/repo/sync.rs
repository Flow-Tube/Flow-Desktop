//! Fetching a source list and installing what its signed index names. Every manifest and script
//! is checked against the index's SHA-256 before it is kept; scripts are stored under their hash
//! with a write-then-rename, so a half-written file is never loaded.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Duration;

use futures_util::StreamExt as _;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;

use super::index::{self, IndexEntry, RepoIndex};
use crate::db::media_ext::{self as store, Install, RepoRow};
use crate::errors::{AppError, AppResult};
use crate::media_ext::manifest::{Kind, Manifest};

const MAX_INDEX_BYTES: usize = 2 * 1024 * 1024;
const MAX_MANIFEST_BYTES: usize = 64 * 1024;
const MAX_SCRIPT_BYTES: usize = 2 * 1024 * 1024;
const MAX_STATUS_BYTES: usize = 512 * 1024;
const MAX_EXTENSIONS: usize = 500;
const MAX_REDIRECTS: usize = 5;
const FETCH_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOADS_AT_ONCE: usize = 8;
/// A list is checked again on start-up or when the app has been open this long.
pub const CHECK_EVERY: Duration = Duration::from_hours(12);

/// Only `https`, except plain `http` to this machine in development and tests.
fn allowed(url: &Url) -> bool {
    match url.scheme() {
        "https" => true,
        "http" if cfg!(any(test, debug_assertions)) => {
            crate::streaming::images::is_local_host(url.host_str().unwrap_or_default())
        }
        _ => false,
    }
}

/// The index address for what the user pasted: the `.json` itself, or a folder holding `index.json`.
pub fn index_url(input: &str) -> AppResult<Url> {
    let mut url = Url::parse(input.trim())
        .ok()
        .filter(allowed)
        .ok_or_else(|| AppError::Validation("Enter the https address of a source list".into()))?;
    url.set_fragment(None);
    if !url.path().to_ascii_lowercase().ends_with(".json") {
        if !url.path().ends_with('/') {
            let path = format!("{}/", url.path());
            url.set_path(&path);
        }
        url = url
            .join("index.json")
            .map_err(|e| AppError::Validation(format!("Bad source list address: {e}")))?;
    }
    Ok(url)
}

async fn fetch(url: &Url, cap: usize) -> AppResult<Vec<u8>> {
    let client = crate::media_ext::live::client().map_err(AppError::Network)?;
    let mut url = url.clone();
    for _ in 0..=MAX_REDIRECTS {
        if !allowed(&url) {
            return Err(AppError::Validation(
                "A source list may only point to https addresses".into(),
            ));
        }
        let mut response = client
            .get(url.clone())
            .header(
                reqwest::header::USER_AGENT,
                crate::media_ext::live::USER_AGENT,
            )
            .timeout(FETCH_TIMEOUT)
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Source list: {}", e.without_url())))?;
        let status = response.status();
        if status.is_redirection() {
            let next = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .and_then(|location| url.join(location).ok());
            if let Some(next) = next {
                url = next;
                continue;
            }
        }
        if !status.is_success() {
            return Err(AppError::Network(format!(
                "The source list answered {}",
                status.as_u16()
            )));
        }
        let mut body = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|e| AppError::Network(format!("Source list: {}", e.without_url())))?
        {
            if body.len() + chunk.len() > cap {
                return Err(AppError::Validation(format!(
                    "A file in the source list is over {} KB",
                    cap / 1024
                )));
            }
            body.extend_from_slice(&chunk);
        }
        return Ok(body);
    }
    Err(AppError::Network(
        "The source list redirects too often".into(),
    ))
}

fn sha256_hex(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn is_sha256(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// What the add dialog shows before anything is pinned or downloaded.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoPreview {
    pub url: String,
    pub name: String,
    pub key_id: String,
    pub pubkey: String,
    pub fingerprint: Vec<String>,
    pub providers: usize,
    pub extractors: usize,
}

pub async fn preview(input: &str) -> AppResult<RepoPreview> {
    let url = index_url(input)?;
    let index = index::open_first_time(&fetch(&url, MAX_INDEX_BYTES).await?)?;
    let count = |kind: Kind| index.extensions.iter().filter(|e| e.kind == kind).count();
    Ok(RepoPreview {
        url: url.to_string(),
        fingerprint: index::fingerprint(&index.pubkey),
        providers: count(Kind::Provider),
        extractors: count(Kind::Extractor),
        name: index.name,
        key_id: index.key_id,
        pubkey: index.pubkey,
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct Skipped {
    pub id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct SyncReport {
    pub installed: usize,
    pub skipped: Vec<Skipped>,
}

#[derive(Deserialize)]
struct StatusFile {
    #[serde(default)]
    extensions: HashMap<String, StatusEntry>,
}

#[derive(Deserialize)]
struct StatusEntry {
    status: String,
}

/// The list's unsigned health report. Advisory only: it can mark an extension broken, never
/// enable or change one.
async fn status_of(base: &Url, index: &RepoIndex) -> HashMap<String, String> {
    let Some(url) = index
        .status
        .as_deref()
        .and_then(|path| base.join(path).ok())
    else {
        return HashMap::new();
    };
    let Ok(bytes) = fetch(&url, MAX_STATUS_BYTES).await else {
        return HashMap::new();
    };
    serde_json::from_slice::<StatusFile>(&bytes)
        .map(|file| {
            file.extensions
                .into_iter()
                .filter(|(_, entry)| {
                    matches!(entry.status.as_str(), "ok" | "empty" | "blocked" | "error")
                })
                .map(|(id, entry)| (id, entry.status))
                .collect()
        })
        .unwrap_or_default()
}

struct Prepared {
    entry: IndexEntry,
    manifest_json: String,
    overrides_json: String,
}

async fn write_script(dir: &Path, sha256: &str, bytes: &[u8]) -> AppResult<()> {
    tokio::fs::create_dir_all(dir).await?;
    let path = dir.join(format!("{sha256}.js"));
    let partial = dir.join(format!("{sha256}.js.part"));
    tokio::fs::write(&partial, bytes).await?;
    tokio::fs::rename(&partial, &path).await?;
    Ok(())
}

/// One extension, checked against the signed index entry; `Err` is why it was left out.
async fn prepare(
    dir: &Path,
    base: &Url,
    index: &RepoIndex,
    entry: &IndexEntry,
) -> Result<Prepared, String> {
    let pinned = entry
        .manifest_sha256
        .as_deref()
        .filter(|hash| is_sha256(hash))
        .ok_or("the index doesn't pin its manifest")?;
    if !is_sha256(&entry.sha256) {
        return Err("the index has no valid script hash".into());
    }
    let manifest_url = base.join(&entry.manifest).map_err(|e| e.to_string())?;
    let manifest_bytes = fetch(&manifest_url, MAX_MANIFEST_BYTES)
        .await
        .map_err(|e| e.to_string())?;
    if sha256_hex(&manifest_bytes) != pinned {
        return Err("its manifest doesn't match the index".into());
    }
    let manifest: Manifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| format!("its manifest is malformed: {e}"))?;
    if manifest.id != entry.id || manifest.version != entry.version || manifest.kind != entry.kind {
        return Err("its manifest disagrees with the index".into());
    }
    if manifest
        .sha256
        .as_deref()
        .is_some_and(|hash| hash != entry.sha256)
    {
        return Err("its manifest names another script".into());
    }
    if !index::api_compatible(&manifest.api) {
        return Err(format!("it needs extension API {}", manifest.api));
    }
    let script = dir.join(format!("{}.js", entry.sha256));
    let have = tokio::fs::read(&script)
        .await
        .is_ok_and(|bytes| sha256_hex(&bytes) == entry.sha256);
    if !have {
        let script_url = base.join(&entry.main).map_err(|e| e.to_string())?;
        let bytes = fetch(&script_url, MAX_SCRIPT_BYTES)
            .await
            .map_err(|e| e.to_string())?;
        if sha256_hex(&bytes) != entry.sha256 {
            return Err("its script doesn't match the index".into());
        }
        write_script(dir, &entry.sha256, &bytes)
            .await
            .map_err(|e| e.to_string())?;
    }
    let overrides = index
        .config_overrides
        .get(&entry.id)
        .cloned()
        .unwrap_or_default();
    Ok(Prepared {
        entry: entry.clone(),
        manifest_json: String::from_utf8_lossy(&manifest_bytes).into_owned(),
        overrides_json: serde_json::to_string(&overrides).unwrap_or_else(|_| "{}".into()),
    })
}

async fn prepare_named(
    dir: &Path,
    base: &Url,
    index: &RepoIndex,
    entry: &IndexEntry,
) -> (String, Result<Prepared, String>) {
    (entry.id.clone(), prepare(dir, base, index, entry).await)
}

async fn install(
    pool: &SqlitePool,
    dir: &Path,
    url: &Url,
    index: &RepoIndex,
    now: i64,
) -> AppResult<SyncReport> {
    if index.extensions.len() > MAX_EXTENSIONS {
        return Err(AppError::Validation(format!(
            "The source list has over {MAX_EXTENSIONS} extensions"
        )));
    }
    let status = status_of(url, index).await;
    let mut seen = HashSet::new();
    let unique: Vec<&IndexEntry> = index
        .extensions
        .iter()
        .filter(|entry| seen.insert(entry.id.clone()))
        .collect();
    let downloads: Vec<_> = unique
        .into_iter()
        .map(|entry| prepare_named(dir, url, index, entry))
        .collect();
    let results: Vec<(String, Result<Prepared, String>)> = futures_util::stream::iter(downloads)
        .buffer_unordered(DOWNLOADS_AT_ONCE)
        .collect()
        .await;
    let mut report = SyncReport::default();
    let mut prepared = Vec::new();
    for (id, result) in results {
        match result {
            Ok(ready) => prepared.push(ready),
            Err(reason) => report.skipped.push(Skipped { id, reason }),
        }
    }
    let kind = |kind: Kind| match kind {
        Kind::Provider => "provider",
        Kind::Extractor => "extractor",
    };
    let installs: Vec<Install<'_>> = prepared
        .iter()
        .map(|p| Install {
            id: &p.entry.id,
            version: &p.entry.version,
            kind: kind(p.entry.kind),
            manifest_json: &p.manifest_json,
            sha256: &p.entry.sha256,
            overrides_json: &p.overrides_json,
            status: status.get(&p.entry.id).map(String::as_str),
        })
        .collect();
    let kept = store::apply_index(pool, url.as_str(), &installs, now).await?;
    report.installed = kept.len();
    for id in prepared
        .iter()
        .map(|p| &p.entry.id)
        .filter(|id| !kept.contains(id))
    {
        report.skipped.push(Skipped {
            id: id.clone(),
            reason: "another source list already installed it".into(),
        });
    }
    report.skipped.sort_by(|a, b| a.id.cmp(&b.id));
    remove_unused_scripts(pool, dir).await?;
    Ok(report)
}

/// Deletes stored scripts no installed extension names any more.
pub async fn remove_unused_scripts(pool: &SqlitePool, dir: &Path) -> AppResult<()> {
    let used: HashSet<String> = store::installed(pool)
        .await?
        .into_iter()
        .map(|row| format!("{}.js", row.sha256))
        .collect();
    let Ok(mut entries) = tokio::fs::read_dir(dir).await else {
        return Ok(());
    };
    while let Some(entry) = entries.next_entry().await? {
        let name = entry.file_name().to_string_lossy().into_owned();
        let ours = Path::new(&name)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("js") || ext.eq_ignore_ascii_case("part"));
        if ours && !used.contains(&name) {
            let _ = tokio::fs::remove_file(entry.path()).await;
        }
    }
    Ok(())
}

/// Pins the key the user confirmed and installs the list's extensions, all switched off.
pub async fn add(
    pool: &SqlitePool,
    dir: &Path,
    input: &str,
    key_id: &str,
    pubkey: &str,
    now: i64,
) -> AppResult<SyncReport> {
    let url = index_url(input)?;
    if store::repo(pool, url.as_str()).await?.is_some() {
        return Err(AppError::Validation(
            "This source list is already added".into(),
        ));
    }
    // Opened with the key the user saw, so a list that changed in between is refused.
    let index = index::open_pinned(&fetch(&url, MAX_INDEX_BYTES).await?, key_id, pubkey)?;
    store::add_repo(pool, url.as_str(), &index.name, key_id, pubkey, now).await?;
    let report = install(pool, dir, &url, &index, now).await;
    let error = report.as_ref().err().map(|e| (e.kind(), e.to_string()));
    store::mark_checked(
        pool,
        url.as_str(),
        Some(&index.name),
        error
            .as_ref()
            .map(|(kind, message)| (*kind, message.as_str())),
        now,
    )
    .await?;
    report
}

/// Checks one list for updates with its pinned key.
pub async fn update(
    pool: &SqlitePool,
    dir: &Path,
    repo: &RepoRow,
    now: i64,
) -> AppResult<SyncReport> {
    let url = Url::parse(&repo.url)
        .map_err(|e| AppError::Internal(format!("stored source list URL: {e}")))?;
    let result = async {
        let index = index::open_pinned(
            &fetch(&url, MAX_INDEX_BYTES).await?,
            &repo.key_id,
            &repo.pubkey,
        )?;
        let report = install(pool, dir, &url, &index, now).await?;
        Ok::<_, AppError>((index.name, report))
    }
    .await;
    match result {
        Ok((name, report)) => {
            store::mark_checked(pool, &repo.url, Some(&name), None, now).await?;
            Ok(report)
        }
        Err(error) => {
            let message = error.to_string();
            store::mark_checked(pool, &repo.url, None, Some((error.kind(), &message)), now).await?;
            Err(error)
        }
    }
}

/// Checks every list that is due, or all of them when `force` is set. A failing list doesn't stop
/// the others; its error is kept on its row for the settings page.
pub async fn update_due(
    pool: &SqlitePool,
    dir: &Path,
    force: bool,
    now: i64,
) -> AppResult<BTreeMap<String, SyncReport>> {
    let due_before = now.saturating_sub(i64::try_from(CHECK_EVERY.as_millis()).unwrap_or(i64::MAX));
    let mut out = BTreeMap::new();
    for repo in store::repos(pool).await? {
        if !force && repo.last_checked.is_some_and(|at| at > due_before) {
            continue;
        }
        match update(pool, dir, &repo, now).await {
            Ok(report) => {
                out.insert(repo.url.clone(), report);
            }
            Err(error) => {
                tracing::debug!(target: "flow_desktop::media_ext", kind = error.kind(), "a source list check failed");
            }
        }
    }
    Ok(out)
}

/// Where verified scripts are kept: one folder for the install, every profile's sources.
pub fn scripts_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("media-ext")
}
