//! Clip range trimming for MP4, M4A, and Matroska downloads.
//!
//! Video tracks are aligned backward to the nearest keyframe at or before
//! `start_seconds` so playback starts cleanly without decoding artifacts. Audio
//! tracks are trimmed from that exact video start timestamp so A/V stays in sync.

use std::borrow::Cow;

use super::ilst::{EmbeddedChapter, EmbeddedMetadata};
use super::mp4_writer::{SampleSource, WriterSample, WriterTrack};
use super::{MatroskaPacket, PacketSource, first_presentation_time};

/// A validated `[start_seconds, end_seconds]` clip window.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ClipRange {
    pub start_seconds: f64,
    pub end_seconds: f64,
}

impl ClipRange {
    pub fn new(start_seconds: f64, end_seconds: f64) -> Result<Self, String> {
        if !start_seconds.is_finite() || !end_seconds.is_finite() {
            return Err("Clip start and end times must be finite numbers".to_string());
        }
        if start_seconds < 0.0 {
            return Err("Clip start time cannot be negative".to_string());
        }
        if end_seconds <= start_seconds {
            return Err("Clip end time must be after start time".to_string());
        }
        Ok(Self {
            start_seconds,
            end_seconds,
        })
    }
}

struct OffsetSampleSource<'a> {
    inner: Box<dyn SampleSource + 'a>,
    offset: usize,
}

impl SampleSource for OffsetSampleSource<'_> {
    fn read_sample(&mut self, index: usize, sample: &WriterSample) -> Result<Vec<u8>, String> {
        self.inner.read_sample(self.offset + index, sample)
    }
}

/// Trims an MP4/M4A [`WriterTrack`] to `[start_seconds, end_seconds]`.
///
/// When `align_to_keyframe` is true (video tracks), the start index steps back
/// to the last sync sample at or before `start_seconds`. Returns the trimmed
/// track and the actual start timestamp in seconds.
pub(super) fn trim_writer_track<'a>(
    mut track: WriterTrack<'a>,
    start_seconds: f64,
    end_seconds: f64,
    align_to_keyframe: bool,
) -> Result<(WriterTrack<'a>, f64), String> {
    if track.timescale == 0 {
        return Err("Cannot trim a track with timescale 0".to_string());
    }
    if track.samples.is_empty() {
        return Err("Cannot trim an empty track".to_string());
    }

    let timescale = f64::from(track.timescale);
    let start_ticks = (start_seconds * timescale).round().max(0.0) as i64;
    let end_ticks = (end_seconds * timescale).round().max(0.0) as i64;

    let mut decode_times = Vec::with_capacity(track.samples.len());
    let mut cursor = 0_i64;
    for sample in &track.samples {
        decode_times.push(cursor);
        cursor += i64::from(sample.duration);
    }
    if start_ticks >= cursor {
        return Err("Clip start time is past the end of the track".to_string());
    }

    let raw_start = track
        .samples
        .iter()
        .enumerate()
        .find(|(idx, sample)| decode_times[*idx] + i64::from(sample.duration) > start_ticks)
        .map_or(track.samples.len().saturating_sub(1), |(idx, _)| idx);

    let start_idx = if align_to_keyframe {
        (0..=raw_start)
            .rev()
            .find(|&idx| track.samples[idx].is_sync)
            .unwrap_or(0)
    } else {
        raw_start
    };

    let end_idx = (start_idx + 1..track.samples.len())
        .find(|&idx| decode_times[idx] >= end_ticks)
        .unwrap_or(track.samples.len());

    let actual_start_seconds = decode_times[start_idx] as f64 / timescale;
    let trimmed_samples = track.samples[start_idx..end_idx].to_vec();
    let media_time = first_presentation_time(&trimmed_samples);
    let source = if start_idx == 0 {
        track.source
    } else {
        Box::new(OffsetSampleSource {
            inner: track.source,
            offset: start_idx,
        })
    };

    track.samples = trimmed_samples;
    track.media_time = media_time;
    track.source = source;
    Ok((track, actual_start_seconds))
}

