//! MKV files in the built-in player. `WebKit` can't read Matroska, so the proxy reads the file's
//! seek index (`Cues`) and serves it as an HLS playlist of fragmented MP4 segments, each one cut
//! from the clusters between two seek points and rewritten frame by frame. Seeking works because
//! every segment starts at a keyframe the index points to. H.264 and HEVC video with AAC, AC-3 or
//! E-AC-3 audio are carried; anything else (DTS, `TrueHD`, Opus, picture subtitles) is left to an
//! external player.

pub mod blocks;
pub mod codecs;
pub mod ebml;
pub mod fmp4;
pub mod layout;

use std::fmt::Write as _;
use std::future::Future;

use codecs::Codec;
use layout::{HeadError, Layout, Track, TrackKind};

/// The first read: enough for the head of nearly every file.
const HEAD_BYTES: u64 = 512 * 1024;
/// A head bigger than this (fonts attached before the tracks) isn't worth waiting for.
const MAX_HEAD_BYTES: u64 = 8 * 1024 * 1024;
const MAX_CUES_BYTES: u64 = 16 * 1024 * 1024;
/// Seek points closer than this are merged into one segment.
const TARGET_SEGMENT_NS: u64 = 4_000_000_000;
/// One segment is read whole into memory; a 4K remux runs at around 10 MB a second.
const MAX_SEGMENT_BYTES: u64 = 160 * 1024 * 1024;
/// Enough of the first segment to find the first audio frame.
const FIRST_FRAMES_BYTES: u64 = 2 * 1024 * 1024;
const VIDEO_TIMESCALE: u32 = 90_000;
/// Frames of B-frame reordering the timeline makes room for.
const REORDER_FRAMES: u64 = 4;
const MAX_REORDER_NS: u64 = 250_000_000;
const FALLBACK_FRAME_NS: u64 = 41_666_667;

/// Reads byte ranges of the file.
pub trait Source: Send + Sync {
    /// Bytes `start..=end` (fewer at the end of the file), and the file's length when known.
    fn read(
        &self,
        start: u64,
        end: u64,
    ) -> impl Future<Output = Result<(Vec<u8>, Option<u64>), String>> + Send;
}

/// What this device's player decodes, and the audio languages wanted, best first.
#[derive(Debug, Clone, Default)]
pub struct Wants {
    pub hevc: bool,
    pub ac3: bool,
    pub eac3: bool,
    pub audio: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Unplayable {
    /// The file couldn't be read; another try may work.
    Network(String),
    /// This player can't show it; an external one can.
    Unsupported(String),
    /// Named like an MKV but really an MP4, which plays as it is.
    Mp4,
}

impl std::fmt::Display for Unplayable {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(why) | Self::Unsupported(why) => f.write_str(why),
            Self::Mp4 => f.write_str("it is an MP4 file"),
        }
    }
}

/// The tracks the remux carries: one video track and at most one audio track.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Choice {
    pub video: u64,
    pub audio: Option<u64>,
}

/// What a probe found: the file's layout and the tracks chosen from it.
#[derive(Debug, Clone)]
pub struct Probe {
    pub layout: Layout,
    pub choice: Choice,
    pub file_len: Option<u64>,
}

impl Probe {
    fn track(&self, number: u64) -> Option<&Track> {
        self.layout.tracks.iter().find(|t| t.number == number)
    }

    pub fn video(&self) -> Option<&Track> {
        self.track(self.choice.video)
    }

    pub fn audio(&self) -> Option<&Track> {
        self.choice.audio.and_then(|n| self.track(n))
    }
}

fn supported(codec: Option<Codec>, wants: &Wants) -> bool {
    match codec {
        Some(Codec::Avc | Codec::Aac) => true,
        Some(Codec::Hevc) => wants.hevc,
        Some(Codec::Ac3) => wants.ac3,
        Some(Codec::Eac3) => wants.eac3,
        None => false,
    }
}

