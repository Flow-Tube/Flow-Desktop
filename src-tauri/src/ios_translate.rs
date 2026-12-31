//! On-device translation bridge for titles and comments.
//!
//! Runs through the backend's shared HTTP client so WKWebView CORS never blocks a provider and the
//! user's proxy and DNS settings apply automatically.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

const MAX_TEXT_CHARS: usize = 4_000;
const MAX_CACHE_ENTRIES: usize = 256;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

const LINGVA_HOSTS: [&str; 2] = ["https://lingva.ml", "https://lingva.lunar.icu"];
const LIBRE_HOSTS: [&str; 2] = ["https://translate.fedilab.app", "https://libretranslate.de"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslatedText {
    pub translated: String,
    pub detected_lang: Option<String>,
    pub provider: String,
}

static CACHE: LazyLock<Mutex<HashMap<(String, String, String), TranslatedText>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn normalize_lang(raw: &str) -> String {
    let trimmed = raw.trim().replace('_', "-");
    let valid: String = trimmed
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '-')
        .take(12)
        .collect();
    if valid.is_empty() {
        String::from("en")
    } else {
        valid
    }
}

fn short_lang(lang: &str) -> &str {
    lang.split('-').next().unwrap_or("en")
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char);
            }
            _ => {
                out.push('%');
                out.push_str(&format!("{byte:02X}"));
            }
        }
    }
    out
}

fn parse_google_t(body: &Value) -> Result<(String, Option<String>), String> {
    // `client=dict-chrome-ex` returns `[["translated", "detected"]]` or `["translated"]`.
    if let Some(arr) = body.as_array() {
        if let Some(first) = arr.first() {
            if let Some(pair) = first.as_array()
                && let Some(text) = pair.first().and_then(Value::as_str)
                && !text.trim().is_empty()
            {
                let detected = pair.get(1).and_then(Value::as_str).map(String::from);
                return Ok((text.to_string(), detected));
            }
            if let Some(text) = first.as_str()
                && !text.trim().is_empty()
            {
                return Ok((text.to_string(), None));
            }
        }
    }
    Err("unexpected Google Translate response".to_string())
}

fn parse_google(body: &Value) -> Result<(String, Option<String>), String> {
    let chunks = body
        .get(0)
        .and_then(Value::as_array)
        .ok_or_else(|| "unexpected Google Translate response".to_string())?;
    let mut translated = String::new();
    for chunk in chunks {
        if let Some(piece) = chunk.get(0).and_then(Value::as_str) {
            translated.push_str(piece);
        }
    }
    if translated.trim().is_empty() {
        return Err("empty translation".to_string());
    }
    let detected = body.get(2).and_then(Value::as_str).map(String::from);
    Ok((translated, detected))
}

fn parse_lingva(body: &Value) -> Result<(String, Option<String>), String> {
    let translated = body
        .get("translation")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .ok_or_else(|| "unexpected Lingva response".to_string())?;
    let detected = body
        .get("info")
        .and_then(|info| info.get("detectedSource"))
        .and_then(Value::as_str)
        .map(String::from);
    Ok((translated.to_string(), detected))
}

fn parse_simply(body: &Value) -> Result<(String, Option<String>), String> {
    let translated = body
        .get("translated-text")
        .or_else(|| body.get("translated_text"))
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .ok_or_else(|| "unexpected SimplyTranslate response".to_string())?;
    let detected = body
        .get("source_language")
        .or_else(|| body.get("source-language"))
        .and_then(Value::as_str)
        .map(String::from);
    Ok((translated.to_string(), detected))
}

fn parse_libre(body: &Value) -> Result<(String, Option<String>), String> {
    let translated = body
        .get("translatedText")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .ok_or_else(|| "unexpected LibreTranslate response".to_string())?;
    let detected = body
        .get("detectedLanguage")
        .and_then(|info| info.get("language"))
        .and_then(Value::as_str)
        .map(String::from);
    Ok((translated.to_string(), detected))
}