/// Trims a Matroska [`PacketSource`] to `[start_ns, end_ns]`, shifting packet
/// timestamps so the returned stream starts at 0.
///
/// When `align_to_keyframe` is true (video tracks), the clip begins at the last
/// keyframe at or before `start_ns` and returns that anchor timestamp in
/// nanoseconds so audio can be trimmed to match.
pub(super) fn trim_matroska_packets(
    mut source: PacketSource,
    start_ns: i128,
    end_ns: i128,
    align_to_keyframe: bool,
) -> Result<(PacketSource, i128), String> {
    let mut kept: Vec<MatroskaPacket> = Vec::new();
    let mut anchor_ns: Option<i128> = None;

    if align_to_keyframe {
        let mut current_gop: Vec<MatroskaPacket> = Vec::new();
        let mut started = false;

        while let Some(packet) = source.next_packet()? {
            if !started {
                if packet.timestamp_ns <= start_ns {
                    if packet.keyframe {
                        current_gop.clear();
                    }
                    current_gop.push(packet);
                    continue;
                }
                if packet.timestamp_ns >= end_ns && current_gop.is_empty() {
                    break;
                }
                started = true;
                if let Some(first) = current_gop.first() {
                    anchor_ns = Some(first.timestamp_ns);
                    kept.append(&mut current_gop);
                } else {
                    anchor_ns = Some(packet.timestamp_ns);
                }
            }
            if packet.timestamp_ns >= end_ns {
                break;
            }
            kept.push(packet);
        }

        if !started
            && current_gop
                .last()
                .is_some_and(|packet| packet.timestamp_ns == start_ns && packet.timestamp_ns < end_ns)
        {
            anchor_ns = current_gop.first().map(|packet| packet.timestamp_ns);
            kept = current_gop;
        }
    } else {
        while let Some(packet) = source.next_packet()? {
            if packet.timestamp_ns < start_ns {
                continue;
            }
            if packet.timestamp_ns >= end_ns {
                break;
            }
            if anchor_ns.is_none() {
                anchor_ns = Some(start_ns);
            }
            kept.push(packet);
        }
    }

    let anchor = anchor_ns.ok_or_else(|| "Clip range contains no media packets".to_string())?;
    for packet in &mut kept {
        packet.timestamp_ns = (packet.timestamp_ns - anchor).max(0);
    }
    Ok((PacketSource::Buffered(kept.into_iter()), anchor))
}

