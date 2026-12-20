use serde::{Deserialize, Serialize};

use crate::models::rich_text::RichTarget;

/// The cards a creator places over the last seconds of a video.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EndScreen {
    pub elements: Vec<EndScreenElement>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EndScreenStyle {
    Video,
    Playlist,
    Channel,
    Website,
}

/// One card, placed on the picture by fractions of its width and height.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EndScreenElement {
    pub style: EndScreenStyle,
    /// Left edge, as a fraction of the picture's width.
    pub left: f64,
    /// Top edge, as a fraction of the picture's height.
    pub top: f64,
    /// Width, as a fraction of the picture's width.
    pub width: f64,
    /// The card's own width over its height.
    pub aspect_ratio: f64,
    pub start_ms: u64,
    pub end_ms: u64,
    pub title: String,
    /// "1,589,846 views", "by 3Blue1Brown", a channel's blurb or a site's name.
    pub metadata: Option<String>,
    pub image_url: Option<String>,
    /// A video's "33:33".
    pub length_text: Option<String>,
    /// A playlist's "16 videos".
    pub playlist_length: Option<String>,
    /// The channel card that asks the viewer to subscribe.
    pub is_subscribe: bool,
    pub target: RichTarget,
}