/// The video and audio tracks to carry, or why the file needs another player.
pub fn choose(layout: &Layout, wants: &Wants) -> Result<Choice, Unplayable> {
    let usable = |t: &Track| !t.encoded && supported(Codec::of(t), wants);
    let videos: Vec<&Track> = layout
        .tracks
        .iter()
        .filter(|t| t.kind == TrackKind::Video)
        .collect();
    let video = videos.iter().find(|t| usable(t)).ok_or_else(|| {
        Unplayable::Unsupported(format!(
            "its video ({}) can't play here",
            videos.first().map_or("none", |t| t.codec.as_str())
        ))
    })?;
    let audios: Vec<&Track> = layout
        .tracks
        .iter()
        .filter(|t| t.kind == TrackKind::Audio)
        .collect();
    let playable: Vec<&Track> = audios.iter().copied().filter(|t| usable(t)).collect();
    if !audios.is_empty() && playable.is_empty() {
        return Err(Unplayable::Unsupported(format!(
            "its audio ({}) can't play here",
            audios[0].codec
        )));
    }
    let language = |t: &Track| {
        t.language
            .as_deref()
            .map(crate::media_ext::language::primary_language)
    };
    let audio = wants
        .audio
        .iter()
        .find_map(|wanted| {
            playable
                .iter()
                .find(|t| language(t).as_deref() == Some(wanted.as_str()))
        })
        .or_else(|| playable.iter().find(|t| t.default))
        .or_else(|| playable.first())
        .map(|t| t.number);
    Ok(Choice {
        video: video.number,
        audio,
    })
}

async fn read_cues<S: Source>(source: &S, layout: &mut Layout) -> Result<(), Unplayable> {
    if !layout.cues.is_empty() {
        return Ok(());
    }
    let at = layout.segment_start
        + layout
            .cues_at
            .ok_or_else(|| Unplayable::Unsupported("it has no seek index".into()))?;
    let (head, _) = source
        .read(at, at + 15)
        .await
        .map_err(Unplayable::Network)?;
    let header = ebml::header(&head)
        .filter(|h| h.id == layout::CUES)
        .ok_or_else(|| Unplayable::Unsupported("its seek index is missing".into()))?;
    let size = header
        .size
        .filter(|&s| s <= MAX_CUES_BYTES)
        .ok_or_else(|| Unplayable::Unsupported("its seek index is too large".into()))?;
    let start = at + header.len as u64;
    let (body, _) = source
        .read(start, start + size - 1)
        .await
        .map_err(Unplayable::Network)?;
    layout.cues = layout::cues(&body);
    if layout.cues.is_empty() {
        return Err(Unplayable::Unsupported("its seek index is empty".into()));
    }
    Ok(())
}

/// Reads an MKV's head and seek index and picks the tracks to carry.
pub async fn probe<S: Source>(source: &S, wants: &Wants) -> Result<Probe, Unplayable> {
    let mut want = HEAD_BYTES;
    let (mut layout, file_len) = loop {
        let (head, file_len) = source
            .read(0, want - 1)
            .await
            .map_err(Unplayable::Network)?;
        match layout::read_head(&head) {
            Ok(layout) => break (layout, file_len),
            Err(HeadError::NotMatroska) if head.get(4..8) == Some(b"ftyp".as_slice()) => {
                return Err(Unplayable::Mp4);
            }
            Err(HeadError::NotMatroska) => {
                return Err(Unplayable::Unsupported("it isn't an MKV file".into()));
            }
            Err(HeadError::NeedMore(end)) => {
                let read_all = (head.len() as u64) < want;
                let next = end.max(want * 2);
                if read_all || next > MAX_HEAD_BYTES {
                    return Err(Unplayable::Unsupported("its header is too large".into()));
                }
                want = next;
            }
        }
    };
    let choice = choose(&layout, wants)?;
    read_cues(source, &mut layout).await?;
    Ok(Probe {
        layout,
        choice,
        file_len,
    })
}

/// A segment of the remuxed stream: the clusters from one seek point to the next.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Segment {
    /// Absolute byte range in the file, end exclusive.
    pub start: u64,
    pub end: u64,
    pub seconds: f64,
}

