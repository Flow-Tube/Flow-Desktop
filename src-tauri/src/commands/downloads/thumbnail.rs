//! A video's thumbnail saved on its own, in any size `i.ytimg.com` keeps for it, as JPG or
//! WebP. The window only names a video, a size and a format: the address is built here, so
//! nothing it sends is fetched as a URL.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use super::naming::{available_file_path, sanitize_file_stem};
use crate::api::http::{bounded_join, shared_client};
use crate::errors::{AppError, ErrorResponse};
use crate::security::validation::validate_video_id;

const FETCH_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_THUMBNAIL_BYTES: usize = 2 * 1024 * 1024;
const PARALLEL_CHECKS: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ThumbnailSize {
    Maxres,
    /// Also 1280x720, on videos that have no `maxresdefault`.
    Wide,
    Standard,
    High,
    Medium,
    Default,
}

impl ThumbnailSize {
    const ALL: [Self; 6] = [
        Self::Maxres,
        Self::Wide,
        Self::Standard,
        Self::High,
        Self::Medium,
        Self::Default,
    ];

    fn file_name(self) -> &'static str {
        match self {
            Self::Maxres => "maxresdefault",
            Self::Wide => "hq720",
            Self::Standard => "sddefault",
            Self::High => "hqdefault",
            Self::Medium => "mqdefault",
            Self::Default => "default",
        }
    }

    fn dimensions(self) -> (u32, u32) {
        match self {
            Self::Maxres | Self::Wide => (1280, 720),
            Self::Standard => (640, 480),
            Self::High => (480, 360),
            Self::Medium => (320, 180),
            Self::Default => (120, 90),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ThumbnailFormat {
    Jpg,
    Webp,
}

impl ThumbnailFormat {
    fn extension(self) -> &'static str {
        match self {
            Self::Jpg => "jpg",
            Self::Webp => "webp",
        }
    }

    fn content_type(self) -> &'static str {
        match self {
            Self::Jpg => "image/jpeg",
            Self::Webp => "image/webp",
        }
    }
}

