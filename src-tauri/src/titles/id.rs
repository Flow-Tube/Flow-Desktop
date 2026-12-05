//! Movie, show and episode ids. They contain `:`, so they can never pass
//! `security::validation::validate_video_id` or be taken for a `YouTube` id (host-changes Y16).

const PREFIX: &str = "title:";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum TitleId {
    Movie(u64),
    Show(u64),
    Episode {
        show: u64,
        season: u32,
        episode: u32,
    },
}

impl TitleId {
    pub fn parse(id: &str) -> Option<Self> {
        let rest = id.strip_prefix(PREFIX)?;
        let number = |text: &str| {
            text.parse::<u64>()
                .ok()
                .filter(|n| *n > 0 && text == n.to_string())
        };
        let small = |text: &str| text.parse::<u32>().ok().filter(|n| text == n.to_string());
        if let Some(tmdb) = rest.strip_prefix('m') {
            return number(tmdb).map(Self::Movie);
        }
        if let Some(tmdb) = rest.strip_prefix('t') {
            return number(tmdb).map(Self::Show);
        }
        let mut parts = rest.strip_prefix('e')?.split(':');
        let show = number(parts.next()?)?;
        let season = small(parts.next()?)?;
        let episode = small(parts.next()?).filter(|e| *e > 0)?;
        parts.next().is_none().then_some(Self::Episode {
            show,
            season,
            episode,
        })
    }
}

impl std::fmt::Display for TitleId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Movie(tmdb) => write!(f, "{PREFIX}m{tmdb}"),
            Self::Show(tmdb) => write!(f, "{PREFIX}t{tmdb}"),
            Self::Episode {
                show,
                season,
                episode,
            } => write!(f, "{PREFIX}e{show}:{season}:{episode}"),
        }
    }
}

pub fn is_title_id(id: &str) -> bool {
    id.starts_with(PREFIX)
}

/// Ids that belong to neither `YouTube` nor `YouTube` Music: local files and titles.
pub fn is_non_youtube_id(id: &str) -> bool {
    is_title_id(id) || crate::local_media::is_local_id(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_round_trip_and_reject_lookalikes() {
        for id in [
            TitleId::Movie(603),
            TitleId::Show(1399),
            TitleId::Episode {
                show: 1399,
                season: 0,
                episode: 2,
            },
        ] {
            assert_eq!(TitleId::parse(&id.to_string()), Some(id));
        }
        for bad in [
            "title:m0",
            "title:m01",
            "title:e1:1",
            "title:e1:1:0",
            "title:e1:1:1:1",
            "title:x5",
            "title_m1234",
            "dQw4w9WgXcQ",
        ] {
            assert_eq!(TitleId::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn title_ids_never_look_like_youtube_ids() {
        for id in ["title:m603", "title:e1399:1:1"] {
            assert!(is_non_youtube_id(id));
            assert!(
                crate::security::validation::validate_video_id(id).is_err(),
                "{id}"
            );
        }
        assert!(!is_non_youtube_id("dQw4w9WgXcQ"));
    }
}
