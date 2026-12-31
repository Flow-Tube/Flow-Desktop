use serde::{Deserialize, Serialize};

use crate::models::rich_text::RichText;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoSummary {
    pub id: String,
    pub title: String,
    pub channel_name: String,
    pub channel_id: Option<String>,
    pub thumbnail_url: Option<String>,
    pub duration_seconds: Option<u64>,
    pub published_text: Option<String>,
    /// When `published_text` places the upload, in epoch milliseconds, read
    /// in the content language when the card was fetched.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at_ms: Option<u64>,
    pub view_count_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel_avatar_url: Option<String>,
    #[serde(default)]
    pub is_live: bool,
    /// The view count as a number, read from `view_count_text`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view_count: Option<u64>,
    /// A premiere or scheduled stream that has not started.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_upcoming: bool,
    /// When an upcoming video starts, in epoch milliseconds.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upcoming_start_ms: Option<u64>,
    /// A Short, known from the card itself rather than guessed from its length.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_short: bool,
    /// The channel carries a verified or verified-artist badge.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_verified: bool,
    /// Only the channel's members can watch it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_members_only: bool,
    /// The card's own badges as the server labels them ("4K", "CC", "New").
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub badges: Vec<String>,
    /// The channels behind a collaboration, the lead first; empty for one channel.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub collaborators: Vec<Collaborator>,
    /// The description excerpt search results show.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
    /// The channel's `/@handle` path when the card links to it, which the AI channel list matches.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel_handle: Option<String>,
}

/// One channel of a collaboration.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Collaborator {
    pub channel_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub handle: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subscriber_count_text: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelatedContentItem {
    pub id: String,
    pub item_type: String,
    pub title: String,
    pub channel_name: String,
    pub channel_id: Option<String>,
    pub thumbnail_url: Option<String>,
    pub duration_seconds: Option<u64>,
    pub published_text: Option<String>,
    /// [`VideoSummary::published_at_ms`] for a related video.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at_ms: Option<u64>,
    pub view_count_text: Option<String>,
    pub video_id: Option<String>,
    pub playlist_id: Option<String>,
    pub is_mix: bool,
    #[serde(default)]
    pub is_live: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel_avatar_url: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_upcoming: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_verified: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_members_only: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_short: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub badges: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub collaborators: Vec<Collaborator>,
    /// The channel's `/@handle` path when the card links to it, which the AI channel list matches.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel_handle: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoChapter {
    pub title: String,
    pub start_seconds: u64,
    pub end_seconds: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail_url: Option<String>,
}

/// One slice of the "most replayed" graph above the seek bar: how often
/// `start_ms..start_ms + duration_ms` is replayed, from 0 to 1.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeatmapMarker {
    pub start_ms: u64,
    pub duration_ms: u64,
    pub intensity: f64,
}

/// The structured part of a description: the headline numbers, the songs in
/// the video, and the creator's own links.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DescriptionExtras {
    pub factoids: Vec<Factoid>,
    pub music: Vec<MusicCard>,
    pub links: Vec<CreatorLink>,
    /// The channel card at the end of the panel.
    pub channel: Option<DescriptionChannel>,
    /// "How this was made": the note on altered or synthetic content.
    pub disclosure: Option<Disclosure>,
    /// The site's own AI summary of the video, which only some videos have.
    pub summary: Option<AiSummary>,
    /// The videos and links the creator points to from the video, listed under the description.
    #[serde(default)]
    pub mentions: Vec<DescriptionMention>,
}

/// A video or link the creator mentions: one of the video's info cards, listed without its timing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DescriptionMention {
    pub title: String,
    /// "by The Engineering Mindset", or a link's "Sign up".
    pub subtitle: Option<String>,
    /// "672K views · 4 years ago".
    pub detail: Option<String>,
    /// "10:44".
    pub length_text: Option<String>,
    /// The picture of a link; a video's thumbnail comes from its id.
    pub image_url: Option<String>,
    pub target: crate::models::rich_text::RichTarget,
}

/// The summary of a video the site writes with its AI, with the words it shows around it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSummary {
    /// "Summary".
    pub label: Option<String>,
    /// "AI-generated video summary".
    pub title: Option<String>,
    /// "AI can make mistakes, so double-check it."
    pub disclaimer: Option<String>,
    pub paragraphs: Vec<String>,
}

