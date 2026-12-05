//! Runs title downloads: two at a time, each with pause and cancel, progress sent on
//! `titles://download`, jobs kept in the database so they carry on after a restart. Nothing here
//! touches `YouTube`'s download manager, its jobs table or its `download-progress` event.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use sqlx::SqlitePool;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Semaphore;

use super::job::{self, Checkpoints, Control, Failure, Meter, Saved, SavedSubtitle, Stop};
use super::paths;
use super::request::{DownloadRequest, Progress, Status, TitleInfo};
use super::sidecar;
use crate::db::title_downloads::{self as store, TitleDownload};
use crate::media_ext::playback::StreamKind;
use crate::titles::id::TitleId;

pub const EVENT: &str = "titles://download";
const AT_ONCE: usize = 2;
const TICK: Duration = Duration::from_millis(500);
const BLOCKED_WAIT: Duration = Duration::from_secs(60);
const ART_TIMEOUT: Duration = Duration::from_secs(20);
const ART_HOSTS: [&str; 3] = ["image.tmdb.org", "s4.anilist.co", "img.anili.st"];

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

struct Running {
    control: Arc<Control>,
    meter: Arc<Meter>,
}

#[derive(Default)]
struct Inner {
    running: Mutex<HashMap<String, Running>>,
    snapshots: Mutex<HashMap<String, Progress>>,
    restored: AtomicBool,
}

/// The title downloads of this run of the app (Tauri state).
#[derive(Clone)]
pub struct TitleDownloads {
    inner: Arc<Inner>,
    slots: Arc<Semaphore>,
}

impl Default for TitleDownloads {
    fn default() -> Self {
        Self {
            inner: Arc::default(),
            slots: Arc::new(Semaphore::new(AT_ONCE)),
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// What a job needs from the app.
#[derive(Clone)]
pub struct Env {
    pub app: AppHandle,
    pub pool: SqlitePool,
    pub sources_dir: PathBuf,
}

struct DbCheckpoints {
    pool: SqlitePool,
    id: String,
}

impl Checkpoints for DbCheckpoints {
    fn save(&self, saved: &Saved) -> futures_util::future::BoxFuture<'_, ()> {
        let json = serde_json::to_string(saved).ok();
        Box::pin(async move {
            let _ = store::set_job_state(&self.pool, &self.id, json.as_deref(), now_ms()).await;
        })
    }

    fn settled_on(&self, request: &DownloadRequest) -> futures_util::future::BoxFuture<'_, ()> {
        let json = serde_json::to_string(request).ok();
        Box::pin(async move {
            if let Some(json) = json {
                let _ = store::set_job_request(&self.pool, &self.id, &json).await;
            }
        })
    }
}

fn progress(id: &str, request: &DownloadRequest, status: Status, error: Option<&str>) -> Progress {
    Progress {
        id: id.to_string(),
        media_id: request.media_id.clone(),
        status,
        title: request.info.title.clone(),
        episode_name: request.info.episode_name.clone(),
        poster: request
            .info
            .poster
            .clone()
            .or_else(|| request.info.still.clone()),
        bytes: 0,
        total_bytes: None,
        fraction: None,
        bytes_per_sec: None,
        error: error.map(str::to_string),
    }
}

impl TitleDownloads {
    fn emit(&self, app: &AppHandle, progress: Progress) {
        {
            let mut snapshots = lock(&self.inner.snapshots);
            if matches!(progress.status, Status::Completed | Status::Cancelled) {
                snapshots.remove(&progress.id);
            } else {
                snapshots.insert(progress.id.clone(), progress.clone());
            }
        }
        let _ = app.emit(EVENT, progress);
    }

    /// Every download not finished yet, for a window that opens later.
    pub fn snapshots(&self) -> Vec<Progress> {
        lock(&self.inner.snapshots).values().cloned().collect()
    }

    pub fn control(&self, id: &str) -> Option<Arc<Control>> {
        lock(&self.inner.running).get(id).map(|r| r.control.clone())
    }

