//! What the head of an MKV file says: where the segment starts, its time scale and length, the
//! tracks, and the seek index (`Cues`) that the remux cuts segments from.

use super::ebml::{self, Header};

pub const EBML: u32 = 0x1A45_DFA3;
pub const SEGMENT: u32 = 0x1853_8067;
pub const SEEK_HEAD: u32 = 0x114D_9B74;
pub const INFO: u32 = 0x1549_A966;
pub const TRACKS: u32 = 0x1654_AE6B;
pub const CUES: u32 = 0x1C53_BB6B;
pub const CLUSTER: u32 = 0x1F43_B675;
const DOC_TYPE: u32 = 0x4282;
const SEEK: u32 = 0x4DBB;
const SEEK_ID: u32 = 0x53AB;
const SEEK_POSITION: u32 = 0x53AC;
const TIMESTAMP_SCALE: u32 = 0x2A_D7B1;
const DURATION: u32 = 0x4489;
const TRACK_ENTRY: u32 = 0xAE;
const TRACK_NUMBER: u32 = 0xD7;
const TRACK_TYPE: u32 = 0x83;
const CODEC_ID: u32 = 0x86;
const CODEC_PRIVATE: u32 = 0x63A2;
const DEFAULT_DURATION: u32 = 0x23_E383;
const LANGUAGE: u32 = 0x22_B59C;
const LANGUAGE_IETF: u32 = 0x22_B59D;
const FLAG_DEFAULT: u32 = 0x88;
const NAME: u32 = 0x536E;
const CONTENT_ENCODINGS: u32 = 0x6D80;
const VIDEO: u32 = 0xE0;
const PIXEL_WIDTH: u32 = 0xB0;
const PIXEL_HEIGHT: u32 = 0xBA;
const AUDIO: u32 = 0xE1;
const SAMPLING_FREQUENCY: u32 = 0xB5;
const CHANNELS: u32 = 0x9F;
const CUE_POINT: u32 = 0xBB;
const CUE_TIME: u32 = 0xB3;
const CUE_TRACK_POSITIONS: u32 = 0xB7;
const CUE_TRACK: u32 = 0xF7;
const CUE_CLUSTER_POSITION: u32 = 0xF1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrackKind {
    Video,
    Audio,
    Other,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Track {
    pub number: u64,
    pub kind: TrackKind,
    pub codec: String,
    pub private: Vec<u8>,
    pub language: Option<String>,
    pub default: bool,
    pub name: Option<String>,
    pub width: u32,
    pub height: u32,
    pub sample_rate: f64,
    pub channels: u32,
    pub default_duration_ns: Option<u64>,
    /// Compressed or encrypted frames (`ContentEncodings`), which the remux can't pass through.
    pub encoded: bool,
}

/// A seek point: its time in ticks and its cluster's position from the segment's data start.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cue {
    pub ticks: u64,
    pub track: u64,
    pub cluster: u64,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Layout {
    /// Absolute offset of the segment's data; cluster and cue positions count from here.
    pub segment_start: u64,
    /// Absolute end of the segment, when its size is written.
    pub segment_end: Option<u64>,
    /// Nanoseconds per tick (`TimestampScale`).
    pub tick_ns: u64,
    pub duration_ticks: Option<f64>,
    pub tracks: Vec<Track>,
    pub cues: Vec<Cue>,
    /// Where `Cues` are, from the segment's data start, when the `SeekHead` says.
    pub cues_at: Option<u64>,
    pub has_tracks: bool,
}

/// Why the head couldn't be read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HeadError {
    NotMatroska,
    /// The head is longer than the bytes read: read up to this absolute offset and try again.
    NeedMore(u64),
}

