//! Movies & TV content filters (Q8): whether adult titles are shown (on unless turned off) and the
//! highest age rating the viewer wants to see. Movie lists are filtered by TMDB itself
//! (`certification.lte` for the content country); TMDB can't filter shows, so a show or movie is
//! held back only where its rating is known, and a rating is compared by the youngest age it is
//! meant for. Applied like the other settings the backend reads, never synced.

use std::sync::RwLock;
use std::sync::atomic::{AtomicBool, Ordering};

pub const SHOW_ADULT_SETTING: &str = "titles_show_adult";
pub const MAX_RATING_SETTING: &str = "titles_max_rating";
const MAX_RATING_CHARS: usize = 16;

static SHOW_ADULT: AtomicBool = AtomicBool::new(true);
static MAX_RATING: RwLock<String> = RwLock::new(String::new());

/// Takes a saved setting when it is one of these; `true` when it was.
pub fn apply_setting(key: &str, value: Option<&str>) -> bool {
    if key == SHOW_ADULT_SETTING {
        SHOW_ADULT.store(
            value.is_none_or(|v| !v.trim().eq_ignore_ascii_case("false")),
            Ordering::Relaxed,
        );
        return true;
    }
    if key == MAX_RATING_SETTING {
        let rating = value
            .map(str::trim)
            .filter(|v| v.chars().count() <= MAX_RATING_CHARS)
            .unwrap_or_default();
        *MAX_RATING
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = rating.to_string();
        return true;
    }
    false
}

pub fn show_adult() -> bool {
    SHOW_ADULT.load(Ordering::Relaxed)
}

/// The highest rating to show, in the content country's own terms; `None` for no limit.
pub fn max_rating() -> Option<String> {
    Some(
        MAX_RATING
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone(),
    )
    .filter(|r| !r.is_empty())
}

/// The youngest age a rating is meant for: the ratings whose names carry no age, then the number
/// in the name ("12A", "MA15+", "16"). `None` for one not known.
pub fn rating_age(rating: &str) -> Option<u8> {
    let rating = rating.trim().to_ascii_uppercase();
    let named = match rating.as_str() {
        "G" | "U" | "L" | "AL" | "ALL" | "ATP" | "TP" | "TV-Y" | "TV-G" | "E" => Some(0),
        "TV-Y7" | "TV-Y7-FV" => Some(7),
        "PG" => Some(8),
        "TV-PG" => Some(10),
        "PG-13" => Some(13),
        "TV-14" => Some(14),
        "M" => Some(15),
        "R" | "TV-MA" => Some(17),
        "NC-17" | "X" | "XXX" => Some(18),
        _ => None,
    };
    named.or_else(|| {
        let digits: String = rating
            .chars()
            .skip_while(|c| !c.is_ascii_digit())
            .take_while(char::is_ascii_digit)
            .collect();
        digits.parse().ok().filter(|age| *age <= 21)
    })
}

/// Whether a rating is above the limit; a rating or limit with no known age never is.
pub fn above_limit(rating: Option<&str>, limit: Option<&str>) -> bool {
    match (rating.and_then(rating_age), limit.and_then(rating_age)) {
        (Some(age), Some(limit)) => age > limit,
        _ => false,
    }
}

/// Whether a title with this rating is held back by the viewer's limit.
pub fn held_back(rating: Option<&str>) -> bool {
    above_limit(rating, max_rating().as_deref())
}

/// An `AniList` query with its adult filter taken out, for when adult titles are shown.
pub fn without_adult_filter(query: &str) -> String {
    query
        .replace(", isAdult: false", "")
        .replace("isAdult: false, ", "")
        .replace("isAdult: false", "")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ratings_read_as_ages_across_countries() {
        let ages: Vec<Option<u8>> = [
            "G", "PG", "PG-13", "R", "NC-17", "TV-MA", "TV-14", "12A", "15", "MA15+", "16", "0",
            "R18+", "K-12", "NR", "",
        ]
        .into_iter()
        .map(rating_age)
        .collect();
        assert_eq!(
            ages,
            [
                Some(0),
                Some(8),
                Some(13),
                Some(17),
                Some(18),
                Some(17),
                Some(14),
                Some(12),
                Some(15),
                Some(15),
                Some(16),
                Some(0),
                Some(18),
                Some(12),
                None,
                None
            ]
        );
    }

    #[test]
    fn only_known_ratings_above_a_known_limit_are_held_back() {
        assert!(above_limit(Some("TV-MA"), Some("15")));
        assert!(above_limit(Some("18"), Some("PG-13")));
        assert!(!above_limit(Some("TV-14"), Some("15")));
        assert!(!above_limit(Some("15"), Some("15")));
        assert!(!above_limit(None, Some("12")));
        assert!(!above_limit(Some("NR"), Some("12")));
        assert!(!above_limit(Some("18"), None));
    }

    #[test]
    fn the_adult_filter_comes_out_of_a_query() {
        assert_eq!(
            without_adult_filter("media(type: ANIME, sort: TRENDING_DESC, isAdult: false) { id }"),
            "media(type: ANIME, sort: TRENDING_DESC) { id }"
        );
        assert_eq!(
            without_adult_filter("media(isAdult: false, type: ANIME)"),
            "media(type: ANIME)"
        );
        assert_eq!(without_adult_filter("media(isAdult: false)"), "media()");
    }
}
