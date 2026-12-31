//! Tauri commands for the YouTube Music subsystem.
//!
//! These are additive and independent of `commands::youtube`. The playback
//! command reuses the shared streaming proxy exactly like `get_stream_info`.

use std::collections::HashMap;
use std::sync::Arc;

use sqlx::SqlitePool;
use tauri::State;
use uuid::Uuid;

use crate::api::innertube::music::client::{
    MusicRequestDiagnostics, music_request_diagnostics, record_public_cache_hit,
};
use crate::api::innertube::music::clients::WEB_REMIX;
use crate::commands::music_brain::graph_taste;
use crate::db::{music_content, music_home};
use crate::errors::{AppError, ErrorResponse};
use crate::models::music::{
    AlbumItem, ArtistFacts, ArtistItem, ArtistPage, ChartsPage, ExplorePage, MoodAndGenreGroup,
    MoodAndGenreItem, SongItem,
};
use crate::models::music_pages::{
    AlbumPage, CachedMusicHomePage, MoodGenrePage, MusicHomePage, MusicPlaylistPage,
    MusicSearchResponse, MusicSearchSuggestions, QueuePage, RelatedPage, SearchSummaryPage,
};
use crate::models::music_stream::{MusicAudioQuality, MusicCodec, MusicStreamInfo};
use crate::music_brain::store::MusicBrainStore;
use crate::security::validation::{MAX_MUSIC_SEARCH_CHARS, search_query, validate_video_id};
use crate::services::music_service::{Freshness, MusicService};
use crate::streaming::hls;
use crate::streaming::images::{image_content_type, is_local_host, proxyable_image_url};
use crate::streaming::proxy::StreamingManager;

type CmdResult<T> = Result<T, ErrorResponse>;

// --- Browse ---------------------------------------------------------------

/// Home responses vary only with the request's `hl`/`gl`, so the cache is keyed on
/// the values the music client actually sends rather than the UI language.
fn music_home_cache_stamp() -> String {
    let context = WEB_REMIX.context(None, None);
    let client = &context["client"];
    format!(
        "{}-{}",
        client["hl"].as_str().unwrap_or_default(),
        client["gl"].as_str().unwrap_or_default()
    )
}

#[tauri::command]
pub async fn get_music_home_page(
    continuation: Option<String>,
    music: State<'_, MusicService>,
    pool: State<'_, SqlitePool>,
) -> CmdResult<MusicHomePage> {
    let page = music
        .home(continuation.as_deref())
        .await
        .map_err(ErrorResponse::from)?;
    if continuation.is_none()
        && let Err(error) = music_home::save(&pool, &music_home_cache_stamp(), &page).await
    {
        tracing::warn!(%error, "Could not cache typed music home");
    }
    Ok(page)
}

#[tauri::command]
pub async fn get_cached_music_home_page(
    pool: State<'_, SqlitePool>,
) -> CmdResult<Option<CachedMusicHomePage>> {
    let cached = music_home::get_cached(&pool, &music_home_cache_stamp())
        .await
        .map_err(ErrorResponse::from)?;
    if cached.is_some() {
        record_public_cache_hit();
    }
    Ok(cached)
}

#[tauri::command]
#[must_use]
pub fn get_music_request_diagnostics() -> MusicRequestDiagnostics {
    music_request_diagnostics()
}

