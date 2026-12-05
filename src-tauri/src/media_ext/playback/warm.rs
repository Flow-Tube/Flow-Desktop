//! Fetching the start of a stream before the player asks, so pressing Play shows a picture at once.
//! The replies are made by the `/mext/` relay itself (hook, header fixes, disguised segments and
//! all) into memory, and the relay hands each to the player the first time it asks for that
//! address. A reply still on its way is waited for rather than fetched twice. The warm-up also
//! times the segments, so autoplay can pass over a stream that downloads slower than it plays.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::future::{BoxFuture, FutureExt as _, Shared};
use reqwest::Url;

use super::{Entry, Session};

/// A reply the relay made ahead: the whole HTTP response, or `None` when it wasn't a complete 200.
pub(crate) type Warm = Shared<BoxFuture<'static, Option<Arc<Vec<u8>>>>>;

/// Replies kept per session: the playlists and a few segments.
const MAX_WARM: usize = 24;
/// Media segments fetched from the start position on.
const WARM_SEGMENTS: usize = 2;
/// The player starts on a level that leaves this share of the measured speed free (`bandwidth.ts`).
const HEADROOM: f64 = 0.7;
/// Time for connecting and the first byte, on top of the segments' own length.
const START_ALLOWANCE: Duration = Duration::from_secs(2);
/// The longest the warm-up waits to judge a stream; its fetches go on when the player asks.
const MAX_JUDGE: Duration = Duration::from_secs(20);

/// How the warmed segments arrived: within their own playing time (plus a moment to connect), or
/// not. A stream that misses it downloads slower than it plays.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pace {
    /// Seconds of media the warmed segments hold.
    pub media_secs: f64,
    /// Seconds they took, or the time waited when they missed it.
    pub took_secs: f64,
    pub kept_up: bool,
}

fn key(url: &str) -> Option<String> {
    Url::parse(url).ok().map(|u| u.to_string())
}

fn lock(session: &Session) -> std::sync::MutexGuard<'_, HashMap<String, Warm>> {
    session
        .warmed
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The reply fetched (or being fetched) ahead for this address, handed over once: a later ask
/// (a playlist the player reloads, a retried segment) goes to the host for a fresh copy.
pub(crate) fn take(session: &Session, url: &str) -> Option<Warm> {
    lock(session).remove(&key(url)?)
}

/// The body of a whole 200 reply whose length matches what it declared; a cut-off one is `None`.
fn complete_body(reply: &[u8]) -> Option<&[u8]> {
    let split = reply.windows(4).position(|w| w == b"\r\n\r\n")?;
    let head = std::str::from_utf8(&reply[..split]).ok()?;
    let body = &reply[split + 4..];
    if !head.starts_with("HTTP/1.1 200 ") {
        return None;
    }
    let declared = head.lines().find_map(|line| {
        let (name, value) = line.split_once(':')?;
        name.eq_ignore_ascii_case("content-length")
            .then(|| value.trim().parse::<usize>().ok())
            .flatten()
    });
    declared.is_none_or(|len| len == body.len()).then_some(body)
}

/// Starts fetching `url` into the session's store, unless it is there or the store is full.
fn start(entry: &Arc<Entry>, url: &str) -> Option<Warm> {
    let Entry::Stream(session) = &**entry else {
        return None;
    };
    let key = key(url)?;
    let mut warmed = lock(session);
    if let Some(warm) = warmed.get(&key) {
        return Some(warm.clone());
    }
    if warmed.len() >= MAX_WARM {
        return None;
    }
    let held = entry.clone();
    let target = key.clone();
    let reply = async move {
        let Entry::Stream(session) = &*held else {
            return None;
        };
        let mut out = Vec::new();
        super::relay::relay_upstream(&mut out, session, Some(&target), None, false)
            .await
            .ok()?;
        complete_body(&out).is_some().then(|| Arc::new(out))
    }
    .boxed()
    .shared();
    warmed.insert(key, reply.clone());
    Some(reply)
}

