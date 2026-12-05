//! The last few stream searches as the Diagnostics page shows them: each source, what it answered
//! and when. Kept in memory only; addresses in error messages lose their query strings, which
//! can carry tokens.

use std::collections::VecDeque;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use regex::Regex;
use serde::Serialize;

use super::super::error::{ErrorKind, ExtError};

/// Searches kept for the page.
const KEEP: usize = 8;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Outcome {
    Found {
        streams: usize,
        external: usize,
    },
    /// Answered, with nothing for this title.
    Nothing,
    TimedOut,
    Failed {
        why: String,
    },
    /// Left out by "Only ask sources in my languages".
    OtherLanguage,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceReport {
    pub source: String,
    pub outcome: Outcome,
    /// From the start of the search, when it answered.
    pub after_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchReport {
    pub media_id: String,
    pub title: String,
    /// Unix milliseconds.
    pub started_at: f64,
    pub took_ms: u64,
    /// False while sources are still being asked.
    pub done: bool,
    pub sources: Vec<SourceReport>,
}

static RECENT: LazyLock<Mutex<VecDeque<SearchReport>>> =
    LazyLock::new(|| Mutex::new(VecDeque::new()));

fn recent() -> std::sync::MutexGuard<'static, VecDeque<SearchReport>> {
    RECENT
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

static QUERY: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(https?://[^\s?#()]+)[?#][^\s)]*").ok());

/// `text` with every address cut at its path.
pub fn scrub(text: &str) -> String {
    QUERY.as_ref().map_or_else(
        || text.to_string(),
        |query| query.replace_all(text, "$1").into_owned(),
    )
}

fn millis(duration: Duration) -> u64 {
    u64::try_from(duration.as_millis()).unwrap_or(u64::MAX)
}

pub fn outcome_of(result: Result<(usize, usize), &ExtError>) -> Outcome {
    match result {
        Ok((0, 0))
        | Err(ExtError::Flow {
            kind: ErrorKind::NotFound,
            ..
        }) => Outcome::Nothing,
        Ok((streams, external)) => Outcome::Found { streams, external },
        Err(ExtError::Timeout) => Outcome::TimedOut,
        Err(error) => Outcome::Failed {
            why: scrub(&error.to_string()),
        },
    }
}

/// Starts a search's entry; the oldest goes once there are more than the page keeps.
pub fn begin(media_id: &str, title: &str, started_at: f64, skipped: &[String]) {
    let mut all = recent();
    all.retain(|r| !(r.media_id == media_id && r.started_at.to_bits() == started_at.to_bits()));
    if all.len() >= KEEP {
        all.pop_front();
    }
    all.push_back(SearchReport {
        media_id: media_id.to_string(),
        title: title.to_string(),
        started_at,
        took_ms: 0,
        done: false,
        sources: skipped
            .iter()
            .map(|source| SourceReport {
                source: source.clone(),
                outcome: Outcome::OtherLanguage,
                after_ms: 0,
            })
            .collect(),
    });
}

fn with_search(media_id: &str, started_at: f64, f: impl FnOnce(&mut SearchReport)) {
    if let Some(report) = recent()
        .iter_mut()
        .rev()
        .find(|r| r.media_id == media_id && r.started_at.to_bits() == started_at.to_bits())
    {
        f(report);
    }
}

pub fn answered(media_id: &str, started_at: f64, source: &str, outcome: Outcome, after: Duration) {
    with_search(media_id, started_at, |report| {
        report.sources.push(SourceReport {
            source: source.to_string(),
            outcome,
            after_ms: millis(after),
        });
    });
}

pub fn finished(media_id: &str, started_at: f64, took: Duration) {
    with_search(media_id, started_at, |report| {
        report.done = true;
        report.took_ms = millis(took);
    });
}

/// The kept searches, newest first.
pub fn searches() -> Vec<SearchReport> {
    recent().iter().rev().cloned().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_lose_their_queries() {
        assert_eq!(
            scrub("network: error sending request for url (https://api.tld/v/1?token=abc&x=2)"),
            "network: error sending request for url (https://api.tld/v/1)"
        );
        assert_eq!(
            scrub("see http://h.tld/a#frag and more"),
            "see http://h.tld/a and more"
        );
        assert_eq!(scrub("no address here"), "no address here");
    }

    #[test]
    fn outcomes_name_what_happened() {
        assert_eq!(outcome_of(Ok((0, 0))), Outcome::Nothing);
        assert_eq!(
            outcome_of(Ok((2, 1))),
            Outcome::Found {
                streams: 2,
                external: 1
            }
        );
        assert_eq!(outcome_of(Err(&ExtError::Timeout)), Outcome::TimedOut);
        let not_found = ExtError::Flow {
            kind: ErrorKind::NotFound,
            message: String::new(),
        };
        assert_eq!(outcome_of(Err(&not_found)), Outcome::Nothing);
        assert!(matches!(
            outcome_of(Err(&ExtError::Script("bad https://x.tld/p?k=1".into()))),
            Outcome::Failed { why } if why == "script error: bad https://x.tld/p"
        ));
    }

    #[test]
    fn keeps_the_last_searches_newest_first() {
        assert_eq!(KEEP, 8, "the loop below adds two more than are kept");
        // Two more than are kept.
        for n in 0..10u32 {
            let id = format!("title:m-report-{n}");
            let at = f64::from(n);
            begin(&id, "T", at, &["Lang source".into()]);
            answered(&id, at, "A", Outcome::Nothing, Duration::from_millis(5));
            finished(&id, at, Duration::from_millis(9));
        }
        let kept: Vec<_> = searches()
            .into_iter()
            .filter(|r| r.media_id.starts_with("title:m-report-"))
            .collect();
        assert!(kept.len() <= KEEP);
        assert_eq!(kept[0].media_id, "title:m-report-9");
        assert!(kept[0].done);
        assert_eq!(kept[0].sources[0].outcome, Outcome::OtherLanguage);
        assert_eq!(kept[0].sources[1].after_ms, 5);
    }
}
