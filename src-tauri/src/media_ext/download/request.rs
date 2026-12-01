//! What the window asks to download, and what it is told while a download runs.

use serde::{Deserialize, Serialize};

use crate::commands::media_ext::ResolveOptions;

/// A stream the window already found: the playing one, or one picked from the list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pick {
    pub resolve_id: String,
    pub stream_id: u32,
}

/// An `OpenSubtitles` file to save beside the video.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalSubtitle {
    pub id: String,
    pub lang: String,
}

/// What the window knows about the title, kept with the download so it shows offline.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleInfo {
    /// The movie, or the episode's show.
    pub title: String,
    #[serde(default)]
    pub episode_name: Option<String>,
    #[serde(default)]
    pub year: Option<i32>,
    #[serde(default)]
    pub poster: Option<String>,
    #[serde(default)]
    pub still: Option<String>,
    /// Overview, runtime, genres and the like, as the window shows them.
    #[serde(default)]
    pub details: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    /// `title:m…` or `title:e…`.
    pub media_id: String,
    pub info: TitleInfo,
    /// How a new search asks for streams, when `pick` is gone (after a restart, for instance).
    pub search: ResolveOptions,
    /// The highest quality to save.
    pub max_height: u32,
    #[serde(default)]
    pub pick: Option<Pick>,
    /// Audio languages to prefer when a stream has several, best first; the viewer's usual
    /// choice (as the player ranks streams) when not given.
    #[serde(default)]
    pub audio_langs: Option<Vec<String>>,
    /// Languages whose subtitles are saved, forced ones included; the viewer's languages when not
    /// given, none when empty.
    #[serde(default)]
    pub subtitle_langs: Option<Vec<String>>,
    #[serde(default)]
    pub external_subtitles: Vec<ExternalSubtitle>,
    /// A chosen downloads folder; the default one otherwise.
    #[serde(default)]
    pub folder: Option<String>,
    /// The source the job settled on, asked first when it has to search again.
    #[serde(default)]
    pub provider: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Queued,
    Searching,
    Downloading,
    Finishing,
    Paused,
    Failed,
    Completed,
    Cancelled,
}

/// A download's state, sent on `titles://download` and listed for a window that opens later.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub id: String,
    pub media_id: String,
    pub status: Status,
    pub title: String,
    pub episode_name: Option<String>,
    pub poster: Option<String>,
    pub bytes: u64,
    /// Known or estimated size of the whole file.
    pub total_bytes: Option<u64>,
    /// How far along, 0 to 1, when known.
    pub fraction: Option<f64>,
    pub bytes_per_sec: Option<u64>,
    /// Why it failed or paused: `noStream`, `blocked`, `network`, `unsupported`, `space`, `disk`.
    pub error: Option<String>,
}
