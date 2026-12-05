//! Builds the saved file: one init section, then one fragment per video segment holding that
//! segment's video and the audio up to its end, and an `mfra` index so other players can seek.
//! Times are moved to start at zero and kept continuous across discontinuities. The writer only
//! makes bytes; the job appends them and saves [`WriterState`] so a download can resume.

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use super::media::{Format, Parsed, Role, Sample};
use crate::commands::downloads::muxer::boxes::{Payload, container, full_box};
use crate::media_ext::playback::mkv::fmp4::{self, Run, TrackOut};

const VIDEO_ID: u32 = 1;
const AUDIO_ID: u32 = 2;
/// A jump bigger than this between segments is a discontinuity, not a gap to keep.
const DISCONTINUITY_SECS: i64 = 2;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrackState {
    pub timescale: u32,
    /// Added to the input's times.
    pub offset: i64,
    /// The time the next sample should have, once the first was seen.
    pub next: Option<i64>,
    /// Where the samples written to the file end; a resumed download drops what comes before.
    pub flushed: i64,
    pub last_duration: u32,
}

/// Everything needed to carry on appending to a file after a pause or a restart.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct WriterState {
    pub sequence: u32,
    /// Bytes in the file so far.
    pub written: u64,
    pub video: TrackState,
    pub audio: Option<TrackState>,
    /// Each fragment's offset and first video time, for the `mfra` index.
    pub marks: Vec<(u64, i64)>,
    /// Where the file's time zero sits on the stream's own clock, for its subtitles.
    #[serde(default)]
    pub origin_ms: i64,
}

struct Queued {
    sample: Sample,
}

pub struct Writer {
    pub state: WriterState,
    queue: VecDeque<Queued>,
}

fn track_out(id: u32, format: &Format) -> TrackOut {
    TrackOut {
        id,
        video: format.role == Role::Video,
        timescale: format.timescale,
        entry: format.entry.clone(),
        width: format.width,
        height: format.height,
    }
}

/// Seconds as a track's ticks.
fn ticks(secs: f64, timescale: u32) -> i64 {
    #[allow(clippy::cast_possible_truncation)] // Media times are far inside i64.
    let value = (secs * f64::from(timescale)).round() as i64;
    value
}

#[allow(clippy::cast_precision_loss)] // Media times are far below 2^52 ticks.
fn secs(ticks: i64, timescale: u32) -> f64 {
    ticks as f64 / f64::from(timescale.max(1))
}

impl Writer {
    /// A new file: its init section, and the writer that continues it. The first segment's
    /// tracks decide the file's tracks; `duration_ms` is the title's length.
    pub fn start(first: &Parsed, duration_ms: u64) -> Result<(Self, Vec<u8>), String> {
        let video = first
            .video
            .as_ref()
            .ok_or("the stream has no video this player can save")?;
        let mut tracks = vec![track_out(VIDEO_ID, &video.format)];
        if let Some(audio) = &first.audio {
            tracks.push(track_out(AUDIO_ID, &audio.format));
        }
        let init = fmp4::init(&tracks, duration_ms);
        // Both tracks start at the earlier of their first times, so they stay in step.
        let origin = std::iter::once(secs(video.samples[0].dts, video.format.timescale))
            .chain(
                first
                    .audio
                    .as_ref()
                    .and_then(|a| a.samples.first().map(|s| secs(s.dts, a.format.timescale))),
            )
            .fold(f64::INFINITY, f64::min);
        let state = WriterState {
            sequence: 0,
            written: init.len() as u64,
            video: TrackState {
                timescale: video.format.timescale,
                offset: -ticks(origin, video.format.timescale),
                ..TrackState::default()
            },
            audio: first.audio.as_ref().map(|a| TrackState {
                timescale: a.format.timescale,
                offset: -ticks(origin, a.format.timescale),
                ..TrackState::default()
            }),
            marks: Vec::new(),
            #[allow(clippy::cast_possible_truncation)] // Media times are far inside i64.
            origin_ms: (origin * 1000.0).round() as i64,
        };
        Ok((
            Self {
                state,
                queue: VecDeque::new(),
            },
            init,
        ))
    }

    /// Carries on a file from a saved state. Samples before what was written are dropped.
    pub fn resume(mut state: WriterState) -> Self {
        state.video.next = Some(state.video.flushed);
        if let Some(audio) = state.audio.as_mut() {
            audio.next = Some(audio.flushed);
        }
        Self {
            state,
            queue: VecDeque::new(),
        }
    }