/// The channel card the description panel ends with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DescriptionChannel {
    pub name: String,
    /// "1.2M subscribers".
    pub subtitle: Option<String>,
    pub avatar_url: Option<String>,
    pub channel_id: Option<String>,
    /// What opens the channel's Videos tab, when the card offers it.
    #[serde(default)]
    pub videos_params: Option<String>,
    /// The card offers the channel's About.
    #[serde(default)]
    pub has_about: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Disclosure {
    pub title: Option<String>,
    pub header: Option<String>,
    pub body: Option<crate::models::rich_text::RichText>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Factoid {
    /// "19M".
    pub value: String,
    /// "Likes".
    pub label: String,
    /// The uploader hid the likes, and `value` is YouTube's "N/A" in the content language.
    #[serde(default)]
    pub hidden: bool,
}

/// A song credited in the video. The card names it but carries no id, so the
/// music player finds it by title and artist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicCard {
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub thumbnail_url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatorLink {
    pub title: String,
    pub url: String,
    /// The site's icon, drawn on the link's chip.
    pub icon_url: Option<String>,
}

/// One page of the watch page's related lane, and the token for the next.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelatedPage {
    pub items: Vec<RelatedContentItem>,
    pub continuation: Option<String>,
}

/// What a listed video is, from one small player request: enough to fill in a
/// stored track without the full details lookup.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoMetadata {
    pub title: String,
    pub channel_name: String,
    pub channel_id: Option<String>,
    pub duration_seconds: Option<u64>,
    pub view_count: Option<u64>,
    /// The upload time, exact, in epoch milliseconds.
    pub published_at_ms: Option<i64>,
    pub is_live: bool,
    pub category: Option<String>,
}

/// What a feed needs to fill in for a listed video, without the full details
/// lookup and its `next` request.
#[derive(Debug, Clone, Default)]
pub struct VideoBasics {
    pub channel_id: Option<String>,
    pub duration_seconds: Option<u64>,
    /// Whether it is a Short, told by its frame; `None` when no format says.
    pub is_short: Option<bool>,
    pub is_live: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoDetails {
    pub id: String,
    pub title: String,
    pub channel_name: String,
    pub channel_id: Option<String>,
    pub description: Option<String>,
    pub thumbnail_url: Option<String>,
    pub duration_seconds: Option<u64>,
    pub like_count_text: Option<String>,
    pub view_count_text: Option<String>,
    pub published_text: Option<String>,
    pub chapters: Vec<VideoChapter>,
    #[serde(default)]
    pub is_live: bool,
    /// YouTube's category ("Gaming", "Education") from the player's microformat.
    #[serde(default)]
    pub category: Option<String>,
    /// "16 years ago", next to the absolute `published_text`.
    #[serde(default)]
    pub relative_published_text: Option<String>,
    #[serde(default)]
    pub channel_avatar_url: Option<String>,
    #[serde(default)]
    pub subscriber_count_text: Option<String>,
    /// "verified" or "artist".
    #[serde(default)]
    pub channel_badge: Option<String>,
    /// The channels of a collaboration, the uploader first; empty otherwise.
    #[serde(default)]
    pub collaborators: Vec<Collaborator>,
    /// The hashtags shown above the title.
    #[serde(default)]
    pub hashtags: Vec<String>,
    /// The tags the uploader gave the video.
    #[serde(default)]
    pub tags: Vec<String>,
    /// Labels such as "Unlisted" or "Members only" under the title.
    #[serde(default)]
    pub badges: Vec<String>,
    /// Whether the chapters were generated rather than written by the creator.
    #[serde(default)]
    pub auto_chapters: bool,
    #[serde(default)]
    pub heatmap: Vec<HeatmapMarker>,
    /// The video the site would autoplay next.
    #[serde(default)]
    pub autoplay_video_id: Option<String>,
    /// A finished stream whose chat can be replayed alongside it.
    #[serde(default)]
    pub has_chat_replay: bool,
    /// The description with its links, when the watch answer's text is the
    /// same as `description`.
    #[serde(default)]
    pub description_rich: Option<RichText>,
    #[serde(default)]
    pub description_extras: DescriptionExtras,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamInfo {
    pub stream_id: String,
    pub local_url: String,
    pub expires_at: String,
    pub variants: Vec<StreamVariant>,
    pub captions: Vec<CaptionTrack>,
    pub audio_tracks: Vec<AudioTrack>,
    #[serde(skip)]
    pub download_audio_tracks: Vec<AudioTrack>,
    pub hls_manifest_url: Option<String>,
    pub dash_manifest_url: Option<String>,
    #[serde(default)]
    pub is_live: bool,
    // SABR availability + (once a session is prepared) a local manifest URL.
    // `None` when extraction found no SABR metadata at all.
    #[serde(default)]
    pub sabr: Option<SabrStreamInfo>,
    /// How many dB louder than the site's target the video plays.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub loudness_db: Option<f64>,
    /// Seek-bar preview sheets, one entry per resolution, smallest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub storyboard: Vec<StoryboardLevel>,
    /// How a 360 video's frames map onto the sphere around the viewer:
    /// `equirectangular`, or `equirectangular_top_bottom` for one eye above the
    /// other. `None` for a flat video, and for the cube-map (`MESH`) layout the
    /// player can't draw.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub projection: Option<String>,
    // Internal: everything needed to spin up a SABR session. Never serialized;
    // consumed by the command layer to register a session with the proxy.
    #[serde(skip)]
    pub sabr_descriptor: Option<crate::streaming::sabr::SabrSessionDescriptor>,
}

/// One resolution of a video's preview frames: sprite sheets of `columns` ×
/// `rows` frames, one every `interval_ms`. `$M` in the template numbers the sheet.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardLevel {
    pub width: u32,
    pub height: u32,
    pub count: u32,
    pub columns: u32,
    pub rows: u32,
    pub interval_ms: u64,
    pub url_template: String,
}

// Frontend-facing SABR metadata. Mirrors `src/types/video.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SabrStreamInfo {
    pub available: bool,
    pub manifest_url: Option<String>,
    pub expires_in_seconds: Option<u64>,
    pub requires_po_token: bool,
    pub reason_unavailable: Option<String>,
}