fn parse_mymemory(body: &Value) -> Result<(String, Option<String>), String> {
    if body.get("quotaFinished").and_then(Value::as_bool) == Some(true) {
        return Err("MyMemory quota exhausted".to_string());
    }
    if let Some(status) = body.get("responseStatus") {
        let code = status
            .as_u64()
            .or_else(|| status.as_str().and_then(|s| s.trim().parse::<u64>().ok()));
        if code != Some(200) {
            let detail = body
                .get("responseDetails")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("MyMemory returned an error status");
            return Err(format!("MyMemory error ({}): {detail}", code.unwrap_or(0)));
        }
    }
    let data = body
        .get("responseData")
        .ok_or_else(|| "unexpected MyMemory response".to_string())?;
    let translated = data
        .get("translatedText")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .ok_or_else(|| "empty MyMemory translation".to_string())?;
    let detected = data
        .get("detectedLanguage")
        .and_then(Value::as_str)
        .map(String::from);
    Ok((translated.to_string(), detected))
}

async fn via_google(text: &str, target: &str) -> Result<(String, Option<String>), String> {
    let encoded_target = percent_encode(target);
    let encoded_text = percent_encode(text);
    // Try `clients5.google.com` first: it is less aggressively rate-limited than `client=gtx`.
    let primary_url = format!(
        "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl={encoded_target}&q={encoded_text}",
    );
    if let Ok(response) = crate::api::http::shared_client()
        .get(primary_url)
        .timeout(REQUEST_TIMEOUT)
        .send()
        .await
        && response.status().is_success()
        && let Ok(body) = response.json::<Value>().await
        && let Ok(result) = parse_google_t(&body)
    {
        return Ok(result);
    }

    let fallback_url = format!(
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl={encoded_target}&dt=t&q={encoded_text}",
    );
    let response = crate::api::http::shared_client()
        .get(fallback_url)
        .timeout(REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Google Translate returned HTTP {}", response.status().as_u16()));
    }
    let body: Value = response.json().await.map_err(|error| error.to_string())?;
    parse_google(&body)
}

async fn via_mymemory(text: &str, target: &str) -> Result<(String, Option<String>), String> {
    let url = format!(
        "https://api.mymemory.translated.net/get?q={}&langpair=Autodetect%7C{}",
        percent_encode(text),
        percent_encode(target),
    );
    let response = crate::api::http::shared_client()
        .get(url)
        .timeout(REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("MyMemory returned HTTP {}", response.status().as_u16()));
    }
    let body: Value = response.json().await.map_err(|error| error.to_string())?;
    parse_mymemory(&body)
}

async fn via_lingva(text: &str, target: &str) -> Result<(String, Option<String>), String> {
    let encoded_text = percent_encode(text);
    let encoded_target = percent_encode(target);
    let mut last_error = String::from("Lingva unavailable");
    for host in LINGVA_HOSTS {
        let url = format!("{host}/api/v1/auto/{encoded_target}/{encoded_text}");
        let Ok(response) = crate::api::http::shared_client()
            .get(url)
            .timeout(REQUEST_TIMEOUT)
            .send()
            .await
        else {
            continue;
        };
        if !response.status().is_success() {
            last_error = format!("Lingva returned HTTP {}", response.status().as_u16());
            continue;
        }
        match response.json::<Value>().await {
            Ok(body) => match parse_lingva(&body) {
                Ok(result) => return Ok(result),
                Err(error) => last_error = error,
            },
            Err(error) => last_error = error.to_string(),
        }
    }
    Err(last_error)
}

async fn via_simply(text: &str, target: &str) -> Result<(String, Option<String>), String> {
    let url = format!(
        "https://simplytranslate.org/api/translate/?engine=google&from=auto&to={}&text={}",
        percent_encode(target),
        percent_encode(text),
    );
    let response = crate::api::http::shared_client()
        .get(url)
        .timeout(REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("SimplyTranslate returned HTTP {}", response.status().as_u16()));
    }
    let body: Value = response.json().await.map_err(|error| error.to_string())?;
    parse_simply(&body)
}

async fn via_libre(text: &str, target: &str) -> Result<(String, Option<String>), String> {
    let lang = short_lang(target);
    let mut last_error = String::from("LibreTranslate unavailable");
    for host in LIBRE_HOSTS {
        let url = format!("{host}/translate");
        let Ok(response) = crate::api::http::shared_client()
            .post(url)
            .timeout(REQUEST_TIMEOUT)
            .json(&serde_json::json!({
                "q": text,
                "source": "auto",
                "target": lang,
                "format": "text"
            }))
            .send()
            .await
        else {
            continue;
        };
        if !response.status().is_success() {
            last_error = format!("LibreTranslate returned HTTP {}", response.status().as_u16());
            continue;
        }
        match response.json::<Value>().await {
            Ok(body) => match parse_libre(&body) {
                Ok(result) => return Ok(result),
                Err(error) => last_error = error,
            },
            Err(error) => last_error = error.to_string(),
        }
    }
    Err(last_error)
}

