//! `YouTube`'s VP9 on an iPhone. It comes as `WebM`, which `AVPlayer` refuses, while it plays the same
//! frames in fragmented MP4 over HLS once the decoder is registered (`ios_device.rs`). The proxy
//! rewrites each stretch between two seek points when the player asks for it, with the Matroska
//! remuxer Movies & TV already has (`media_ext/playback/mkv`); only bytes the player reaches are
//! fetched, so starting, seeking and skipping cost no more than with a stream that is MP4 already.
//!
//! Compiled for iOS and for tests (see ios-codecs.py).

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::commands::downloads::muxer::vp9::Vp9Config;
use crate::media_ext::playback::mkv::{self, Remuxer, Source, Wants};

/// Where the proxy serves the parts: `/vp9/<token>/<part>`.
pub const ROUTE: &str = "/vp9/";
/// How long a stream nobody asks for is kept: as long as the links behind it last.
const KEEP: Duration = Duration::from_secs(6 * 3600);
/// The most streams held at once; a video's whole ladder is up to ten. The one asked for longest ago goes.
const MAX_STREAMS: usize = 32;
const READ_TIMEOUT: Duration = Duration::from_secs(30);

/// Reads the `WebM` through this app's own proxy, which holds the links and swaps refused ones.
struct Loopback(String);

/// The first read of a file. What it needs from the head is a few hundred bytes, and the seek index is
/// fetched by its own address when it lies further on.
const HEAD_BYTES: u64 = 64 * 1024;

impl Source for Loopback {
    async fn read(&self, start: u64, end: u64) -> Result<(Vec<u8>, Option<u64>), String> {
        static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
        let end = if start == 0 { end.min(HEAD_BYTES - 1) } else { end };
        let response = CLIENT
            .get_or_init(reqwest::Client::new)
            .get(&self.0)
            .header("Range", format!("bytes={start}-{end}"))
            .timeout(READ_TIMEOUT)
            .send()
            .await
            .map_err(|error| error.to_string())?;
        let status = response.status().as_u16();
        if status != 206 {
            return Err(format!("the stream answered {status} to a range"));
        }
        let total = response
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.rsplit('/').next())
            .and_then(|total| total.parse().ok());
        let body = response.bytes().await.map_err(|error| error.to_string())?;
        Ok((body.to_vec(), total))
    }
}

struct Stream {
    source: Loopback,
    remuxer: Remuxer,
    used_at: Mutex<Instant>,
}

impl Stream {
    fn idle(&self) -> Duration {
        self.used_at.lock().map_or(Duration::MAX, |at| at.elapsed())
    }
}

/// A stream ready to play: its media playlist's proxy path and its RFC 6381 codecs string.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Prepared {
    pub playlist: String,
    pub codecs: String,
}

fn streams() -> &'static Mutex<HashMap<String, Arc<Stream>>> {
    static STREAMS: OnceLock<Mutex<HashMap<String, Arc<Stream>>>> = OnceLock::new();
    STREAMS.get_or_init(Mutex::default)
}

/// The lowest VP9 level that covers a picture size and frame rate (the VP9 levels table). `YouTube`
/// calls its SDR streams just "vp9", and `AVPlayer` judges a stream by the full string.
fn level(width: u32, height: u32, fps: u64) -> u8 {
    const LEVELS: [(u8, u64, u64); 13] = [
        (10, 829_440, 36_864),
        (11, 2_764_800, 73_728),
        (20, 4_608_000, 122_880),
        (21, 9_216_000, 245_760),
        (30, 20_736_000, 552_960),
        (31, 36_864_000, 983_040),
        (40, 83_558_400, 2_228_224),
        (41, 160_432_128, 2_228_224),
        (50, 311_951_360, 8_912_896),
        (51, 588_251_136, 8_912_896),
        (52, 1_176_502_272, 8_912_896),
        (60, 1_176_502_272, 35_651_584),
        (61, 2_353_004_544, 35_651_584),
    ];
    let picture = u64::from(width) * u64::from(height);
    let rate = picture * fps.max(1);
    LEVELS
        .iter()
        .find(|(_, max_rate, max_picture)| rate <= *max_rate && picture <= *max_picture)
        .map_or(62, |(level, ..)| *level)
}