impl Default for SabrStreamInfo {
    fn default() -> Self {
        Self {
            available: false,
            manifest_url: None,
            expires_in_seconds: None,
            requires_po_token: false,
            reason_unavailable: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamVariant {
    pub id: String,
    pub local_url: String,
    pub quality_label: String,
    pub mime_type: Option<String>,
    pub width: Option<u64>,
    pub height: Option<u64>,
    pub fps: Option<u64>,
    pub bitrate: Option<u64>,
    pub content_length: Option<u64>,
    pub is_default: bool,
    pub is_playable: bool,
    pub has_audio: bool,
    pub is_video_only: bool,
    pub delivery_method: String,
    pub init_range_start: Option<u64>,
    pub init_range_end: Option<u64>,
    pub index_range_start: Option<u64>,
    pub index_range_end: Option<u64>,
    pub approx_duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionTrack {
    pub id: String,
    pub label: String,
    pub language_code: String,
    pub url: String,
    pub is_auto_generated: bool,
    /// A machine translation of another track, offered under Auto-translate.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_translation: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioTrack {
    pub id: String,
    pub label: String,
    pub language_code: Option<String>,
    pub audio_track_type: Option<String>,
    pub local_url: String,
    pub mime_type: Option<String>,
    pub bitrate: Option<u64>,
    pub content_length: Option<u64>,
    pub is_default: bool,
    pub available: bool,
    pub init_range_start: Option<u64>,
    pub init_range_end: Option<u64>,
    pub index_range_start: Option<u64>,
    pub index_range_end: Option<u64>,
    pub approx_duration_ms: Option<u64>,
    #[serde(skip)]
    pub user_agent: Option<String>,
    /// YouTube's stable-volume (dynamic-range compressed) copy, not the normal one.
    #[serde(default)]
    pub is_stable: bool,
    /// The same audio in the other volume, where the video has both. The list itself follows the
    /// Stable volume setting; the player reaches this one to change a single video (#1187).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub other_volume: Option<Box<AudioTrack>>,
}

impl AudioTrack {
    /// This track, then its copy in the other volume when it has one.
    pub fn copies(&self) -> impl Iterator<Item = &Self> {
        std::iter::once(self).chain(self.other_volume.as_deref())
    }

    /// Gives the copy in the other volume this track's place in the list, and an id of its own:
    /// both can carry the same content id and itag.
    pub fn name_other_volume(&mut self) {
        let Some(other) = self.other_volume.as_deref_mut() else {
            return;
        };
        other.id = format!("{}-other-volume", self.id);
        other.is_default = self.is_default;
        other.available = true;
        other.audio_track_type.clone_from(&self.audio_track_type);
    }

    /// Runs `change` on this track and on its copy in the other volume.
    pub fn change_copies(&mut self, mut change: impl FnMut(&mut Self)) {
        change(self);
        if let Some(other) = self.other_volume.as_deref_mut() {
            change(other);
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicHomeChip {
    pub title: String,
    pub browse_id: Option<String>,
    pub params: Option<String>,
    pub order_by: i32,
}

/// `YouTube`'s wording for a video that declared paid promotion, and how long it shows it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaidPromotionLabel {
    pub text: Option<String>,
    pub duration_ms: u64,
}