/// Segments from the seek points: consecutive ones closer than four seconds are merged.
pub fn segments(probe: &Probe) -> Result<Vec<Segment>, Unplayable> {
    let layout = &probe.layout;
    let tick_ns = layout.tick_ns;
    let mut cues: Vec<(u64, u64)> = layout
        .cues
        .iter()
        .filter(|c| c.track == probe.choice.video)
        .map(|c| (c.ticks.saturating_mul(tick_ns), c.cluster))
        .collect();
    if cues.is_empty() {
        cues = layout
            .cues
            .iter()
            .map(|c| (c.ticks.saturating_mul(tick_ns), c.cluster))
            .collect();
    }
    cues.sort_unstable_by_key(|&(_, cluster)| cluster);
    cues.dedup_by_key(|&mut (_, cluster)| cluster);
    let end = layout
        .segment_end
        .or(probe.file_len)
        .ok_or_else(|| Unplayable::Unsupported("its length is unknown".into()))?;
    // A seek point past the file's end is damage, and would end its neighbour there too.
    cues.retain(|&(_, cluster)| layout.segment_start.saturating_add(cluster) < end);
    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        clippy::cast_precision_loss
    )] // Durations are positive and far below f64's exact range.
    let total_ns = layout
        .duration_ticks
        .map_or(0, |d| (d * tick_ns as f64) as u64);
    let mut starts: Vec<(u64, u64)> = Vec::new();
    for (ns, cluster) in cues {
        match starts.last() {
            Some(&(last_ns, _)) if ns < last_ns.saturating_add(TARGET_SEGMENT_NS) => {}
            _ => starts.push((ns, cluster)),
        }
    }
    let mut out = Vec::with_capacity(starts.len());
    for (index, &(ns, cluster)) in starts.iter().enumerate() {
        let (next_ns, next_at) = starts
            .get(index + 1)
            .map_or((total_ns.max(ns.saturating_add(1)), end), |&(n, c)| {
                (n, layout.segment_start.saturating_add(c))
            });
        let start = layout.segment_start.saturating_add(cluster);
        if next_at <= start {
            continue;
        }
        #[allow(clippy::cast_precision_loss)] // Nanoseconds well within f64.
        out.push(Segment {
            start,
            end: next_at,
            seconds: (next_ns.saturating_sub(ns)) as f64 / 1e9,
        });
    }
    if out.is_empty() {
        return Err(Unplayable::Unsupported("its seek index is empty".into()));
    }
    Ok(out)
}

/// The timing of the carried audio: its timescale and samples per frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct AudioTiming {
    timescale: u32,
    samples: u32,
}

/// The audio track's sample entry and timing. The AC-3 family keeps its settings in the frames,
/// so the first one is read from the start of the first segment.
async fn audio_setup<S: Source>(
    source: &S,
    first: &Segment,
    track: &Track,
) -> Result<(Vec<u8>, AudioTiming), Unplayable> {
    Ok(match Codec::of(track) {
        Some(Codec::Aac) => {
            let config = codecs::aac_config(track);
            #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
            // Rates are small.
            let rate = codecs::aac_rate(&config).unwrap_or(track.sample_rate as u32);
            let channels = u16::try_from(track.channels).unwrap_or(2);
            (
                codecs::aac_entry(&config, channels, rate),
                AudioTiming {
                    timescale: rate,
                    samples: 1024,
                },
            )
        }
        codec => {
            let (bytes, _) = source
                .read(
                    first.start,
                    first.start + FIRST_FRAMES_BYTES.min(first.end - first.start) - 1,
                )
                .await
                .map_err(Unplayable::Network)?;
            let frame = blocks::frames(&bytes, &[track.number])
                .into_iter()
                .next()
                .ok_or_else(|| {
                    Unplayable::Unsupported("its audio frames couldn't be read".into())
                })?;
            if codec == Some(Codec::Eac3) {
                let info = codecs::eac3_info(&frame.data).ok_or_else(|| {
                    Unplayable::Unsupported("its E-AC-3 header couldn't be read".into())
                })?;
                (
                    codecs::eac3_entry(&info),
                    AudioTiming {
                        timescale: info.rate,
                        samples: info.samples,
                    },
                )
            } else {
                let info = codecs::ac3_info(&frame.data).ok_or_else(|| {
                    Unplayable::Unsupported("its AC-3 header couldn't be read".into())
                })?;
                (
                    codecs::ac3_entry(&info),
                    AudioTiming {
                        timescale: info.rate,
                        samples: info.samples,
                    },
                )
            }
        }
    })
}

