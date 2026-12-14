#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)] // Small test files built by hand.

use super::blocks::tests::{cluster, simple_block};
use super::ebml::write::{element, master, uint};
use super::*;

/// Reads from an in-memory file, as a server answering range requests would.
struct Memory(Vec<u8>);

impl Source for Memory {
    fn read(
        &self,
        start: u64,
        end: u64,
    ) -> impl Future<Output = Result<(Vec<u8>, Option<u64>), String>> + Send {
        let len = self.0.len() as u64;
        let start = start.min(len) as usize;
        let end = (end + 1).min(len) as usize;
        std::future::ready(Ok((self.0[start..end].to_vec(), Some(len))))
    }
}

fn track(number: u64, kind: u64, codec: &str, private: &[u8], extra: Vec<Vec<u8>>) -> Vec<u8> {
    let mut children = vec![
        uint(0xD7, number),
        uint(0x83, kind),
        element(0x86, codec.as_bytes()),
        element(0x63A2, private),
    ];
    children.extend(extra);
    master(0xAE, &children)
}

/// An MKV with 24 fps H.264 (B-frames: decode order I P B) and AAC, one cluster a second, a seek
/// point at every cluster.
fn file(seconds: u64, audio_codec: &str) -> Vec<u8> {
    file_with_tick(seconds, audio_codec, 1_000_000)
}

/// [`file`] with its own nanoseconds per timestamp tick (Matroska's `TimestampScale`).
fn file_with_tick(seconds: u64, audio_codec: &str, tick_ns: u64) -> Vec<u8> {
    let clusters: Vec<Vec<u8>> = (0..seconds)
        .map(|s| {
            let base = s * 1000;
            let mut blocks = Vec::new();
            for frame in 0..24i16 {
                // Decode order I(0) P(2) B(1) ... shown as 0, 83, 42 ms within each group of three.
                let shown = match frame % 3 {
                    0 => frame,
                    1 => frame + 1,
                    _ => frame - 1,
                };
                blocks.push(simple_block(
                    1,
                    shown * 1000 / 24,
                    frame == 0,
                    &[frame as u8; 10],
                ));
            }
            for frame in 0..47i16 {
                blocks.push(simple_block(2, frame * 21, true, &[0xAA; 6]));
            }
            cluster(base, &blocks)
        })
        .collect();
    let ebml = master(0x1A45_DFA3, &[element(0x4282, b"matroska")]);
    let info = master(
        0x1549_A966,
        &[
            uint(0x2A_D7B1, tick_ns),
            element(0x4489, &((seconds * 1000) as f64).to_be_bytes()),
        ],
    );
    let tracks = master(
        0x1654_AE6B,
        &[
            track(
                1,
                1,
                "V_MPEG4/ISO/AVC",
                &[1, 0x64, 0, 0x1F, 0xFF, 0xE0, 0, 0],
                vec![
                    master(0xE0, &[uint(0xB0, 1280), uint(0xBA, 720)]),
                    uint(0x23_E383, 41_666_667),
                ],
            ),
            track(
                2,
                2,
                audio_codec,
                &[0x11, 0x90],
                vec![
                    element(0x22_B59C, b"jpn"),
                    master(
                        0xE1,
                        &[element(0xB5, &48_000f64.to_be_bytes()), uint(0x9F, 2)],
                    ),
                ],
            ),
        ],
    );
    // Cue positions depend on the cues' own length, so settle them.
    let mut positions = vec![0u64; clusters.len()];
    loop {
        let cues = master(
            0x1C53_BB6B,
            &positions
                .iter()
                .enumerate()
                .map(|(i, &at)| {
                    master(
                        0xBB,
                        &[
                            uint(0xB3, i as u64 * 1000),
                            master(0xB7, &[uint(0xF7, 1), uint(0xF1, at)]),
                        ],
                    )
                })
                .collect::<Vec<_>>(),
        );
        let mut at = (info.len() + tracks.len() + cues.len()) as u64;
        let next: Vec<u64> = clusters
            .iter()
            .map(|c| {
                let here = at;
                at += c.len() as u64;
                here
            })
            .collect();
        if next == positions {
            let body = [info.clone(), tracks.clone(), cues, clusters.concat()].concat();
            let mut out = ebml;
            out.extend(element(0x1853_8067, &body));
            return out;
        }
        positions = next;
    }
}

