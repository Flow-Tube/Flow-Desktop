//! Subtitles saved beside a download, as `.srt` files other players read: `WebVTT` files and HLS
//! subtitle playlists (cut into segments, each with its own time map) become one SRT each.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cue {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
}

fn parse_time(value: &str) -> Option<i64> {
    let value = value.trim();
    let (clock, millis) = value.split_once(['.', ','])?;
    let millis: i64 = millis.get(..3.min(millis.len()))?.parse().ok()?;
    let mut total = 0i64;
    for part in clock.split(':') {
        total = total * 60 + part.parse::<i64>().ok()?;
    }
    Some(total * 1000 + millis)
}

/// Keeps `<i>`, `<b>` and `<u>`; drops every other tag (voices, classes, timestamps).
fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find('<') {
        out.push_str(&rest[..open]);
        let Some(close) = rest[open..].find('>') else {
            out.push_str(&rest[open..]);
            return out;
        };
        let tag = &rest[open..=open + close];
        let name = tag.trim_start_matches(['<', '/']).trim_end_matches('>');
        if matches!(name, "i" | "b" | "u") {
            out.push_str(tag);
        }
        rest = &rest[open + close + 1..];
    }
    out.push_str(rest);
    out
}

/// The cues of a `WebVTT` file, and its `X-TIMESTAMP-MAP` as (MPEG-TS ticks, local ms).
pub fn vtt_cues(text: &str) -> (Vec<Cue>, Option<(i64, i64)>) {
    let text = text.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut map = None;
    let mut cues = Vec::new();
    for block in text.split("\n\n") {
        let mut lines = block.lines().filter(|l| !l.trim().is_empty()).peekable();
        let Some(first) = lines.peek().copied() else {
            continue;
        };
        if first.starts_with("WEBVTT") {
            map = block.lines().find_map(|line| {
                let rest = line.strip_prefix("X-TIMESTAMP-MAP=")?;
                let (mut mpegts, mut local) = (None, None);
                for part in rest.split(',') {
                    if let Some(v) = part.trim().strip_prefix("MPEGTS:") {
                        mpegts = v.parse().ok();
                    } else if let Some(v) = part.trim().strip_prefix("LOCAL:") {
                        local = parse_time(v);
                    }
                }
                Some((mpegts?, local?))
            });
            continue;
        }
        if first.starts_with("NOTE") || first.starts_with("STYLE") || first.starts_with("REGION") {
            continue;
        }
        let mut timing = None;
        let mut body = Vec::new();
        for line in lines {
            if timing.is_none() {
                if let Some((start, end)) = line.split_once("-->") {
                    let end = end.split_whitespace().next().unwrap_or_default();
                    timing = parse_time(start).zip(parse_time(end));
                }
                continue;
            }
            body.push(plain(line));
        }
        if let Some((start_ms, end_ms)) = timing
            && !body.is_empty()
        {
            cues.push(Cue {
                start_ms,
                end_ms,
                text: body.join("\n"),
            });
        }
    }
    (cues, map)
}

fn srt_time(ms: i64) -> String {
    let ms = ms.max(0);
    format!(
        "{:02}:{:02}:{:02},{:03}",
        ms / 3_600_000,
        ms / 60_000 % 60,
        ms / 1000 % 60,
        ms % 1000
    )
}

pub fn srt(cues: &[Cue]) -> String {
    use std::fmt::Write as _;
    let mut out = String::new();
    for (n, cue) in cues.iter().enumerate() {
        let _ = write!(
            out,
            "{}\n{} --> {}\n{}\n\n",
            n + 1,
            srt_time(cue.start_ms),
            srt_time(cue.end_ms),
            cue.text
        );
    }
    out
}

/// Joins the segments of an HLS subtitle playlist. A segment's time map places its cues on the
/// stream's clock; `origin_ms` is where the saved file's time zero sits on that clock. Cues a
/// segment repeats from the one before are kept once.
pub fn join_segments(segments: &[String], origin_ms: i64) -> Vec<Cue> {
    let mut out: Vec<Cue> = Vec::new();
    for segment in segments {
        let (cues, map) = vtt_cues(segment);
        // Without a map the cues already count from the playlist's start, which is the file's zero.
        let shift = map.map_or(0, |(mpegts, local)| {
            mpegts * 1000 / 90_000 - local - origin_ms
        });
        for mut cue in cues {
            cue.start_ms += shift;
            cue.end_ms += shift;
            if !out.iter().rev().take(8).any(|c| *c == cue) {
                out.push(cue);
            }
        }
    }
    out.sort_by_key(|c| c.start_ms);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turns_webvtt_into_srt() {
        let vtt = "WEBVTT\n\nNOTE hi\n\n1\n00:00:01.500 --> 00:00:03.000 align:start\n<v Mark><i>Hello</i> there</v>\n\n00:01:02.000 --> 00:01:04.250\nTwo\nlines\n";
        let (cues, map) = vtt_cues(vtt);
        assert!(map.is_none());
        assert_eq!(
            srt(&cues),
            "1\n00:00:01,500 --> 00:00:03,000\n<i>Hello</i> there\n\n2\n00:01:02,000 --> 00:01:04,250\nTwo\nlines\n\n"
        );
    }

    #[test]
    fn places_segment_cues_on_the_files_clock() {
        let first = "WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000\n\n00:00:01.000 --> 00:00:02.000\nA\n".to_string();
        let second = "WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000\n\n00:00:01.000 --> 00:00:02.000\nA\n\n00:00:05.000 --> 00:00:06.000\nB\n".to_string();
        // The stream's clock starts at 10 s (900000 ticks), which is the file's zero.
        let cues = join_segments(&[first, second], 10_000);
        assert_eq!(cues.len(), 2);
        assert_eq!((cues[0].start_ms, cues[1].start_ms), (1000, 5000));
    }
}
