//! Movies & TV downloads (`titles_download*`, events `titles://download`, host-changes Y18).
//! Separate from `YouTube` downloads: own jobs, own table, own event.

use std::path::Path;
use std::sync::LazyLock;

use serde::Serialize;
use sqlx::SqlitePool;
use tauri::{AppHandle, State};

use crate::db::title_downloads::{self as store, TitleDownload};
use crate::errors::{AppError, ErrorResponse};
use crate::media_ext::download::manager::{self, Env, TitleDownloads};
use crate::media_ext::download::request::{DownloadRequest, Progress};
use crate::media_ext::download::{hls, paths};
use crate::media_ext::playback::{StreamKind, fetch};
use crate::media_ext::repo::MediaSources;
use crate::media_ext::resolve;
use crate::streaming::proxy::StreamingManager;
use crate::titles::id::TitleId;

type CommandResult<T> = Result<T, ErrorResponse>;

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn env(app: &AppHandle, pool: &SqlitePool, sources: &MediaSources) -> Env {
    Env {
        app: app.clone(),
        pool: pool.clone(),
        sources_dir: sources.dir.clone(),
    }
}

fn downloadable(media_id: &str) -> Result<(), AppError> {
    match TitleId::parse(media_id) {
        Some(TitleId::Movie(_) | TitleId::Episode { .. }) => Ok(()),
        _ => Err(AppError::Validation(
            "Only a movie or an episode can be downloaded".into(),
        )),
    }
}

fn job_id(id: &str) -> Result<(), AppError> {
    if id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(AppError::Validation("Invalid download".into()));
    }
    Ok(())
}

/// Starts downloading a movie or episode; replaces a download of it that hasn't finished.
#[tauri::command]
pub async fn titles_download_start(
    mut request: DownloadRequest,
    app: AppHandle,
    pool: State<'_, SqlitePool>,
    sources: State<'_, MediaSources>,
    downloads: State<'_, TitleDownloads>,
) -> CommandResult<String> {
    downloadable(&request.media_id)?;
    request.info.title = request.info.title.trim().chars().take(240).collect();
    request.max_height = request.max_height.clamp(144, 4320);
    let stem = manager::stem_for(
        &request.info,
        &request.media_id,
        request.folder.as_deref(),
        &app,
    )
    .await
    .map_err(AppError::Validation)?;
    // A job already running for this title stops first; its part file is the one reused.
    if let Some(old) = store::jobs(&pool)
        .await?
        .into_iter()
        .find(|job| job.media_id == request.media_id)
    {
        if let Some(control) = downloads.control(&old.id) {
            control.cancel();
        } else {
            downloads
                .discard(&env(&app, &pool, &sources), &old.id)
                .await;
        }
    }
    let id = uuid::Uuid::new_v4().to_string();
    let json = serde_json::to_string(&request).map_err(AppError::from)?;
    store::insert_job(
        &pool,
        &id,
        &request.media_id,
        &json,
        &stem.to_string_lossy(),
        now_ms(),
    )
    .await?;
    downloads.spawn(env(&app, &pool, &sources), id.clone(), request, stem, None);
    Ok(id)
}

#[tauri::command]
pub async fn titles_download_pause(
    id: String,
    downloads: State<'_, TitleDownloads>,
) -> CommandResult<()> {
    job_id(&id)?;
    if let Some(control) = downloads.control(&id) {
        control.pause();
    }
    Ok(())
}

/// Carries on a paused or failed download from where its file ends.
#[tauri::command]
pub async fn titles_download_resume(
    id: String,
    app: AppHandle,
    pool: State<'_, SqlitePool>,
    sources: State<'_, MediaSources>,
    downloads: State<'_, TitleDownloads>,
) -> CommandResult<()> {
    job_id(&id)?;
    if downloads.control(&id).is_some() {
        return Ok(());
    }
    let row = store::jobs(&pool)
        .await?
        .into_iter()
        .find(|job| job.id == id)
        .ok_or_else(|| AppError::Validation("That download is gone".into()))?;
    let request: DownloadRequest =
        serde_json::from_str(&row.request_json).map_err(AppError::from)?;
    let saved = row
        .state_json
        .as_deref()
        .and_then(|json| serde_json::from_str(json).ok());
    store::set_job_status(&pool, &id, "queued", None, now_ms()).await?;
    downloads.spawn(
        env(&app, &pool, &sources),
        id,
        request,
        std::path::PathBuf::from(row.file_path),
        saved,
    );
    Ok(())
}

