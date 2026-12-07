//! The language the site writes its text in (`hl`): titles stay as uploaded,
//! but dates, counts, labels and auto-translated titles follow it. Player
//! requests always use English, which every playability rule is written for.
//!
//! The country (`gl`) is the same idea for what the site offers: trending, search
//! and feeds follow the one the user chose. Player requests always say `US`.

use std::sync::RwLock;

/// The setting naming the content language; empty means English.
pub const CONTENT_LANGUAGE_SETTING: &str = "content_language";

/// The setting naming the content country; missing or unusable means `US`.
pub const CONTENT_COUNTRY_SETTING: &str = "trending_region";

static CONTENT_LANGUAGE: RwLock<String> = RwLock::new(String::new());
static CONTENT_COUNTRY: RwLock<String> = RwLock::new(String::new());

/// The host language the site accepts for a language tag, as Flow for Android
/// normalises it: the bare language, Brazilian and European Portuguese and the
/// three Chinese variants told apart, and English for anything unusable.
#[must_use]
pub fn normalize_host_language(tag: &str) -> String {
    let tag = tag.trim().replace('_', "-");
    let mut subtags = tag.split('-').filter(|part| !part.is_empty());
    let language = subtags.next().unwrap_or_default().to_ascii_lowercase();
    let rest: Vec<String> = subtags.map(str::to_ascii_lowercase).collect();
    let has = |value: &str| rest.iter().any(|part| part == value);
    if language.is_empty()
        || language == "und"
        || language == "system"
        || language == "kab"
        || !language.chars().all(|c| c.is_ascii_alphabetic())
    {
        return "en".to_string();
    }
    match language.as_str() {
        "pt" if has("br") => "pt-BR".to_string(),
        "zh" if has("hk") => "zh-HK".to_string(),
        "zh" if has("hant") || has("tw") || has("mo") => "zh-TW".to_string(),
        "zh" => "zh-CN".to_string(),
        _ => language,
    }
}

/// Set the content language from the saved setting; empty or missing is English.
pub fn set_content_language(setting: Option<&str>) {
    let language = setting
        .filter(|value| !value.trim().is_empty())
        .map_or_else(|| "en".to_string(), normalize_host_language);
    *CONTENT_LANGUAGE
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = language;
}

#[must_use]
pub fn content_language() -> String {
    let language = CONTENT_LANGUAGE
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone();
    if language.is_empty() {
        "en".to_string()
    } else {
        language
    }
}

/// A two-letter country code in the form the site takes, or `US` for anything else.
#[must_use]
pub fn normalize_country(code: Option<&str>) -> String {
    let code = code.unwrap_or_default().trim().to_ascii_uppercase();
    if code.len() == 2 && code.chars().all(|c| c.is_ascii_alphabetic()) {
        code
    } else {
        "US".to_string()
    }
}

/// The country the site placed a connection in, read from a visitor token it minted: field 6
/// of the token is a message whose field 1 is the two-letter country. `None` for a token
/// without one, so the caller falls back rather than guessing.
#[must_use]
pub fn country_from_visitor_data(visitor_data: &str) -> Option<String> {
    use crate::streaming::sabr::pb::{PbReader, wire};
    use base64::Engine;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;

    let token: String = visitor_data
        .replace("%3D", "")
        .replace("%3d", "")
        .chars()
        .filter(|c| *c != '=')
        .map(|c| match c {
            '+' => '-',
            '/' => '_',
            other => other,
        })
        .collect();
    let bytes = URL_SAFE_NO_PAD.decode(token).ok()?;
    let len_field = |data, number| {
        let mut reader = PbReader::new(data);
        std::iter::from_fn(move || reader.next_field())
            .find(|field| field.number == number && field.wire_type == wire::LEN)
            .map(|field| field.bytes)
    };
    let country = std::str::from_utf8(len_field(len_field(&bytes, 6)?, 1)?).ok()?;
    (country.len() == 2 && country.chars().all(|c| c.is_ascii_alphabetic()))
        .then(|| country.to_ascii_uppercase())
}

/// Set the content country from the saved setting.
pub fn set_content_country(setting: Option<&str>) {
    *CONTENT_COUNTRY
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = normalize_country(setting);
}

#[must_use]
pub fn content_country() -> String {
    let country = CONTENT_COUNTRY
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone();
    if country.is_empty() {
        "US".to_string()
    } else {
        country
    }
}

/// Whether the site's text is English, which the English-only readers assume.
#[must_use]
pub fn is_english() -> bool {
    content_language() == "en"
}

#[cfg(test)]
mod tests {
    use super::*;

    fn visitor_token(location: Option<&[u8]>) -> String {
        use crate::streaming::sabr::pb::PbWriter;
        use base64::Engine;
        use base64::engine::general_purpose::URL_SAFE;

        let mut token = PbWriter::new();
        token.write_bytes(1, b"visitorid01");
        token.write_varint_field(5, 1_780_000_000);
        if let Some(country) = location {
            let mut place = PbWriter::new();
            place.write_bytes(1, country);
            place.write_bytes(2, &[0x1a, 0x00]);
            token.write_bytes(6, place.as_slice());
        }
        URL_SAFE.encode(token.into_bytes()).replace('=', "%3D")
    }

    #[test]
    fn the_visitor_token_names_the_connections_country() {
        assert_eq!(
            country_from_visitor_data(&visitor_token(Some(b"LB"))).as_deref(),
            Some("LB")
        );
        assert_eq!(
            country_from_visitor_data(&visitor_token(Some(b"de"))).as_deref(),
            Some("DE")
        );
        assert_eq!(country_from_visitor_data(&visitor_token(None)), None);
        assert_eq!(
            country_from_visitor_data(&visitor_token(Some(b"USA"))),
            None
        );
        assert_eq!(country_from_visitor_data(&visitor_token(Some(b"1A"))), None);
        assert_eq!(country_from_visitor_data("not a token!"), None);
        assert_eq!(country_from_visitor_data(""), None);
    }

    #[test]
    fn countries_are_two_letters_or_us() {
        assert_eq!(normalize_country(Some(" de ")), "DE");
        assert_eq!(normalize_country(Some("USA")), "US");
        assert_eq!(normalize_country(Some("1a")), "US");
        assert_eq!(normalize_country(Some("")), "US");
        assert_eq!(normalize_country(None), "US");
    }

    #[test]
    fn host_languages_follow_flow_for_android() {
        assert_eq!(normalize_host_language("system"), "en");
        assert_eq!(
            normalize_host_language("en-DE-u-fw-mon-ms-metric-mu-celsius"),
            "en"
        );
        assert_eq!(normalize_host_language("pt-BR"), "pt-BR");
        assert_eq!(normalize_host_language("pt-PT"), "pt");
        assert_eq!(normalize_host_language("zh-Hant-TW-u-nu-hanidec"), "zh-TW");
        assert_eq!(normalize_host_language("zh-Hant-HK"), "zh-HK");
        assert_eq!(normalize_host_language("zh"), "zh-CN");
        assert_eq!(normalize_host_language("kab"), "en");
        assert_eq!(normalize_host_language("und"), "en");
        assert_eq!(normalize_host_language("de_AT"), "de");
    }
}