#[tauri::command]
pub async fn translate_text(
    text: String,
    target_lang: String,
    provider: String,
) -> Result<TranslatedText, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("nothing to translate".to_string());
    }
    let clipped: String = trimmed.chars().take(MAX_TEXT_CHARS).collect();
    let target = normalize_lang(&target_lang);
    let provider = provider.trim().to_ascii_lowercase();
    if provider.is_empty() || provider == "off" {
        return Err("translation is turned off".to_string());
    }

    let cache_key = (provider.clone(), target.clone(), clipped.clone());
    if let Ok(guard) = CACHE.lock()
        && let Some(hit) = guard.get(&cache_key)
    {
        return Ok(hit.clone());
    }

    let (translated, detected_lang) = match provider.as_str() {
        "google" => via_google(&clipped, &target).await?,
        "mymemory" => via_mymemory(&clipped, &target).await?,
        "lingva" => via_lingva(&clipped, &target).await?,
        "simplytranslate" => via_simply(&clipped, &target).await?,
        "libretranslate" => via_libre(&clipped, &target).await?,
        other => return Err(format!("unknown translation provider: {other}")),
    };

    let result = TranslatedText {
        translated,
        detected_lang,
        provider,
    };
    if let Ok(mut guard) = CACHE.lock() {
        if guard.len() >= MAX_CACHE_ENTRIES {
            guard.clear();
        }
        guard.insert(cache_key, result.clone());
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_language_codes() {
        assert_eq!(normalize_lang("de_DE"), "de-DE");
        assert_eq!(normalize_lang("  zh-CN  "), "zh-CN");
        assert_eq!(normalize_lang("!!!"), "en");
        assert_eq!(short_lang("pt-BR"), "pt");
    }

    #[test]
    fn percent_encodes_utf8_and_reserved_chars() {
        assert_eq!(percent_encode("a b/c?ü"), "a%20b%2Fc%3F%C3%BC");
    }

    #[test]
    fn parses_all_four_provider_payloads() {
        let google = serde_json::json!([
            [["Hallo ", "Hello ", null, null, 1], ["Welt", "world", null, null, 1]],
            null,
            "en"
        ]);
        assert_eq!(parse_google(&google).unwrap(), ("Hallo Welt".into(), Some("en".into())));

        let lingva = serde_json::json!({
            "translation": "Hallo Welt",
            "info": { "detectedSource": "en" }
        });
        assert_eq!(parse_lingva(&lingva).unwrap(), ("Hallo Welt".into(), Some("en".into())));

        let simply = serde_json::json!({
            "translated-text": "Hallo Welt",
            "source_language": "en"
        });
        assert_eq!(parse_simply(&simply).unwrap(), ("Hallo Welt".into(), Some("en".into())));

        let google_t = serde_json::json!([["Hallo Welt", "en"]]);
        assert_eq!(parse_google_t(&google_t).unwrap(), ("Hallo Welt".into(), Some("en".into())));

        let mymemory = serde_json::json!({
            "responseStatus": 200,
            "responseData": { "translatedText": "Hallo Welt", "detectedLanguage": "en" }
        });
        assert_eq!(parse_mymemory(&mymemory).unwrap(), ("Hallo Welt".into(), Some("en".into())));

        let mymemory_429 = serde_json::json!({
            "responseStatus": 429,
            "responseDetails": "Quota exceeded",
            "responseData": { "translatedText": "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS" }
        });
        assert!(parse_mymemory(&mymemory_429).is_err());

        let mymemory_403_str = serde_json::json!({
            "responseStatus": "403",
            "responseDetails": "QUERY LENGTH LIMIT EXCEEDED",
            "responseData": { "translatedText": "QUERY LENGTH LIMIT EXCEEDED" }
        });
        assert!(parse_mymemory(&mymemory_403_str).is_err());

        let mymemory_quota = serde_json::json!({
            "responseStatus": 200,
            "quotaFinished": true,
            "responseData": { "translatedText": "MYMEMORY WARNING" }
        });
        assert!(parse_mymemory(&mymemory_quota).is_err());

        let libre = serde_json::json!({
            "translatedText": "Hallo Welt",
            "detectedLanguage": { "language": "en", "confidence": 99.0 }
        });
        assert_eq!(parse_libre(&libre).unwrap(), ("Hallo Welt".into(), Some("en".into())));
    }
}