    /// Starts (or carries on) a job in the background.
    pub fn spawn(
        &self,
        env: Env,
        id: String,
        request: DownloadRequest,
        stem: PathBuf,
        saved: Option<Saved>,
    ) {
        let control = Arc::new(Control::default());
        let meter = Arc::new(Meter::new());
        {
            let mut running = lock(&self.inner.running);
            if running.contains_key(&id) {
                return;
            }
            running.insert(
                id.clone(),
                Running {
                    control: control.clone(),
                    meter: meter.clone(),
                },
            );
        }
        self.emit(&env.app, progress(&id, &request, Status::Queued, None));
        let manager = self.clone();
        tauri::async_runtime::spawn(async move {
            manager
                .drive(env, id, request, stem, saved, control, meter)
                .await;
        });
    }

    #[allow(clippy::too_many_arguments)] // One job's whole context.
    async fn drive(
        &self,
        env: Env,
        id: String,
        request: DownloadRequest,
        stem: PathBuf,
        saved: Option<Saved>,
        control: Arc<Control>,
        meter: Arc<Meter>,
    ) {
        let outcome = self
            .run(&env, &id, request.clone(), &stem, saved, &control, &meter)
            .await;
        lock(&self.inner.running).remove(&id);
        let pool = &env.pool;
        match outcome {
            Ok(record) => {
                let _ = store::delete_job(pool, &id).await;
                let mut done = progress(&id, &request, Status::Completed, None);
                done.bytes = u64::try_from(record.size_bytes).unwrap_or(0);
                done.total_bytes = Some(done.bytes);
                done.fraction = Some(1.0);
                self.emit(&env.app, done);
            }
            Err(Failure::Stopped(Stop::Cancelled)) => {
                remove_part(&stem).await;
                let kept = saved_audio_at(pool, &request.media_id, &stem).await;
                sidecar::remove_after_cancel(&stem, kept.as_deref()).await;
                let _ = store::delete_job(pool, &id).await;
                self.emit(&env.app, progress(&id, &request, Status::Cancelled, None));
            }
            Err(Failure::Stopped(Stop::Paused)) => {
                let _ = store::set_job_status(pool, &id, "paused", None, now_ms()).await;
                self.emit(
                    &env.app,
                    Self::last(&id, &request, &meter, Status::Paused, None),
                );
            }
            // A full disk waits for room rather than failing.
            Err(Failure::Space) => {
                let _ = store::set_job_status(pool, &id, "paused", Some("space"), now_ms()).await;
                self.emit(
                    &env.app,
                    Self::last(&id, &request, &meter, Status::Paused, Some("space")),
                );
            }
            Err(failure) => {
                tracing::info!(target: "flow_desktop::media_ext", media = %request.media_id, kind = failure.kind(), "a title download failed");
                let _ = store::set_job_status(pool, &id, "failed", Some(failure.kind()), now_ms())
                    .await;
                self.emit(
                    &env.app,
                    Self::last(&id, &request, &meter, Status::Failed, Some(failure.kind())),
                );
            }
        }
    }

    fn last(
        id: &str,
        request: &DownloadRequest,
        meter: &Meter,
        status: Status,
        error: Option<&str>,
    ) -> Progress {
        let mut out = progress(id, request, status, error);
        out.bytes = meter.bytes.load(Ordering::Relaxed);
        out.total_bytes = Some(meter.total.load(Ordering::Relaxed)).filter(|t| *t > 0);
        out.fraction = fraction(meter);
        out
    }

