#![warn(clippy::all)]
#![warn(clippy::pedantic)]
#![allow(clippy::missing_errors_doc)]

mod ai_list;
pub mod api;
mod appimage;
#[cfg(any(target_os = "linux", test))]
mod appimage_links;
pub mod backup;
mod bridge;
mod cache_usage;
#[cfg(target_os = "linux")]
mod codec_probe;
pub mod commands;
mod config;
mod db;
mod errors;
pub mod flow_neuro;
#[cfg(any(target_os = "linux", test))]
mod legacy_link_handler;
#[cfg(any(target_os = "linux", test))]
mod linux_nvidia;
#[cfg(any(target_os = "linux", all(test, unix)))]
mod linux_open_files;
#[cfg(any(target_os = "linux", test))]
mod linux_startup;
mod linux_system;
#[cfg(any(target_os = "linux", test))]
mod linux_wheel;
mod local_media;
#[cfg(target_os = "macos")]
mod macos_dock;
#[cfg(target_os = "macos")]
mod macos_trackpad;
#[cfg(target_os = "macos")]
mod macos_window;
#[cfg(feature = "media-ext")]
pub mod media_ext;
pub mod models;
mod music_brain;
mod page_snapshot;
mod portable;
pub mod profiles;
mod recap;
mod relaunch;
mod scrobble;
mod security;
mod services;
mod streaming;
pub mod sync;
pub mod sync2;
pub mod titles;
mod update_support;
#[cfg(any(target_os = "linux", test))]
mod web_process;
#[cfg(any(windows, test))]
mod webview2;
mod window_chrome;

use std::sync::Arc;
use tauri::Manager;

