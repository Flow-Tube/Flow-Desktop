//! Movies & TV source commands (`media_ext_*`, host-changes Y18). Source lists and extensions
//! belong to the install, so every profile sees the same ones.

use std::collections::BTreeMap;

use serde::Serialize;
use sqlx::SqlitePool;
use tauri::State;

use crate::db::media_ext as store;
use crate::db::stremio as stremio_store;
use crate::errors::{AppError, ErrorResponse};
use crate::media_ext::manifest::Manifest;
use crate::media_ext::repo::MediaSources;
use crate::media_ext::repo::index::fingerprint;
use crate::media_ext::repo::sync::{self, RepoPreview, SyncReport};
use crate::media_ext::resolve::{self, Request, ResolveUpdate, check::Decoders, ranker::Prefs};
use crate::media_ext::stremio::{self, Addon, AddonError, AddonInfo};
use crate::streaming::proxy::StreamingManager;
use crate::titles::id::TitleId;

type CommandResult<T> = Result<T, ErrorResponse>;

const MAX_IDS: usize = 1_000;

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn ids_ok(ids: &[String]) -> Result<(), AppError> {
    if ids.len() > MAX_IDS || ids.iter().any(|id| id.len() > 200) {
        return Err(AppError::Validation("Too many extensions at once".into()));
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoSummary {
    url: String,
    name: String,
    key_id: String,
    fingerprint: Vec<String>,
    added_at: i64,
    last_checked: Option<i64>,
    last_error: Option<String>,
    last_error_kind: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionSummary {
    id: String,
    name: String,
    kind: String,
    version: String,
    languages: Vec<String>,
    repo_url: String,
    enabled: bool,
    priority: i64,
    status: Option<String>,
    /// Runs site scripts in a hidden browser.
    browser: bool,
    /// Evaluates code the site sends.
    eval: bool,
}

#[tauri::command]
pub async fn media_ext_repo_preview(url: String) -> CommandResult<RepoPreview> {
    Ok(sync::preview(&url).await?)
}

#[tauri::command]
pub async fn media_ext_repo_add(
    url: String,
    key_id: String,
    pubkey: String,
    pool: State<'_, SqlitePool>,
    sources: State<'_, MediaSources>,
) -> CommandResult<SyncReport> {
    let _busy = sources.busy.lock().await;
    Ok(sync::add(&pool, &sources.dir, &url, &key_id, &pubkey, now_ms()).await?)
}

#[tauri::command]
pub async fn media_ext_repo_remove(
    url: String,
    pool: State<'_, SqlitePool>,
    sources: State<'_, MediaSources>,
) -> CommandResult<()> {
    let _busy = sources.busy.lock().await;
    store::remove_repo(&pool, &url).await?;
    sync::remove_unused_scripts(&pool, &sources.dir).await?;
    Ok(())
}

#[tauri::command]
pub async fn media_ext_repos(pool: State<'_, SqlitePool>) -> CommandResult<Vec<RepoSummary>> {
    Ok(store::repos(&pool)
        .await?
        .into_iter()
        .map(|row| RepoSummary {
            fingerprint: fingerprint(&row.pubkey),
            url: row.url,
            name: row.name,
            key_id: row.key_id,
            added_at: row.added_at,
            last_checked: row.last_checked,
            last_error: row.last_error,
            last_error_kind: row.last_error_kind,
        })
        .collect())
}

#[tauri::command]
pub async fn media_ext_extensions(
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<ExtensionSummary>> {
    Ok(store::installed(&pool)
        .await?
        .into_iter()
        .filter_map(|row| {
            let manifest: Manifest = serde_json::from_str(&row.manifest_json).ok()?;
            Some(ExtensionSummary {
                id: row.id,
                name: manifest.name,
                kind: row.kind,
                version: row.version,
                languages: manifest.languages,
                repo_url: row.repo_url,
                enabled: row.enabled,
                priority: row.priority,
                status: row.status,
                browser: manifest.permissions.browser,
                eval: manifest.permissions.eval,
            })
        })
        .collect())
}

#[tauri::command]
pub async fn media_ext_set_enabled(
    ids: Vec<String>,
    enabled: bool,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    ids_ok(&ids)?;
    Ok(store::set_enabled(&pool, &ids, enabled).await?)
}

#[tauri::command]
pub async fn media_ext_set_order(
    ids: Vec<String>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    ids_ok(&ids)?;
    Ok(store::set_order(&pool, &ids).await?)
}

/// Checks the lists that are due (every 12 hours), or all of them when `force` is set.
#[tauri::command]
pub async fn media_ext_update(
    force: bool,
    pool: State<'_, SqlitePool>,
    sources: State<'_, MediaSources>,
) -> CommandResult<BTreeMap<String, SyncReport>> {
    let _busy = sources.busy.lock().await;
    Ok(sync::update_due(&pool, &sources.dir, force, now_ms()).await?)
}

/// How the viewer wants a title's streams picked.
#[derive(Debug, Clone, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(clippy::struct_excessive_bools)] // One flag per codec the player decodes.
pub struct ResolveOptions {
    pub(crate) max_height: u32,
    /// `original` or `dubbed`.
    pub(crate) audio: String,
    /// What this device's player decodes beyond H.264.
    hevc: bool,
    av1: bool,
    #[serde(default)]
    ac3: bool,
    #[serde(default)]
    eac3: bool,
    /// Results larger than this many gigabytes are left out; 0 keeps them all.
    #[serde(default)]
    max_size_gb: u32,
    /// Skip sources whose every language is one the search doesn't want.
    #[serde(default)]
    my_languages_only: bool,
    /// The speed playback last measured, in bits per second; streams heavier than it rank lower.
    #[serde(default)]
    connection_bps: Option<u64>,
}

/// Audio in the title's original language (then the viewer's), unless the viewer prefers dubs;
/// subtitles in the viewer's language, then English.
pub(crate) fn language_prefs(content_language: &str, original: &str, dubbed: bool) -> Prefs {
    let primary = |tag: &str| {
        tag.split('-')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase()
    };
    let mut viewer = vec![primary(content_language)];
    if viewer[0] != "en" {
        viewer.push("en".into());
    }
    let original = primary(original);
    let audio = if dubbed || original.is_empty() {
        viewer.clone()
    } else {
        std::iter::once(original.clone())
            .chain(viewer.iter().filter(|l| **l != original).cloned())
            .collect()
    };
    Prefs {
        max_height: 1080,
        prefer_original: !dubbed && !original.is_empty(),
        audio,
        subtitles: viewer,
        connection_bps: None,
    }
}

/// Starts asking the enabled sources for a movie or episode; ranked streams arrive on
/// `on_update` as each source answers. Returns the resolution's id at once.
#[tauri::command]
pub async fn media_ext_resolve(
    id: String,
    options: ResolveOptions,
    on_update: tauri::ipc::Channel<ResolveUpdate>,
    pool: State<'_, SqlitePool>,
    sources: State<'_, MediaSources>,
) -> CommandResult<String> {
    Ok(start_search(
        &id,
        &options,
        &pool,
        &sources.dir,
        std::sync::Arc::new(move |update| {
            let _ = on_update.send(update);
        }),
    )
    .await?)
}

/// A stream search as the player's, for anything in the backend that needs streams (downloads).
pub(crate) async fn start_search(
    id: &str,
    options: &ResolveOptions,
    pool: &SqlitePool,
    sources_dir: &std::path::Path,
    send: std::sync::Arc<resolve::Sink>,
) -> Result<String, AppError> {
    let title =
        TitleId::parse(id).ok_or_else(|| AppError::Validation("Invalid title ID".into()))?;
    let tmdb = crate::titles::tmdb::Tmdb::from_settings();
    let (media, original_language) = crate::titles::media::media_for(&tmdb, pool, title).await?;
    // Read from TMDB's cache, which `media_for` just filled.
    let runtime_secs = match title {
        TitleId::Movie(number) => tmdb
            .movie(pool, number)
            .await
            .ok()
            .and_then(|movie| movie.runtime_min)
            .map(|minutes| minutes * 60),
        _ => None,
    };
    let extensions = crate::media_ext::repo::catalog::enabled(pool, sources_dir).await?;
    let addons = enabled_addons(pool).await?;
    let stats = store::stats(pool).await?;
    let prefs = language_prefs(
        &crate::api::innertube::core::locale::content_language(),
        &original_language,
        options.audio == "dubbed",
    );
    let request = Request {
        media_id: title.to_string(),
        media: serde_json::to_string(&media).map_err(AppError::from)?,
        extensions,
        addons,
        stats,
        my_languages_only: options.my_languages_only,
        max_size_bytes: (options.max_size_gb > 0)
            .then(|| u64::from(options.max_size_gb) * 1_000_000_000),
        prefs: Prefs {
            max_height: options.max_height.clamp(144, 4320),
            connection_bps: options.connection_bps,
            ..prefs
        },
        decoders: Decoders {
            hevc: options.hevc,
            av1: options.av1,
            ac3: options.ac3,
            eac3: options.eac3,
        },
        runtime_secs,
    };
    let stats_pool = pool.clone();
    let record = std::sync::Arc::new(
        move |ext: &resolve::Ext,
              result: Result<usize, &crate::media_ext::error::ExtError>,
              took: std::time::Duration| {
            use crate::media_ext::error::{ErrorKind, ExtError};
            let outcome = match result {
                Ok(0)
                | Err(ExtError::Flow {
                    kind: ErrorKind::NotFound,
                    ..
                }) => return,
                Ok(_) => store::Outcome::Found,
                Err(_) => store::Outcome::Failed,
            };
            let (pool, id) = (stats_pool.clone(), ext.id.clone());
            let ms = i64::try_from(took.as_millis()).unwrap_or(i64::MAX);
            tauri::async_runtime::spawn(async move {
                let _ = store::record_outcome(&pool, &id, outcome, ms, now_ms()).await;
            });
        },
    );
    Ok(resolve::start(
        request,
        std::sync::Arc::new(crate::media_ext::runtime::AppCaller),
        record,
        send,
    ))
}

/// The last few stream searches, source by source, for the Diagnostics page.
#[tauri::command]
#[must_use]
pub fn media_ext_recent_searches() -> Vec<resolve::report::SearchReport> {
    resolve::report::searches()
}

#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri hands commands owned arguments.
pub fn media_ext_resolve_cancel(resolve_id: String) {
    resolve::cancel(&resolve_id);
}

/// Registers one of a resolution's streams with the media proxy for the player.
#[tauri::command]
pub async fn media_ext_open(
    resolve_id: String,
    stream_id: u32,
    streaming: State<'_, StreamingManager>,
) -> CommandResult<crate::media_ext::playback::OpenedStream> {
    let candidate = resolve::candidate(&resolve_id, stream_id).ok_or_else(|| {
        AppError::StreamExpired("That stream is no longer available; look for sources again".into())
    })?;
    let hook = candidate
        .stream
        .playback
        .as_ref()
        .and_then(|p| p.hook.clone())
        .and_then(|hook| {
            let script = candidate.producer.script.clone()?;
            Some(crate::media_ext::runtime::playlist_hook(script, hook))
        });
    Ok(crate::media_ext::playback::open_stream(
        &candidate.stream,
        candidate.producer.allow.clone(),
        hook,
        candidate.fixes,
        streaming.get_port(),
    )
    .await
    .map_err(AppError::from)?)
}

/// How much of an opened stream has arrived, for the player's start watchdog; `None` when the
/// stream isn't counted.
#[tauri::command]
#[must_use]
#[allow(clippy::needless_pass_by_value)] // Tauri hands commands owned arguments.
pub fn media_ext_stream_progress(
    token: String,
) -> Option<crate::media_ext::playback::StreamProgress> {
    crate::media_ext::playback::stream_progress(&token)
}

/// Fetches the beginning of an opened stream ahead of the player: its playlists and the first
/// segments of the quality it will start on, from `start_sec`. Returns once they are in, or once
/// they have taken longer than they play, with how they arrived.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri hands commands owned arguments.
pub async fn media_ext_warm(
    token: String,
    start_sec: f64,
    max_height: u32,
    bandwidth_bps: Option<u64>,
) -> CommandResult<Option<crate::media_ext::playback::warm::Pace>> {
    Ok(crate::media_ext::playback::warm_stream(
        &token,
        start_sec.max(0.0),
        max_height.clamp(144, 4320),
        bandwidth_bps,
    )
    .await)
}

/// A stream that failed to play counts against the extension that returned it.
/// The subtitle files `OpenSubtitles` has for a movie or episode; empty when it has none or can't
/// be reached.
#[tauri::command]
pub async fn media_ext_subtitles(
    id: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<crate::media_ext::opensubtitles::SubtitleChoice>> {
    let title =
        TitleId::parse(&id).ok_or_else(|| AppError::Validation("Invalid title ID".into()))?;
    let (media, _) =
        crate::titles::media::media_for(&crate::titles::tmdb::Tmdb::from_settings(), &pool, title)
            .await?;
    let media = serde_json::to_string(&media).map_err(AppError::from)?;
    Ok(crate::media_ext::opensubtitles::list(&media).await)
}

/// Opens a subtitle file a listing offered, as `WebVTT` for the player.
#[tauri::command]
pub async fn media_ext_open_subtitle(
    id: String,
    streaming: State<'_, StreamingManager>,
) -> CommandResult<crate::media_ext::playback::OpenedSubtitle> {
    if id.len() > 64 {
        return Err(AppError::Validation("Invalid subtitle".into()).into());
    }
    Ok(
        crate::media_ext::opensubtitles::open(&id, streaming.get_port())
            .await
            .ok_or_else(|| AppError::Network("That subtitle file couldn't be read".into()))?,
    )
}

/// A subtitle file on this computer, as `WebVTT` for the player, named after the file.
#[tauri::command]
pub async fn media_ext_open_local_subtitle(
    path: String,
    streaming: State<'_, StreamingManager>,
) -> CommandResult<crate::media_ext::playback::OpenedSubtitle> {
    let path = std::path::Path::new(&path);
    let text = crate::commands::subtitle_file::read_subtitle_file_inner(path).await?;
    let format = if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("vtt"))
    {
        crate::media_ext::playback::SubtitleFormat::Vtt
    } else {
        crate::media_ext::playback::SubtitleFormat::Srt
    };
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(
        crate::media_ext::opensubtitles::open_local(&text, format, &name, streaming.get_port())
            .ok_or_else(|| AppError::Validation("That file has no subtitles".into()))?,
    )
}

#[tauri::command]
pub async fn media_ext_report_failed(
    resolve_id: String,
    stream_id: u32,
    reason: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    if let Some(candidate) = resolve::candidate(&resolve_id, stream_id) {
        let host = reqwest::Url::parse(&candidate.stream.url)
            .ok()
            .and_then(|u| u.host_str().map(str::to_string))
            .unwrap_or_default();
        tracing::info!(target: "flow_desktop::media_ext", extension = %candidate.producer.id, %host, kind = ?candidate.stream.kind, reason = %reason.chars().take(200).collect::<String>(), "a stream failed to play");
        store::record_outcome(
            &pool,
            &candidate.producer.id,
            store::Outcome::Failed,
            0,
            now_ms(),
        )
        .await?;
    }
    Ok(())
}

/// The enabled sources' own browse rows (G27), matched to TMDB titles; they arrive on `on_update`
/// as each source answers.
#[tauri::command]
pub async fn media_ext_sections(
    on_update: tauri::ipc::Channel<crate::media_ext::sections::SectionsUpdate>,
    pool: State<'_, SqlitePool>,
    sources: State<'_, MediaSources>,
) -> CommandResult<()> {
    let extensions = crate::media_ext::repo::catalog::enabled(&pool, &sources.dir).await?;
    crate::media_ext::sections::start(
        extensions,
        crate::titles::tmdb::Tmdb::from_settings(),
        pool.inner().clone(),
        std::sync::Arc::new(crate::media_ext::runtime::AppCaller),
        std::sync::Arc::new(move |update| {
            let _ = on_update.send(update);
        }),
    );
    Ok(())
}

/// Ends a stream's `/mext/` session when its player closes.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri hands commands owned arguments.
pub fn media_ext_close_stream(token: String) {
    crate::media_ext::playback::revoke(&token);
}

#[cfg(test)]
mod tests {
    use super::language_prefs;

    #[test]
    fn original_audio_first_and_subtitles_in_the_viewers_language() {
        let korean = language_prefs("en", "ko", false);
        assert_eq!(
            (korean.audio, korean.subtitles),
            (
                vec!["ko".to_string(), "en".to_string()],
                vec!["en".to_string()]
            )
        );
        let dubbed = language_prefs("it", "ko", true);
        assert_eq!(dubbed.audio, ["it", "en"]);
        let same = language_prefs("pt-BR", "pt", false);
        assert_eq!(
            (same.audio, same.subtitles),
            (
                vec!["pt".to_string(), "en".to_string()],
                vec!["pt".to_string(), "en".to_string()]
            )
        );
    }
}

fn addon_error(error: AddonError) -> AppError {
    match error {
        AddonError::Invalid(message) => AppError::Validation(message),
        AddonError::Network(message) => AppError::Network(message),
    }
}

async fn enabled_addons(pool: &SqlitePool) -> Result<Vec<Addon>, AppError> {
    Ok(stremio_store::addons(pool)
        .await?
        .into_iter()
        .filter(|row| row.enabled)
        .filter_map(|row| {
            let manifest = stremio::manifest_url(&row.manifest_url).ok()?;
            Some(Addon::new(
                row.info.id,
                row.info.name,
                row.info.version,
                &manifest,
            ))
        })
        .collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddonView {
    #[serde(flatten)]
    info: AddonInfo,
    enabled: bool,
}

/// The add-on behind a link the user pasted, before it is added.
#[tauri::command]
pub async fn media_ext_stremio_preview(url: String) -> CommandResult<AddonInfo> {
    let manifest = stremio::manifest_url(&url).map_err(addon_error)?;
    Ok(stremio::read_manifest(&manifest)
        .await
        .map_err(addon_error)?)
}

/// Adds a Stremio add-on as a source, or refreshes it when it is already added.
#[tauri::command]
pub async fn media_ext_stremio_add(
    url: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<AddonInfo> {
    let manifest = stremio::manifest_url(&url).map_err(addon_error)?;
    let info = stremio::read_manifest(&manifest)
        .await
        .map_err(addon_error)?;
    stremio_store::upsert(&pool, &info, manifest.as_str(), now_ms()).await?;
    tracing::info!(target: "flow_desktop::media_ext", addon = %info.id, name = %info.name, "added a Stremio add-on");
    Ok(info)
}

#[tauri::command]
pub async fn media_ext_stremio_addons(
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<AddonView>> {
    Ok(stremio_store::addons(&pool)
        .await?
        .into_iter()
        .map(|row| AddonView {
            info: row.info,
            enabled: row.enabled,
        })
        .collect())
}

#[tauri::command]
pub async fn media_ext_stremio_remove(
    id: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    ids_ok(std::slice::from_ref(&id))?;
    Ok(stremio_store::remove(&pool, &id).await?)
}

#[tauri::command]
pub async fn media_ext_stremio_set_enabled(
    id: String,
    enabled: bool,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    ids_ok(std::slice::from_ref(&id))?;
    Ok(stremio_store::set_enabled(&pool, &id, enabled).await?)
}

/// The video players installed here that a file result can be opened in.
#[tauri::command]
#[must_use]
pub fn media_ext_external_players() -> Vec<crate::media_ext::external::ExternalPlayer> {
    crate::media_ext::external::players()
}

/// Opens one of a resolution's external results in another app: a torrent in the system's torrent
/// app, a file in the chosen player. Only links the resolution listed are opened.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri hands commands owned arguments.
pub fn media_ext_open_external(
    resolve_id: String,
    link: String,
    player: Option<String>,
) -> CommandResult<()> {
    use crate::media_ext::external;
    use crate::media_ext::stremio::ExternalKind;
    let listed = resolve::external(&resolve_id, &link).ok_or_else(|| {
        AppError::StreamExpired("That result is no longer listed; look for sources again".into())
    })?;
    let opened = match (listed.result.kind, player) {
        (ExternalKind::Torrent, _) => external::open_magnet(&link),
        (ExternalKind::File, Some(id)) => {
            let chosen = external::players()
                .into_iter()
                .find(|p| p.id == id)
                .ok_or_else(|| AppError::Validation("That player isn't installed".into()))?;
            let url =
                url::Url::parse(&link).map_err(|_| AppError::Validation("Bad link".into()))?;
            if !matches!(url.scheme(), "https" | "http") {
                return Err(AppError::Validation("Bad link".into()).into());
            }
            external::play_in(&chosen, &url).map_err(|e| e.to_string())
        }
        (ExternalKind::File, None) => {
            return Err(AppError::Validation("Pick a player".into()).into());
        }
    };
    opened.map_err(|why| AppError::Internal(format!("Couldn't open the other app: {why}")).into())
}
