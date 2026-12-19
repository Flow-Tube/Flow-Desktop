//! The client the user wants asked for a video's streams first. The rest of the ladder stays
//! behind it, in its usual order.

use std::sync::RwLock;

use super::clients::{self, YouTubeClient};

pub const SETTING_KEY: &str = "stream_client";

static CHOICE: RwLock<StreamClient> = RwLock::new(StreamClient::Automatic);

/// The choices and their stored keys are Flow for Android's.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum StreamClient {
    #[default]
    Automatic,
    VisionOs,
    VisionOsExperimental,
    MobileWeb,
    Web,
    Tv,
    TvSimply,
    AndroidVr,
}

/// What the streams of a video are wanted for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StreamUse {
    /// The watch page, which plays whatever any client serves.
    Watch,
    /// Shorts, downloads and previews read plain links, which the web clients don't hand out.
    PlainLinks,
}

impl StreamClient {
    fn from_key(key: Option<&str>) -> Self {
        match key {
            Some("visionos") => Self::VisionOs,
            Some("visionos_experimental") => Self::VisionOsExperimental,
            Some("mweb") => Self::MobileWeb,
            Some("web") => Self::Web,
            Some("tv") => Self::Tv,
            Some("tv_simply") => Self::TvSimply,
            Some("android_vr") => Self::AndroidVr,
            _ => Self::Automatic,
        }
    }

    /// The client to ask before the ladder. None where the ladder already starts with it.
    #[must_use]
    pub const fn client(self) -> Option<&'static YouTubeClient> {
        match self {
            Self::Automatic | Self::VisionOs => None,
            Self::VisionOsExperimental => Some(&clients::VISIONOS_1_06),
            Self::MobileWeb => Some(&clients::MWEB),
            Self::Web => Some(&clients::WEB),
            Self::Tv => Some(&clients::TV_TIZEN),
            Self::TvSimply => Some(&clients::TVHTML5_SIMPLY),
            Self::AndroidVr => Some(&clients::ANDROID_VR_1_65_10),
        }
    }

    /// The choice as it applies to `stream_use`.
    #[must_use]
    pub fn for_use(self, stream_use: StreamUse) -> Self {
        let web = self.client().is_some_and(YouTubeClient::is_web_sabr);
        if web && stream_use == StreamUse::PlainLinks {
            Self::Automatic
        } else {
            self
        }
    }
}

pub fn apply_setting(value: Option<&str>) {
    *CHOICE
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = StreamClient::from_key(value);
}

#[must_use]
pub fn chosen(stream_use: StreamUse) -> StreamClient {
    CHOICE
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .for_use(stream_use)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unknown_key_is_automatic() {
        assert_eq!(StreamClient::from_key(None), StreamClient::Automatic);
        assert_eq!(StreamClient::from_key(Some("ios")), StreamClient::Automatic);
        assert_eq!(
            StreamClient::from_key(Some("mweb")),
            StreamClient::MobileWeb
        );
    }

    #[test]
    fn plain_links_never_start_with_a_web_client() {
        for choice in [StreamClient::MobileWeb, StreamClient::Web] {
            assert_eq!(choice.for_use(StreamUse::Watch), choice);
            assert_eq!(
                choice.for_use(StreamUse::PlainLinks),
                StreamClient::Automatic
            );
        }
        assert_eq!(
            StreamClient::Tv.for_use(StreamUse::PlainLinks),
            StreamClient::Tv
        );
    }
}