    #[allow(clippy::too_many_arguments)]
    async fn run(
        &self,
        env: &Env,
        id: &str,
        mut request: DownloadRequest,
        stem: &Path,
        saved: Option<Saved>,
        control: &Arc<Control>,
        meter: &Meter,
    ) -> Result<TitleDownload, Failure> {
        let _slot = tokio::select! {
            slot = self.slots.clone().acquire_owned() => slot.map_err(|_| Failure::Disk("closed".into()))?,
            stop = wait_for_stop(control) => return Err(Failure::Stopped(stop)),
        };
        let checkpoints = DbCheckpoints {
            pool: env.pool.clone(),
            id: id.to_string(),
        };
        let ticker = {
            let (manager, app, request, id) = (
                self.clone(),
                env.app.clone(),
                request.clone(),
                id.to_string(),
            );
            let meter = lock(&self.inner.running).get(&id).map(|r| r.meter.clone());
            tauri::async_runtime::spawn(async move {
                let Some(meter) = meter else {
                    return;
                };
                let mut last: Option<(Instant, u64)> = None;
                let mut speed: Option<f64> = None;
                loop {
                    tokio::time::sleep(TICK).await;
                    let status = (*lock(&meter.status)).unwrap_or(Status::Queued);
                    let bytes = meter.bytes.load(Ordering::Relaxed);
                    if let Some((at, before)) = last {
                        #[allow(clippy::cast_precision_loss)]
                        let now = bytes.saturating_sub(before) as f64
                            / at.elapsed().as_secs_f64().max(0.001);
                        speed = Some(speed.map_or(now, |s| s * 0.7 + now * 0.3));
                    }
                    last = Some((Instant::now(), bytes));
                    let mut update = progress(&id, &request, status, None);
                    update.bytes = bytes;
                    update.total_bytes =
                        Some(meter.total.load(Ordering::Relaxed)).filter(|t| *t > 0);
                    update.fraction = fraction(&meter);
                    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
                    let per_sec = speed
                        .filter(|_| status == Status::Downloading)
                        .map(|s| s as u64);
                    update.bytes_per_sec = per_sec;
                    manager.emit(&app, update);
                }
            })
        };
        let result = self
            .attempt(env, &mut request, stem, saved, control, meter, &checkpoints)
            .await;
        ticker.abort();
        result
    }

    #[allow(clippy::too_many_arguments)]
    async fn attempt(
        &self,
        env: &Env,
        request: &mut DownloadRequest,
        stem: &Path,
        mut saved: Option<Saved>,
        control: &Arc<Control>,
        meter: &Meter,
        checkpoints: &DbCheckpoints,
    ) -> Result<TitleDownload, Failure> {
        let title = TitleId::parse(&request.media_id).ok_or(Failure::NoStream)?;
        if request.audio_langs.is_none() || request.subtitle_langs.is_none() {
            let original = crate::titles::media::media_for(
                &crate::titles::tmdb::Tmdb::from_settings(),
                &env.pool,
                title,
            )
            .await
            .map(|(_, original)| original)
            .unwrap_or_default();
            let prefs = crate::commands::media_ext::language_prefs(
                &crate::api::innertube::core::locale::content_language(),
                &original,
                request.search.audio == "dubbed",
            );
            request.audio_langs.get_or_insert(prefs.audio);
            request.subtitle_langs.get_or_insert(prefs.subtitles);
        }
        // A host that turns the stream away gets one fresh search before the job gives up.
        let mut searched_again = false;
        loop {
            let search_with = request.search.clone();
            let (pool, dir, media_id) = (
                env.pool.clone(),
                env.sources_dir.clone(),
                request.media_id.clone(),
            );
            let candidate = job::find_stream(
                request,
                move |sink| {
                    Box::pin(async move {
                        crate::commands::media_ext::start_search(
                            &media_id,
                            &search_with,
                            &pool,
                            &dir,
                            sink,
                        )
                        .await
                        .map_err(|e| e.to_string())
                    })
                },
                control,
                meter,
            )
            .await?;
            if request.provider.as_deref() != Some(candidate.provider.id.as_str()) {
                request.provider = Some(candidate.provider.id.clone());
                checkpoints.settled_on(request).await;
            }
            let outcome = self
                .save(
                    env,
                    request,
                    title,
                    stem,
                    saved.clone(),
                    &candidate,
                    control,
                    meter,
                    checkpoints,
                )
                .await;
            match outcome {
                Err(Failure::Blocked) if !searched_again => {
                    searched_again = true;
                    request.pick = None;
                    // A host that just refused may be rate limiting; asking again at once only
                    // renews that.
                    tokio::select! {
                        () = tokio::time::sleep(BLOCKED_WAIT) => {}
                        stop = wait_for_stop(control) => return Err(Failure::Stopped(stop)),
                    }
                    saved = store::jobs(&env.pool)
                        .await
                        .ok()
                        .and_then(|jobs| jobs.into_iter().find(|j| j.id == checkpoints.id))
                        .and_then(|j| j.state_json)
                        .and_then(|json| serde_json::from_str(&json).ok());
                }
                other => return other,
            }
        }
    }