fn track(data: &[u8]) -> Track {
    let mut track = Track {
        number: 0,
        kind: TrackKind::Other,
        codec: String::new(),
        private: Vec::new(),
        language: None,
        default: true,
        name: None,
        width: 0,
        height: 0,
        sample_rate: 8000.0,
        channels: 1,
        default_duration_ns: None,
        encoded: false,
    };
    let mut ietf = None;
    for (id, value) in ebml::children(data) {
        match id {
            TRACK_NUMBER => track.number = ebml::uint(value),
            TRACK_TYPE => {
                track.kind = match ebml::uint(value) {
                    1 => TrackKind::Video,
                    2 => TrackKind::Audio,
                    _ => TrackKind::Other,
                };
            }
            CODEC_ID => track.codec = ebml::text(value),
            CODEC_PRIVATE => track.private = value.to_vec(),
            DEFAULT_DURATION => track.default_duration_ns = Some(ebml::uint(value)),
            LANGUAGE => track.language = Some(ebml::text(value)),
            LANGUAGE_IETF => ietf = Some(ebml::text(value)),
            FLAG_DEFAULT => track.default = ebml::uint(value) != 0,
            NAME => track.name = Some(ebml::text(value)),
            CONTENT_ENCODINGS => track.encoded = true,
            VIDEO => {
                for (id, value) in ebml::children(value) {
                    match id {
                        PIXEL_WIDTH => track.width = u32::try_from(ebml::uint(value)).unwrap_or(0),
                        PIXEL_HEIGHT => {
                            track.height = u32::try_from(ebml::uint(value)).unwrap_or(0);
                        }
                        _ => {}
                    }
                }
            }
            AUDIO => {
                for (id, value) in ebml::children(value) {
                    match id {
                        SAMPLING_FREQUENCY => {
                            track.sample_rate = ebml::float(value).unwrap_or(8000.0);
                        }
                        CHANNELS => track.channels = u32::try_from(ebml::uint(value)).unwrap_or(1),
                        _ => {}
                    }
                }
            }
            _ => {}
        }
    }
    // The IETF tag is newer and more precise; "und" says nothing.
    track.language = ietf
        .or(track.language)
        .filter(|l| !l.is_empty() && l != "und");
    track
}

pub fn cues(data: &[u8]) -> Vec<Cue> {
    let mut out = Vec::new();
    for (id, point) in ebml::children(data) {
        if id != CUE_POINT {
            continue;
        }
        let mut ticks = None;
        for (id, value) in ebml::children(point) {
            match id {
                CUE_TIME => ticks = Some(ebml::uint(value)),
                CUE_TRACK_POSITIONS => {
                    let mut track = None;
                    let mut cluster = None;
                    for (id, value) in ebml::children(value) {
                        match id {
                            CUE_TRACK => track = Some(ebml::uint(value)),
                            CUE_CLUSTER_POSITION => cluster = Some(ebml::uint(value)),
                            _ => {}
                        }
                    }
                    if let (Some(ticks), Some(track), Some(cluster)) = (ticks, track, cluster) {
                        out.push(Cue {
                            ticks,
                            track,
                            cluster,
                        });
                    }
                }
                _ => {}
            }
        }
    }
    out
}

fn seek_positions(data: &[u8], layout: &mut Layout) {
    for (id, seek) in ebml::children(data) {
        if id != SEEK {
            continue;
        }
        let mut target = None;
        let mut position = None;
        for (id, value) in ebml::children(seek) {
            match id {
                SEEK_ID => target = u32::try_from(ebml::uint(value)).ok(),
                SEEK_POSITION => position = Some(ebml::uint(value)),
                _ => {}
            }
        }
        if target == Some(CUES) {
            layout.cues_at = position;
        }
    }
}

/// Reads the head of a file from its first bytes: up to the first cluster, or as far as `buf`
/// goes once the tracks are read.
pub fn read_head(buf: &[u8]) -> Result<Layout, HeadError> {
    let ebml_head = ebml::header(buf)
        .filter(|h| h.id == EBML)
        .ok_or(HeadError::NotMatroska)?;
    let ebml_size = usize::try_from(ebml_head.size.ok_or(HeadError::NotMatroska)?)
        .map_err(|_| HeadError::NotMatroska)?;
    let ebml_body = buf
        .get(ebml_head.len..ebml_head.len + ebml_size)
        .ok_or(HeadError::NotMatroska)?;
    let doc_type = ebml::children(ebml_body)
        .into_iter()
        .find(|(id, _)| *id == DOC_TYPE)
        .map(|(_, v)| ebml::text(v));
    if !matches!(doc_type.as_deref(), Some("matroska" | "webm")) {
        return Err(HeadError::NotMatroska);
    }
    let at = ebml_head.len + ebml_size;
    let segment = ebml::header(&buf[at..])
        .filter(|h| h.id == SEGMENT)
        .ok_or(HeadError::NotMatroska)?;
    let start = at + segment.len;
    let mut layout = Layout {
        segment_start: start as u64,
        segment_end: segment.size.map(|size| start as u64 + size),
        tick_ns: 1_000_000,
        ..Layout::default()
    };
    let mut pos = start;
    while let Some(Header { id, size, len }) = ebml::header(&buf[pos..]) {
        if id == CLUSTER {
            break;
        }
        let Some(size) = size.and_then(|s| usize::try_from(s).ok()) else {
            break;
        };
        let end = pos + len + size;
        let Some(body) = buf.get(pos + len..end) else {
            // A part the remux needs runs past what was read.
            if matches!(id, SEEK_HEAD | INFO | TRACKS) || !layout.has_tracks {
                return Err(HeadError::NeedMore(end as u64));
            }
            break;
        };
        match id {
            SEEK_HEAD => seek_positions(body, &mut layout),
            INFO => {
                for (id, value) in ebml::children(body) {
                    match id {
                        TIMESTAMP_SCALE => layout.tick_ns = ebml::uint(value).max(1),
                        DURATION => layout.duration_ticks = ebml::float(value),
                        _ => {}
                    }
                }
            }
            TRACKS => {
                layout.tracks = ebml::children(body)
                    .into_iter()
                    .filter(|(id, _)| *id == TRACK_ENTRY)
                    .map(|(_, entry)| track(entry))
                    .collect();
                layout.has_tracks = true;
            }
            CUES => layout.cues = cues(body),
            _ => {}
        }
        pos = end;
    }
    if !layout.has_tracks {
        return Err(HeadError::NeedMore(buf.len() as u64 * 2));
    }
    Ok(layout)
}

