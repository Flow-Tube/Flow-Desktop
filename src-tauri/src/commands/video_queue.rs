//! Saves the video queues, so Continue watching can bring back the playlist a video was playing in.

use sqlx::SqlitePool;
use tauri::State;

use crate::commands::music_queue::unix_ms;
use crate::db::video_queue;
use crate::errors::{AppError, ErrorResponse};

type CmdResult<T> = Result<T, ErrorResponse>;

/// The player saves 500 videos at most; anything far larger is not a queue.
const MAX_STATE_BYTES: usize = 4 * 1024 * 1024;

fn check_state(state: &str) -> Result<(), AppError> {
    if state.len() > MAX_STATE_BYTES {
        return Err(AppError::Validation("Video queue is too large".into()));
    }
    serde_json::from_str::<serde_json::Value>(state)
        .map(|_| ())
        .map_err(|_| AppError::Validation("Video queue is not JSON".into()))
}

#[tauri::command]
pub async fn save_video_queue_state(
    key: String,
    video_id: String,
    state: String,
    pool: State<'_, SqlitePool>,
) -> CmdResult<()> {
    check_state(&state).map_err(ErrorResponse::from)?;
    video_queue::save(&pool, &key, &video_id, &state, unix_ms())
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn load_video_queue_state(
    video_id: String,
    pool: State<'_, SqlitePool>,
) -> CmdResult<Option<String>> {
    video_queue::load(&pool, &video_id)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn clear_video_queue_state(
    video_id: String,
    pool: State<'_, SqlitePool>,
) -> CmdResult<()> {
    video_queue::forget_video(&pool, &video_id)
        .await
        .map_err(ErrorResponse::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_json_of_a_sane_size_is_saved() {
        assert!(check_state(r#"{"version":1}"#).is_ok());
        assert!(check_state("not json").is_err());
        assert!(check_state(&format!("\"{}\"", "a".repeat(MAX_STATE_BYTES))).is_err());
    }
}
