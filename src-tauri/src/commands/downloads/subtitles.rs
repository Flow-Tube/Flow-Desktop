//! The subtitle track chosen for a video download: fetched while the stream links
//! are fresh (caption links expire within hours), kept as `WebVTT` in app data for the
//! offline player, and written beside the video as `.srt` for other players.

use std::fmt::Write as _;
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::ProgressEmitter;
use crate::models::video::CaptionTrack;

const SUBTITLE_STORE_DIR: &str = "download_subtitles";
const FETCH_TIMEOUT: Duration = Duration::from_secs(20);

/// What the user asked for. Translations are never offered: the site throttles them.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleChoice {
    pub language_code: String,
    pub auto_generated: bool,
}

/// A subtitle saved with a download, as stored in `downloads.subtitles_json`.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedSubtitle {
    pub language_code: String,
    pub label: String,
    pub path: String,
    pub is_auto_generated: bool,
}

/// The track that matches the choice: the same kind first, then any original
/// track in that language.
pub fn pick_track<'a>(
    captions: &'a [CaptionTrack],
    choice: &SubtitleChoice,
) -> Option<&'a CaptionTrack> {
    let originals = || captions.iter().filter(|track| !track.is_translation);
    let same_language = |track: &&CaptionTrack| {
        track
            .language_code
            .eq_ignore_ascii_case(&choice.language_code)
    };
    originals()
        .filter(same_language)
        .find(|track| track.is_auto_generated == choice.auto_generated)
        .or_else(|| originals().find(same_language))
}

pub async fn save_subtitle(
    app: &AppHandle,
    id: &str,
    media_path: &Path,
    track: &CaptionTrack,
    clip: Option<super::muxer::ClipRange>,
    emitter: &ProgressEmitter,
) -> Option<SavedSubtitle> {
    let raw_vtt = match fetch(&track.url).await {
        Ok(vtt) => vtt,
        Err(error) => {
            emitter.log(format!("Could not save the subtitles: {error}"));
            return None;
        }
    };
    let vtt = match clip {
        Some(range) => trim_vtt(&raw_vtt, range.start_seconds, range.end_seconds),
        None => raw_vtt,
    };
    let dir = app.path().app_data_dir().ok()?.join(SUBTITLE_STORE_DIR);
    tokio::fs::create_dir_all(&dir).await.ok()?;
    let language = sanitize_language(&track.language_code);
    let stored = dir.join(format!("{id}.{language}.vtt"));
    tokio::fs::write(&stored, &vtt).await.ok()?;
    let srt = srt_path(media_path, &language);
    if !tokio::fs::try_exists(&srt).await.unwrap_or(true) {
        match tokio::fs::write(&srt, vtt_to_srt(&vtt)).await {
            Ok(()) => emitter.log(format!("Saved subtitles to `{}`", srt.display())),
            Err(error) => emitter.log(format!("Could not write the subtitle file: {error}")),
        }
    }
    Some(SavedSubtitle {
        language_code: track.language_code.clone(),
        label: track.label.clone(),
        path: stored.to_string_lossy().into_owned(),
        is_auto_generated: track.is_auto_generated,
    })
}

/// `Video.en.srt` beside `Video.mp4`.
pub fn srt_path(media_path: &Path, language: &str) -> std::path::PathBuf {
    media_path.with_extension(format!("{}.srt", sanitize_language(language)))
}

fn sanitize_language(code: &str) -> String {
    code.chars()
        .filter(|character| character.is_ascii_alphanumeric() || *character == '-')
        .collect()
}