/// Filters and shifts embedded chapters into the `[actual_start_seconds, end_seconds]`
/// clip window while preserving all other tags and cover art.
pub(super) fn trim_metadata<'a>(
    metadata: Option<&'a EmbeddedMetadata>,
    actual_start_seconds: f64,
    end_seconds: f64,
) -> Option<Cow<'a, EmbeddedMetadata>> {
    let metadata = metadata?;
    if metadata.chapters.is_empty() {
        return Some(Cow::Borrowed(metadata));
    }
    let start_ms = (actual_start_seconds * 1000.0).round().max(0.0) as u64;
    let end_ms = (end_seconds * 1000.0).round().max(0.0) as u64;

    let mut clipped: Vec<EmbeddedChapter> = Vec::new();
    let active_at_start = metadata
        .chapters
        .iter()
        .rfind(|chapter| chapter.start_ms <= start_ms);
    if let Some(chapter) = active_at_start {
        clipped.push(EmbeddedChapter {
            start_ms: 0,
            title: chapter.title.clone(),
        });
    }
    for chapter in &metadata.chapters {
        if chapter.start_ms > start_ms && chapter.start_ms < end_ms {
            clipped.push(EmbeddedChapter {
                start_ms: chapter.start_ms - start_ms,
                title: chapter.title.clone(),
            });
        }
    }

    let mut updated = metadata.clone();
    updated.chapters = clipped;
    Some(Cow::Owned(updated))
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicBool;

    use super::*;
    use crate::commands::downloads::muxer::mp4_writer;

    struct IndexSource;
    impl SampleSource for IndexSource {
        fn read_sample(&mut self, index: usize, sample: &WriterSample) -> Result<Vec<u8>, String> {
            Ok(vec![u8::try_from(index % 251).unwrap_or(0); sample.size as usize])
        }
    }

    fn make_track(count: usize, duration: u32, timescale: u32, keyframe_every: usize) -> WriterTrack<'static> {
        let samples = (0..count)
            .map(|idx| WriterSample {
                size: 16,
                duration,
                composition_offset: 0,
                is_sync: keyframe_every > 0 && idx % keyframe_every == 0,
            })
            .collect();
        WriterTrack {
            role: mp4_writer::TrackRole::Video {
                width: 1280,
                height: 720,
            },
            timescale,
            sample_entry: mp4_writer::tests::video_track(vec![]).sample_entry,
            samples,
            media_time: None,
            source: Box::new(IndexSource),
        }
    }

    #[test]
    fn clip_range_validates_bounds() {
        assert!(ClipRange::new(0.0, 10.0).is_ok());
        assert!(ClipRange::new(-1.0, 5.0).is_err());
        assert!(ClipRange::new(5.0, 5.0).is_err());
        assert!(ClipRange::new(6.0, 5.0).is_err());
        assert!(ClipRange::new(f64::NAN, 5.0).is_err());
        assert!(ClipRange::new(0.0, f64::INFINITY).is_err());
    }

    #[test]
    fn trim_writer_track_aligns_video_to_keyframe_and_syncs_audio() {
        // 100 samples at 10 fps (duration=100, timescale=1000 => 0.1s/frame, 10s total)
        // Keyframes every 10 frames (0.0s, 1.0s, 2.0s, ...)
        let video = make_track(100, 100, 1000, 10);
        let (mut trimmed_video, actual_start) = trim_writer_track(video, 1.5, 3.5, true).unwrap();
        assert!((actual_start - 1.0).abs() < 1e-6);
        assert_eq!(trimmed_video.samples.len(), 25); // 1.0s .. 3.5s => 25 frames
        assert!(trimmed_video.samples[0].is_sync);
        // Sample 0 of trimmed track reads original index 10.
        let bytes = trimmed_video
            .source
            .read_sample(0, &trimmed_video.samples[0])
            .unwrap();
        assert_eq!(bytes[0], 10);

        // Audio synced to actual_start = 1.0s (no keyframe alignment).
        let audio = make_track(100, 100, 1000, 1);
        let (trimmed_audio, audio_start) = trim_writer_track(audio, actual_start, 3.5, false).unwrap();
        assert!((audio_start - 1.0).abs() < 1e-6);
        assert_eq!(trimmed_audio.samples.len(), 25);
    }

    #[test]
    fn trimmed_mp4_roundtrips_through_writer_and_validator() {
        let path = super::super::scratch_file("clip-mp4", "mp4");
        let video = make_track(100, 100, 1000, 10);
        let (trimmed, actual_start) = trim_writer_track(video, 2.3, 5.0, true).unwrap();
        assert!((actual_start - 2.0).abs() < 1e-6);
        mp4_writer::write_mp4(
            &path,
            vec![trimmed],
            &mp4_writer::tests::options(),
            &AtomicBool::new(false),
        )
        .expect("writes clipped mp4");
        crate::commands::downloads::muxer::validate::validate_mp4(
            &path,
            crate::commands::downloads::muxer::validate::OutputExpectation {
                video: true,
                audio: false,
                duration_seconds: Some(3.0),
            },
        )
        .expect("clipped mp4 validates");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn trim_matroska_packets_aligns_keyframe_and_shifts_timestamps_to_zero() {
        let packets: Vec<MatroskaPacket> = (0..10)
            .map(|i| MatroskaPacket {
                timestamp_ns: i * 1_000_000_000,
                data: vec![i as u8],
                lacing: None,
                invisible: false,
                discardable: false,
                keyframe: i % 3 == 0, // keyframes at 0s, 3s, 6s, 9s
            })
            .collect();
        let (mut source, anchor) = trim_matroska_packets(
            PacketSource::Buffered(packets.into_iter()),
            4_500_000_000,
            7_500_000_000,
            true,
        )
        .unwrap();
        assert_eq!(anchor, 3_000_000_000);
        let mut out = Vec::new();
        while let Some(pkt) = source.next_packet().unwrap() {
            out.push((pkt.timestamp_ns, pkt.data[0], pkt.keyframe));
        }
        assert_eq!(
            out,
            vec![
                (0, 3, true),
                (1_000_000_000, 4, false),
                (2_000_000_000, 5, false),
                (3_000_000_000, 6, true),
                (4_000_000_000, 7, false),
            ]
        );
    }

    #[test]
    fn trim_matroska_packets_rejects_range_past_track_end() {
        let packets: Vec<MatroskaPacket> = (0..10)
            .map(|i| MatroskaPacket {
                timestamp_ns: i * 1_000_000_000,
                data: vec![i as u8],
                lacing: None,
                invisible: false,
                discardable: false,
                keyframe: i % 3 == 0,
            })
            .collect();
        let err = trim_matroska_packets(
            PacketSource::Buffered(packets.clone().into_iter()),
            20_000_000_000,
            25_000_000_000,
            true,
        )
        .err();
        assert_eq!(err.as_deref(), Some("Clip range contains no media packets"));

        // A clip starting right on the final packet's timestamp still succeeds.
        let (mut source, anchor) = trim_matroska_packets(
            PacketSource::Buffered(packets.into_iter()),
            9_000_000_000,
            10_000_000_000,
            true,
        )
        .unwrap();
        assert_eq!(anchor, 9_000_000_000);
        let first = source.next_packet().unwrap().unwrap();
        assert_eq!(first.timestamp_ns, 0);
        assert_eq!(first.data[0], 9);
    }

    #[test]
    fn trim_metadata_filters_and_shifts_chapters() {
        let meta = EmbeddedMetadata {
            chapters: vec![
                EmbeddedChapter {
                    start_ms: 0,
                    title: "Intro".into(),
                },
                EmbeddedChapter {
                    start_ms: 10_000,
                    title: "Part 1".into(),
                },
                EmbeddedChapter {
                    start_ms: 25_000,
                    title: "Part 2".into(),
                },
                EmbeddedChapter {
                    start_ms: 40_000,
                    title: "Outro".into(),
                },
            ],
            ..Default::default()
        };
        let clipped = trim_metadata(Some(&meta), 15.0, 35.0).unwrap();
        assert_eq!(
            clipped.chapters,
            vec![
                EmbeddedChapter {
                    start_ms: 0,
                    title: "Part 1".into(),
                },
                EmbeddedChapter {
                    start_ms: 10_000,
                    title: "Part 2".into(),
                },
            ]
        );
    }
}