#[cfg(test)]
pub mod tests {
    use super::super::ebml::write::{element, master, uint};
    use super::*;

    /// A small MKV head: one H.264 track and one AAC track, with cues.
    pub fn head(cues: &[(u64, u64)]) -> Vec<u8> {
        let ebml = master(EBML, &[element(DOC_TYPE, b"matroska")]);
        let info = master(
            INFO,
            &[
                uint(TIMESTAMP_SCALE, 1_000_000),
                element(DURATION, &20_000f64.to_be_bytes()),
            ],
        );
        let video = master(
            TRACK_ENTRY,
            &[
                uint(TRACK_NUMBER, 1),
                uint(TRACK_TYPE, 1),
                element(CODEC_ID, b"V_MPEG4/ISO/AVC"),
                element(CODEC_PRIVATE, &[1, 0x64, 0, 0x1F, 0xFF, 0xE0, 0, 0]),
                master(VIDEO, &[uint(PIXEL_WIDTH, 1280), uint(PIXEL_HEIGHT, 720)]),
            ],
        );
        let audio = master(
            TRACK_ENTRY,
            &[
                uint(TRACK_NUMBER, 2),
                uint(TRACK_TYPE, 2),
                element(CODEC_ID, b"A_AAC"),
                element(CODEC_PRIVATE, &[0x11, 0x90]),
                element(LANGUAGE, b"jpn"),
                master(
                    AUDIO,
                    &[
                        element(SAMPLING_FREQUENCY, &48_000f64.to_be_bytes()),
                        uint(CHANNELS, 2),
                    ],
                ),
            ],
        );
        let tracks = master(TRACKS, &[video, audio]);
        let cue_points: Vec<Vec<u8>> = cues
            .iter()
            .map(|&(t, c)| {
                master(
                    CUE_POINT,
                    &[
                        uint(CUE_TIME, t),
                        master(
                            CUE_TRACK_POSITIONS,
                            &[uint(CUE_TRACK, 1), uint(CUE_CLUSTER_POSITION, c)],
                        ),
                    ],
                )
            })
            .collect();
        let body = [info, tracks, master(CUES, &cue_points)].concat();
        let mut file = ebml;
        file.extend(element(SEGMENT, &body));
        file
    }

    #[test]
    fn reads_tracks_info_and_cues() {
        let layout = read_head(&head(&[(0, 100), (5000, 9000)])).unwrap();
        assert_eq!(layout.tick_ns, 1_000_000);
        assert_eq!(layout.duration_ticks, Some(20_000.0));
        assert_eq!(layout.tracks.len(), 2);
        let video = &layout.tracks[0];
        assert_eq!(
            (video.kind, video.codec.as_str(), video.height),
            (TrackKind::Video, "V_MPEG4/ISO/AVC", 720)
        );
        let audio = &layout.tracks[1];
        assert_eq!(
            (audio.kind, audio.language.as_deref(), audio.sample_rate),
            (TrackKind::Audio, Some("jpn"), 48_000.0)
        );
        assert_eq!(
            layout.cues,
            [
                Cue {
                    ticks: 0,
                    track: 1,
                    cluster: 100
                },
                Cue {
                    ticks: 5000,
                    track: 1,
                    cluster: 9000
                }
            ]
        );
    }

    #[test]
    fn short_reads_ask_for_more_and_other_files_are_refused() {
        let full = head(&[(0, 100)]);
        assert!(matches!(
            read_head(&full[..60]),
            Err(HeadError::NeedMore(_))
        ));
        assert_eq!(
            read_head(b"\x00\x00\x00\x18ftypisom"),
            Err(HeadError::NotMatroska)
        );
    }
}