/// A prepared remux: the segments, the init segment, and what the fragments need.
#[derive(Debug, Clone)]
pub struct Remuxer {
    probe: Probe,
    segments: Vec<Segment>,
    init: Vec<u8>,
    audio: Option<AudioTiming>,
    frame_ns: u64,
    reorder_ns: u64,
}

fn to_scale(ns: u64, timescale: u32) -> u64 {
    u64::try_from(u128::from(ns) * u128::from(timescale) / 1_000_000_000).unwrap_or(u64::MAX)
}

impl Remuxer {
    /// Probes the file, plans its segments and builds its init segment.
    pub async fn prepare<S: Source>(source: &S, probe: Probe) -> Result<Self, Unplayable> {
        let segments = segments(&probe)?;
        let video = probe
            .video()
            .ok_or_else(|| Unplayable::Unsupported("no video".into()))?;
        let video_entry = match Codec::of(video) {
            Some(Codec::Hevc) => codecs::hevc_entry(video),
            _ => codecs::avc_entry(video),
        };
        let mut tracks = vec![fmp4::TrackOut {
            id: 1,
            video: true,
            timescale: VIDEO_TIMESCALE,
            entry: video_entry,
            width: video.width,
            height: video.height,
        }];
        let mut audio = None;
        if let Some(track) = probe.audio() {
            let (entry, timing) = audio_setup(source, &segments[0], track).await?;
            tracks.push(fmp4::TrackOut {
                id: 2,
                video: false,
                timescale: timing.timescale,
                entry,
                width: 0,
                height: 0,
            });
            audio = Some(timing);
        }
        let layout = &probe.layout;
        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            clippy::cast_precision_loss
        )] // Durations are positive and far below f64's exact range.
        let duration_ms = layout
            .duration_ticks
            .map_or(0, |d| (d * layout.tick_ns as f64 / 1e6) as u64);
        let frame_ns = video
            .default_duration_ns
            .filter(|&d| d > 0)
            .unwrap_or(FALLBACK_FRAME_NS);
        Ok(Self {
            init: fmp4::init(&tracks, duration_ms),
            reorder_ns: frame_ns.saturating_mul(REORDER_FRAMES).min(MAX_REORDER_NS),
            frame_ns,
            audio,
            segments,
            probe,
        })
    }

    pub fn init(&self) -> &[u8] {
        &self.init
    }

    pub fn segment_count(&self) -> usize {
        self.segments.len()
    }

    /// The HLS media playlist; `part` turns a part's name into its address.
    pub fn playlist(&self, part: impl Fn(&str) -> String) -> String {
        let target = self
            .segments
            .iter()
            .map(|s| s.seconds)
            .fold(1.0f64, f64::max)
            .ceil();
        let mut out = format!(
            "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:{target}\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-MAP:URI=\"{}\"\n",
            part("init.mp4")
        );
        for (index, segment) in self.segments.iter().enumerate() {
            let _ = write!(
                out,
                "#EXTINF:{:.3},\n{}\n",
                segment.seconds,
                part(&format!("seg-{index}.m4s"))
            );
        }
        out.push_str("#EXT-X-ENDLIST\n");
        out
    }

    fn ns(&self, ticks: i64) -> u64 {
        u64::try_from(ticks)
            .unwrap_or(0)
            .saturating_mul(self.probe.layout.tick_ns)
    }

    /// The video frames of a segment as one run. Matroska stores presentation times in decode
    /// order; decode times are the same times sorted, and the whole timeline moves later by
    /// `reorder_ns` so no frame is shown before it is decoded.
    fn video_run(&self, video: &[&blocks::Frame]) -> Option<fmp4::Run> {
        let first = video.first()?;
        let presented: Vec<u64> = video
            .iter()
            .map(|f| self.ns(f.ticks).saturating_add(self.reorder_ns))
            .collect();
        let mut decoded: Vec<u64> = video.iter().map(|f| self.ns(f.ticks)).collect();
        decoded.sort_unstable();
        let scaled: Vec<u64> = decoded
            .iter()
            .map(|&d| to_scale(d, VIDEO_TIMESCALE))
            .collect();
        let last = to_scale(self.frame_ns, VIDEO_TIMESCALE);
        let samples = video
            .iter()
            .enumerate()
            .map(|(i, frame)| {
                let duration = scaled.get(i + 1).map_or(last, |next| next - scaled[i]);
                let offset = i64::try_from(to_scale(presented[i], VIDEO_TIMESCALE)).unwrap_or(0)
                    - i64::try_from(scaled[i]).unwrap_or(0);
                fmp4::Sample {
                    size: u32::try_from(frame.data.len()).unwrap_or(u32::MAX),
                    duration: u32::try_from(duration).unwrap_or(0),
                    offset: i32::try_from(offset.max(0)).unwrap_or(0),
                    key: frame.key,
                }
            })
            .collect();
        debug_assert!(first.key, "a video run starts at a keyframe");
        Some(fmp4::Run {
            track: 1,
            base: scaled[0],
            samples,
            data: video.iter().flat_map(|f| f.data.iter().copied()).collect(),
        })
    }

    /// The audio frames of a segment as one run, back to back from the first one's time.
    fn audio_run(&self, audio: &[&blocks::Frame], timing: AudioTiming) -> Option<fmp4::Run> {
        let first = audio.first()?;
        // A damaged track can claim a rate of 0, and its times can run past u64.
        let frame_ns =
            (u64::from(timing.samples) * 1_000_000_000).checked_div(u64::from(timing.timescale))?;
        let start = self
            .ns(first.ticks)
            .saturating_add((first.lace as u64).saturating_mul(frame_ns))
            .saturating_add(self.reorder_ns);
        Some(fmp4::Run {
            track: 2,
            base: to_scale(start, timing.timescale),
            samples: audio
                .iter()
                .map(|f| fmp4::Sample {
                    size: u32::try_from(f.data.len()).unwrap_or(u32::MAX),
                    duration: timing.samples,
                    offset: 0,
                    key: true,
                })
                .collect(),
            data: audio.iter().flat_map(|f| f.data.iter().copied()).collect(),
        })
    }

    /// One segment, read from the file and rewritten as a fragment.
    pub async fn segment<S: Source>(&self, source: &S, index: usize) -> Result<Vec<u8>, String> {
        let segment = self.segments.get(index).ok_or("no such segment")?;
        if segment.end - segment.start > MAX_SEGMENT_BYTES {
            return Err("the segment is too large to remux".into());
        }
        let (bytes, _) = source.read(segment.start, segment.end - 1).await?;
        let choice = self.probe.choice;
        let wanted: Vec<u64> = std::iter::once(choice.video).chain(choice.audio).collect();
        let frames = blocks::frames(&bytes, &wanted);
        let video: Vec<&blocks::Frame> = frames
            .iter()
            .filter(|f| f.track == choice.video)
            .skip_while(|f| !f.key)
            .collect();
        let audio = choice.audio.zip(self.audio).and_then(|(number, timing)| {
            let frames: Vec<&blocks::Frame> = frames.iter().filter(|f| f.track == number).collect();
            self.audio_run(&frames, timing)
        });
        let runs: Vec<fmp4::Run> = self.video_run(&video).into_iter().chain(audio).collect();
        if runs.is_empty() {
            return Err("the segment has no frames".into());
        }
        Ok(fmp4::fragment(
            u32::try_from(index + 1).unwrap_or(u32::MAX),
            &runs,
        ))
    }
}

#[cfg(test)]
mod tests;