fn config(mime_type: &str, width: u32, height: u32, fps: u64) -> Vp9Config {
    let mut config = Vp9Config::resolve(mime_type, None);
    if !mime_type.contains("vp09") {
        config.level = level(width, height, fps);
        // YouTube's short name for HDR: 10 bit, BT.2020 colors, and nearly always the PQ curve.
        if mime_type.contains("vp9.2") {
            config.profile = 2;
            config.bit_depth = 10;
            config.colour_primaries = 9;
            config.transfer_characteristics = 16;
            config.matrix_coefficients = 9;
        }
    }
    config
}

fn codecs_string(config: Vp9Config) -> String {
    format!(
        "vp09.{:02}.{:02}.{:02}.{:02}.{:02}.{:02}.{:02}.{:02}",
        config.profile,
        config.level,
        config.bit_depth,
        config.chroma_subsampling,
        config.colour_primaries,
        config.transfer_characteristics,
        config.matrix_coefficients,
        u8::from(config.full_range)
    )
}

async fn open<S: Source>(source: &S, mime_type: &str, fps: u64) -> Result<(Remuxer, String), String> {
    let wants = Wants {
        vp9: true,
        ..Wants::default()
    };
    let mut probe = mkv::probe(source, &wants)
        .await
        .map_err(|error| error.to_string())?;
    let chosen = probe.choice.video;
    let track = probe
        .layout
        .tracks
        .iter_mut()
        .find(|track| track.number == chosen)
        .ok_or("no video track")?;
    let config = config(mime_type, track.width, track.height, fps);
    track.private = config.box_payload();
    // YouTube's files leave the frame duration out; the last frame of a segment needs it.
    if track.default_duration_ns.is_none() {
        track.default_duration_ns = Some(1_000_000_000 / fps.max(1));
    }
    let remuxer = Remuxer::prepare(source, probe)
        .await
        .map_err(|error| error.to_string())?;
    Ok((remuxer, codecs_string(config)))
}

/// Leaves at most `keep` entries in `held`, those with the shortest `idle` time.
fn drop_idlest<T>(held: &mut HashMap<String, T>, keep: usize, idle: impl Fn(&T) -> Duration) {
    while held.len() > keep {
        let Some(idlest) = held.iter().max_by_key(|(_, item)| idle(item)).map(|(key, _)| key.clone()) else {
            return;
        };
        held.remove(&idlest);
    }
}

/// Reads the head of the `WebM` at `local_url` and serves it as HLS from this proxy.
pub async fn prepare(local_url: &str, mime_type: &str, fps: u64) -> Result<Prepared, String> {
    let source = Loopback(local_url.to_string());
    let (remuxer, codecs) = open(&source, mime_type, fps).await?;
    let token = uuid::Uuid::new_v4().to_string();
    let playlist = format!("{ROUTE}{token}/index.m3u8");
    let mut streams = streams().lock().map_err(|_| "the stream list is poisoned")?;
    streams.retain(|_, stream| stream.idle() < KEEP);
    drop_idlest(&mut streams, MAX_STREAMS - 1, |stream| stream.idle());
    streams.insert(
        token,
        Arc::new(Stream {
            source,
            remuxer,
            used_at: Mutex::new(Instant::now()),
        }),
    );
    Ok(Prepared { playlist, codecs })
}

/// How a segment opens (`styp`), sent before its frames are there. A 4K segment can take longer to fetch
/// than the few seconds `AVPlayer` waits for a first byte, after which it would ask for all of it again.
pub const SEGMENT_START: [u8; 24] = *b"\0\0\0\x18stypmsdh\0\0\0\0msdhmsix";

/// Whether `path` is a segment, which is answered at once and filled in when it is ready.
pub fn is_segment(path: &str) -> bool {
    path.starts_with(ROUTE) && path.ends_with(".m4s")
}

fn segment_index(part: &str) -> Option<usize> {
    part.strip_prefix("seg-")?.strip_suffix(".m4s")?.parse().ok()
}

async fn part_of<S: Source>(
    remuxer: &Remuxer,
    source: &S,
    part: &str,
) -> Result<(&'static str, Vec<u8>), (u16, String)> {
    match part {
        "index.m3u8" => Ok((
            "application/vnd.apple.mpegurl",
            remuxer.playlist(str::to_string).into_bytes(),
        )),
        "init.mp4" => Ok(("video/mp4", remuxer.init().to_vec())),
        _ => {
            let index = segment_index(part)
                .filter(|index| *index < remuxer.segment_count())
                .ok_or((404, "No such part".to_string()))?;
            remuxer
                .segment(source, index)
                .await
                .map(|bytes| ("video/mp4", bytes))
                .map_err(|why| (502, why))
        }
    }
}