fn wants() -> Wants {
    Wants {
        audio: vec!["ja".into()],
        ..Wants::default()
    }
}

#[tokio::test]
async fn probes_and_plans_segments_from_the_seek_index() {
    let source = Memory(file(10, "A_AAC"));
    let probe = probe(&source, &wants()).await.unwrap();
    assert_eq!(
        probe.choice,
        Choice {
            video: 1,
            audio: Some(2)
        }
    );
    let segments = segments(&probe).unwrap();
    // A seek point every second, merged into segments of four seconds.
    let seconds: Vec<f64> = segments.iter().map(|s| s.seconds).collect();
    assert_eq!(seconds, [4.0, 4.0, 2.0]);
    assert_eq!(segments.last().unwrap().end, source.0.len() as u64);
}

#[tokio::test]
async fn a_seek_point_past_the_end_is_left_out() {
    let source = Memory(file(10, "A_AAC"));
    let mut probe = probe(&source, &wants()).await.unwrap();
    let mut past = probe.layout.cues[0];
    past.ticks = u64::MAX;
    past.cluster = u64::MAX;
    probe.layout.cues.push(past);
    let segments = segments(&probe).unwrap();
    assert!(segments.iter().all(|s| s.start < s.end));
    assert_eq!(segments.last().unwrap().end, source.0.len() as u64);
}

#[tokio::test]
async fn remuxes_segments_into_fragments() {
    let source = Memory(file(10, "A_AAC"));
    let probe = probe(&source, &wants()).await.unwrap();
    let remux = Remuxer::prepare(&source, probe).await.unwrap();
    assert_eq!(remux.segment_count(), 3);
    assert_eq!(&remux.init()[4..8], b"ftyp");
    let playlist = remux.playlist(|part| format!("?part={part}"));
    assert!(playlist.contains("#EXT-X-MAP:URI=\"?part=init.mp4\""));
    assert!(playlist.contains("#EXTINF:4.000,\n?part=seg-0.m4s"));
    assert!(playlist.ends_with("#EXT-X-ENDLIST\n"));

    let fragment = remux.segment(&source, 1).await.unwrap();
    assert_eq!(&fragment[4..8], b"moof");
    let truns: Vec<usize> = fragment
        .windows(4)
        .enumerate()
        .filter(|(_, w)| *w == b"trun")
        .map(|(i, _)| i)
        .collect();
    assert_eq!(truns.len(), 2);
    let count = |at: usize| u32::from_be_bytes(fragment[at + 8..at + 12].try_into().unwrap());
    // Four seconds: 96 video frames and 188 audio frames.
    assert_eq!((count(truns[0]), count(truns[1])), (96, 188));
    // Decode times start at four seconds; no composition offset is negative.
    let tfdt = fragment.windows(4).position(|w| w == b"tfdt").unwrap();
    let base = u64::from_be_bytes(fragment[tfdt + 8..tfdt + 16].try_into().unwrap());
    assert_eq!(base, 4 * 90_000);
    let samples = &fragment[truns[0] + 16..truns[0] + 16 + 96 * 16];
    let offsets: Vec<i32> = samples
        .chunks(16)
        .map(|s| i32::from_be_bytes(s[12..16].try_into().unwrap()))
        .collect();
    assert!(offsets.iter().all(|&o| o >= 0), "{offsets:?}");
}