    #[allow(clippy::too_many_arguments, clippy::too_many_lines)]
    async fn save(
        &self,
        env: &Env,
        request: &DownloadRequest,
        title: TitleId,
        stem: &Path,
        saved: Option<Saved>,
        candidate: &crate::media_ext::resolve::Candidate,
        control: &Arc<Control>,
        meter: &Meter,
        checkpoints: &DbCheckpoints,
    ) -> Result<TitleDownload, Failure> {
        let session = job::session_for(candidate)?;
        let part = paths::with_extension(stem, paths::PART_SUFFIX);
        if let Some(parent) = part.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| Failure::Disk(e.to_string()))?;
        }
        // A language only an extra track has is saved beside the video, before it.
        let extra;
        let (
            final_path,
            layout,
            container,
            size,
            duration_ms,
            height,
            codecs,
            audio_lang,
            subtitles,
        ) = match candidate.stream.kind {
            StreamKind::Hls => {
                let plan = job::plan_hls(&session, request, &candidate.stream.audio_langs, control)
                    .await?;
                let own: Vec<String> = plan.audio_lang.iter().cloned().collect();
                extra =
                    sidecar::save_wanted(candidate, request, &own, stem, control, meter).await?;
                let resume = match saved {
                    Some(Saved::Fragmented {
                        fingerprint,
                        next_segment,
                        writer,
                    }) if fingerprint == plan.fingerprint() => Some((next_segment, writer)),
                    _ => None,
                };
                let done = job::save_hls(job::HlsJob {
                    session: session.clone(),
                    plan: &plan,
                    request,
                    part: &part,
                    resume,
                    control,
                    meter,
                    checkpoints,
                })
                .await?;
                let final_path = paths::with_extension(stem, "mp4");
                finalize(&part, &final_path).await?;
                let mut subtitles = job::save_subtitles(
                    job::SubtitleJob {
                        session_for_files: job::subtitle_session(candidate),
                        hls_session: &session,
                        stream_subtitles: &candidate.stream.subtitles,
                        renditions: &plan.subtitles,
                        langs: request.subtitle_langs.as_deref().unwrap_or_default(),
                        origin_ms: done.origin_ms,
                        control,
                    },
                    stem,
                )
                .await;
                external_subtitles(request, stem, &mut subtitles).await;
                (
                    final_path,
                    "fragmented",
                    "mp4".to_string(),
                    done.size,
                    done.duration_ms,
                    done.height,
                    (done.video_codec, done.audio_codec),
                    plan.audio_lang,
                    subtitles,
                )
            }
            StreamKind::Mp4 | StreamKind::Matroska => {
                let total = if let Some(Saved::File { total }) = saved {
                    total
                } else {
                    remove_part(stem).await;
                    candidate.stream.size_bytes
                };
                extra = sidecar::save_wanted(
                    candidate,
                    request,
                    &candidate.stream.audio_langs,
                    stem,
                    control,
                    meter,
                )
                .await?;
                let size =
                    job::save_file(&session, &part, total, control, meter, checkpoints).await?;
                meter.set_status(Status::Finishing);
                let head = read_head(&part).await;
                let container = job::sniff_container(&head, &candidate.stream.url).to_string();
                let final_path = paths::with_extension(stem, &container);
                finalize(&part, &final_path).await?;
                let probed = {
                    let path = final_path.clone();
                    tokio::task::spawn_blocking(move || {
                        crate::local_media::probe::probe_file(
                            &path,
                            crate::local_media::MediaKind::Video,
                        )
                    })
                    .await
                    .ok()
                };
                let mut subtitles = job::save_subtitles(
                    job::SubtitleJob {
                        session_for_files: job::subtitle_session(candidate),
                        hls_session: &session,
                        stream_subtitles: &candidate.stream.subtitles,
                        renditions: &[],
                        langs: request.subtitle_langs.as_deref().unwrap_or_default(),
                        origin_ms: 0,
                        control,
                    },
                    stem,
                )
                .await;
                external_subtitles(request, stem, &mut subtitles).await;
                let probed = probed.unwrap_or_default();
                (
                    final_path,
                    "file",
                    container,
                    size,
                    i64::try_from(probed.duration_ms).unwrap_or(0),
                    Some(probed.height)
                        .filter(|h| *h > 0)
                        .or(candidate.stream.height),
                    (
                        Some(probed.video_codec).filter(|c| !c.is_empty()),
                        Some(probed.audio_codec).filter(|c| !c.is_empty()),
                    ),
                    candidate.stream.audio_langs.first().cloned(),
                    subtitles,
                )
            }
            StreamKind::Dash => return Err(Failure::NoStream),
        };
        let (audio_lang, size) = match &extra {
            Some(extra) => (extra.lang.clone().or(audio_lang), size + extra.size),
            None => (audio_lang, size),
        };
        // An audio file left from an earlier download of this title in another language goes.
        for (_, path) in sidecar::beside(&final_path) {
            if extra
                .as_ref()
                .is_none_or(|kept: &sidecar::Extra| kept.path != path)
            {
                let _ = tokio::fs::remove_file(&path).await;
            }
        }
        let art_dir = art_dir(&env.app, &request.media_id);
        let poster = save_art(request.info.poster.as_deref(), art_dir.as_deref(), "poster").await;
        let still = save_art(request.info.still.as_deref(), art_dir.as_deref(), "still").await;
        let skips = crate::titles::skips::marks(
            &crate::titles::tmdb::Tmdb::from_settings(),
            &env.pool,
            title,
            u64::try_from(duration_ms).ok().filter(|d| *d > 0),
        )
        .await
        .unwrap_or_default();
        let (kind, tmdb_id, season, episode) = match title {
            TitleId::Episode {
                show,
                season,
                episode,
            } => ("episode", show, Some(season), Some(episode)),
            TitleId::Movie(tmdb) | TitleId::Show(tmdb) => ("movie", tmdb, None, None),
        };
        let record = TitleDownload {
            media_id: request.media_id.clone(),
            kind: kind.into(),
            tmdb_id: i64::try_from(tmdb_id).unwrap_or(0),
            season: season.map(i64::from),
            episode: episode.map(i64::from),
            title: request.info.title.clone(),
            episode_name: request.info.episode_name.clone(),
            year: request.info.year.map(i64::from),
            file_path: final_path.to_string_lossy().into_owned(),
            layout: layout.into(),
            container,
            size_bytes: i64::try_from(size).unwrap_or(i64::MAX),
            duration_ms,
            height: height.map(i64::from),
            video_codec: codecs.0,
            audio_codec: codecs.1,
            audio_lang,
            subtitles_json: serde_json::to_string(&subtitles).unwrap_or_else(|_| "[]".into()),
            source: candidate.provider.name.clone(),
            poster_path: poster,
            still_path: still,
            details_json: request.info.details.to_string(),
            skips_json: serde_json::to_string(&skips).unwrap_or_else(|_| "[]".into()),
            created_at: now_ms(),
        };
        // Downloading a title again replaces the earlier copy.
        if let Ok(Some(old)) = store::get(&env.pool, &record.media_id).await
            && old.file_path != record.file_path
        {
            remove_files(&old).await;
        }
        store::upsert(&env.pool, &record)
            .await
            .map_err(|e| Failure::Disk(e.to_string()))?;
        Ok(record)
    }

    /// Picks up jobs from the last run once: queued ones start again, paused and failed ones are
    /// listed as they were.
    pub async fn restore(&self, env: &Env) {
        if self.inner.restored.swap(true, Ordering::SeqCst) {
            return;
        }
        let Ok(jobs) = store::jobs(&env.pool).await else {
            return;
        };
        for row in jobs {
            let Ok(request) = serde_json::from_str::<DownloadRequest>(&row.request_json) else {
                let _ = store::delete_job(&env.pool, &row.id).await;
                continue;
            };
            let saved = row
                .state_json
                .as_deref()
                .and_then(|json| serde_json::from_str(json).ok());
            match row.status.as_str() {
                "queued" => self.spawn(
                    env.clone(),
                    row.id,
                    request,
                    PathBuf::from(row.file_path),
                    saved,
                ),
                status => {
                    let status = if status == "paused" {
                        Status::Paused
                    } else {
                        Status::Failed
                    };
                    self.emit(
                        &env.app,
                        progress(&row.id, &request, status, row.error.as_deref()),
                    );
                }
            }
        }
    }

    /// Ends a job that isn't running (paused or failed): its partial file and its row.
    pub async fn discard(&self, env: &Env, id: &str) {
        if let Some(row) = store::jobs(&env.pool)
            .await
            .ok()
            .and_then(|jobs| jobs.into_iter().find(|j| j.id == id))
        {
            let stem = Path::new(&row.file_path);
            remove_part(stem).await;
            let request = serde_json::from_str::<DownloadRequest>(&row.request_json).ok();
            let kept = match &request {
                Some(request) => saved_audio_at(&env.pool, &request.media_id, stem).await,
                None => None,
            };
            sidecar::remove_after_cancel(stem, kept.as_deref()).await;
            let _ = store::delete_job(&env.pool, id).await;
            if let Some(request) = request {
                self.emit(&env.app, progress(id, &request, Status::Cancelled, None));
            }
        }
        lock(&self.inner.snapshots).remove(id);
    }
}