#[tauri::command]
pub async fn get_music_explore_page(music: State<'_, MusicService>) -> CmdResult<ExplorePage> {
    music.explore().await.map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_charts_page(
    continuation: Option<String>,
    country: Option<String>,
    music: State<'_, MusicService>,
) -> CmdResult<ChartsPage> {
    music
        .charts(continuation.as_deref(), country.as_deref())
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_moods(music: State<'_, MusicService>) -> CmdResult<Vec<MoodAndGenreItem>> {
    music.moods().await.map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_trending_songs(
    country: Option<String>,
    music: State<'_, MusicService>,
) -> CmdResult<Vec<SongItem>> {
    music
        .trending_songs(country.as_deref())
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_mood_groups(
    music: State<'_, MusicService>,
) -> CmdResult<Vec<MoodAndGenreGroup>> {
    music.mood_groups().await.map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_new_releases(music: State<'_, MusicService>) -> CmdResult<Vec<AlbumItem>> {
    music.new_releases().await.map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_mood_genre(
    browse_id: String,
    params: Option<String>,
    continuation: Option<String>,
    music: State<'_, MusicService>,
) -> CmdResult<MoodGenrePage> {
    music
        .mood_genre(&browse_id, params.as_deref(), continuation.as_deref())
        .await
        .map_err(ErrorResponse::from)
}

/// Artist "see all" — same browse shape as a mood/genre detail.
#[tauri::command]
pub async fn get_music_artist_items(
    browse_id: String,
    params: Option<String>,
    continuation: Option<String>,
    music: State<'_, MusicService>,
) -> CmdResult<MoodGenrePage> {
    music
        .mood_genre(&browse_id, params.as_deref(), continuation.as_deref())
        .await
        .map_err(ErrorResponse::from)
}

// --- Search ---------------------------------------------------------------

#[tauri::command]
pub async fn search_music_typed(
    query: String,
    filter: String,
    music: State<'_, MusicService>,
) -> CmdResult<MusicSearchResponse> {
    let query = search_query(&query, MAX_MUSIC_SEARCH_CHARS).map_err(ErrorResponse::from)?;
    music
        .search(&query, &filter)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn search_music_continuation(
    continuation: String,
    music: State<'_, MusicService>,
) -> CmdResult<MusicSearchResponse> {
    music
        .search_continuation(&continuation)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_search_summary(
    query: String,
    music: State<'_, MusicService>,
) -> CmdResult<SearchSummaryPage> {
    let query = search_query(&query, MAX_MUSIC_SEARCH_CHARS).map_err(ErrorResponse::from)?;
    music
        .search_summary(&query)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_search_suggestions(
    query: String,
    music: State<'_, MusicService>,
) -> CmdResult<MusicSearchSuggestions> {
    music
        .search_suggestions(&query)
        .await
        .map_err(ErrorResponse::from)
}

// --- Album / Artist / Playlist -------------------------------------------

#[tauri::command]
pub async fn get_music_album_page(
    browse_id: String,
    prefer_cached: Option<bool>,
    music: State<'_, MusicService>,
) -> CmdResult<AlbumPage> {
    music
        .album(&browse_id, Freshness::prefer_cached(prefer_cached))
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_album_continuation(
    continuation: String,
    music: State<'_, MusicService>,
) -> CmdResult<(Vec<SongItem>, Option<String>)> {
    music
        .album_continuation(&continuation)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_artist_page(
    browse_id: String,
    prefer_cached: Option<bool>,
    music: State<'_, MusicService>,
) -> CmdResult<ArtistPage> {
    music
        .artist(&browse_id, Freshness::prefer_cached(prefer_cached))
        .await
        .map_err(ErrorResponse::from)
}

/// Up to 20 popular songs of an artist whose page listed `known_ids`.
#[tauri::command]
pub async fn get_music_artist_popular_songs(
    browse_id: String,
    known_ids: Vec<String>,
    music: State<'_, MusicService>,
) -> CmdResult<Vec<SongItem>> {
    music
        .artist_popular_songs(&browse_id, &known_ids)
        .await
        .map_err(ErrorResponse::from)
}

/// Where an artist is from, their genres, links and Last.fm figures.
#[tauri::command]
pub async fn get_music_artist_facts(channel_id: String, name: String) -> CmdResult<ArtistFacts> {
    let name = search_query(&name, MAX_MUSIC_SEARCH_CHARS).map_err(ErrorResponse::from)?;
    MusicService::artist_facts(channel_id.trim(), &name)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_playlist_page(
    playlist_id: String,
    prefer_cached: Option<bool>,
    music: State<'_, MusicService>,
) -> CmdResult<MusicPlaylistPage> {
    music
        .playlist(&playlist_id, Freshness::prefer_cached(prefer_cached))
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_playlist_continuation(
    continuation: String,
    music: State<'_, MusicService>,
) -> CmdResult<(Vec<SongItem>, Option<String>)> {
    music
        .playlist_continuation(&continuation)
        .await
        .map_err(ErrorResponse::from)
}

// --- Watch / queue / lyrics ----------------------------------------------

#[tauri::command]
pub async fn get_music_watch_queue(
    video_id: Option<String>,
    playlist_id: Option<String>,
    params: Option<String>,
    music: State<'_, MusicService>,
) -> CmdResult<QueuePage> {
    music
        .watch_queue(
            video_id.as_deref(),
            playlist_id.as_deref(),
            params.as_deref(),
        )
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_queue_continuation(
    continuation: String,
    music: State<'_, MusicService>,
) -> CmdResult<QueuePage> {
    music
        .queue_continuation(&continuation)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_queue(
    video_ids: Vec<String>,
    playlist_id: Option<String>,
    music: State<'_, MusicService>,
) -> CmdResult<QueuePage> {
    music
        .get_queue(&video_ids, playlist_id.as_deref())
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_related_typed(
    video_id: String,
    music: State<'_, MusicService>,
) -> CmdResult<RelatedPage> {
    validate_video_id(&video_id).map_err(ErrorResponse::from)?;
    music.related(&video_id).await.map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_deep_cuts(
    limit: Option<i64>,
    pool: State<'_, SqlitePool>,
    music_brain: State<'_, Arc<MusicBrainStore>>,
) -> CmdResult<Vec<SongItem>> {
    let taste = graph_taste(&*music_brain.read().await);
    music_content::deep_cuts(&pool, &taste, limit.unwrap_or(20))
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_linked_artists(
    limit: Option<i64>,
    pool: State<'_, SqlitePool>,
    music_brain: State<'_, Arc<MusicBrainStore>>,
) -> CmdResult<Vec<ArtistItem>> {
    let taste = graph_taste(&*music_brain.read().await);
    music_content::linked_artists(&pool, &taste, limit.unwrap_or(20))
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_lyrics_typed(
    video_id: String,
    music: State<'_, MusicService>,
) -> CmdResult<Option<crate::models::music_pages::MusicLyrics>> {
    validate_video_id(&video_id).map_err(ErrorResponse::from)?;
    music.lyrics(&video_id).await.map_err(ErrorResponse::from)
}

/// A song's `YouTube` captions as `.lrc` text, or `None` when it has none.
#[tauri::command]
pub async fn get_music_captions_lrc(
    video_id: String,
    music: State<'_, MusicService>,
) -> CmdResult<Option<String>> {
    validate_video_id(&video_id).map_err(ErrorResponse::from)?;
    music
        .captions_lrc(&video_id)
        .await
        .map_err(ErrorResponse::from)
}

/// A Latin line per lyric line, made on this computer. Empty for Japanese lyrics.
#[tauri::command]
pub async fn romanize_lyrics(lines: Vec<String>) -> Vec<Option<String>> {
    crate::api::lyrics_romanize::romanize_lines(&lines)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsHttpResponse {
    pub status: u16,
    pub body: String,
}

/// HTTPS GET passthrough for the client-side lyrics engine, limited to the lyrics providers.
#[tauri::command]
pub async fn lyrics_http_get(
    url: String,
    headers: Option<HashMap<String, String>>,
) -> CmdResult<LyricsHttpResponse> {
    let response = crate::api::lyrics_http::get(&url, headers.unwrap_or_default())
        .await
        .map_err(ErrorResponse::from)?;
    Ok(LyricsHttpResponse {
        status: response.status,
        body: response.body,
    })
}

// --- Playback (reuses the shared streaming proxy) -------------------------

#[tauri::command]
#[tracing::instrument(skip_all, fields(video_id = %video_id, kind = "music"))]
pub async fn get_music_stream(
    video_id: String,
    audio_quality: Option<String>,
    codec: Option<MusicCodec>,
    music: State<'_, MusicService>,
    streaming_manager: State<'_, StreamingManager>,
) -> CmdResult<MusicStreamInfo> {
    validate_video_id(&video_id).map_err(ErrorResponse::from)?;
    let audio_quality = audio_quality
        .as_deref()
        .map(str::parse::<MusicAudioQuality>)
        .transpose()
        .map_err(|message| ErrorResponse::from(AppError::Validation(message)))?
        .unwrap_or_default();

    let mut info = music
        .resolve_stream(&video_id, audio_quality, codec.unwrap_or_default())
        .await
        .map_err(ErrorResponse::from)?;

    // Register the upstream audio URL with the shared proxy and rewrite to a
    // loopback URL — identical mechanism to the video `get_stream_info`.
    let token = uuid::Uuid::new_v4().to_string();
    let content_type = info
        .mime_type
        .split(';')
        .next()
        .unwrap_or("audio/webm")
        .to_string();
    streaming_manager.register_music_stream(
        &video_id,
        token.clone(),
        info.audio_url.clone(),
        content_type,
        info.user_agent.clone(),
    );
    let port = streaming_manager.get_port();
    let media = format!("/stream/{token}");
    info.audio_url = format!("http://127.0.0.1:{port}{media}");
    if hls::SERVE_AAC_AS_HLS
        && info.mime_type.starts_with("audio/mp4")
        && let Some(playlist) = hls::aac_playlist(port, &media).await
    {
        let token = uuid::Uuid::new_v4().to_string();
        streaming_manager.register_inline_session(
            token.clone(),
            playlist.into_bytes(),
            "application/vnd.apple.mpegurl".into(),
        );
        info.audio_url = format!("http://127.0.0.1:{port}/stream/{token}");
    }
    info.user_agent = String::new();

    Ok(info)
}

/// Whether YouTube refused the song's current link. The media element reports that as an
/// unsupported format, so the player asks before it takes the error for one.
#[tauri::command]
pub fn was_music_link_refused(
    video_id: String,
    streaming_manager: State<'_, StreamingManager>,
) -> bool {
    streaming_manager.was_music_refused(&video_id)
}

#[tauri::command]
pub async fn proxy_image_url(
    url: String,
    streaming_manager: State<'_, StreamingManager>,
) -> CmdResult<String> {
    let trimmed = url.trim();
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|_| ErrorResponse::from(AppError::Validation("Invalid image URL".into())))?;

    match parsed.scheme() {
        "http" | "https" => {}
        _ => {
            return Err(ErrorResponse::from(AppError::Validation(
                "Unsupported image URL".into(),
            )));
        }
    }

    if parsed.host_str().is_none_or(is_local_host) {
        return Err(ErrorResponse::from(AppError::Validation(
            "Local image URLs cannot be proxied".into(),
        )));
    }

    let upstream_url = proxyable_image_url(&parsed);
    let token = format!("img-{}", Uuid::new_v4());
    streaming_manager.register_session(
        token.clone(),
        upstream_url.clone(),
        image_content_type(&upstream_url),
        crate::api::http::BROWSER_USER_AGENT.to_string(),
    );

    Ok(format!(
        "http://127.0.0.1:{}/stream/{}",
        streaming_manager.get_image_port(),
        token
    ))
}

/// True for an https URL on Apple's streaming hosts, the only place motion artwork comes from.
fn is_artwork_loop_url(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url
            .host_str()
            .is_some_and(|host| host.ends_with(".apple.com") || host.ends_with(".mzstatic.com"))
}

/// A local URL for a motion artwork playlist. The webview's CSP allows media and fetches only from
/// the proxy, and a segment's own URL goes after the same `?url=`, as with a live stream's playlist.
#[tauri::command]
pub async fn proxy_artwork_loop(
    url: String,
    streaming_manager: State<'_, StreamingManager>,
) -> CmdResult<String> {
    let parsed = reqwest::Url::parse(url.trim())
        .map_err(|_| ErrorResponse::from(AppError::Validation("Invalid artwork URL".into())))?;
    if !is_artwork_loop_url(&parsed) {
        return Err(ErrorResponse::from(AppError::Validation(
            "Unsupported artwork URL".into(),
        )));
    }
    let token = format!("loop-{}", Uuid::new_v4());
    streaming_manager.register_session(
        token.clone(),
        parsed.to_string(),
        "application/vnd.apple.mpegurl".to_string(),
        crate::api::http::BROWSER_USER_AGENT.to_string(),
    );
    let mut local = reqwest::Url::parse(&format!(
        "http://127.0.0.1:{}/proxy/{token}",
        streaming_manager.get_port()
    ))
    .map_err(|_| ErrorResponse::from(AppError::Validation("Invalid proxy URL".into())))?;
    local.query_pairs_mut().append_pair("url", parsed.as_str());
    Ok(local.to_string())
}

/// Base URL of the proxy's image route when the webview shouldn't fetch images
/// itself: the Linux AppImage can't over HTTPS (see `streaming::images`), and
/// `app_proxy` asks for it so images follow the user's proxy. `None` everywhere
/// else, where images load directly.
#[tauri::command]
pub fn image_proxy_base(
    streaming_manager: State<'_, StreamingManager>,
    app_proxy: bool,
) -> Option<String> {
    let needed = app_proxy || (cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_some());
    needed.then(|| {
        format!(
            "http://127.0.0.1:{}/img/{}",
            streaming_manager.get_image_port(),
            crate::streaming::images::route_token()
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn artwork_loops_only_come_from_apple_over_https() {
        let ok = |raw: &str| is_artwork_loop_url(&reqwest::Url::parse(raw).unwrap());
        assert!(ok("https://mvod.itunes.apple.com/itunes-assets/x.m3u8"));
        assert!(!ok("http://mvod.itunes.apple.com/x.m3u8"));
        assert!(!ok("https://evil.example/x.m3u8"));
        assert!(!ok("https://apple.com.evil.example/x.m3u8"));
    }
}
