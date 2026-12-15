use serde::{Deserialize, Serialize};

use crate::models::channel::{PlaylistSummary, ShortVideoSummary};
use crate::models::video::VideoSummary;

/// A page to browse: a destination, one of its tabs, or a shelf's full grid.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExploreTarget {
    pub browse_id: String,
    pub params: Option<String>,
}

/// A titled row of videos, Shorts, playlists and mixes, or games, and the grid "See all" opens.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExploreShelf {
    pub title: String,
    pub videos: Vec<VideoSummary>,
    #[serde(default)]
    pub playlists: Vec<PlaylistSummary>,
    #[serde(default)]
    pub shorts: Vec<ShortVideoSummary>,
    #[serde(default)]
    pub games: Vec<ExploreGame>,
    pub more: Option<ExploreTarget>,
}

/// A game on Gaming's "Top live games" row, opening the game's channel.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExploreGame {
    pub title: String,
    pub box_art_url: Option<String>,
    pub channel_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExploreTab {
    pub title: String,
    pub target: ExploreTarget,
    pub selected: bool,
}

/// A destination's landing page: its shelves, and the category tabs it offers.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplorePage {
    pub title: Option<String>,
    pub tabs: Vec<ExploreTab>,
    pub shelves: Vec<ExploreShelf>,
}

/// One page of a shelf's full grid, and the token for the next.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExploreGrid {
    pub videos: Vec<VideoSummary>,
    /// Shows and playlists, as Popular podcasts lists them.
    #[serde(default)]
    pub playlists: Vec<PlaylistSummary>,
    pub continuation: Option<String>,
}