    /// Moves samples to the file's time line, fills in durations and drops ones already written.
    fn accept(track: &mut TrackState, samples: Vec<Sample>) -> Vec<Sample> {
        let Some(first) = samples.first() else {
            return Vec::new();
        };
        if let (Some(next), Some(last)) = (track.next, samples.last()) {
            // Only data that lies wholly before or after where the file is a jump of the clock;
            // a segment that ends where the file is was simply fetched again on resume.
            let limit = DISCONTINUITY_SECS * i64::from(track.timescale);
            let (start, end) = (first.dts + track.offset, last.dts + track.offset);
            if start > next + limit || end < next - limit {
                track.offset += next - start;
            }
        }
        let max_gap = 10 * i64::from(track.timescale);
        let times: Vec<i64> = samples.iter().map(|s| s.dts + track.offset).collect();
        let mut out = Vec::with_capacity(samples.len());
        for (n, mut sample) in samples.into_iter().enumerate() {
            let dts = times[n];
            let duration = sample.duration.unwrap_or_else(|| {
                times
                    .get(n + 1)
                    .map(|next| next - dts)
                    .filter(|gap| *gap > 0 && *gap <= max_gap)
                    .and_then(|gap| u32::try_from(gap).ok())
                    .unwrap_or(track.last_duration)
            });
            let duration = if duration == 0 {
                track.last_duration
            } else {
                duration
            };
            if let Some(next) = track.next
                && dts < next - i64::from(duration / 2)
            {
                continue;
            }
            track.last_duration = duration;
            track.next = Some(dts + i64::from(duration));
            sample.dts = dts;
            sample.duration = Some(duration);
            out.push(sample);
        }
        out
    }

    fn run(track: u32, samples: &[Sample]) -> Option<Run> {
        let first = samples.first()?;
        let mut data = Vec::with_capacity(samples.iter().map(|s| s.data.len()).sum());
        let mut out = Vec::with_capacity(samples.len());
        for sample in samples {
            data.extend_from_slice(&sample.data);
            out.push(fmp4::Sample {
                size: u32::try_from(sample.data.len()).ok()?,
                duration: sample.duration.unwrap_or(0),
                offset: sample.cto,
                key: sample.key,
            });
        }
        Some(Run {
            track,
            base: u64::try_from(first.dts.max(0)).ok()?,
            samples: out,
            data,
        })
    }

    /// Takes one segment (and the audio fetched beside it) and returns the fragment to append,
    /// or nothing when the segment held no video (its audio waits for the next one).
    pub fn push(&mut self, parsed: Parsed) -> Option<Vec<u8>> {
        if let (Some(piece), Some(track)) = (parsed.audio, self.state.audio.as_mut()) {
            for sample in Self::accept(track, piece.samples) {
                self.queue.push_back(Queued { sample });
            }
        }
        let video = Self::accept(&mut self.state.video, parsed.video?.samples);
        let last = video.last()?;
        let end = secs(
            last.dts + i64::from(last.duration.unwrap_or(0)),
            self.state.video.timescale,
        );
        let mut audio = Vec::new();
        if let Some(track) = &self.state.audio {
            while let Some(front) = self.queue.front()
                && secs(front.sample.dts, track.timescale) < end
            {
                if let Some(queued) = self.queue.pop_front() {
                    audio.push(queued.sample);
                }
            }
        }
        Some(self.fragment(&video, &audio))
    }

    fn fragment(&mut self, video: &[Sample], audio: &[Sample]) -> Vec<u8> {
        let mut runs = Vec::new();
        if let Some(run) = Self::run(VIDEO_ID, video) {
            runs.push(run);
        }
        if let Some(run) = Self::run(AUDIO_ID, audio) {
            runs.push(run);
        }
        self.state.sequence += 1;
        let bytes = fmp4::fragment(self.state.sequence, &runs);
        if let Some(first) = video.first() {
            self.state.marks.push((self.state.written, first.dts));
        }
        self.state.written += bytes.len() as u64;
        if let Some(last) = video.last() {
            self.state.video.flushed = last.dts + i64::from(last.duration.unwrap_or(0));
        }
        if let (Some(last), Some(track)) = (audio.last(), self.state.audio.as_mut()) {
            track.flushed = last.dts + i64::from(last.duration.unwrap_or(0));
        }
        bytes
    }

    /// The end of the file: audio still waiting, then the `mfra` seek index.
    pub fn finish(&mut self) -> Vec<u8> {
        let audio: Vec<Sample> = self.queue.drain(..).map(|q| q.sample).collect();
        let mut out = if audio.is_empty() {
            Vec::new()
        } else {
            self.fragment(&[], &audio)
        };
        out.extend(self.mfra());
        out
    }