#[tauri::command]
pub async fn titles_download_cancel(
    id: String,
    app: AppHandle,
    pool: State<'_, SqlitePool>,
    sources: State<'_, MediaSources>,
    downloads: State<'_, TitleDownloads>,
) -> CommandResult<()> {
    job_id(&id)?;
    match downloads.control(&id) {
        Some(control) => control.cancel(),
        None => downloads.discard(&env(&app, &pool, &sources), &id).await,
    }
    Ok(())
}

/// Downloads not finished yet; the first call also picks up jobs from the last run.
#[tauri::command]
pub async fn titles_download_progress(
    app: AppHandle,
    pool: State<'_, SqlitePool>,
    sources: State<'_, MediaSources>,
    downloads: State<'_, TitleDownloads>,
) -> CommandResult<Vec<Progress>> {
    downloads.restore(&env(&app, &pool, &sources)).await;
    Ok(downloads.snapshots())
}

/// A saved title as the window lists it: the record, with its artwork on the loopback port.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedTitle {
    #[serde(flatten)]
    record: TitleDownload,
    poster_url: Option<String>,
    still_url: Option<String>,
    /// False when the file was moved or deleted outside Flow.
    available: bool,
}

/// Artwork tokens are salted per run, so a page can't guess them from a title's id.
fn art_token(media_id: &str, what: &str) -> String {
    static SALT: LazyLock<uuid::Uuid> = LazyLock::new(uuid::Uuid::new_v4);
    use sha2::{Digest, Sha256};
    let hash = hex::encode(Sha256::digest(format!("{}{media_id}{what}", SALT.simple())));
    format!("title-art-{}", &hash[..24])
}

fn art_url(
    streaming: &StreamingManager,
    media_id: &str,
    what: &str,
    path: Option<&str>,
) -> Option<String> {
    let path = path.filter(|p| Path::new(p).is_file())?;
    let token = art_token(media_id, what);
    let content_type = match Path::new(path).extension().and_then(|e| e.to_str()) {
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        _ => "image/jpeg",
    };
    streaming.register_local_session(token.clone(), path.to_string(), content_type.to_string());
    Some(format!(
        "http://127.0.0.1:{}/stream/{token}",
        streaming.get_image_port()
    ))
}

#[tauri::command]
pub async fn titles_downloads(
    pool: State<'_, SqlitePool>,
    streaming: State<'_, StreamingManager>,
) -> CommandResult<Vec<SavedTitle>> {
    let records = store::list(&pool).await?;
    Ok(records
        .into_iter()
        .map(|record| SavedTitle {
            poster_url: art_url(
                &streaming,
                &record.media_id,
                "poster",
                record.poster_path.as_deref(),
            ),
            still_url: art_url(
                &streaming,
                &record.media_id,
                "still",
                record.still_path.as_deref(),
            ),
            available: Path::new(&record.file_path).is_file(),
            record,
        })
        .collect())
}