fn fraction(meter: &Meter) -> Option<f64> {
    let thousandths = meter.fraction.load(Ordering::Relaxed);
    #[allow(clippy::cast_precision_loss)]
    (thousandths != u64::MAX).then(|| thousandths as f64 / 1000.0)
}

async fn wait_for_stop(control: &Control) -> Stop {
    loop {
        if let Some(stop) = control.stop() {
            return stop;
        }
        control.changed.notified().await;
    }
}

async fn read_head(path: &Path) -> Vec<u8> {
    use tokio::io::AsyncReadExt as _;
    let mut head = vec![0; 16];
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return Vec::new();
    };
    let read = file.read(&mut head).await.unwrap_or(0);
    head.truncate(read);
    head
}

/// Moves the finished file into place; Windows may hold a just-closed file for a moment.
async fn finalize(part: &Path, final_path: &Path) -> Result<(), Failure> {
    let mut last = None;
    for attempt in 0..10u32 {
        match tokio::fs::rename(part, final_path).await {
            Ok(()) => return Ok(()),
            Err(error) => last = Some(error),
        }
        tokio::time::sleep(Duration::from_millis(100 * u64::from(attempt + 1))).await;
    }
    Err(Failure::Disk(
        last.map_or_else(String::new, |e| e.to_string()),
    ))
}

