//! Language tags as streams, extensions and the viewer's settings give them, reduced to one form
//! for matching: the lower-case primary subtag, ISO 639-2 codes (`ita`, `eng`) as ISO 639-1.

/// `en-US` → `en`, `kor` → `ko`, `forced-ita` → `ita`'s `it`, `pt_BR` → `pt`.
pub fn primary_language(tag: &str) -> String {
    let lower = tag.trim().to_ascii_lowercase();
    let lower = lower.strip_prefix("forced-").unwrap_or(&lower);
    let primary = lower.split(['-', '_']).next().unwrap_or_default();
    let mapped = match primary {
        "eng" => "en",
        "kor" => "ko",
        "jpn" => "ja",
        "spa" => "es",
        "fra" | "fre" => "fr",
        "deu" | "ger" => "de",
        "ita" => "it",
        "por" => "pt",
        "rus" => "ru",
        "zho" | "chi" => "zh",
        "ara" => "ar",
        "hin" => "hi",
        "tur" => "tr",
        "pol" => "pl",
        "nld" | "dut" => "nl",
        "swe" => "sv",
        "nor" | "nob" => "no",
        "dan" => "da",
        "fin" => "fi",
        "ell" | "gre" => "el",
        "heb" => "he",
        "tha" => "th",
        "vie" => "vi",
        "ind" => "id",
        "ukr" => "uk",
        "ces" | "cze" => "cs",
        "hun" => "hu",
        "ron" | "rum" => "ro",
        other => other,
    };
    mapped.to_string()
}

#[cfg(test)]
mod tests {
    use super::primary_language;

    #[test]
    fn three_letter_and_regional_tags_match_two_letter_ones() {
        for (tag, want) in [
            ("eng", "en"),
            ("en-US", "en"),
            ("kor", "ko"),
            ("forced-ita", "it"),
            ("pt_BR", "pt"),
            ("es-419", "es"),
            ("JA", "ja"),
        ] {
            assert_eq!(primary_language(tag), want, "{tag}");
        }
    }
}