async fn text_of(entry: &Arc<Entry>, url: &str) -> Option<String> {
    let reply = start(entry, url)?.await?;
    Some(String::from_utf8_lossy(complete_body(&reply)?).into_owned())
}

/// An HLS tag's attributes; quoted values may hold commas.
fn attributes(line: &str) -> HashMap<String, String> {
    let list = line.split_once(':').map_or("", |(_, rest)| rest);
    let mut out = HashMap::new();
    let mut rest = list;
    while let Some((name, after)) = rest.split_once('=') {
        let (value, next) = if let Some(quoted) = after.strip_prefix('"') {
            let end = quoted.find('"').unwrap_or(quoted.len());
            let tail = quoted.get(end + 1..).unwrap_or_default();
            (&quoted[..end], tail.strip_prefix(',').unwrap_or(tail))
        } else {
            after.split_once(',').unwrap_or((after, ""))
        };
        out.insert(name.trim().to_ascii_uppercase(), value.to_string());
        rest = next;
    }
    out
}

#[derive(Debug, PartialEq)]
struct Variant {
    uri: String,
    bitrate: u64,
    height: u32,
    audio: Option<String>,
}

/// The variants of a multivariant playlist, and its audio renditions as (group, default, uri).
fn variants(text: &str) -> (Vec<Variant>, Vec<(String, bool, String)>) {
    let mut variants = Vec::new();
    let mut audio = Vec::new();
    let mut pending: Option<HashMap<String, String>> = None;
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if line.starts_with("#EXT-X-STREAM-INF") {
            pending = Some(attributes(line));
        } else if line.starts_with("#EXT-X-MEDIA:") {
            let a = attributes(line);
            if a.get("TYPE").map(String::as_str) == Some("AUDIO")
                && let (Some(group), Some(uri)) = (a.get("GROUP-ID"), a.get("URI"))
            {
                let default = a.get("DEFAULT").map(String::as_str) == Some("YES");
                audio.push((group.clone(), default, uri.clone()));
            }
        } else if !line.starts_with('#')
            && let Some(a) = pending.take()
        {
            variants.push(Variant {
                uri: line.to_string(),
                bitrate: a.get("BANDWIDTH").and_then(|b| b.parse().ok()).unwrap_or(0),
                height: a
                    .get("RESOLUTION")
                    .and_then(|r| r.split_once('x'))
                    .and_then(|(_, h)| h.parse().ok())
                    .unwrap_or(0),
                audio: a.get("AUDIO").cloned(),
            });
        }
    }
    (variants, audio)
}

/// The variant the player starts on, by the same rule as `startLevelFor` in `bandwidth.ts`.
fn start_variant(
    variants: &[Variant],
    max_height: u32,
    bandwidth: Option<u64>,
) -> Option<&Variant> {
    let within: Vec<&Variant> = variants.iter().filter(|v| v.height <= max_height).collect();
    let pool = if within.is_empty() {
        variants.iter().collect()
    } else {
        within
    };
    #[allow(clippy::cast_precision_loss)] // Bit rates are far below 2^52.
    let affordable: Vec<&Variant> = bandwidth.map_or_else(Vec::new, |bps| {
        pool.iter()
            .copied()
            .filter(|v| v.bitrate as f64 <= bps as f64 * HEADROOM)
            .collect()
    });
    if affordable.is_empty() {
        pool.into_iter().min_by_key(|v| v.bitrate)
    } else {
        affordable.into_iter().max_by_key(|v| (v.height, v.bitrate))
    }
}