async fn fetch(url: &str) -> Result<String, String> {
    let response = crate::api::http::shared_client()
        .get(url)
        .header(
            reqwest::header::USER_AGENT,
            crate::api::http::BROWSER_USER_AGENT,
        )
        .timeout(FETCH_TIMEOUT)
        .send()
        .await
        .map_err(|error| format!("request failed: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("caption server returned {}", response.status()));
    }
    let text = response
        .text()
        .await
        .map_err(|error| format!("could not read the subtitles: {error}"))?;
    if !text.trim_start().starts_with("WEBVTT") {
        return Err("the caption server did not return WebVTT".into());
    }
    Ok(text)
}

/// Filters and shifts `WebVTT` cues into `[start_seconds, end_seconds]` so clipped
/// downloads get matching subtitles starting at `00:00:00.000`.
pub fn trim_vtt(vtt: &str, start_seconds: f64, end_seconds: f64) -> String {
    let start_ms = (start_seconds.max(0.0) * 1000.0).round() as u64;
    let end_ms = (end_seconds.max(0.0) * 1000.0).round() as u64;
    let mut out = String::from("WEBVTT\n\n");
    let mut lines = vtt.lines().peekable();
    while let Some(line) = lines.next() {
        let Some((raw_start, rest)) = line.split_once("-->") else {
            continue;
        };
        let raw_end = rest.split_whitespace().next().unwrap_or_default();
        let (Some(cue_start), Some(cue_end)) = (parse_vtt_ms(raw_start.trim()), parse_vtt_ms(raw_end))
        else {
            continue;
        };
        let mut body = Vec::new();
        while let Some(next) = lines.peek() {
            if next.trim().is_empty() {
                break;
            }
            body.push(*next);
            lines.next();
        }
        if body.is_empty() || cue_end <= start_ms || cue_start >= end_ms {
            continue;
        }
        let shifted_start = cue_start.saturating_sub(start_ms);
        let shifted_end = cue_end.min(end_ms).saturating_sub(start_ms);
        if shifted_end <= shifted_start {
            continue;
        }
        let _ = write!(
            out,
            "{} --> {}\n{}\n\n",
            format_vtt_ms(shifted_start),
            format_vtt_ms(shifted_end),
            body.join("\n")
        );
    }
    out
}

fn parse_vtt_millis(millis: &str) -> Option<u64> {
    if millis.is_empty() || !millis.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let digits = &millis[..millis.len().min(3)];
    let mut ms = digits.parse::<u64>().ok()?;
    for _ in digits.len()..3 {
        ms *= 10;
    }
    Some(ms)
}

fn parse_vtt_ms(value: &str) -> Option<u64> {
    let (clock, millis) = value.split_once('.')?;
    let parts: Vec<&str> = clock.split(':').collect();
    let (hours, minutes, seconds) = match parts.as_slice() {
        [minutes, seconds] => (0_u64, minutes.parse::<u64>().ok()?, seconds.parse::<u64>().ok()?),
        [hours, minutes, seconds] => (
            hours.parse::<u64>().ok()?,
            minutes.parse::<u64>().ok()?,
            seconds.parse::<u64>().ok()?,
        ),
        _ => return None,
    };
    let ms = parse_vtt_millis(millis)?;
    Some(((hours * 3600 + minutes * 60 + seconds) * 1000) + ms)
}

fn format_vtt_ms(total_ms: u64) -> String {
    let hours = total_ms / 3_600_000;
    let minutes = (total_ms % 3_600_000) / 60_000;
    let seconds = (total_ms % 60_000) / 1000;
    let millis = total_ms % 1000;
    format!("{hours:02}:{minutes:02}:{seconds:02}.{millis:03}")
}

/// Converts `WebVTT` cues to `SubRip`: numbered cues, comma decimal separators, no cue
/// settings, no inline timing or styling tags.
pub fn vtt_to_srt(vtt: &str) -> String {
    let mut out = String::new();
    let mut number = 0;
    let mut lines = vtt.lines().peekable();
    while let Some(line) = lines.next() {
        let Some((start, rest)) = line.split_once("-->") else {
            continue;
        };
        let end = rest.split_whitespace().next().unwrap_or_default();
        let (Some(start), Some(end)) = (srt_time(start.trim()), srt_time(end)) else {
            continue;
        };
        let mut text = Vec::new();
        while let Some(next) = lines.peek() {
            if next.trim().is_empty() {
                break;
            }
            let cleaned = strip_tags(next);
            if !cleaned.trim().is_empty() {
                text.push(cleaned);
            }
            lines.next();
        }
        if text.is_empty() {
            continue;
        }
        number += 1;
        let _ = write!(out, "{number}\n{start} --> {end}\n{}\n\n", text.join("\n"));
    }
    out
}

/// `01:02.500` or `00:01:02.500` → `00:01:02,500`.
fn srt_time(value: &str) -> Option<String> {
    let (clock, millis) = value.split_once('.')?;
    let parts: Vec<&str> = clock.split(':').collect();
    let (hours, minutes, seconds) = match parts.as_slice() {
        [minutes, seconds] => ("0", *minutes, *seconds),
        [hours, minutes, seconds] => (*hours, *minutes, *seconds),
        _ => return None,
    };
    let number = |text: &str| text.parse::<u32>().ok();
    Some(format!(
        "{:02}:{:02}:{:02},{:03}",
        number(hours)?,
        number(minutes)?,
        number(seconds)?,
        parse_vtt_millis(millis)?
    ))
}

fn strip_tags(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut in_tag = false;
    for character in line.chars() {
        match character {
            '<' => in_tag = true,
            '>' if in_tag => in_tag = false,
            _ if !in_tag => out.push(character),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
}

#[cfg(test)]
mod tests {
    use super::{SubtitleChoice, pick_track, srt_path, trim_vtt, vtt_to_srt};
    use crate::models::video::CaptionTrack;
    use std::path::Path;

    #[test]
    fn trims_and_shifts_webvtt_cues_into_clip_window() {
        let vtt = "WEBVTT\n\n00:00:05.000 --> 00:00:08.000\nBefore\n\n00:00:09.000 --> 00:00:12.500\nOverlap start\n\n00:00:15.000 --> 00:00:22.000\nOverlap end\n\n00:00:25.000 --> 00:00:28.000\nAfter\n\n";
        let trimmed = trim_vtt(vtt, 10.0, 20.0);
        assert_eq!(
            trimmed,
            "WEBVTT\n\n00:00:00.000 --> 00:00:02.500\nOverlap start\n\n00:00:05.000 --> 00:00:10.000\nOverlap end\n\n"
        );
    }

    fn track(code: &str, auto: bool, translation: bool) -> CaptionTrack {
        CaptionTrack {
            id: format!("{code}-{auto}-{translation}"),
            label: code.into(),
            language_code: code.into(),
            url: String::new(),
            is_auto_generated: auto,
            is_translation: translation,
        }
    }

    #[test]
    fn picks_the_same_kind_then_any_original() {
        let captions = [
            track("en", true, false),
            track("en", false, false),
            track("fr", true, true),
        ];
        let manual = SubtitleChoice {
            language_code: "en".into(),
            auto_generated: false,
        };
        assert_eq!(
            pick_track(&captions, &manual).map(|t| t.is_auto_generated),
            Some(false)
        );
        let only_auto = [track("en", true, false)];
        assert!(pick_track(&only_auto, &manual).is_some());
        let french = SubtitleChoice {
            language_code: "fr".into(),
            auto_generated: true,
        };
        assert!(pick_track(&captions, &french).is_none());
    }

    #[test]
    fn converts_webvtt_cues_to_subrip() {
        let vtt = "WEBVTT\nKind: captions\n\n00:00:01.000 --> 00:00:02.500 align:start position:0%\nHello <c>there</c>\n\n01:02.000 --> 01:03.250\nA &amp; B\nline two\n\n";
        assert_eq!(
            vtt_to_srt(vtt),
            "1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:01:02,000 --> 00:01:03,250\nA & B\nline two\n\n"
        );
    }

    #[test]
    fn right_pads_short_vtt_milliseconds_and_ignores_non_ascii_cue_lines() {
        let vtt = "WEBVTT\n\n00:00:01.5 --> 00:00:02.25\nShort fractions\n\n00:00:03.5€ --> 00:00:04.éé\nNon-ASCII millis\n\n";
        assert_eq!(
            vtt_to_srt(vtt),
            "1\n00:00:01,500 --> 00:00:02,250\nShort fractions\n\n"
        );
        assert_eq!(
            trim_vtt(vtt, 1.0, 5.0),
            "WEBVTT\n\n00:00:00.500 --> 00:00:01.250\nShort fractions\n\n"
        );
    }

    #[test]
    fn subtitle_files_sit_beside_the_video() {
        assert_eq!(
            srt_path(Path::new("/v/Cabin.mp4"), "en-US"),
            Path::new("/v/Cabin.en-US.srt")
        );
    }
}
