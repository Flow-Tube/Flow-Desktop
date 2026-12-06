use crate::errors::{AppError, AppResult};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeArrowTitle {
    pub title: String,
    pub votes: i32,
    pub locked: bool,
    pub original: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeArrowThumbnail {
    pub timestamp: Option<f32>,
    pub thumbnail: Option<String>,
    pub votes: i32,
    pub locked: bool,
    pub original: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeArrowContent {
    #[serde(default)]
    pub titles: Vec<DeArrowTitle>,
    #[serde(default)]
    pub thumbnails: Vec<DeArrowThumbnail>,
    /// Where in the video to take a frame from, 0 to 1, the same for every `DeArrow` user.
    #[serde(default)]
    pub random_time: Option<f64>,
    #[serde(default)]
    pub video_duration: Option<f64>,
}

/// What a card needs from a branding answer. The frontend places the random frame, since only it
/// knows the card's length and whether the "Use a video frame" switch is on, so a cached answer
/// stays good when either changes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeArrowOverride {
    pub title: Option<String>,
    pub thumbnail_url: Option<String>,
    /// Whether a thumbnail submission won, including "keep the original", which leaves
    /// `thumbnail_url` empty and gets no frame.
    pub has_thumbnail_entry: bool,
    /// Where to take a frame from, 0 to 1 through the video, the same for every `DeArrow` user.
    pub random_time: Option<f64>,
    /// `DeArrow`'s own length for the video, unknown until one of its users has watched it.
    pub video_duration: Option<f64>,
}

impl DeArrowOverride {
    /// A title or thumbnail someone submitted, which `DeArrow` rarely changes. An answer with
    /// neither is asked again sooner, so a new submission shows up within the hour.
    #[must_use]
    pub fn has_submission(&self) -> bool {
        self.title.is_some() || self.has_thumbnail_entry
    }
}

/// DeArrow submitters prefix a word with `>` to keep its casing when titles are
/// auto-formatted; the marker is formatting metadata, never part of the title.
pub fn strip_case_markers(title: &str) -> String {
    let mut out = String::with_capacity(title.len());
    let mut chars = title.chars().peekable();
    let mut at_word_start = true;
    while let Some(c) = chars.next() {
        let is_marker =
            c == '>' && at_word_start && chars.peek().is_some_and(|next| !next.is_whitespace());
        if !is_marker {
            out.push(c);
        }
        at_word_start = c.is_whitespace();
    }
    out
}

/// `DeArrow`'s answer for a video. A failure is an error, never an empty answer, so it isn't cached.
pub async fn fetch_dearrow_override_api(video_id: &str) -> AppResult<DeArrowOverride> {
    let client = crate::api::http::shared_client();

    let url = format!("https://sponsor.ajay.app/api/branding?videoID={video_id}");
    let response = client
        .get(&url)
        .header(reqwest::header::USER_AGENT, "FlowYouTube/1.0")
        .send()
        .await
        .map_err(|e| AppError::Network(format!("DeArrow could not be reached: {e}")))?;

    // A video nobody has submitted for answers 404, with the random frame time in its body.
    let status = response.status();
    if !status.is_success() && status != reqwest::StatusCode::NOT_FOUND {
        return Err(AppError::Network(format!("DeArrow answered {status}")));
    }

    let content: DeArrowContent = response
        .json()
        .await
        .map_err(|e| AppError::Network(format!("DeArrow sent an unreadable answer: {e}")))?;
    Ok(resolve(&content, video_id))
}

/// Picks what a card shows the way the `DeArrow` extension does: the server already ranks the
/// entries, so the first one that is locked or not voted down wins, and a winning "original"
/// keeps `YouTube`'s title or thumbnail.
fn resolve(content: &DeArrowContent, video_id: &str) -> DeArrowOverride {
    let title = content
        .titles
        .iter()
        .find(|t| t.locked || t.votes >= 0)
        .filter(|t| !t.original)
        .map(|t| strip_case_markers(&t.title))
        .filter(|t| !t.trim().is_empty());

    let thumbnail = content.thumbnails.iter().find(|t| t.locked || t.votes >= 0);
    let thumbnail_url = thumbnail.filter(|t| !t.original).and_then(|t| {
        t.thumbnail
            .clone()
            .or_else(|| t.timestamp.map(|time| frame_url(video_id, f64::from(time))))
    });

    DeArrowOverride {
        title,
        thumbnail_url,
        has_thumbnail_entry: thumbnail.is_some(),
        random_time: content.random_time.filter(|_| thumbnail.is_none()),
        video_duration: content.video_duration.filter(|duration| *duration > 0.0),
    }
}

fn frame_url(video_id: &str, time: f64) -> String {
    format!("https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID={video_id}&time={time}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn content(body: serde_json::Value) -> DeArrowContent {
        serde_json::from_value(body).unwrap()
    }

    // The shape of a real answer (dQw4w9WgXcQ, 2026-12-04): locked entries first, then an
    // "original" with votes.
    fn ranked_answer() -> DeArrowContent {
        content(serde_json::json!({
            "titles": [
                {"title": ">Rick >Astley - Never Gonna Give You Up", "votes": 3, "locked": true, "original": false},
                {"title": "Never Gonna Give You Up", "votes": 9, "locked": false, "original": true}
            ],
            "thumbnails": [
                {"timestamp": 42.5, "votes": 2, "locked": true, "original": false},
                {"timestamp": null, "votes": 9, "locked": false, "original": true}
            ],
            "randomTime": 0.25, "videoDuration": 212.0
        }))
    }

    #[test]
    fn the_first_usable_entry_wins_even_with_fewer_votes() {
        let answer = resolve(&ranked_answer(), "abc");
        assert_eq!(
            answer.title.as_deref(),
            Some("Rick Astley - Never Gonna Give You Up")
        );
        assert_eq!(
            answer.thumbnail_url.as_deref(),
            Some("https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=abc&time=42.5")
        );
        assert!(answer.has_thumbnail_entry);
        assert_eq!(answer.random_time, None);
    }

    #[test]
    fn a_winning_original_keeps_youtubes_title_and_thumbnail() {
        let answer = resolve(
            &content(serde_json::json!({
                "titles": [
                    {"title": "Original", "votes": 4, "locked": false, "original": true},
                    {"title": "Runner-up", "votes": 1, "locked": false, "original": false}
                ],
                "thumbnails": [
                    {"timestamp": null, "votes": 4, "locked": false, "original": true},
                    {"timestamp": 10.0, "votes": 1, "locked": false, "original": false}
                ],
                "randomTime": 0.25, "videoDuration": 200.0
            })),
            "abc",
        );
        assert_eq!(answer.title, None);
        assert_eq!(answer.thumbnail_url, None);
        assert!(answer.has_thumbnail_entry);
        assert_eq!(answer.random_time, None, "a winning original gets no frame");
        assert!(answer.has_submission());
    }

    #[test]
    fn voted_down_entries_are_skipped() {
        let answer = resolve(
            &content(serde_json::json!({
                "titles": [
                    {"title": "Bad", "votes": -2, "locked": false, "original": false},
                    {"title": "Good", "votes": 0, "locked": false, "original": false}
                ],
                "thumbnails": [{"timestamp": 3.0, "votes": -1, "locked": false, "original": false}],
                "randomTime": 0.5, "videoDuration": null
            })),
            "abc",
        );
        assert_eq!(answer.title.as_deref(), Some("Good"));
        assert!(!answer.has_thumbnail_entry);
        assert_eq!(answer.random_time, Some(0.5));
        assert_eq!(
            answer.video_duration, None,
            "the card's own length places the frame"
        );
    }

    #[test]
    fn nothing_submitted_still_carries_the_random_time() {
        let answer = resolve(
            &content(serde_json::json!({
                "titles": [], "thumbnails": [], "randomTime": 0.25, "videoDuration": 0.0
            })),
            "abc",
        );
        assert_eq!(answer.random_time, Some(0.25));
        assert_eq!(answer.video_duration, None);
        assert!(!answer.has_submission());
    }

    #[test]
    fn strips_case_markers_at_word_starts() {
        assert_eq!(
            strip_case_markers("National >Flying >Laboratory >Centre | Tom >Scott: >England >E24"),
            "National Flying Laboratory Centre | Tom Scott: England E24"
        );
        assert_eq!(strip_case_markers(">US Supreme Court"), "US Supreme Court");
    }

    #[test]
    fn keeps_literal_greater_than_signs() {
        assert_eq!(strip_case_markers("5 > 3"), "5 > 3");
        assert_eq!(strip_case_markers("a->b >"), "a->b >");
        assert_eq!(strip_case_markers(">>Mixed"), ">Mixed");
    }
}