use api::innertube::InnertubeClient;
use commands::ai_list::{
    ai_list_check_report, ai_list_learn_handles, ai_list_match_channels, ai_list_matcher_data,
    ai_list_refresh, ai_list_source_settings, ai_list_status, ai_list_submit_report,
};
use commands::app_window::{AppWindowSession, AppWindowState, app_window_session, open_app_window};
use commands::backup::{
    export_backup_data, import_backup_data, import_profile_backup, profiles_restore_master,
};
use commands::db::{
    add_watch_record, add_watch_records_bulk, clear_watch_history, delete_short_watch_records,
    delete_watch_record, get_music_history, get_setting, get_watch_history,
    get_watch_history_years, get_watch_progress, get_watch_records, get_watched_count_by_channel,
    reset_app_data, restore_watch_record, set_setting, watch_history_settled,
};
use commands::diagnostics::{
    clear_logs, crash_report_delete, crash_report_dismiss, crash_report_read, get_graphics_mode,
    get_page_painting, graphics_report, graphics_trial_shown, keep_graphics_trial,
    linux_codec_source, log_frontend_event, logs_dir_path, read_logs, reset_visitor_identity,
    reveal_logs_folder, revert_graphics_trial, set_graphics_mode, set_page_painting,
    start_graphics_trial, startup_render_ok, update_package_check, updates_supported,
};
use commands::discord::{clear_discord_presence, set_discord_presence};
use commands::downloads::{
    DownloadManager, cancel_download, clear_downloads, create_download_collection,
    delete_download_collections, delete_downloads, discard_download, find_earlier_downloads,
    get_download_formats, get_download_logs, get_downloaded_video_ids, get_offline_stream,
    get_thumbnail_options, list_download_collections, list_downloads, pause_download,
    restore_downloads, resume_download, retag_older_downloads, retry_download, reveal_download,
    reveal_saved_thumbnail, save_thumbnail, set_download_concurrency, show_download_notification,
    start_download,
};
use commands::external::open_external;
use commands::files::{
    save_recap_poster, write_backup_file, write_calendar_file, write_lyrics_file,
};
use commands::linked::{
    linked_accept_join, linked_add_device, linked_added_by, linked_answer,
    linked_answer_recovery_notice, linked_ask_to_join, linked_cancel, linked_cancel_login_change,
    linked_catch_up, linked_choose_profile, linked_contest, linked_create, linked_create_lan,
    linked_create_webdav, linked_dashboard, linked_decline_join, linked_delete_profile,
    linked_devices, linked_enter_code, linked_finish_login_change, linked_forget,
    linked_join_requests, linked_keep_side, linked_leave, linked_left_out, linked_link_phase,
    linked_preview_restore, linked_profiles, linked_recovery_saved, linked_remove, linked_rename,
    linked_replace_recovery, linked_restore, linked_retry_keychain, linked_set_left_out,
    linked_show_code, linked_start_login_change, linked_status, linked_stop_profile,
    linked_sync_added_profile, linked_sync_now, linked_sync_profile, linked_update_login,
};
use commands::live::{live_consents, live_now, live_send, live_set_consent, live_status};
use commands::lyrics::{
    clear_lyrics_cache, delete_own_lyrics, evict_cached_lyrics, get_cached_lyrics, get_own_lyrics,
    lyrics_cache_size, put_cached_lyrics, put_own_lyrics, save_download_lyrics,
};
use commands::media_keys::{
    global_media_keys_set, global_media_keys_supported, system_output_watch,
};
use commands::music::{
    get_cached_music_home_page, get_music_album_continuation, get_music_album_page,
    get_music_artist_facts, get_music_artist_items, get_music_artist_page,
    get_music_artist_popular_songs, get_music_captions_lrc, get_music_charts_page,
    get_music_deep_cuts, get_music_explore_page, get_music_home_page, get_music_linked_artists,
    get_music_lyrics_typed, get_music_mood_genre, get_music_mood_groups, get_music_moods,
    get_music_new_releases, get_music_playlist_continuation, get_music_playlist_page,
    get_music_queue, get_music_queue_continuation, get_music_related_typed,
    get_music_request_diagnostics, get_music_search_suggestions, get_music_search_summary,
    get_music_stream, get_music_trending_songs, get_music_watch_queue, image_proxy_base,
    lyrics_http_get, proxy_artwork_loop, proxy_image_url, romanize_lyrics,
    search_music_continuation, search_music_typed, was_music_link_refused,
};
use commands::music_brain::{
    block_music_artist, dislike_music_artist, favourite_music_artist, get_blocked_music_artists,
    get_daily_mixes, get_heavy_rotation, get_listened_music_artists, get_music_artist_insights,
    get_music_brain_snapshot, get_music_rediscover, get_music_taste_profile,
    get_music_time_rotation, rank_music_candidates, record_music_interaction, reset_music_brain,
    set_favourite_music_artist, unblock_music_artist,
};
use commands::music_queue::{
    clear_music_queue_state, get_music_resume_position, load_music_queue_state,
    save_music_queue_state, save_music_resume_position,
};
use commands::notes::{
    delete_notes, list_notes, restore_notes, save_note, save_note_subject, save_notes_order,
};
use commands::notifications::{
    cancel_upcoming_reminder, check_subscriptions_now, clear_notifications, delete_notification,
    get_notifications, get_unread_notification_count, get_upcoming_reminders,
    mark_notifications_read, restore_notification, set_upcoming_reminder,
};
#[cfg(not(target_os = "macos"))]
use commands::pip::PIP_WINDOW_LABEL;
use commands::pip::{
    PipState, close_pip_window, focus_main_window, focus_pip_source_window, open_pip_window,
    pip_session, pip_window_ready, set_pip_always_on_top,
};
use commands::portable::{portable_info, portable_remove_traces, portable_reveal_folder};
use commands::process::relaunch_app;
use commands::profiles::{
    profiles_cancel_switch, profiles_create, profiles_create_shortcut, profiles_delete,
    profiles_hold_link, profiles_list, profiles_prepare_switch, profiles_rename, profiles_reset,
    profiles_set_ask_whos_watching, profiles_set_look, profiles_set_photo, profiles_switch,
    profiles_take_held_link, profiles_take_launch_profile, profiles_take_launch_question,
    profiles_take_reset_outcome,
};
use commands::recommendation::{
    add_blocked_topic, add_preferred_topic, block_channel, bootstrap_from_history,
    bootstrap_from_subscriptions, clear_channel_memory, complete_onboarding, end_watch_session,
    forget_remembered_channel, get_brain_snapshot, get_flow_persona, get_neighbour_channels,
    get_onboarding_status, get_profile_interests, get_recommendation_events, get_taste_overview,
    import_brain, learn_from_search, log_interaction, mark_not_interested, note_subscription,
    observe_channel_uploads, record_feed_impressions, record_seen_videos, remove_preferred_topic,
    report_watch_progress, reset_brain, resolve_hidden_channel_names, seen_video_ids_among,
    unblock_channel, unblock_topic,
};
use commands::scrobble::{
    scrobble_flush, scrobble_listened, scrobble_love, scrobble_now_playing,
    scrobble_retry_keychain, scrobble_set_own_key, scrobble_sign_in, scrobble_sign_out,
    scrobble_similar_tracks, scrobble_status, scrobble_top_artists,
};
use commands::shorts::{
    get_shorts_feed, load_more_shorts, record_seen_shorts, report_short_view, reset_shorts_feed,
};
use commands::subscription_posts::{forget_subscription_posts, get_subscription_posts};
use commands::subtitle_file::read_subtitle_file;
use commands::sync::{
    sync_cancel, sync_device_info, sync_firewall_help, sync_host_receive, sync_respond_consent,
    sync_scan_join, sync_start_host, sync_status,
};
use commands::tray::{
    music_tray_hide, music_tray_supported, music_tray_update, set_download_progress,
    set_shell_pages, take_launch_link, take_launch_page,
};
use commands::video_queue::{
    clear_video_queue_state, load_video_queue_state, save_video_queue_state,
};
use commands::window::{PlayerFullscreenState, set_player_fullscreen};
use commands::youtube::{
    detect_content_country, fetch_subtitles, get_channel_about, get_channel_details,
    get_channel_page, get_channel_tab, get_comments, get_dearrow_override, get_explore_destination,
    get_explore_grid, get_explore_page, get_live_chat, get_mix_playlist, get_more_related_videos,
    get_non_music_segments, get_original_title, get_paid_promotion, get_playlist_details,
    get_post_comments, get_related_videos, get_return_youtube_dislike, get_search_suggestions,
    get_short_comments, get_sponsorblock_segments, get_stream_info, get_subscription_rotation_feed,
    get_subscription_rss_feed, get_timed_comments, get_unplayable_video_ids, get_video_category,
    get_video_details, get_video_end_screen, get_video_metadata, get_video_storyboard,
    parse_subscription_export, resolve_channel_id, scan_subscription_collaborations, search_videos,
    stream_subscription_rss_feed, submit_sponsorblock_segment, warm_search_suggestions,
};
use services::discord_presence::DiscordPresence;
use services::music_service::MusicService;
use services::recommendation_service::RecommendationService;
use services::shorts_service::ShortsService;
use services::youtube_service::YoutubeService;

/// Installs the global tracing subscriber: pretty logs to stdout (dev) plus a
/// rolling daily file under `<app_data_dir>/logs` so failures stay diagnosable
/// in the packaged app, where there is no terminal to read stdout from. Both
/// outputs share one `EnvFilter` (default `info`, override with `RUST_LOG`) and
/// carry module target + line number so every event points at its source.
///
/// A release build writes stdout through a worker thread. Written directly, a
/// launcher that hands Flow a pipe and never reads it fills the pipe after hours
/// of logging, and then every thread that logs blocks on it, the UI thread
/// included. The worker drops lines instead. A debug build writes directly, so
/// the last lines before a crash still reach the terminal.
///
/// Returns the writers' flush guards, which the caller must keep alive for the
/// process lifetime. The file mirrors the same events as stdout — it never logs
/// secrets.
fn init_tracing(
    app_data_dir: &std::path::Path,
) -> Vec<tracing_appender::non_blocking::WorkerGuard> {
    use tracing_subscriber::{EnvFilter, Layer, fmt, prelude::*};

    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let mut guards = Vec::new();

    let stdout_layer = fmt::layer().with_target(true).with_line_number(true);
    let stdout_layer = if cfg!(debug_assertions) {
        stdout_layer.boxed()
    } else {
        let (writer, guard) = tracing_appender::non_blocking(std::io::stdout());
        guards.push(guard);
        stdout_layer.with_writer(writer).boxed()
    };

    let log_dir = app_data_dir.join("logs");
    let appender = std::fs::create_dir_all(&log_dir)
        .map_err(|e| e.to_string())
        .and_then(|_| {
            tracing_appender::rolling::RollingFileAppender::builder()
                .rotation(tracing_appender::rolling::Rotation::DAILY)
                .filename_prefix("flow")
                .filename_suffix("log")
                .max_log_files(7)
                .build(&log_dir)
                .map_err(|e| e.to_string())
        });

    let file_layer = match appender {
        Ok(appender) => {
            let (writer, guard) = tracing_appender::non_blocking(appender);
            guards.push(guard);
            Some(
                fmt::layer()
                    .with_ansi(false)
                    .with_target(true)
                    .with_line_number(true)
                    .with_writer(writer)
                    .boxed(),
            )
        }
        Err(error) => {
            eprintln!("flow: file logging unavailable, using stdout only: {error}");
            None
        }
    };

    let file_layer_ready = file_layer.is_some();
    tracing_subscriber::registry()
        .with(filter)
        .with(stdout_layer)
        .with(file_layer)
        .init();

    if file_layer_ready {
        tracing::info!(dir = %log_dir.display(), "file_logging_initialized");
    }
    guards
}