/// One part of a prepared stream (its content type and bytes), or the status and reason it can't be had.
pub async fn part(path: &str) -> Result<(&'static str, Vec<u8>), (u16, String)> {
    let gone = || (404, "Unknown VP9 stream".to_string());
    let (token, part) = path
        .strip_prefix(ROUTE)
        .and_then(|rest| rest.split_once('/'))
        .ok_or_else(gone)?;
    let stream = streams()
        .lock()
        .ok()
        .and_then(|streams| streams.get(token).cloned())
        .ok_or_else(gone)?;
    if let Ok(mut used_at) = stream.used_at.lock() {
        *used_at = Instant::now();
    }
    part_of(&stream.remuxer, &stream.source, part).await
}

#[cfg(test)]
mod tests {
    use std::future::Future;

    use super::*;
    use crate::media_ext::playback::mkv::blocks::tests::{cluster, simple_block};
    use crate::media_ext::playback::mkv::ebml::write::{element, master, uint};

    struct Memory(Vec<u8>);

    impl Source for Memory {
        fn read(
            &self,
            start: u64,
            end: u64,
        ) -> impl Future<Output = Result<(Vec<u8>, Option<u64>), String>> + Send {
            let length = self.0.len();
            let start = usize::try_from(start).unwrap().min(length);
            let end = usize::try_from(end + 1).unwrap().min(length);
            std::future::ready(Ok((self.0[start..end].to_vec(), Some(length as u64))))
        }
    }

    /// A `WebM` laid out as `YouTube` lays them out: one VP9 track without private data or a frame
    /// duration, the seek index before the clusters, and a cluster per five seconds at 10 fps.
    fn webm(clusters: u64) -> Vec<u8> {
        let media: Vec<Vec<u8>> = (0..clusters)
            .map(|index| {
                let blocks: Vec<Vec<u8>> = (0..50i16)
                    .map(|frame| simple_block(1, frame * 100, frame == 0, &[u8::try_from(frame).unwrap(); 7]))
                    .collect();
                cluster(index * 5000, &blocks)
            })
            .collect();
        let duration = f64::from(u32::try_from(clusters * 5000).unwrap());
        let info = master(
            0x1549_A966,
            &[uint(0x2A_D7B1, 1_000_000), element(0x4489, &duration.to_be_bytes())],
        );
        let tracks = master(
            0x1654_AE6B,
            &[master(
                0xAE,
                &[
                    uint(0xD7, 1),
                    uint(0x83, 1),
                    element(0x86, b"V_VP9"),
                    master(0xE0, &[uint(0xB0, 2560), uint(0xBA, 1440)]),
                ],
            )],
        );
        let mut positions = vec![0u64; media.len()];
        loop {
            let points: Vec<Vec<u8>> = positions
                .iter()
                .zip(0u64..)
                .map(|(&at, index)| {
                    master(
                        0xBB,
                        &[
                            uint(0xB3, index * 5000),
                            master(0xB7, &[uint(0xF7, 1), uint(0xF1, at)]),
                        ],
                    )
                })
                .collect();
            let cues = master(0x1C53_BB6B, &points);
            let mut at = (info.len() + tracks.len() + cues.len()) as u64;
            let next: Vec<u64> = media
                .iter()
                .map(|cluster| {
                    let here = at;
                    at += cluster.len() as u64;
                    here
                })
                .collect();
            if next == positions {
                let body = [info.clone(), tracks.clone(), cues, media.concat()].concat();
                let mut file = master(0x1A45_DFA3, &[element(0x4282, b"webm")]);
                file.extend(element(0x1853_8067, &body));
                return file;
            }
            positions = next;
        }
    }