/// The audio language of the title's saved copy when it lives under `stem`: an audio file in it
/// beside that copy is in use.
async fn saved_audio_at(pool: &sqlx::SqlitePool, media_id: &str, stem: &Path) -> Option<String> {
    let saved = store::get(pool, media_id).await.ok()??;
    (Path::new(&saved.file_path).with_extension("") == stem)
        .then_some(saved.audio_lang)
        .flatten()
}

async fn remove_part(stem: &Path) {
    let _ = tokio::fs::remove_file(paths::with_extension(stem, paths::PART_SUFFIX)).await;
}

async fn external_subtitles(
    request: &DownloadRequest,
    stem: &Path,
    saved: &mut Vec<SavedSubtitle>,
) {
    for external in &request.external_subtitles {
        if let Some(vtt) = crate::media_ext::opensubtitles::fetch_vtt(&external.id).await
            && let Some(subtitle) = job::save_vtt(stem, &external.lang, &vtt, saved).await
        {
            saved.push(subtitle);
        }
    }
}

/// Where a title's artwork copies live, in app data.
pub(super) fn art_dir(app: &AppHandle, media_id: &str) -> Option<PathBuf> {
    use sha2::{Digest, Sha256};
    let hash = hex::encode(Sha256::digest(media_id.as_bytes()));
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("title_downloads").join(&hash[..16]))
}