/// Registers Flow for `flow://`: an `AppImage` does it itself, everything else through the
/// deep-link plugin.
#[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
fn register_link_scheme(app: &tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_deep_link::DeepLinkExt;
    #[cfg(target_os = "linux")]
    if appimage::in_appimage() {
        return appimage_links::register(app);
    }
    app.deep_link()
        .register_all()
        .map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Resolve the embedded config up front so the Linux startup workarounds can
    // key their crash sentinel to the real bundle identifier. Must run before any
    // GTK/WebKitGTK init (which happens in `.build()` below).
    let mut context = tauri::generate_context!();
    if let Some(folder) = portable::folder() {
        if let Some(problem) = portable::startup_problem() {
            portable::show_startup_problem(problem);
            return;
        }
        // A second launch from this folder has nothing to hand over: links never reach a
        // portable copy.
        if !portable::claim_folder(folder) {
            portable::show_startup_problem("Flow is already running from this folder.");
            return;
        }
        portable::apply(context.config_mut());
    }
    // The main window is built from this config, so its frame is chosen before it exists.
    let window_buttons = profiles::app_data_dir(context.config().identifier.as_str())
        .map(|dir| window_chrome::read(&dir))
        .unwrap_or_default();
    window_chrome::apply_to_config(context.config_mut(), window_buttons);
    relaunch::capture_launch_env();
    let crash_folder = profiles::app_data_dir(context.config().identifier.as_str())
        .map(|dir| services::crash_report::folder(&dir));
    if let Some(folder) = &crash_folder {
        services::crash_report::install_hook(
            folder.clone(),
            context.package_info().version.to_string(),
        );
    }

    // The profile must be known before the builder registers anything that opens a store.
    let (active_profile, profile_warning) =
        match profiles::app_data_dir(context.config().identifier.as_str()) {
            Some(dir) => profiles::load_for_process(&dir),
            None => (
                profiles::ActiveProfile::fallback_default(),
                Some("no app data folder for the profile registry".to_string()),
            ),
        };

    // Read before the windows exist: their first page clears a reset profile's web storage.
    let pending_reset = profiles::app_data_dir(context.config().identifier.as_str())
        .and_then(|dir| profiles::reset::pending_for(&dir, &active_profile));

    // Before any window opens, since the web view holds its cache while it runs.
    if let Some(dir) = profiles::app_data_dir(context.config().identifier.as_str()) {
        let cache_dirs = cache_usage::artwork_cache_dirs(
            context.config().identifier.as_str(),
            context.config().product_name.as_deref().unwrap_or_default(),
        );
        cache_usage::tidy_artwork_at_launch(&dir, &cache_dirs);
    }

    // Before the web view exists: its processes copy the limit when they start.
    #[cfg(target_os = "linux")]
    let open_file_limit = linux_open_files::raise();
    #[cfg(target_os = "linux")]
    let processor_painting = linux_nvidia::apply(linux_startup::page_painting(
        context.config().identifier.as_str(),
    ));
    #[cfg(target_os = "linux")]
    let boot_report = linux_startup::begin(
        context.config().identifier.as_str(),
        &context.package_info().version.to_string(),
    );
    #[cfg(target_os = "linux")]
    let libva_fallback = appimage::apply_libva_fallback();

    let update_support = update_support::detect(
        tauri::utils::platform::resource_dir(context.package_info(), &tauri::Env::default())
            .ok()
            .as_deref(),
        context.config().identifier.as_str(),
    );

    let mut builder = tauri::Builder::default();

    // Single-instance MUST be the first plugin. A second `flow://` launch is
    // forwarded to this running window (via the "deep-link" feature) instead of
    // spawning a duplicate; we just raise the window here.
    #[cfg(desktop)]
    {
        // A portable copy holds its own folder lock instead (`portable::claim_folder`), so it
        // runs next to the installed app.
        if portable::folder().is_none() {
            builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // The desktop file's "New window" action launches Flow again with this flag.
            if argv.iter().any(|arg| arg == "--new-window") {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let opener = handle.get_webview_window("main");
                    let session = AppWindowSession {
                        route: "/".into(),
                        handoff: None,
                    };
                    if let Err(error) = commands::app_window::open_app_window_with(
                        &handle,
                        opener.as_ref(),
                        session,
                    ) {
                        tracing::warn!(error = ?error, "Could not open a window for --new-window");
                    }
                });
                return;
            }
            if let Some(id) = services::shell_pages::profile_from_args(argv.iter())
                && app
                    .try_state::<services::profile_service::ProfileService>()
                    .is_some_and(|service| service.exists(&id))
            {
                services::shell_pages::open_profile(app, &id);
                return;
            }
            if let Some(route) = services::shell_pages::route_from_args(argv.iter()) {
                services::shell_pages::open_route(app, route);
                return;
            }
            if let Some(handoff) = services::shell_pages::link_from_args(argv.iter()) {
                services::shell_pages::open_link(app, &handoff);
                return;
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
        }

        // Start maximized on the first launch, then restore the last normal
        // size/position and maximized state. Fullscreen is intentionally not
        // persisted because it belongs to the active video player session.
        let window_state_flags = tauri_plugin_window_state::StateFlags::SIZE
            | tauri_plugin_window_state::StateFlags::POSITION
            | tauri_plugin_window_state::StateFlags::MAXIMIZED;
        // Only the main window's place is remembered; extra windows cascade from their opener.
        builder = builder.plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(window_state_flags)
                .with_filter(|label| label == "main")
                .build(),
        );

        // In-app updater (GitHub releases, signature-verified) plus the process
        // plugin so the frontend can relaunch into the freshly installed build.
        // Installs that something else updates never get the updater at all.
        if update_support.supported {
            builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
        }
        builder = builder.plugin(tauri_plugin_process::init());
    }

    builder
        .plugin(profiles::webview_plugin(
            &active_profile,
            pending_reset.as_ref(),
        ))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            // Resolve the app data dir first so file logging is live before any
            // other setup step can fail — otherwise an early failure would leave
            // no trace in the packaged app.
            let app_data_dir = app.path().app_data_dir().map_err(|error| {
                Box::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    error.to_string(),
                ))
            })?;

            // Keep the log writers' flush guards alive for the app's lifetime by
            // handing them to Tauri's managed state (dropped on exit, flushing).
            app.manage(std::sync::Mutex::new(init_tracing(&app_data_dir)));

            tracing::info!(
                profile = %active_profile.id,
                default = active_profile.is_default,
                after_switch = active_profile.after_switch,
                "profile"
            );
            if let Some(warning) = &profile_warning {
                tracing::warn!("{warning}");
            }
            if profiles::app_data_dir(&app.config().identifier).as_ref() != Some(&app_data_dir) {
                tracing::warn!(
                    "profile registry folder differs from the app data folder {}",
                    app_data_dir.display()
                );
            }
            app.manage(services::crash_report::CrashReports::new(
                crash_folder
                    .clone()
                    .unwrap_or_else(|| services::crash_report::folder(&app_data_dir)),
            ));
            app.manage(active_profile.clone());
            app.manage(services::profile_service::ProfileService::new(
                app_data_dir.clone(),
                active_profile.clone(),
            ));
            let retry_dir = app_data_dir.clone();
            tauri::async_runtime::spawn_blocking(move || {
                services::profile_service::retry_keychain_deletes(&retry_dir);
            });

            // Report which Linux GPU/Wayland workaround tier this launch applied,
            // so it appears in bug reports. `prior_failed_boots > 0` means the
            // previous launch never confirmed a render (a startup crash).
            #[cfg(target_os = "linux")]
            tracing::info!(
                tier = boot_report.tier,
                prior_failed_boots = boot_report.failed_boots,
                nvidia_preset = boot_report.nvidia_preset,
                safe_graphics = boot_report.safe_graphics,
                graphics_mode = boot_report.mode.as_str(),
                reason = boot_report.reason.as_str(),
                render_path = boot_report.render_path.as_str(),
                faster = boot_report.faster.as_str(),
                own_variables = boot_report.own_variables,
                libva_fallback,
                open_files_before = open_file_limit.map(|limit| limit.before),
                open_files_after = open_file_limit.map(|limit| limit.after),
                processor_painting,
                gl_video_sink_off = std::env::var("WEBKIT_GST_DISABLE_GL_SINK")
                    .is_ok_and(|value| value.trim() == "1"),
                render_gpus = linux_system::render_gpus().join(","),
                "linux_startup_workarounds_applied"
            );

            // Probe system GStreamer decoders off-thread so a "video frozen"
            // report is diagnosable from the logs even before playback.
            #[cfg(target_os = "linux")]
            std::thread::spawn(codec_probe::log_probe);

            // Let the BotGuard minter open a hidden WebView for a real-browser
            // poToken (falls back to the headless Node sidecar without this).
            api::innertube::core::hidden_webview::set_app_handle(app.handle().clone());

            // Linux bundles keep the Node sidecar scripts in the resource dir.
            if let Ok(dir) = app.path().resource_dir() {
                api::innertube::core::botguard::set_resource_dir(dir);
            }

            // Register Flow's AppUserModelID + logo so Windows attributes toasts to
            // "Flow" instead of the launching shell / PowerShell.
            #[cfg(windows)]
            services::win_notify::ensure_setup(app.handle());

            // Name Flow's audio in the volume mixer instead of "Microsoft Edge WebView2".
            #[cfg(windows)]
            services::win_mixer::start(app.handle());

            api::http::warm_shared_client();

            // Initialize native Innertube extractor (shared by the video path and
            // the additive YouTube Music subsystem).
            let extractor = Arc::new(InnertubeClient::new());
            // Each profile has its own YouTube visitor identity; a new one is fetched on first open.
            let profile_root = active_profile.root(&app_data_dir);
            std::fs::create_dir_all(&profile_root)?;
            if let Some(pending) = &pending_reset {
                profiles::reset::forget_visitor_identity(&profile_root);
                if pending.scope == profiles::reset::ResetScope::App {
                    profiles::reset::forget_app_folders(&app_data_dir);
                }
            }
            extractor.keep_identity_in(profile_root.join("visitor_identity.json"));
            let youtube_service = YoutubeService::new(extractor.clone());
            let link_resolver = commands::youtube::link_resolver(youtube_service.clone());
            let sabr_renewer = commands::youtube::sabr_renewer(extractor.clone());
            app.manage(youtube_service);
            app.manage(extractor.clone());

            // The first video otherwise waits on both: the visitor identity every
            // player request carries, and the player script web clients need.
            let warm_extractor = extractor.clone();
            tauri::async_runtime::spawn(async move {
                warm_extractor.fetch_visitor_data().await;
                api::innertube::core::player_js::prewarm().await;
            });

            // Initialize SQLite database
            let pool = tauri::async_runtime::block_on(profiles::open_database(
                &app_data_dir,
                &active_profile,
            ))
            .map_err(|error| Box::new(std::io::Error::new(std::io::ErrorKind::Other, error)))?;

            // Before anything reads the profile: the brains below load from these rows.
            let reset_outcome = pending_reset.as_ref().map(|pending| {
                let wiped = tauri::async_runtime::block_on(async {
                    if pending.delete_downloads {
                        profiles::reset::remove_downloaded_files(&pool).await?;
                    }
                    profiles::reset::wipe(&pool, pending.scope, pending.delete_downloads).await
                });
                profiles::reset::finish(&app_data_dir);
                match wiped {
                    Ok(()) => {
                        tracing::info!(
                            profile = %active_profile.id,
                            scope = pending.scope.as_str(),
                            "profile reset"
                        );
                        "done"
                    }
                    Err(error) => {
                        tracing::error!(profile = %active_profile.id, %error, "profile reset failed");
                        "failed"
                    }
                }
            });
            app.manage(profiles::reset::ResetOutcome::new(reset_outcome));

            for key in commands::db::BACKEND_SETTINGS {
                let value = tauri::async_runtime::block_on(db::settings::get_setting(&pool, key))
                    .ok()
                    .flatten();
                commands::db::apply_backend_setting(key, value.as_deref());
            }
            let app_icon = tauri::async_runtime::block_on(db::settings::get_setting(
                &pool,
                services::app_icon::SETTING_KEY,
            ))
            .ok()
            .flatten();
            services::app_icon::apply(app.handle(), app_icon.as_deref());

            // Manage database pool
            app.manage(pool.clone());
            app.manage(ai_list::AiListService::new(&app_data_dir));
            #[cfg(feature = "media-ext")]
            app.manage(media_ext::repo::MediaSources::new(&app_data_dir));
            #[cfg(feature = "media-ext")]
            app.manage(media_ext::download::manager::TitleDownloads::default());
            let scrobbler = Arc::new(scrobble::scrobbler::Scrobbler::new(
                pool.clone(),
                Arc::new(scrobble::credentials::ProfileScoped::new(
                    scrobble::credentials::keychain(),
                    &active_profile,
                )),
            ));
            scrobble::worker::spawn(Arc::clone(&scrobbler));
            app.manage(scrobbler);
            app.manage(MusicService::new(extractor, pool.clone()));

            let music_pool = pool.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) = db::music_content::prune(&music_pool).await {
                    tracing::warn!(%error, "Could not prune public music content graph");
                }
            });

            // Run DeArrow cache cleanup asynchronously
            let pool_clone = pool.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = db::cache::cleanup_dearrow_cache(&pool_clone).await {
                    tracing::error!("Failed to cleanup DeArrow cache: {}", e);
                }
            });

            // Load the single resident recommendation brain (in-memory, debounced writes)
            let brain_store = tauri::async_runtime::block_on(async {
                flow_neuro::brain_store::BrainStore::load(pool.clone()).await
            })
            .map_err(|error| {
                Box::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    error.to_string(),
                ))
            })?;

            let neuro_stores = tauri::async_runtime::block_on(async {
                flow_neuro::side_stores::SideStores::load(pool.clone()).await
            })
            .map_err(|error| {
                Box::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    error.to_string(),
                ))
            })?;

            // Initialize and manage recommendation service
            let rec_service = RecommendationService::new(
                pool.clone(),
                brain_store,
                std::sync::Arc::new(neuro_stores),
            );
            app.manage(rec_service);

            let music_brain_store = tauri::async_runtime::block_on(async {
                music_brain::store::MusicBrainStore::load(pool.clone()).await
            })
            .map_err(|error| {
                Box::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    error.to_string(),
                ))
            })?;
            app.manage(music_brain_store);

            app.manage(Arc::new(sync::session::SyncManager::new(
                sync::session::SyncProfile {
                    syncs_here: active_profile.is_default,
                    default_name: active_profile.default_name.clone(),
                },
            )));
            app.manage(sync2::service::BackgroundSync::default());
            app.manage(sync2::link_task::LinkTask::default());
            app.manage(sync2::lan_peers::LanPeers::default());
            app.manage(sync2::live_hub::LiveHub::default());
            app.manage(sync2::push::LocalPushes::default());
            sync2::service::spawn(app.handle().clone());
            sync2::push::spawn(app.handle().clone());
            sync2::lan_runtime::spawn(app.handle().clone());
            sync2::live::spawn(app.handle().clone());

            // Manage the Shorts feed service (prefetch buffer + session de-dup)
            app.manage(ShortsService::new());
            app.manage(services::blocked_channel_names::BlockedChannelNames::default());
            app.manage(services::home_feed::HomeFeedService::new());
            app.manage(DownloadManager::default());
            app.manage(commands::local_media::LocalCoverLimit::default());
            let local_media_scanner = Arc::new(local_media::scanner::LocalMediaScanner::default());
            app.manage(Arc::clone(&local_media_scanner));
            local_media::scanner::scan_at_launch(
                local_media_scanner,
                app.handle().clone(),
                db::device::pool(&pool).clone(),
            );
            app.manage(PlayerFullscreenState::default());
            app.manage(window_chrome::WindowChrome::new(window_buttons));
            app.manage(PipState::default());
            app.manage(AppWindowState::default());
            app.manage(commands::theme::ThemeFileWatch::default());
            app.manage(DiscordPresence::new());
            app.manage(commands::discord::DiscordPresenceOwner::default());
            app.manage(services::music_tray::MusicTray::default());
            app.manage(services::media_keys::PlaybackTarget::default());
            app.manage(services::system_output::SystemOutputWatch::default());
            app.manage(services::shell_pages::LaunchRequest::from_args(
                services::shell_pages::lossy_args(std::env::args_os()).iter(),
            ));
            services::media_keys::watch_playback_claims(app.handle());

            // Initialize and manage streaming proxy
            let (streaming_manager, proxy_listeners) = streaming::proxy::StreamingManager::new();
            streaming_manager.set_link_resolver(link_resolver);
            streaming_manager.sabr().set_renewer(sabr_renewer);
            tauri::async_runtime::spawn(streaming::proxy::start_proxy_server(
                streaming_manager.clone(),
                proxy_listeners.media,
            ));
            tauri::async_runtime::spawn(streaming::proxy::start_proxy_server(
                streaming_manager.clone(),
                proxy_listeners.images,
            ));
            tauri::async_runtime::spawn(streaming::proxy::keep_tidy(streaming_manager.clone()));
            app.manage(streaming_manager);
            app.manage(update_support);

            services::notification_service::spawn_poll_loop(app.handle().clone(), pool.clone());
            ai_list::service::spawn(app.handle().clone(), pool.clone());
            app.manage(backup::auto::AutoBackupState::default());
            backup::auto::spawn(app.handle().clone(), pool.clone());
            commands::cache::spawn_startup_trim(app.handle().clone(), pool.clone());

            // Register the flow:// scheme at runtime. Installers and Linux packages
            // do this themselves; an AppImage and dev builds need it here.
            #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
            let registers_links = update_support
                .registers_link_handler(tauri::utils::platform::bundle_type().as_ref());
            #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
            if registers_links && let Err(error) = register_link_scheme(app.handle()) {
                tracing::warn!("failed to register flow:// scheme: {error}");
            }
            #[cfg(target_os = "linux")]
            if !registers_links {
                legacy_link_handler::remove_stale(app.handle());
            }

            // Raise the window when a flow:// URL arrives while running; the
            // frontend's onOpenUrl listener performs the actual routing.
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |_event| {
                    if let Some(window) = handle.get_webview_window("main") {
                        let _ = window.unminimize();
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                });
            }

            #[cfg(target_os = "macos")]
            if let Some(main_window) = app.get_webview_window("main") {
                macos_window::install_close_handler(&main_window);
                macos_window::allow_full_frame_rate(&main_window);
            }
            #[cfg(target_os = "macos")]
            macos_trackpad::install(app.handle());

            #[cfg(target_os = "linux")]
            if let Some(main_window) = app.get_webview_window("main") {
                web_process::watch(&main_window);
                linux_wheel::watch(&main_window);
            }
            #[cfg(target_os = "linux")]
            linux_startup::watch_trial(app.handle().clone());

            // Other platforms quit with the main window, including the pop-out,
            // unless another Flow window is still open: then it only hides.
            #[cfg(not(target_os = "macos"))]
            if let Some(main_window) = app.get_webview_window("main") {
                let handle = app.handle().clone();
                let main = main_window.clone();
                main_window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        if commands::app_window::hide_main_instead_of_closing(&main) {
                            api.prevent_close();
                            return;
                        }
                        if let Some(pip) = handle.get_webview_window(PIP_WINDOW_LABEL) {
                            let _ = pip.destroy();
                        }
                        api::innertube::core::page_token::close_for_exit(&handle);
                    }
                });
            }

            // Loopback bridge for the browser extension's silent handoff path.
            tauri::async_runtime::spawn(bridge::start(app.handle().clone()));

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            search_videos,
            get_video_details,
            get_related_videos,
            get_more_related_videos,
            get_video_category,
            get_paid_promotion,
            get_video_end_screen,
            get_video_metadata,
            get_video_storyboard,
            get_stream_info,
            get_unplayable_video_ids,
            get_channel_details,
            get_channel_page,
            get_channel_about,
            get_channel_tab,
            get_playlist_details,
            get_mix_playlist,
            get_comments,
            get_timed_comments,
            get_short_comments,
            get_post_comments,
            get_live_chat,
            detect_content_country,
            get_explore_destination,
            get_explore_page,
            get_explore_grid,
            get_search_suggestions,
            warm_search_suggestions,
            parse_subscription_export,
            get_watch_history,
            get_music_history,
            add_watch_record,
            add_watch_records_bulk,
            watch_history_settled,
            restore_watch_record,
            delete_watch_record,
            delete_short_watch_records,
            get_watch_records,
            get_watch_progress,
            get_watch_history_years,
            get_watched_count_by_channel,
            clear_watch_history,
            reset_app_data,
            get_setting,
            set_setting,
            profiles_list,
            profiles_create,
            profiles_rename,
            profiles_set_look,
            profiles_set_photo,
            profiles_delete,
            profiles_prepare_switch,
            profiles_cancel_switch,
            profiles_switch,
            profiles_reset,
            profiles_take_reset_outcome,
            profiles_hold_link,
            profiles_take_held_link,
            profiles_create_shortcut,
            profiles_take_launch_profile,
            profiles_take_launch_question,
            profiles_set_ask_whos_watching,
            relaunch_app,
            write_backup_file,
            save_recap_poster,
            write_lyrics_file,
            write_calendar_file,
            get_cached_lyrics,
            put_cached_lyrics,
            evict_cached_lyrics,
            lyrics_cache_size,
            clear_lyrics_cache,
            get_own_lyrics,
            put_own_lyrics,
            delete_own_lyrics,
            save_download_lyrics,
            export_backup_data,
            commands::cache::cache_usage,
            commands::cache::clear_cache,
            commands::cache::set_cache_limit,
            commands::backup_files::export_backup_file,
            commands::backup_files::read_backup,
            commands::backup_files::import_other_app,
            commands::browser_history::browser_profiles,
            commands::browser_history::read_browser_history,
            commands::browser_history::import_browser_history,
            commands::browser_history::stop_browser_history_lookup,
            commands::backup_files::auto_backup_register,
            commands::backup_files::auto_backup_status,
            commands::backup_files::auto_backup_run_now,
            import_profile_backup,
            profiles_restore_master,
            import_backup_data,
            get_download_formats,
            start_download,
            cancel_download,
            pause_download,
            resume_download,
            retry_download,
            discard_download,
            restore_downloads,
            get_download_logs,
            set_download_concurrency,
            reveal_download,
            get_thumbnail_options,
            save_thumbnail,
            reveal_saved_thumbnail,
            show_download_notification,
            list_downloads,
            find_earlier_downloads,
            retag_older_downloads,
            get_downloaded_video_ids,
            get_offline_stream,
            commands::titles::titles_status,
            commands::titles::titles_browse,
            commands::titles::titles_for_you,
            commands::titles::titles_continue,
            commands::titles::titles_up_next,
            commands::titles::titles_calendar,
            commands::titles::titles_hero,
            commands::titles::titles_dismiss_continue,
            commands::titles::titles_browse_page,
            commands::titles::titles_search,
            commands::titles::titles_search_suggest,
            commands::titles::titles_genres,
            commands::titles::titles_movie,
            commands::titles::titles_show,
            commands::titles::titles_season,
            commands::titles::titles_episode_ratings,
            commands::titles::titles_facts,
            commands::titles::titles_services,
            commands::titles::titles_collection,
            commands::titles::titles_library,
            commands::titles::titles_library_set,
            commands::titles::titles_progress,
            commands::titles::titles_set_watched,
            commands::titles::titles_save_progress,
            commands::titles::titles_anime_rows,
            commands::titles::titles_anime_chart,
            commands::titles::titles_certifications,
            commands::titles::titles_company,
            commands::titles::titles_company_count,
            commands::titles::titles_brands,
            commands::titles::titles_recap,
            commands::titles::titles_anime_watch_order,
            commands::titles::titles_anime_details,
            commands::titles::titles_anilist_staff,
            commands::titles::titles_person,
            commands::titles::titles_skips,
            commands::titles::titles_episode_flags,
            commands::titles::titles_poster_choices,
            commands::titles::titles_picked_posters,
            commands::titles::titles_pick_poster,
            commands::titles::titles_match_anilist,
            commands::title_imports::titles_import_read,
            commands::title_imports::titles_import_apply,
            commands::title_imports::titles_import_cancel,
            commands::title_imports::titles_imports,
            commands::title_imports::titles_import_undo,
            commands::title_imports::titles_export,
            commands::title_local_matches::titles_local_match_run,
            commands::title_local_matches::titles_local_matches,
            commands::title_local_matches::titles_local_files_reachable,
            commands::title_local_matches::titles_local_match_set,
            commands::title_lists::titles_lists,
            commands::title_lists::titles_list_items,
            commands::title_lists::titles_list_create,
            commands::title_lists::titles_list_rename,
            commands::title_lists::titles_list_set_rules,
            commands::title_lists::titles_dynamic_page,
            commands::title_lists::titles_list_delete,
            commands::title_lists::titles_lists_order,
            commands::title_lists::titles_list_add,
            commands::title_lists::titles_list_remove,
            commands::title_lists::titles_list_order,
            commands::title_lists::titles_list_memberships,
            commands::title_tracker::titles_track,
            commands::title_tracker::titles_rate_progress,
            commands::title_tracker::titles_diary,
            commands::title_tracker::titles_diary_add,
            commands::title_tracker::titles_diary_edit,
            commands::title_tracker::titles_diary_remove,
            commands::title_tracker::titles_mark_show,
            commands::title_tracker::titles_undo_mark,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_close_stream,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_repo_preview,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_repo_add,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_repo_remove,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_repos,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_extensions,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_set_enabled,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_set_order,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_update,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_resolve,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_resolve_cancel,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_open,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_warm,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_stream_progress,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_recent_searches,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_report_failed,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_subtitles,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_open_subtitle,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_open_local_subtitle,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_start,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_pause,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_resume,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_cancel,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_progress,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_downloads,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_delete,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_reveal,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_options,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_open,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_local_file_open,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_cleanup_watched,
            #[cfg(feature = "media-ext")]
            commands::title_downloads::titles_download_find_earlier,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_stremio_preview,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_stremio_add,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_stremio_addons,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_stremio_remove,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_stremio_set_enabled,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_external_players,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_open_external,
            #[cfg(feature = "media-ext")]
            commands::media_ext::media_ext_sections,
            commands::local_media::local_media_library,
            commands::local_media::local_media_add_folder,
            commands::local_media::local_media_remove_folder,
            commands::local_media::local_media_exclude_folder,
            commands::local_media::local_media_rescan,
            commands::local_media::local_media_cancel_scan,
            commands::local_media::local_media_report_playback,
            commands::local_media::get_local_stream,
            commands::local_media::local_media_cover,
            commands::local_media::local_media_save_frame,
            commands::local_media::local_media_pick_subtitle,
            commands::local_media::local_media_trash,
            delete_downloads,
            clear_downloads,
            create_download_collection,
            list_download_collections,
            delete_download_collections,
            log_interaction,
            report_watch_progress,
            end_watch_session,
            import_brain,
            bootstrap_from_history,
            bootstrap_from_subscriptions,
            learn_from_search,
            note_subscription,
            observe_channel_uploads,
            mark_not_interested,
            record_feed_impressions,
            record_seen_videos,
            seen_video_ids_among,
            commands::recap::recap_record_batch,
            commands::recap::recap_index,
            commands::recap::recap_summary,
            commands::recap::recap_week,
            commands::home_feed::home_feed_open,
            commands::home_feed::home_feed_refresh,
            commands::home_feed::home_feed_viewport,
            commands::home_feed::home_feed_visible,
            commands::home_feed::home_feed_retry_more,
            commands::home_feed::home_feed_clear,
            commands::home_feed::home_feed_chips,
            commands::home_feed::home_chip_feed,
            complete_onboarding,
            get_onboarding_status,
            get_flow_persona,
            get_profile_interests,
            get_brain_snapshot,
            get_taste_overview,
            get_neighbour_channels,
            get_recommendation_events,
            unblock_topic,
            add_blocked_topic,
            add_preferred_topic,
            remove_preferred_topic,
            unblock_channel,
            block_channel,
            resolve_hidden_channel_names,
            forget_remembered_channel,
            clear_channel_memory,
            reset_brain,
            get_sponsorblock_segments,
            get_non_music_segments,
            submit_sponsorblock_segment,
            get_dearrow_override,
            get_original_title,
            get_return_youtube_dislike,
            get_subscription_rotation_feed,
            get_subscription_rss_feed,
            scan_subscription_collaborations,
            stream_subscription_rss_feed,
            get_subscription_posts,
            forget_subscription_posts,
            resolve_channel_id,
            fetch_subtitles,
            read_subtitle_file,
            log_frontend_event,
            crash_report_read,
            crash_report_dismiss,
            crash_report_delete,
            read_logs,
            clear_logs,
            logs_dir_path,
            reveal_logs_folder,
            portable_info,
            portable_reveal_folder,
            portable_remove_traces,
            open_external,
            reset_visitor_identity,
            startup_render_ok,
            get_graphics_mode,
            set_graphics_mode,
            get_page_painting,
            set_page_painting,
            start_graphics_trial,
            graphics_trial_shown,
            keep_graphics_trial,
            revert_graphics_trial,
            linux_codec_source,
            graphics_report,
            update_package_check,
            updates_supported,
            set_player_fullscreen,
            window_chrome::set_window_buttons,
            window_chrome::window_buttons_at_launch,
            commands::window::set_window_background,
            commands::gestures::haptic_tick,
            commands::window::page_snapshot,
            commands::app_font::save_custom_font,
            commands::app_font::read_custom_font,
            commands::theme::theme_file_state,
            commands::theme::create_theme_file,
            commands::theme::reveal_theme_file,
            commands::theme::watch_theme_file,
            // --- Pop-out (picture-in-picture) player window ---
            open_pip_window,
            open_app_window,
            app_window_session,
            pip_session,
            close_pip_window,
            set_pip_always_on_top,
            pip_window_ready,
            focus_main_window,
            focus_pip_source_window,
            // --- Shorts feed ---
            get_shorts_feed,
            load_more_shorts,
            reset_shorts_feed,
            report_short_view,
            record_seen_shorts,
            // --- YouTube Music subsystem (additive) ---
            get_music_home_page,
            get_cached_music_home_page,
            get_music_request_diagnostics,
            get_music_trending_songs,
            get_music_explore_page,
            get_music_charts_page,
            get_music_moods,
            get_music_mood_groups,
            get_music_new_releases,
            get_music_mood_genre,
            get_music_artist_items,
            search_music_typed,
            search_music_continuation,
            get_music_search_summary,
            get_music_search_suggestions,
            get_music_album_page,
            get_music_album_continuation,
            get_music_artist_facts,
            get_music_artist_page,
            get_music_artist_popular_songs,
            get_music_playlist_page,
            get_music_playlist_continuation,
            get_music_watch_queue,
            get_music_queue_continuation,
            get_music_queue,
            get_music_related_typed,
            get_music_deep_cuts,
            get_music_linked_artists,
            get_music_lyrics_typed,
            lyrics_http_get,
            get_music_stream,
            was_music_link_refused,
            proxy_image_url,
            proxy_artwork_loop,
            romanize_lyrics,
            get_music_captions_lrc,
            image_proxy_base,
            // --- Dedicated music brain (separate from flow_neuro) ---
            record_music_interaction,
            dislike_music_artist,
            set_favourite_music_artist,
            favourite_music_artist,
            get_music_artist_insights,
            get_listened_music_artists,
            block_music_artist,
            unblock_music_artist,
            get_blocked_music_artists,
            rank_music_candidates,
            get_heavy_rotation,
            get_music_rediscover,
            get_music_time_rotation,
            get_daily_mixes,
            get_music_brain_snapshot,
            get_music_taste_profile,
            reset_music_brain,
            // --- Music queue restore and long-track resume ---
            save_music_queue_state,
            load_music_queue_state,
            clear_music_queue_state,
            save_music_resume_position,
            get_music_resume_position,
            save_video_queue_state,
            load_video_queue_state,
            clear_video_queue_state,
            // --- Flow Local Sync (P2P LAN) ---
            sync_device_info,
            linked_status,
            linked_devices,
            linked_create,
            linked_create_lan,
            linked_create_webdav,
            linked_update_login,
            linked_start_login_change,
            linked_finish_login_change,
            linked_cancel_login_change,
            linked_preview_restore,
            linked_restore,
            linked_replace_recovery,
            linked_recovery_saved,
            linked_retry_keychain,
            linked_rename,
            linked_remove,
            linked_added_by,
            linked_answer_recovery_notice,
            linked_forget,
            linked_contest,
            linked_keep_side,
            linked_leave,
            live_consents,
            live_now,
            live_send,
            live_set_consent,
            live_status,
            linked_sync_now,
            linked_left_out,
            linked_set_left_out,
            linked_profiles,
            linked_sync_profile,
            linked_sync_added_profile,
            linked_catch_up,
            linked_stop_profile,
            linked_delete_profile,
            linked_choose_profile,
            linked_dashboard,
            linked_link_phase,
            linked_add_device,
            linked_show_code,
            linked_ask_to_join,
            linked_join_requests,
            linked_accept_join,
            linked_decline_join,
            linked_enter_code,
            linked_answer,
            linked_cancel,
            sync_status,
            sync_start_host,
            sync_host_receive,
            sync_scan_join,
            sync_respond_consent,
            sync_cancel,
            sync_firewall_help,
            list_notes,
            save_note,
            delete_notes,
            save_note_subject,
            save_notes_order,
            restore_notes,
            get_notifications,
            get_unread_notification_count,
            mark_notifications_read,
            delete_notification,
            restore_notification,
            clear_notifications,
            get_upcoming_reminders,
            set_upcoming_reminder,
            cancel_upcoming_reminder,
            check_subscriptions_now,
            // --- AiSList channel filter ---
            ai_list_status,
            ai_list_refresh,
            ai_list_matcher_data,
            ai_list_learn_handles,
            ai_list_match_channels,
            ai_list_source_settings,
            ai_list_check_report,
            ai_list_submit_report,
            // --- Discord Rich Presence ---
            set_discord_presence,
            clear_discord_presence,
            // --- Music tray ---
            music_tray_supported,
            music_tray_update,
            set_shell_pages,
            take_launch_page,
            take_launch_link,
            set_download_progress,
            global_media_keys_supported,
            global_media_keys_set,
            system_output_watch,
            music_tray_hide,
            // --- Scrobbling ---
            scrobble_status,
            scrobble_top_artists,
            scrobble_similar_tracks,
            scrobble_sign_in,
            scrobble_sign_out,
            scrobble_set_own_key,
            scrobble_now_playing,
            scrobble_listened,
            scrobble_love,
            scrobble_flush,
            scrobble_retry_keychain
        ])
        .build(context)
        .expect("error while building Flow Desktop")
        .run(|app_handle, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                macos_window::reopen(app_handle);
            }

            if let tauri::RunEvent::Exit = event {
                relaunch::on_exit(&app_handle.env());
            }

            // Flush the resident brain to disk on shutdown so the debounce window is never lost.
            if let tauri::RunEvent::ExitRequested { .. } = event {
                if let Some(service) = app_handle.try_state::<RecommendationService>() {
                    let _ = tauri::async_runtime::block_on(service.settle_watch_session(None));
                    let _ = tauri::async_runtime::block_on(service.flush_brain());
                }
                if let Some(store) =
                    app_handle.try_state::<std::sync::Arc<music_brain::store::MusicBrainStore>>()
                {
                    let _ = tauri::async_runtime::block_on(store.flush());
                }
            }
        });
}