    fn u32_at(bytes: &[u8], at: usize) -> u32 {
        u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap())
    }

    fn position(bytes: &[u8], kind: &[u8; 4]) -> usize {
        bytes.windows(4).position(|window| window == kind).unwrap()
    }

    #[tokio::test]
    async fn a_webm_becomes_an_init_segment_and_fragments() {
        let source = Memory(webm(3));
        let (remuxer, codecs) = open(&source, r#"video/webm; codecs="vp9""#, 10).await.unwrap();
        assert_eq!(codecs, "vp09.00.50.08.01.01.01.01.00");

        let (kind, playlist) = part_of(&remuxer, &source, "index.m3u8").await.unwrap();
        assert_eq!(kind, "application/vnd.apple.mpegurl");
        let playlist = String::from_utf8(playlist).unwrap();
        assert!(playlist.contains("#EXT-X-MAP:URI=\"init.mp4\""));
        assert_eq!(playlist.matches("#EXTINF:5.000,").count(), 3);

        let (_, init) = part_of(&remuxer, &source, "init.mp4").await.unwrap();
        let entry = position(&init, b"vp09");
        // Width and height in the sample entry, then a version 1 `vpcC`: profile 0, level 5.0, 8 bit 4:2:0.
        assert_eq!(&init[entry + 28..entry + 32], &[0x0A, 0x00, 0x05, 0xA0]);
        let vpcc = position(&init, b"vpcC");
        assert_eq!(&init[vpcc + 4..vpcc + 11], &[1, 0, 0, 0, 0, 50, 0x82]);

        let (_, fragment) = part_of(&remuxer, &source, "seg-1.m4s").await.unwrap();
        assert_eq!(&fragment[4..8], b"moof");
        // The second segment starts at 5 s exactly: VP9 needs no room for reordering, and a shift
        // would put the picture behind the separate audio.
        let tfdt = position(&fragment, b"tfdt");
        assert_eq!(u32_at(&fragment, tfdt + 12), 5 * 90_000);
        let trun = position(&fragment, b"trun");
        assert_eq!(u32_at(&fragment, trun + 8), 50);
        let first = trun + 16;
        assert_eq!(u32_at(&fragment, first), 9000);
        assert_eq!(u32_at(&fragment, first + 4), 7);
        assert_eq!(u32_at(&fragment, first + 12), 0);
        // The last frame has no next one to measure against: the stream's frame rate sets it.
        assert_eq!(u32_at(&fragment, first + 49 * 16), 9000);
        let mdat = position(&fragment, b"mdat");
        assert_eq!(fragment.len() - (mdat + 4), 50 * 7);
    }

    #[test]
    fn only_segments_are_answered_before_they_are_ready() {
        assert!(is_segment("/vp9/token/seg-3.m4s"));
        assert!(!is_segment("/vp9/token/init.mp4"));
        assert!(!is_segment("/vp9/token/index.m3u8"));
        assert_eq!(u32_at(&SEGMENT_START, 0) as usize, SEGMENT_START.len());
        assert_eq!(&SEGMENT_START[4..8], b"styp");
    }

    #[tokio::test]
    async fn a_part_past_the_end_is_not_found() {
        let source = Memory(webm(2));
        let (remuxer, _) = open(&source, r#"video/webm; codecs="vp9""#, 10).await.unwrap();
        for part in ["seg-2.m4s", "seg-x.m4s", "other"] {
            assert_eq!(part_of(&remuxer, &source, part).await.unwrap_err().0, 404);
        }
        assert_eq!(part("/vp9/unknown/index.m3u8").await.unwrap_err().0, 404);
    }

    #[test]
    fn the_streams_idle_longest_make_room() {
        let mut held: HashMap<String, u64> = (0..5).map(|age| (format!("s{age}"), age)).collect();
        drop_idlest(&mut held, 2, |age| Duration::from_secs(*age));
        let mut left: Vec<_> = held.into_keys().collect();
        left.sort();
        assert_eq!(left, ["s0", "s1"]);
    }

    #[test]
    fn a_full_codecs_string_is_kept_and_a_short_one_gets_its_level() {
        let hdr = config(r#"video/webm; codecs="vp09.02.51.10.01.09.16.09.00""#, 3840, 2160, 60);
        assert_eq!(codecs_string(hdr), "vp09.02.51.10.01.09.16.09.00");
        let short_hdr = config(r#"video/webm; codecs="vp9.2""#, 3840, 2160, 60);
        assert_eq!(codecs_string(short_hdr), "vp09.02.51.10.01.09.16.09.00");
        assert_eq!(level(1920, 1080, 30), 40);
        assert_eq!(level(1920, 1080, 60), 41);
        assert_eq!(level(2560, 1440, 60), 50);
        assert_eq!(level(3840, 2160, 30), 50);
        assert_eq!(level(3840, 2160, 60), 51);
        assert_eq!(level(7680, 4320, 60), 61);
    }
}