/// Deletes saved titles: their files, subtitles and artwork.
#[tauri::command]
pub async fn titles_download_delete(
    media_ids: Vec<String>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    if media_ids.len() > 5_000 {
        return Err(AppError::Validation("Too many at once".into()).into());
    }
    for media_id in media_ids {
        downloadable(&media_id)?;
        if let Some(record) = store::get(&pool, &media_id).await? {
            manager::remove_files(&record).await;
            store::delete(&pool, &media_id).await?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn titles_download_reveal(
    media_id: String,
    app: AppHandle,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    downloadable(&media_id)?;
    let record = store::get(&pool, &media_id)
        .await?
        .ok_or_else(|| AppError::Validation("That download is gone".into()))?;
    Ok(crate::commands::external::reveal_file(&app, Path::new(&record.file_path)).await?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quality {
    height: u32,
    /// Estimated from the variant's bit rate and the playlist's length.
    bytes: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    lang: Option<String>,
    name: String,
    forced: bool,
    /// An audio language only an extra track has: saved as a file beside the video.
    separate: bool,
}

/// What a stream offers a download: its qualities with sizes, audio and subtitle tracks, and the
/// folder it would be saved in with the room left there.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadOptions {
    kind: StreamKind,
    qualities: Vec<Quality>,
    audio: Vec<Track>,
    subtitles: Vec<Track>,
    /// A single file's size, when known.
    size_bytes: Option<u64>,
    folder: String,
    free_bytes: Option<u64>,
}

#[tauri::command]
pub async fn titles_download_options(
    resolve_id: String,
    stream_id: u32,
    folder: Option<String>,
    app: AppHandle,
) -> CommandResult<DownloadOptions> {
    use tauri::Manager;
    let candidate = resolve::candidate(&resolve_id, stream_id).ok_or_else(|| {
        AppError::StreamExpired("That stream is no longer available; look for sources again".into())
    })?;
    let videos = crate::portable::downloads().or_else(|| {
        app.path()
            .video_dir()
            .or_else(|_| app.path().download_dir())
            .ok()
    });
    let root = paths::root(folder.as_deref(), videos).map_err(AppError::Validation)?;
    let mut out = DownloadOptions {
        kind: candidate.stream.kind,
        qualities: Vec::new(),
        audio: Vec::new(),
        subtitles: Vec::new(),
        size_bytes: candidate.stream.size_bytes,
        free_bytes: paths::free_bytes(&root),
        folder: root.to_string_lossy().into_owned(),
    };
    for subtitle in &candidate.stream.subtitles {
        out.subtitles.push(Track {
            lang: subtitle
                .lang
                .as_deref()
                .map(crate::media_ext::language::primary_language),
            name: subtitle.label.clone().unwrap_or_default(),
            forced: subtitle.forced,
            separate: false,
        });
    }
    if candidate.stream.kind == StreamKind::Hls {
        hls_options(&candidate, &mut out).await?;
    } else {
        out.qualities = candidate
            .stream
            .height
            .map(|height| Quality {
                height,
                bytes: candidate.stream.size_bytes,
            })
            .into_iter()
            .collect();
    }
    audio_choices(&candidate.stream, &mut out.audio);
    Ok(out)
}

/// One choice per language: the stream's own audio, then the extra tracks in languages it lacks
/// (saved beside the video, `download/sidecar.rs`).
fn audio_choices(stream: &crate::media_ext::playback::Stream, audio: &mut Vec<Track>) {
    use crate::media_ext::language::primary_language;
    let mut push = |lang: &str, separate: bool| {
        let lang = primary_language(lang);
        let listed = audio
            .iter()
            .any(|t| t.lang.as_deref().map(primary_language).as_deref() == Some(lang.as_str()));
        if !lang.is_empty() && !listed {
            audio.push(Track {
                lang: Some(lang),
                name: String::new(),
                forced: false,
                separate,
            });
        }
    };
    for lang in &stream.audio_langs {
        push(lang, false);
    }
    for lang in stream.audio_tracks.iter().filter_map(|t| t.lang.as_deref()) {
        push(lang, true);
    }
}

/// Reads an HLS stream's master playlist for its qualities and tracks.
async fn hls_options(
    candidate: &resolve::Candidate,
    out: &mut DownloadOptions,
) -> Result<(), AppError> {
    let session = crate::media_ext::download::job::session_for(candidate)
        .map_err(|e| AppError::Network(e.to_string()))?;
    let first = fetch::get(&session, &session.url.clone(), None).await;
    if !first.complete() {
        return Err(AppError::Network("The stream's host didn't answer".into()));
    }
    let text = String::from_utf8_lossy(&first.body).into_owned();
    let Some(master) = hls::master(&text) else {
        out.qualities.push(Quality {
            height: candidate.stream.height.unwrap_or(0),
            bytes: None,
        });
        return Ok(());
    };
    // One media playlist tells the length; every variant shares it.
    let length = match master.variants.first() {
        Some(variant) => {
            let reply = fetch::get(&session, &variant.uri, None).await;
            hls::media(&String::from_utf8_lossy(&reply.body)).map_or(0.0, |m| m.total_secs)
        }
        None => 0.0,
    };
    let mut heights: Vec<(u32, u64)> = master
        .variants
        .iter()
        .map(|v| (v.height, v.bandwidth))
        .collect();
    heights.sort_unstable_by(|a, b| b.cmp(a));
    heights.dedup_by_key(|v| v.0);
    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        clippy::cast_precision_loss
    )]
    let estimate = |bandwidth: u64| {
        (bandwidth > 0 && length > 0.0).then(|| (bandwidth as f64 * length / 8.0) as u64)
    };
    out.qualities = heights
        .into_iter()
        .map(|(height, bandwidth)| Quality {
            height,
            bytes: estimate(bandwidth),
        })
        .collect();
    for rendition in &master.renditions {
        let track = Track {
            lang: rendition.lang.clone(),
            name: rendition.name.clone(),
            forced: rendition.forced,
            separate: false,
        };
        match rendition.kind {
            hls::RenditionKind::Audio => out.audio.push(track),
            hls::RenditionKind::Subtitles if rendition.uri.is_some() => out.subtitles.push(track),
            hls::RenditionKind::Subtitles => {}
        }
    }
    Ok(())
}

/// A saved title opened for the player: the stream, and what the player shows offline.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedDownload {
    stream: crate::media_ext::playback::OpenedStream,
    /// Skip marks found when it was saved.
    skips: serde_json::Value,
    source: String,
}

/// Plays a saved title from disk through the `/mext/` route: no search, no network.
#[tauri::command]
pub async fn titles_download_open(
    media_id: String,
    pool: State<'_, SqlitePool>,
    streaming: State<'_, StreamingManager>,
) -> CommandResult<OpenedDownload> {
    downloadable(&media_id)?;
    let record = store::get(&pool, &media_id)
        .await?
        .ok_or_else(|| AppError::Validation("That download is gone".into()))?;
    let path = Path::new(&record.file_path);
    if !path.is_file() {
        return Err(
            AppError::LocalFileMissing("The downloaded file isn't there any more".into()).into(),
        );
    }
    let port = streaming.get_port();
    let (token, url, kind) =
        crate::media_ext::playback::saved::open(path, &record.layout, &record.container, port)
            .await
            .map_err(AppError::Streaming)?;
    let saved: Vec<crate::media_ext::download::job::SavedSubtitle> =
        serde_json::from_str(&record.subtitles_json).unwrap_or_default();
    let mut subtitles = Vec::new();
    for subtitle in saved {
        let file = std::path::PathBuf::from(&subtitle.path);
        let vtt = tokio::task::spawn_blocking(move || {
            crate::local_media::subtitles::read_as_vtt(&file, None)
        })
        .await
        .ok()
        .flatten();
        if let Some(vtt) = vtt {
            let token = crate::media_ext::playback::register_inline(
                vtt.into_bytes(),
                "text/vtt; charset=utf-8",
            );
            subtitles.push(crate::media_ext::playback::OpenedSubtitle {
                url: format!("http://127.0.0.1:{port}/mext/{token}"),
                lang: Some(subtitle.lang).filter(|l| !l.is_empty()),
                label: Some(subtitle.label).filter(|l| !l.is_empty()),
                default: false,
                forced: subtitle.forced,
            });
        }
    }
    // An extra track saved beside the file plays as it does online; the file's own audio
    // language isn't recorded then, since the record holds the language that was picked.
    let audio_tracks: Vec<crate::media_ext::playback::OpenedAudioTrack> =
        crate::media_ext::download::sidecar::beside(path)
            .into_iter()
            .map(
                |(lang, file)| crate::media_ext::playback::OpenedAudioTrack {
                    url: crate::media_ext::playback::saved::open_audio(&file, port),
                    lang: Some(lang),
                },
            )
            .collect();
    Ok(OpenedDownload {
        stream: crate::media_ext::playback::OpenedStream {
            token,
            url,
            kind,
            label: "Downloaded".into(),
            height: record.height.and_then(|h| u32::try_from(h).ok()),
            audio_langs: if audio_tracks.is_empty() {
                record.audio_lang.into_iter().collect()
            } else {
                Vec::new()
            },
            subtitles,
            audio_tracks,
        },
        skips: serde_json::from_str(&record.skips_json)
            .unwrap_or(serde_json::Value::Array(Vec::new())),
        source: record.source,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedLocalFile {
    stream: crate::media_ext::playback::OpenedStream,
    file_name: String,
    size_bytes: i64,
}

/// Plays the viewer's own file for a movie or episode (a confirmed or sure match) through the
/// `/mext/` route, with the subtitle files beside it. The page names the title, never a path.
#[tauri::command]
pub async fn titles_local_file_open(
    media_id: String,
    pool: State<'_, SqlitePool>,
    streaming: State<'_, StreamingManager>,
) -> CommandResult<OpenedLocalFile> {
    use crate::local_media::subtitles::{read_as_vtt, subtitles_for};
    use crate::media_ext::playback::saved::{LocalRefusal, open_local};

    downloadable(&media_id)?;
    let device_pool = crate::db::device::pool(&pool);
    let mut missing = false;
    for found in crate::db::title_local_matches::for_media(&pool, &media_id).await? {
        let Some(file) = crate::db::local_media::file(device_pool, &found.file_id).await? else {
            continue;
        };
        let path = std::path::PathBuf::from(&file.path);
        if !crate::titles::local_match::reachable(&path).await {
            missing = true;
            continue;
        }
        let port = streaming.get_port();
        let (token, url, kind) =
            open_local(&path, port)
                .await
                .map_err(|refusal| match refusal {
                    LocalRefusal::Container => AppError::LocalFormatUnsupported(
                        "This player can't open that kind of file".into(),
                    ),
                    LocalRefusal::Codecs(why) => AppError::LocalFormatUnsupported(why),
                })?;
        let bounds = crate::local_media::bounds::LibraryBounds::load(device_pool).await?;
        let video = path.clone();
        let found_subtitles = tokio::task::spawn_blocking(move || {
            subtitles_for(&video, &bounds)
                .into_iter()
                .filter_map(|(file, lang)| {
                    let label = file
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                        .unwrap_or_default();
                    read_as_vtt(&file, None).map(|vtt| (vtt, lang, label))
                })
                .collect::<Vec<_>>()
        })
        .await
        .unwrap_or_default();
        let subtitles = found_subtitles
            .into_iter()
            .map(|(vtt, lang, label)| {
                let token = crate::media_ext::playback::register_inline(
                    vtt.into_bytes(),
                    "text/vtt; charset=utf-8",
                );
                crate::media_ext::playback::OpenedSubtitle {
                    url: format!("http://127.0.0.1:{port}/mext/{token}"),
                    lang: Some(lang).filter(|l| !l.is_empty()),
                    label: Some(label).filter(|l| !l.is_empty()),
                    default: false,
                    forced: false,
                }
            })
            .collect();
        return Ok(OpenedLocalFile {
            stream: crate::media_ext::playback::OpenedStream {
                token,
                url,
                kind,
                label: file.file_name.clone(),
                height: u32::try_from(file.height).ok().filter(|h| *h > 0),
                audio_langs: Vec::new(),
                subtitles,
                audio_tracks: Vec::new(),
            },
            file_name: file.file_name,
            size_bytes: file.size_bytes,
        });
    }
    Err(if missing {
        AppError::LocalFileMissing("The drive with this file isn't connected".into())
    } else {
        AppError::ContentNotAvailable("No file of yours matches this title".into())
    }
    .into())
}

/// Deletes saved titles watched more than a day ago (the "Delete after watching" setting).
/// Returns how many were deleted.
#[tauri::command]
pub async fn titles_download_cleanup_watched(pool: State<'_, SqlitePool>) -> CommandResult<usize> {
    const KEEP_AFTER_WATCHED_MS: i64 = 24 * 60 * 60 * 1000;
    let watched = store::watched_before(&pool, now_ms() - KEEP_AFTER_WATCHED_MS).await?;
    let mut deleted = 0;
    for media_id in watched {
        if let Some(record) = store::get(&pool, &media_id).await? {
            manager::remove_files(&record).await;
            store::delete(&pool, &media_id).await?;
            deleted += 1;
        }
    }
    Ok(deleted)
}

/// Adds files in the download folder the list doesn't have (from another install or an earlier
/// build); returns how many.
#[tauri::command]
pub async fn titles_download_find_earlier(
    app: AppHandle,
    pool: State<'_, SqlitePool>,
) -> CommandResult<usize> {
    use tauri::Manager;
    let folder = crate::db::settings::get_setting(
        crate::db::device::pool(&pool),
        "titles_download_location",
    )
    .await?;
    let videos = app
        .path()
        .video_dir()
        .or_else(|_| app.path().download_dir())
        .ok();
    let root = paths::root(folder.as_deref(), videos).map_err(AppError::Validation)?;
    let tmdb = crate::titles::tmdb::Tmdb::from_settings();
    Ok(crate::media_ext::download::recover::run(&app, &tmdb, &pool, &root).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audio_offers_one_choice_per_language_extra_tracks_last() {
        let stream: crate::media_ext::playback::Stream = serde_json::from_value(serde_json::json!({
            "url": "https://cdn.example/v.m3u8", "kind": "hls", "label": "x", "audioLangs": ["de"],
            "audioTracks": [
                {"url": "https://a.example/de.mp3", "lang": "deu"},
                {"url": "https://a.example/en.mp3", "lang": "en-US"},
            ],
        }))
        .unwrap();
        let mut audio = vec![Track {
            lang: Some("ger".into()),
            name: "Deutsch".into(),
            forced: false,
            separate: false,
        }];
        audio_choices(&stream, &mut audio);
        let listed: Vec<(Option<&str>, bool)> = audio
            .iter()
            .map(|t| (t.lang.as_deref(), t.separate))
            .collect();
        assert_eq!(listed, [(Some("ger"), false), (Some("en"), true)]);
    }
}
