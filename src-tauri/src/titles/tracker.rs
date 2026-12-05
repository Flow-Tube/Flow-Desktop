//! The Movies & TV tracker's statuses and how watching moves them (Q3): forward only, so playing
//! never takes a title back from Completed, and a status the viewer picked changes only when they
//! play the title again.

use serde::{Deserialize, Serialize};

use super::id::TitleId;
use crate::errors::{AppError, AppResult};

/// Notes longer than this are refused rather than cut.
pub const MAX_NOTE_CHARS: usize = 4_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TrackStatus {
    Watching,
    #[default]
    Plan,
    Paused,
    Dropped,
    Completed,
}

impl TrackStatus {
    pub const ALL: [Self; 5] = [
        Self::Watching,
        Self::Plan,
        Self::Paused,
        Self::Dropped,
        Self::Completed,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Watching => "watching",
            Self::Plan => "plan",
            Self::Paused => "paused",
            Self::Dropped => "dropped",
            Self::Completed => "completed",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|status| status.as_str() == text)
    }
}

/// Something the viewer did with a title.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Activity {
    /// Played part of a movie or episode.
    Played,
    /// Finished a movie or episode; `ends_title` when it was the movie, or a finished show's last
    /// episode.
    Finished { ends_title: bool },
}

/// The status after `activity`, from `current` (`None`: not tracked yet).
#[must_use]
pub fn next_status(current: Option<TrackStatus>, activity: Activity) -> TrackStatus {
    match (current, activity) {
        (_, Activity::Finished { ends_title: true }) | (Some(TrackStatus::Completed), _) => {
            TrackStatus::Completed
        }
        _ => TrackStatus::Watching,
    }
}

/// Whether a show's reminders are on: the viewer's own choice, else on while Watching (Q5).
#[must_use]
pub fn reminds(status: TrackStatus, remind: Option<bool>) -> bool {
    remind.unwrap_or(status == TrackStatus::Watching)
}

/// TMDB's words for a show that will have no more episodes.
#[must_use]
pub fn show_has_ended(status: &str) -> bool {
    matches!(status, "Ended" | "Canceled")
}

/// Whether finishing `season`/`episode` finishes the show: it has ended and this was its last
/// regular episode.
#[must_use]
pub fn ends_show(status: &str, last_aired: Option<(u32, u32)>, season: u32, episode: u32) -> bool {
    season > 0 && show_has_ended(status) && last_aired.is_some_and(|last| (season, episode) >= last)
}

/// The movie or show a movie, show or episode belongs to.
#[must_use]
pub fn owner_of(id: TitleId) -> TitleId {
    match id {
        TitleId::Episode { show, .. } => TitleId::Show(show),
        other => other,
    }
}

/// Trimmed, empty as `None`, refused past [`MAX_NOTE_CHARS`].
pub fn clean_note(note: Option<String>) -> AppResult<Option<String>> {
    let note = note.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
    if note
        .as_ref()
        .is_some_and(|n| n.chars().count() > MAX_NOTE_CHARS)
    {
        return Err(AppError::Validation("That note is too long".into()));
    }
    Ok(note)
}

pub fn check_rating(rating: Option<u8>) -> AppResult<()> {
    if rating.is_some_and(|r| !(1..=10).contains(&r)) {
        return Err(AppError::Validation("Ratings go from 1 to 10".into()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use Activity::{Finished, Played};
    use TrackStatus::{Completed, Dropped, Paused, Plan, Watching};

    #[test]
    fn playing_moves_forward_and_never_back_from_completed() {
        for from in [
            None,
            Some(Plan),
            Some(Paused),
            Some(Dropped),
            Some(Watching),
        ] {
            assert_eq!(next_status(from, Played), Watching, "{from:?}");
            assert_eq!(
                next_status(from, Finished { ends_title: false }),
                Watching,
                "{from:?}"
            );
            assert_eq!(
                next_status(from, Finished { ends_title: true }),
                Completed,
                "{from:?}"
            );
        }
        assert_eq!(next_status(Some(Completed), Played), Completed);
        assert_eq!(
            next_status(Some(Completed), Finished { ends_title: false }),
            Completed
        );
    }

    #[test]
    fn statuses_read_back_from_their_names() {
        for status in TrackStatus::ALL {
            assert_eq!(TrackStatus::parse(status.as_str()), Some(status));
        }
        assert_eq!(TrackStatus::parse("saved"), None);
    }

    #[test]
    fn reminders_follow_watching_unless_chosen() {
        assert!(reminds(Watching, None));
        assert!(!reminds(Plan, None));
        assert!(reminds(Plan, Some(true)));
        assert!(!reminds(Watching, Some(false)));
    }

    #[test]
    fn only_an_ended_shows_last_episode_finishes_it() {
        assert!(ends_show("Ended", Some((5, 16)), 5, 16));
        assert!(ends_show("Canceled", Some((1, 8)), 1, 9));
        assert!(!ends_show("Returning Series", Some((2, 10)), 2, 10));
        assert!(!ends_show("Ended", Some((5, 16)), 5, 15));
        assert!(!ends_show("Ended", Some((5, 16)), 0, 20));
        assert!(!ends_show("Ended", None, 1, 1));
    }

    #[test]
    fn notes_are_trimmed_and_bounded() {
        assert_eq!(clean_note(Some("   ".into())).unwrap(), None);
        assert_eq!(
            clean_note(Some(" a ".into())).unwrap().as_deref(),
            Some("a")
        );
        assert!(clean_note(Some("x".repeat(MAX_NOTE_CHARS + 1))).is_err());
    }
}