/// What the player fetches from a media playlist to start at `start_sec`: the init section, the
/// key and the segments from there, and the seconds of media those segments hold. Byte-range
/// segments are asked for in pieces and are skipped.
fn start_of(text: &str, start_sec: f64) -> (Vec<String>, f64) {
    let mut media_secs = 0.0;
    let mut map: Option<String> = None;
    let mut key: Option<String> = None;
    let mut at = 0.0;
    let mut duration: Option<f64> = None;
    let mut ranged = false;
    let mut segments = Vec::new();
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if line.starts_with("#EXT-X-MAP:") {
            map = attributes(line).get("URI").cloned();
        } else if line.starts_with("#EXT-X-KEY:") {
            let a = attributes(line);
            key = (a.get("METHOD").map(String::as_str) != Some("NONE"))
                .then(|| a.get("URI").cloned())
                .flatten();
        } else if line.starts_with("#EXT-X-BYTERANGE") {
            ranged = true;
        } else if let Some(rest) = line.strip_prefix("#EXTINF:") {
            duration = rest.split(',').next().and_then(|d| d.trim().parse().ok());
        } else if !line.starts_with('#') {
            let length = duration.take().unwrap_or(0.0);
            let reaches = at + length > start_sec;
            at += length;
            if std::mem::take(&mut ranged) || !reaches {
                continue;
            }
            if segments.is_empty() {
                segments.extend(map.clone());
                segments.extend(key.clone());
            }
            segments.push(line.to_string());
            media_secs += length.max(0.0);
            if segments.len()
                >= WARM_SEGMENTS + usize::from(map.is_some()) + usize::from(key.is_some())
            {
                break;
            }
        }
    }
    (segments, media_secs)
}

/// How long to give segments holding `media_secs` of media before calling them slow.
fn judge_within(media_secs: f64) -> Duration {
    Duration::try_from_secs_f64(media_secs.max(0.0))
        .unwrap_or(MAX_JUDGE)
        .saturating_add(START_ALLOWANCE)
        .min(MAX_JUDGE)
}

/// Warms the start of one media playlist and times it. A stream that misses its time is left
/// paused, not cancelled: the player picks its fetches up if it plays the stream after all.
async fn warm_media(entry: &Arc<Entry>, url: &str, start_sec: f64) -> Option<Pace> {
    let text = text_of(entry, url).await?;
    let (uris, media_secs) = start_of(&text, start_sec);
    let fetches: Vec<Warm> = uris.iter().filter_map(|uri| start(entry, uri)).collect();
    let all = futures_util::future::join_all(fetches);
    if media_secs <= 0.0 {
        all.await;
        return None;
    }
    let started = Instant::now();
    let within = judge_within(media_secs);
    match tokio::time::timeout(within, all).await {
        Ok(replies) => replies.iter().all(Option::is_some).then(|| Pace {
            media_secs,
            took_secs: started.elapsed().as_secs_f64(),
            kept_up: true,
        }),
        Err(_) => Some(Pace {
            media_secs,
            took_secs: within.as_secs_f64(),
            kept_up: false,
        }),
    }
}

