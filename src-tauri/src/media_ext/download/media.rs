//! What the stream readers hand the file writer: each track's sample entry and its samples, with
//! times in the track's own clock.

use crate::media_ext::playback::mkv::codecs;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Video,
    Audio,
}

/// The codec a track carries, for the record and the player's codec checks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Codec {
    H264,
    Hevc,
    Aac,
    Ac3,
    Eac3,
}

impl Codec {
    pub fn name(self) -> &'static str {
        match self {
            Self::H264 => "h264",
            Self::Hevc => "hevc",
            Self::Aac => "aac",
            Self::Ac3 => "ac-3",
            Self::Eac3 => "ec-3",
        }
    }

    /// The codec of an MP4 sample entry, from its four-character type.
    pub fn of_entry(entry: &[u8]) -> Option<Self> {
        match entry.get(4..8)? {
            b"avc1" | b"avc3" => Some(Self::H264),
            b"hvc1" | b"hev1" => Some(Self::Hevc),
            b"mp4a" => Some(Self::Aac),
            b"ac-3" => Some(Self::Ac3),
            b"ec-3" => Some(Self::Eac3),
            _ => None,
        }
    }
}

/// How a track is described in the file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Format {
    pub role: Role,
    pub codec: Codec,
    pub timescale: u32,
    /// The `stsd` sample entry, whole.
    pub entry: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sample {
    /// Decode time in the track's timescale.
    pub dts: i64,
    /// Presentation minus decode time.
    pub cto: i32,
    /// Known for fragmented MP4 input and audio; worked out from the next sample otherwise.
    pub duration: Option<u32>,
    pub key: bool,
    pub data: Vec<u8>,
}

/// One track's part of one segment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Piece {
    pub format: Format,
    pub samples: Vec<Sample>,
}

/// What one segment held.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Parsed {
    pub video: Option<Piece>,
    pub audio: Option<Piece>,
}

pub fn avc_format(avcc: &[u8], width: u32, height: u32) -> Format {
    Format {
        role: Role::Video,
        codec: Codec::H264,
        timescale: 90_000,
        entry: codecs::visual_entry(*b"avc1", width, height, *b"avcC", avcc),
        width,
        height,
    }
}

pub fn hevc_format(hvcc: &[u8], width: u32, height: u32) -> Format {
    Format {
        role: Role::Video,
        codec: Codec::Hevc,
        timescale: 90_000,
        entry: codecs::visual_entry(*b"hvc1", width, height, *b"hvcC", hvcc),
        width,
        height,
    }
}