#[tokio::test]
async fn files_this_player_cant_show_are_handed_on() {
    let dts = Memory(file(2, "A_DTS"));
    let error = probe(&dts, &wants()).await.unwrap_err();
    assert!(
        matches!(error, Unplayable::Unsupported(ref why) if why.contains("A_DTS")),
        "{error:?}"
    );
    let ac3_off = Memory(file(2, "A_AC3"));
    assert!(matches!(
        probe(&ac3_off, &wants()).await,
        Err(Unplayable::Unsupported(_))
    ));
    let mp4 = Memory(b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00".to_vec());
    assert_eq!(probe(&mp4, &wants()).await.unwrap_err(), Unplayable::Mp4);
    let other = Memory(b"RIFF\x00\x00\x00\x00AVI LIST".to_vec());
    assert!(matches!(
        probe(&other, &wants()).await,
        Err(Unplayable::Unsupported(_))
    ));
}

mod hostile {
    use proptest::prelude::*;

    use super::super::{blocks, codecs, ebml, layout};
    use super::{Memory, file, file_with_tick, wants};
    use crate::media_ext::fuzz_support::finishes;
    use crate::media_ext::playback::mkv::{Remuxer, probe, segments};

    /// A small valid file with bytes changed, cut short or both.
    fn damaged_file() -> impl Strategy<Value = Vec<u8>> {
        let base = file(3, "A_AAC");
        let len = base.len();
        (
            prop::collection::vec((0..len, any::<u8>()), 0..24),
            prop_oneof![Just(len), 0..len],
        )
            .prop_map(move |(flips, cut)| {
                let mut bytes = base.clone();
                for (at, value) in flips {
                    bytes[at] = value;
                }
                bytes.truncate(cut);
                bytes
            })
    }

    /// Probes, plans and remuxes every segment, as playing the whole file would.
    fn play_through(bytes: Vec<u8>) -> usize {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async move {
            let source = Memory(bytes);
            let Ok(found) = probe(&source, &wants()).await else {
                return 0;
            };
            let _ = segments(&found);
            let Ok(remux) = Remuxer::prepare(&source, found).await else {
                return 0;
            };
            let mut played = 0;
            for index in 0..remux.segment_count().min(8) {
                if remux.segment(&source, index).await.is_ok() {
                    played += 1;
                }
            }
            played
        })
    }

    #[test]
    fn times_past_the_end_of_u64_saturate_instead_of_overflowing() {
        // Frame times multiply out past u64::MAX, and the reorder delay is added on top.
        let bytes = file_with_tick(3, "A_AAC", u64::MAX / 2);
        finishes(move || play_through(bytes));
    }

    #[test]
    fn the_harness_plays_an_undamaged_file_through() {
        // Three seconds is one segment; damaged copies start from a file that fully plays.
        assert_eq!(play_through(file(3, "A_AAC")), 1);
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(192))]

        #[test]
        fn raw_bytes_never_panic_or_hang(bytes in prop::collection::vec(any::<u8>(), 0..4096), wanted in prop::collection::vec(any::<u64>(), 0..4)) {
            finishes(move || {
                let _ = ebml::vint(&bytes);
                let _ = ebml::signed_vint(&bytes);
                let _ = ebml::header(&bytes);
                let _ = ebml::children(&bytes);
                let _ = ebml::uint(&bytes);
                let _ = ebml::float(&bytes);
                let _ = ebml::text(&bytes);
                let _ = layout::read_head(&bytes);
                let _ = layout::cues(&bytes);
                let _ = blocks::frames(&bytes, &wanted);
                let _ = codecs::aac_rate(&bytes);
                let _ = codecs::ac3_info(&bytes);
                let _ = codecs::eac3_info(&bytes);
            });
        }

        #[test]
        fn random_files_never_panic_or_hang(bytes in prop::collection::vec(any::<u8>(), 0..8192)) {
            finishes(move || play_through(bytes));
        }

        #[test]
        fn damaged_files_never_panic_or_hang(bytes in damaged_file()) {
            finishes(move || play_through(bytes));
        }
    }
}
