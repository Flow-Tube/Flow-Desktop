use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Artist {
    pub name: String,
    pub id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Album {
    pub name: String,
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongItem {
    pub id: String,
    pub title: String,
    pub artists: Vec<Artist>,
    pub album: Option<Album>,
    pub duration: Option<u64>,
    pub music_video_type: Option<String>,
    pub thumbnail: String,
    pub explicit: bool,
    pub video_id: Option<String>,
    pub playlist_id: Option<String>,
    pub params: Option<String>,
    /// Play or view count, in the service's own words (`3.4B plays`).
    #[serde(default)]
    pub views_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumItem {
    pub browse_id: String,
    pub playlist_id: String,
    pub title: String,
    pub artists: Option<Vec<Artist>>,
    pub year: Option<i32>,
    pub thumbnail: String,
    pub explicit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistItem {
    pub id: String,
    pub title: String,
    pub author: Option<Artist>,
    pub song_count_text: Option<String>,
    pub thumbnail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistItem {
    pub id: String,
    pub title: String,
    pub thumbnail: Option<String>,
    pub channel_id: Option<String>,
    /// A plain channel ("Profile"), not an artist: it has a channel page, not
    /// an artist page with music to play.
    #[serde(default)]
    pub is_profile: bool,
    /// Monthly audience or subscribers, in the service's own words.
    #[serde(default)]
    pub audience_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeItem {
    pub id: String,
    pub title: String,
    /// The show, by name; its page is [`Self::podcast_id`].
    pub author: Option<Artist>,
    /// The show's playlist id (`PL…`).
    #[serde(default)]
    pub podcast_id: Option<String>,
    pub thumbnail: String,
    pub explicit: bool,
    pub publish_date_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PodcastItem {
    pub id: String,
    pub title: String,
    pub author: Option<Artist>,
    pub episode_count_text: Option<String>,
    pub thumbnail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum YTItem {
    Song(SongItem),
    Album(AlbumItem),
    Playlist(PlaylistItem),
    Artist(ArtistItem),
    Episode(EpisodeItem),
    Podcast(PodcastItem),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistSection {
    pub title: String,
    pub items: Vec<YTItem>,
    pub more_endpoint_browse_id: Option<String>,
    pub more_endpoint_params: Option<String>,
    /// What the section holds, read from its structure: titles are localised.
    #[serde(default)]
    pub kind: ArtistSectionKind,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ArtistSectionKind {
    TopSongs,
    Albums,
    Singles,
    Videos,
    LivePerformances,
    ArtistPlaylists,
    FeaturedOn,
    RelatedArtists,
    #[default]
    Other,
}

/// A queue the site starts from a button: a playlist id and the params it asks with.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicWatchTarget {
    pub playlist_id: String,
    pub params: Option<String>,
}

/// A linked stretch of a description, in UTF-16 units as the page counts them.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DescriptionLink {
    pub start: usize,
    pub end: usize,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistPage {
    pub artist: ArtistItem,
    pub sections: Vec<ArtistSection>,
    pub description: Option<String>,
    /// The bio's links, such as its Wikipedia source.
    #[serde(default)]
    pub description_links: Vec<DescriptionLink>,
    /// The header's Shuffle: the artist's whole catalogue, shuffled by the site.
    #[serde(default)]
    pub shuffle: Option<MusicWatchTarget>,
    /// The header's Radio: the artist's station.
    #[serde(default)]
    pub radio: Option<MusicWatchTarget>,
    pub subscriber_count_text: Option<String>,
    pub monthly_listener_count: Option<String>,
    pub is_subscribed: bool,
    /// Every view of the artist's music, from the About section.
    #[serde(default)]
    pub total_views: Option<u64>,
}

/// What `MusicBrainz` and Last.fm know about an artist.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistFacts {
    /// A person was born where a group was formed.
    pub is_person: bool,
    pub place: Option<String>,
    /// As `MusicBrainz` writes it: a full date, a month or only a year.
    pub begin_date: Option<String>,
    pub genres: Vec<String>,
    pub links: Vec<ArtistFactsLink>,
    pub listeners: Option<u64>,
    pub scrobbles: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistFactsLink {
    pub url: String,
    pub official_site: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoodAndGenreItem {
    pub title: String,
    pub stripe_color: u64,
    pub browse_id: String,
    pub params: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoodAndGenreGroup {
    pub title: String,
    pub items: Vec<MoodAndGenreItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplorePage {
    pub new_release_albums: Vec<AlbumItem>,
    pub mood_and_genres: Vec<MoodAndGenreItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartSection {
    pub title: String,
    pub items: Vec<YTItem>,
    pub chart_type: String, // "Songs" | "Playlists" | "Artists" | "NewReleases" | "Mixed"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartsPage {
    pub sections: Vec<ChartSection>,
    /// `None` means the service returned Global charts.
    pub country_code: Option<String>,
    /// The service's own (localized) name for the returned country or Global.
    pub country_label: Option<String>,
    pub continuation: Option<String>,
}