    fn mfra(&self) -> Vec<u8> {
        let mut tfra = Payload::new();
        tfra.u32(VIDEO_ID)
            .u32(0)
            .u32(u32::try_from(self.state.marks.len()).unwrap_or(u32::MAX));
        for &(offset, time) in &self.state.marks {
            tfra.u64(u64::try_from(time.max(0)).unwrap_or(0))
                .u64(offset)
                .u8(1)
                .u8(1)
                .u8(1);
        }
        let tfra = full_box(b"tfra", 1, 0, &tfra.finish());
        // `mfro` holds the whole `mfra` box's size: 8 (header) + tfra + 16 (mfro).
        let total = u32::try_from(8 + tfra.len() + 16).unwrap_or(u32::MAX);
        let mfro = full_box(b"mfro", 0, 0, &total.to_be_bytes());
        container(b"mfra", &[tfra, mfro])
    }

    /// The file's video and audio formats, for the record.
    pub fn has_audio(&self) -> bool {
        self.state.audio.is_some()
    }
}

#[cfg(test)]
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
mod tests {
    use super::*;
    use crate::media_ext::download::fmp4_in;
    use crate::media_ext::download::media::{Codec, Piece};
    use crate::media_ext::playback::mkv::codecs;

    fn video_format() -> Format {
        crate::media_ext::download::media::avc_format(&[1, 0x64, 0, 0x1F, 0xFF, 0xE0, 0], 640, 360)
    }

    fn audio_format() -> Format {
        Format {
            role: Role::Audio,
            codec: Codec::Aac,
            timescale: 48_000,
            entry: codecs::aac_entry(&[0x11, 0x90], 2, 48_000),
            width: 0,
            height: 0,
        }
    }

    /// A 2-second segment: 50 video frames from `video_at` and 94 audio frames from `audio_at`.
    fn segment(video_at: i64, audio_at: i64) -> Parsed {
        Parsed {
            video: Some(Piece {
                format: video_format(),
                samples: (0..50)
                    .map(|n| Sample {
                        dts: video_at + n * 3600,
                        cto: 3600,
                        duration: None,
                        key: n == 0,
                        data: vec![n as u8; 10],
                    })
                    .collect(),
            }),
            audio: Some(Piece {
                format: audio_format(),
                samples: (0..94)
                    .map(|n| Sample {
                        dts: audio_at + n * 1024,
                        cto: 0,
                        duration: Some(1024),
                        key: true,
                        data: vec![7; 4],
                    })
                    .collect(),
            }),
        }
    }

    #[test]
    fn writes_a_file_that_reads_back_from_zero() {
        let first = segment(900_000, 480_000);
        let (mut writer, mut file) = Writer::start(&first, 6000).unwrap();
        file.extend(writer.push(first).unwrap());
        file.extend(
            writer
                .push(segment(900_000 + 180_000, 480_000 + 94 * 1024))
                .unwrap(),
        );
        file.extend(writer.finish());
        let tracks = fmp4_in::init(&file).unwrap();
        assert_eq!(tracks.len(), 2);
        let parts: Vec<_> = fmp4_in::boxes(&file).into_iter().map(|(k, ..)| k).collect();
        assert_eq!(parts.iter().filter(|k| *k == b"moof").count(), 2);
        assert_eq!(parts.last(), Some(b"mfra"));
        let top = fmp4_in::boxes(&file);
        let (moof_at, (_, mdat_at, mdat_len)) = (top[2].1, top[3]);
        let parsed = fmp4_in::segment(&file[moof_at..mdat_at + mdat_len], &tracks).unwrap();
        let video = parsed.video.unwrap().samples;
        assert_eq!(video[0].dts, 0);
        assert_eq!(video[1].dts, 3600);
        // The last frame of the segment takes the frame length before it.
        assert_eq!(video[49].duration, Some(3600));
        assert_eq!(parsed.audio.unwrap().samples[0].dts, 0);
        assert_eq!(writer.state.marks.len(), 2);
        assert_eq!(writer.state.marks[1].1, 180_000);
    }

    #[test]
    fn a_discontinuity_continues_the_time_line() {
        let first = segment(900_000, 480_000);
        let (mut writer, _) = Writer::start(&first, 6000).unwrap();
        writer.push(first);
        // An ad break reset the clock to zero.
        writer.push(segment(0, 0));
        assert_eq!(writer.state.marks[1].1, 180_000);
    }

    #[test]
    fn a_resumed_writer_drops_what_it_already_wrote() {
        let first = segment(900_000, 480_000);
        let (mut writer, _) = Writer::start(&first, 6000).unwrap();
        writer.push(first.clone());
        let saved = writer.state.clone();
        let mut resumed = Writer::resume(saved.clone());
        // The same segment again: nothing new to write.
        assert!(resumed.push(first).is_none_or(|bytes| bytes.len() < 200));
        let mut resumed = Writer::resume(saved);
        let next = resumed
            .push(segment(1_080_000, 480_000 + 94 * 1024))
            .unwrap();
        assert!(next.len() > 500);
        assert_eq!(resumed.state.marks.last().map(|m| m.1), Some(180_000));
    }
}