fn thumbnail_url(video_id: &str, size: ThumbnailSize, format: ThumbnailFormat) -> String {
    let folder = match format {
        ThumbnailFormat::Jpg => "vi",
        ThumbnailFormat::Webp => "vi_webp",
    };
    format!(
        "https://i.ytimg.com/{folder}/{video_id}/{}.{}",
        size.file_name(),
        format.extension()
    )
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbnailOption {
    pub size: ThumbnailSize,
    pub format: ThumbnailFormat,
    pub width: u32,
    pub height: u32,
    pub bytes: u64,
}

/// The sizes that exist, largest first, each once: `hq720` is the same picture as
/// `maxresdefault` where both exist, so it only stands in for a missing one.
fn listed(mut found: Vec<ThumbnailOption>) -> Vec<ThumbnailOption> {
    let has_maxres: HashSet<ThumbnailFormat> = found
        .iter()
        .filter(|option| option.size == ThumbnailSize::Maxres)
        .map(|option| option.format)
        .collect();
    found.retain(|option| {
        option.size != ThumbnailSize::Wide || !has_maxres.contains(&option.format)
    });
    let rank = |size: ThumbnailSize| ThumbnailSize::ALL.iter().position(|each| *each == size);
    found.sort_by_key(|option| (rank(option.size), option.format == ThumbnailFormat::Webp));
    found
}

/// The size of one image, `None` when the video has no such size (a 404 reply).
async fn image_size(url: &str) -> Result<Option<u64>, String> {
    let response = shared_client()
        .head(url)
        .timeout(FETCH_TIMEOUT)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    match response.status() {
        StatusCode::NOT_FOUND => Ok(None),
        status if status.is_success() => Ok(declared_length(response.headers())),
        status => Err(format!("thumbnail server returned {status}")),
    }
}

/// `Response::content_length` reports the empty body of a HEAD reply, so read the header.
fn declared_length(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    headers
        .get(reqwest::header::CONTENT_LENGTH)?
        .to_str()
        .ok()?
        .parse()
        .ok()
}

/// Every thumbnail size and format the video has, with its exact size in bytes.
#[tauri::command]
pub async fn get_thumbnail_options(
    video_id: String,
) -> Result<Vec<ThumbnailOption>, ErrorResponse> {
    validate_video_id(&video_id).map_err(ErrorResponse::from)?;
    let candidates = ThumbnailSize::ALL.into_iter().flat_map(|size| {
        [ThumbnailFormat::Jpg, ThumbnailFormat::Webp].map(|format| (size, format))
    });
    let checked = bounded_join(candidates, PARALLEL_CHECKS, |(size, format)| {
        let url = thumbnail_url(&video_id, size, format);
        async move { (size, format, image_size(&url).await) }
    })
    .await;
    let failures = checked
        .iter()
        .filter(|(_, _, result)| result.is_err())
        .count();
    if failures == checked.len() {
        let reason = checked
            .into_iter()
            .find_map(|(_, _, result)| result.err())
            .unwrap_or_default();
        return Err(ErrorResponse::from(AppError::Network(format!(
            "Could not reach the thumbnail server: {reason}"
        ))));
    }
    let found = checked
        .into_iter()
        .filter_map(|(size, format, result)| {
            let bytes = result.ok().flatten()?;
            let (width, height) = size.dimensions();
            Some(ThumbnailOption {
                size,
                format,
                width,
                height,
                bytes,
            })
        })
        .collect();
    Ok(listed(found))
}

/// Paths saved this session, by the token the window got back: Show in folder names a
/// token, never a path.
static SAVED: LazyLock<Mutex<HashMap<String, PathBuf>>> = LazyLock::new(Mutex::default);

/// The chosen folder, or `Pictures/Flow` (a portable copy's own folder when it has one).
fn thumbnail_folder(app: &AppHandle, custom: Option<&str>) -> Result<PathBuf, ErrorResponse> {
    if let Some(custom) = custom.map(str::trim).filter(|value| !value.is_empty()) {
        let path = PathBuf::from(custom);
        if !path.is_absolute() {
            return Err(ErrorResponse::from(AppError::Validation(
                "The thumbnail folder must be absolute".into(),
            )));
        }
        return Ok(path);
    }
    if let Some(downloads) = crate::portable::downloads() {
        return Ok(downloads.join("Flow"));
    }
    app.path()
        .picture_dir()
        .or_else(|_| app.path().download_dir())
        .map(|base| base.join("Flow"))
        .map_err(|error| {
            ErrorResponse::from(AppError::Internal(format!(
                "Could not resolve a pictures folder: {error}"
            )))
        })
}

async fn fetch_thumbnail(url: &str, format: ThumbnailFormat) -> Result<Vec<u8>, AppError> {
    let response = shared_client()
        .get(url)
        .timeout(FETCH_TIMEOUT)
        .send()
        .await
        .map_err(|error| AppError::Network(format!("Thumbnail request failed: {error}")))?;
    if !response.status().is_success() {
        return Err(AppError::Network(format!(
            "Thumbnail server returned {}",
            response.status()
        )));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    if !content_type.starts_with(format.content_type()) {
        return Err(AppError::Network(format!(
            "Thumbnail server sent {content_type}, not an image"
        )));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|error| AppError::Network(format!("Could not read the thumbnail: {error}")))?;
    if bytes.is_empty() || bytes.len() > MAX_THUMBNAIL_BYTES {
        return Err(AppError::Network(format!(
            "The thumbnail was {} bytes",
            bytes.len()
        )));
    }
    Ok(bytes.to_vec())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedThumbnail {
    /// Hands the saved file to `reveal_saved_thumbnail`.
    pub token: String,
    pub file_name: String,
}

/// Saves one thumbnail as `<name>.<jpg|webp>` in the folder, numbering it if the name is taken.
#[tauri::command]
pub async fn save_thumbnail(
    app: AppHandle,
    video_id: String,
    size: ThumbnailSize,
    format: ThumbnailFormat,
    directory: Option<String>,
    file_name: String,
) -> Result<SavedThumbnail, ErrorResponse> {
    validate_video_id(&video_id).map_err(ErrorResponse::from)?;
    let bytes = fetch_thumbnail(&thumbnail_url(&video_id, size, format), format)
        .await
        .map_err(ErrorResponse::from)?;
    let folder = thumbnail_folder(&app, directory.as_deref())?;
    tokio::fs::create_dir_all(&folder)
        .await
        .map_err(|error| ErrorResponse::from(AppError::from(error)))?;
    let stem = sanitize_file_stem(if file_name.trim().is_empty() {
        &video_id
    } else {
        &file_name
    });
    let path = available_file_path(&folder, &stem, format.extension(), &HashSet::new());
    tokio::fs::write(&path, bytes)
        .await
        .map_err(|error| ErrorResponse::from(AppError::from(error)))?;
    tracing::info!(video_id = %video_id, ?size, ?format, "saved a thumbnail");
    let token = Uuid::new_v4().to_string();
    let saved_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    SAVED
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .insert(token.clone(), path);
    Ok(SavedThumbnail {
        token,
        file_name: saved_name,
    })
}

/// Shows a thumbnail saved this session in Finder or Explorer.
#[tauri::command]
pub async fn reveal_saved_thumbnail(app: AppHandle, token: String) -> Result<(), ErrorResponse> {
    let path = SAVED
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get(&token)
        .cloned()
        .ok_or_else(|| {
            ErrorResponse::from(AppError::Validation("Unknown saved thumbnail".into()))
        })?;
    crate::commands::external::reveal_file(&app, Path::new(&path))
        .await
        .map_err(ErrorResponse::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn size_comes_from_the_header_of_a_head_reply() {
        let mut headers = reqwest::header::HeaderMap::new();
        assert_eq!(declared_length(&headers), None);
        headers.insert(reqwest::header::CONTENT_LENGTH, "94058".parse().unwrap());
        assert_eq!(declared_length(&headers), Some(94_058));
    }

    fn option(size: ThumbnailSize, format: ThumbnailFormat) -> ThumbnailOption {
        let (width, height) = size.dimensions();
        ThumbnailOption {
            size,
            format,
            width,
            height,
            bytes: 1,
        }
    }

    #[test]
    fn urls_are_built_from_the_id_size_and_format_only() {
        assert_eq!(
            thumbnail_url("dQw4w9WgXcQ", ThumbnailSize::Maxres, ThumbnailFormat::Jpg),
            "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg"
        );
        assert_eq!(
            thumbnail_url("dQw4w9WgXcQ", ThumbnailSize::Medium, ThumbnailFormat::Webp),
            "https://i.ytimg.com/vi_webp/dQw4w9WgXcQ/mqdefault.webp"
        );
        assert_eq!(
            thumbnail_url("dQw4w9WgXcQ", ThumbnailSize::Wide, ThumbnailFormat::Jpg),
            "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg"
        );
    }

    #[test]
    fn hq720_only_stands_in_for_a_missing_maxres() {
        use ThumbnailFormat::{Jpg, Webp};
        use ThumbnailSize::{Default, High, Maxres, Wide};
        let both = listed(vec![
            option(Wide, Jpg),
            option(High, Jpg),
            option(Maxres, Webp),
            option(Maxres, Jpg),
            option(Wide, Webp),
        ]);
        assert_eq!(
            both.iter().map(|o| (o.size, o.format)).collect::<Vec<_>>(),
            vec![(Maxres, Jpg), (Maxres, Webp), (High, Jpg)]
        );

        let old = listed(vec![
            option(Default, Jpg),
            option(Wide, Jpg),
            option(High, Jpg),
        ]);
        assert_eq!(
            old.iter().map(|o| o.size).collect::<Vec<_>>(),
            vec![Wide, High, Default]
        );
    }

    #[test]
    fn sizes_and_formats_read_the_names_the_window_sends() {
        let size: ThumbnailSize = serde_json::from_str("\"maxres\"").unwrap();
        let format: ThumbnailFormat = serde_json::from_str("\"webp\"").unwrap();
        assert_eq!(
            (size, format),
            (ThumbnailSize::Maxres, ThumbnailFormat::Webp)
        );
        assert!(serde_json::from_str::<ThumbnailSize>("\"https://evil\"").is_err());
    }
}
