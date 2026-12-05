//! `flow.m3u8.variants`: the variant streams of an HLS master playlist.

use std::collections::HashMap;
use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;
use serde_json::Value;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Variant {
    url: String,
    audio_langs: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    height: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bandwidth: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    codecs: Option<String>,
}

static ATTR: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r#"([A-Z0-9-]+)=("[^"]*"|[^,]*)"#).ok());

fn attrs(line: &str) -> HashMap<String, String> {
    let Some(attr) = ATTR.as_ref() else {
        return HashMap::new();
    };
    attr.captures_iter(line)
        .filter_map(|caps| {
            let value = caps.get(2)?.as_str();
            let value = value.strip_prefix('"').unwrap_or(value);
            let value = value.strip_suffix('"').unwrap_or(value);
            Some((caps.get(1)?.as_str().to_string(), value.to_string()))
        })
        .collect()
}

/// JS `Number(text)` for the plain decimals playlists carry; `null` where JS would give NaN.
#[allow(clippy::cast_possible_truncation)] // whole numbers well inside i64, checked first
fn number(text: &str) -> Value {
    match text.trim().parse::<f64>() {
        Ok(n) if n.fract() == 0.0 && n.abs() < 9e15 => Value::from(n as i64),
        Ok(n) => serde_json::Number::from_f64(n).map_or(Value::Null, Value::Number),
        Err(_) => Value::Null,
    }
}

pub fn variants(text: &str, base_url: &str) -> Result<Vec<Variant>, String> {
    let base =
        url::Url::parse(base_url).map_err(|_| format!("m3u8: invalid base URL {base_url}"))?;
    let lines: Vec<&str> = text.split('\n').map(str::trim).collect();
    let mut audio: HashMap<String, Vec<String>> = HashMap::new();
    for line in &lines {
        let Some(rest) = line.strip_prefix("#EXT-X-MEDIA:") else {
            continue;
        };
        let a = attrs(rest);
        if let (Some("AUDIO"), Some(group), Some(lang)) = (
            a.get("TYPE").map(String::as_str),
            a.get("GROUP-ID"),
            a.get("LANGUAGE"),
        ) && !group.is_empty()
            && !lang.is_empty()
        {
            audio.entry(group.clone()).or_default().push(lang.clone());
        }
    }
    let mut out = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        let Some(rest) = line.strip_prefix("#EXT-X-STREAM-INF:") else {
            continue;
        };
        let Some(uri) = lines
            .iter()
            .skip(i + 1)
            .find(|next| !next.is_empty() && !next.starts_with('#'))
        else {
            continue;
        };
        let a = attrs(rest);
        let url = base
            .join(uri)
            .map_err(|_| format!("m3u8: invalid URL {uri}"))?;
        let non_empty = |key: &str| a.get(key).filter(|v| !v.is_empty());
        out.push(Variant {
            url: url.to_string(),
            audio_langs: a
                .get("AUDIO")
                .and_then(|group| audio.get(group))
                .cloned()
                .unwrap_or_default(),
            height: non_empty("RESOLUTION")
                .and_then(|r| r.split('x').nth(1))
                .filter(|h| !h.is_empty())
                .map(number),
            bandwidth: non_empty("BANDWIDTH").map(|b| number(b)),
            codecs: non_empty("CODECS").cloned(),
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::variants;

    #[test]
    fn reads_variants_and_audio_groups() {
        let text = "#EXTM3U\r\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",LANGUAGE=\"it\",NAME=\"Italiano\"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",LANGUAGE=\"ja\"\n#EXT-X-STREAM-INF:BANDWIDTH=1280000,RESOLUTION=1280x720,CODECS=\"avc1.64001f,mp4a.40.2\",AUDIO=\"a\"\n\n720/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=640000\nhttps://other.tld/low.m3u8\n";
        let got = serde_json::to_value(variants(text, "https://cdn.tld/hls/master.m3u8").unwrap())
            .unwrap();
        assert_eq!(
            got,
            serde_json::json!([
                {"url": "https://cdn.tld/hls/720/index.m3u8", "audioLangs": ["it", "ja"], "height": 720, "bandwidth": 1_280_000, "codecs": "avc1.64001f,mp4a.40.2"},
                {"url": "https://other.tld/low.m3u8", "audioLangs": [], "bandwidth": 640_000}
            ])
        );
    }
}