pub(super) async fn save_art(url: Option<&str>, dir: Option<&Path>, name: &str) -> Option<String> {
    let url = reqwest::Url::parse(url?).ok()?;
    if url.scheme() != "https" || !url.host_str().is_some_and(|h| ART_HOSTS.contains(&h)) {
        return None;
    }
    let response = crate::api::http::shared_client()
        .get(url)
        .timeout(ART_TIMEOUT)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let extension = match response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
    {
        Some(t) if t.contains("png") => "png",
        Some(t) if t.contains("webp") => "webp",
        _ => "jpg",
    };
    let bytes = response.bytes().await.ok()?;
    let dir = dir?;
    tokio::fs::create_dir_all(dir).await.ok()?;
    let path = dir.join(format!("{name}.{extension}"));
    tokio::fs::write(&path, &bytes).await.ok()?;
    Some(path.to_string_lossy().into_owned())
}

/// Deletes a saved title's file, its audio files, subtitles and artwork, and folders left empty.
pub async fn remove_files(record: &TitleDownload) {
    let file = Path::new(&record.file_path);
    for (_, audio) in sidecar::beside(file) {
        let _ = tokio::fs::remove_file(audio).await;
    }
    let _ = tokio::fs::remove_file(file).await;
    if let Ok(subtitles) = serde_json::from_str::<Vec<SavedSubtitle>>(&record.subtitles_json) {
        for subtitle in subtitles {
            let _ = tokio::fs::remove_file(&subtitle.path).await;
        }
    }
    for art in [&record.poster_path, &record.still_path]
        .into_iter()
        .flatten()
    {
        let _ = tokio::fs::remove_file(art).await;
    }
    // `Season 01`, then the show's or movie's folder, while empty; `Shows` and `Movies` stay.
    let mut dir = file.parent();
    for _ in 0..2 {
        let Some(current) = dir else {
            break;
        };
        let kind_folder = current
            .file_name()
            .is_some_and(|name| paths::KIND_FOLDERS.iter().any(|k| name == *k));
        if kind_folder || tokio::fs::remove_dir(current).await.is_err() {
            break;
        }
        dir = current.parent();
    }
}

/// The folder the default downloads root sits in: a portable copy's own `Downloads`, else the
/// videos folder.
pub fn videos_folder(app: &AppHandle) -> Option<PathBuf> {
    crate::portable::downloads().or_else(|| {
        app.path()
            .video_dir()
            .or_else(|_| app.path().download_dir())
            .ok()
    })
}

/// The path a new download is saved under, without its extension, and its root made ready.
pub async fn stem_for(
    info: &TitleInfo,
    media_id: &str,
    folder: Option<&str>,
    app: &AppHandle,
) -> Result<PathBuf, String> {
    let root = paths::root(folder, videos_folder(app))?;
    tokio::fs::create_dir_all(&root)
        .await
        .map_err(|e| format!("Could not create the download folder: {e}"))?;
    for folder in paths::KIND_FOLDERS {
        let dir = root.join(folder);
        if tokio::fs::create_dir_all(&dir).await.is_ok() {
            let _ = paths::clear_marker(&dir).await;
        }
    }
    let episode = match TitleId::parse(media_id) {
        Some(TitleId::Episode {
            season, episode, ..
        }) => Some((season, episode, info.episode_name.as_deref())),
        Some(TitleId::Movie(_)) => None,
        _ => return Err("Only a movie or an episode can be downloaded".into()),
    };
    let title = if info.title.trim().is_empty() {
        "Untitled"
    } else {
        info.title.trim()
    };
    Ok(paths::stem(
        &root,
        &paths::Naming {
            title,
            year: info.year,
            episode,
        },
    ))
}