/// Fetches what the player will ask for first: the playlists, then the init section, key and first
/// segments of the variant and audio it will start on, from `start_sec`. Returns how the video's
/// segments arrived, when there were any to time.
pub(crate) async fn warm(
    entry: Arc<Entry>,
    start_sec: f64,
    max_height: u32,
    bandwidth: Option<u64>,
) -> Option<Pace> {
    let Entry::Stream(session) = &*entry else {
        return None;
    };
    let url = session.url.clone();
    let text = text_of(&entry, &url).await?;
    if !text.contains("#EXT-X-STREAM-INF") {
        if text.contains("#EXTINF") {
            return warm_media(&entry, &url, start_sec).await;
        }
        return None;
    }
    let (variants, audio) = variants(&text);
    let variant = start_variant(&variants, max_height, bandwidth)?;
    let rendition = variant.audio.as_ref().and_then(|group| {
        let in_group: Vec<_> = audio.iter().filter(|(g, _, _)| g == group).collect();
        in_group
            .iter()
            .find(|(_, default, _)| *default)
            .or_else(|| in_group.first())
            .map(|(_, _, uri)| uri.clone())
    });
    let video = warm_media(&entry, &variant.uri, start_sec);
    match rendition {
        Some(audio) => {
            futures_util::future::join(video, warm_media(&entry, &audio, start_sec))
                .await
                .0
        }
        None => video.await,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MASTER: &str = "#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"English, main\",DEFAULT=YES,URI=\"https://c.tld/en.m3u8\"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"Deutsch\",DEFAULT=NO,URI=\"https://c.tld/de.m3u8\"
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,AUDIO=\"a\"
https://c.tld/360.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720,CODECS=\"avc1.64001f,mp4a.40.2\",AUDIO=\"a\"
https://c.tld/720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080,AUDIO=\"a\"
https://c.tld/1080.m3u8
";

    #[test]
    fn reads_variants_and_audio_with_quoted_commas() {
        let (variants, audio) = variants(MASTER);
        assert_eq!(variants.len(), 3);
        assert_eq!(variants[1].height, 720);
        assert_eq!(variants[1].audio.as_deref(), Some("a"));
        assert_eq!(audio[0], ("a".into(), true, "https://c.tld/en.m3u8".into()));
    }

    #[test]
    fn starts_where_the_player_does() {
        let (variants, _) = variants(MASTER);
        // Nothing measured yet: the lightest within the cap.
        assert_eq!(start_variant(&variants, 1080, None).unwrap().height, 360);
        // 5 Mb/s with headroom carries 720p, not 1080p.
        assert_eq!(
            start_variant(&variants, 1080, Some(5_000_000))
                .unwrap()
                .height,
            720
        );
        assert_eq!(
            start_variant(&variants, 720, Some(50_000_000))
                .unwrap()
                .height,
            720
        );
    }

    #[test]
    fn picks_the_segments_from_the_start_position() {
        let media = "#EXTM3U
#EXT-X-MAP:URI=\"https://c.tld/init.mp4\"
#EXT-X-KEY:METHOD=AES-128,URI=\"https://c.tld/key\"
#EXTINF:6.0,
https://c.tld/s0.m4s
#EXTINF:6.0,
https://c.tld/s1.m4s
#EXTINF:6.0,
https://c.tld/s2.m4s
#EXTINF:6.0,
https://c.tld/s3.m4s
";
        let (picked, media_secs) = start_of(media, 7.0);
        assert_eq!(
            picked,
            [
                "https://c.tld/init.mp4",
                "https://c.tld/key",
                "https://c.tld/s1.m4s",
                "https://c.tld/s2.m4s"
            ]
        );
        assert!((media_secs - 12.0).abs() < 1e-9);
        assert_eq!(start_of(media, 0.0).0[2], "https://c.tld/s0.m4s");
    }

    #[test]
    fn a_stream_gets_its_segments_playing_time_to_arrive() {
        assert_eq!(judge_within(6.0), Duration::from_secs(8));
        assert_eq!(judge_within(60.0), MAX_JUDGE);
        assert_eq!(judge_within(f64::NAN), START_ALLOWANCE);
        assert_eq!(judge_within(-1.0), START_ALLOWANCE);
    }

    #[test]
    fn keeps_only_whole_replies() {
        assert_eq!(
            complete_body(b"HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\nabc"),
            Some(b"abc".as_slice())
        );
        assert_eq!(
            complete_body(b"HTTP/1.1 200 OK\r\nContent-Length: 9\r\n\r\nabc"),
            None
        );
        assert_eq!(complete_body(b"HTTP/1.1 404 Not Found\r\n\r\n"), None);
    }

    mod hostile {
        use proptest::prelude::*;

        use super::super::*;
        use crate::media_ext::fuzz_support::{finishes, playlist_text};

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(256))]

            #[test]
            fn playlists_never_panic_or_hang(text in playlist_text(), start in -1e6f64..1e9, cap in 0u32..5000, bps in proptest::option::of(any::<u64>())) {
                finishes(move || {
                    let (variants, _) = variants(&text);
                    let _ = start_variant(&variants, cap, bps);
                    let (picked, _) = start_of(&text, start);
                    assert!(picked.len() <= WARM_SEGMENTS + 2);
                });
            }

            #[test]
            fn attribute_lists_never_panic(line in any::<String>()) {
                finishes(move || attributes(&line).len());
            }

            #[test]
            fn replies_are_read_safely(reply in prop::collection::vec(any::<u8>(), 0..512)) {
                finishes(move || complete_body(&reply).map(<[u8]>::len));
            }
        }
    }
}
