//! MPEG-TS segments, as most HLS streams send them, read into samples: H.264 or HEVC video and
//! AAC (ADTS), AC-3 or E-AC-3 audio. The reader keeps its state across segments, so a frame cut
//! between two segments and the 33-bit clock wrapping are both handled.

use super::media::{self, Codec, Format, Parsed, Piece, Role, Sample};
use super::nal;
use crate::media_ext::language::primary_language;
use crate::media_ext::playback::mkv::codecs;

const PACKET: usize = 188;
const CLOCK: i64 = 90_000;
const WRAP: i64 = 1 << 33;
/// A PES bigger than this is broken input, not a frame.
const MAX_PES: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    H264,
    Hevc,
    Aac,
    Ac3,
    Eac3,
}

impl Kind {
    fn from_pmt(stream_type: u8, descriptors: &[u8]) -> Option<Self> {
        match stream_type {
            0x1B => Some(Self::H264),
            0x24 => Some(Self::Hevc),
            0x0F => Some(Self::Aac),
            0x81 => Some(Self::Ac3),
            0x87 => Some(Self::Eac3),
            0x06 => {
                let tags = descriptor_tags(descriptors);
                if tags.iter().any(|(tag, _)| *tag == 0x7A) {
                    Some(Self::Eac3)
                } else if tags.iter().any(|(tag, _)| *tag == 0x6A) {
                    Some(Self::Ac3)
                } else {
                    None
                }
            }
            _ => None,
        }
    }

    fn is_video(self) -> bool {
        matches!(self, Self::H264 | Self::Hevc)
    }
}

fn descriptor_tags(mut data: &[u8]) -> Vec<(u8, &[u8])> {
    let mut out = Vec::new();
    while data.len() >= 2 {
        let len = usize::from(data[1]);
        let Some(body) = data.get(2..2 + len) else {
            break;
        };
        out.push((data[0], body));
        data = &data[2 + len..];
    }
    out
}

fn language_of(descriptors: &[u8]) -> Option<String> {
    descriptor_tags(descriptors)
        .into_iter()
        .find(|(tag, body)| *tag == 0x0A && body.len() >= 3)
        .map(|(_, body)| primary_language(&String::from_utf8_lossy(&body[..3])))
}

/// Keeps a 33-bit clock increasing across wraps.
#[derive(Debug, Default)]
struct Unwrap {
    last: Option<i64>,
    base: i64,
}

impl Unwrap {
    fn apply(&mut self, raw: i64) -> i64 {
        if let Some(last) = self.last {
            if raw < last - WRAP / 2 {
                self.base += WRAP;
            } else if raw > last + WRAP / 2 {
                self.base -= WRAP;
            }
        }
        self.last = Some(raw);
        raw + self.base
    }
}

#[derive(Default)]
struct VideoSets {
    vps: Option<Vec<u8>>,
    sps: Option<Vec<u8>>,
    pps: Option<Vec<u8>>,
}

struct Pes {
    pts: Option<i64>,
    dts: Option<i64>,
    data: Vec<u8>,
}

/// One elementary stream being read.
struct Track {
    pid: u16,
    kind: Kind,
    pending: Option<Pes>,
    unwrap: Unwrap,
    /// Audio bytes of a frame that continues in the next PES.
    leftover: Vec<u8>,
    /// The next audio frame's time, in samples of its own rate.
    next_audio: Option<i64>,
    sets: VideoSets,
    format: Option<Format>,
    samples: Vec<Sample>,
    /// Whether any IDR/IRAP picture was seen; streams without one mark each segment's first.
    seen_key: bool,
    /// Video: the picture being gathered. Some muxers cut PES packets anywhere, so a picture (and
    /// even one NAL unit) can run on into the next PES.
    picture: Picture,
    /// Video: the NAL unit whose end hasn't been seen yet, and the PES it started in.
    open_unit: Option<(Vec<u8>, u64)>,
    /// Video: PES packets seen, and the times of recent ones not yet given to a picture.
    pes_count: u64,
    pes_times: std::collections::VecDeque<(u64, i64, i64)>,
}

#[derive(Default)]
struct Picture {
    units: Vec<Vec<u8>>,
    /// The PES the picture's first unit started in, whose header times are the picture's.
    pes: Option<u64>,
    has_slice: bool,
    key: bool,
}

impl Track {
    fn new(pid: u16, kind: Kind) -> Self {
        Self {
            pid,
            kind,
            pending: None,
            unwrap: Unwrap::default(),
            leftover: Vec::new(),
            next_audio: None,
            sets: VideoSets::default(),
            format: None,
            samples: Vec::new(),
            seen_key: false,
            picture: Picture::default(),
            open_unit: None,
            pes_count: 0,
            pes_times: std::collections::VecDeque::new(),
        }
    }
}

/// Reads one stream's segments in order.
pub struct TsReader {
    /// Audio languages to prefer when a stream carries several, best first.
    audio_langs: Vec<String>,
    pmt_pid: Option<u16>,
    video: Option<Track>,
    audio: Option<Track>,
    /// Packed audio: a raw AAC/AC-3 segment with an ID3 time stamp, without MPEG-TS around it.
    packed: Option<Track>,
}

fn read_timestamp(data: &[u8]) -> Option<i64> {
    let b = data.get(..5)?;
    Some(
        (i64::from(b[0] >> 1) & 0x07) << 30
            | i64::from(b[1]) << 22
            | (i64::from(b[2]) >> 1) << 15
            | i64::from(b[3]) << 7
            | i64::from(b[4]) >> 1,
    )
}

/// Where a segment's packets start: the first offset where the sync byte repeats every 188 bytes.
fn first_packet(data: &[u8]) -> Option<usize> {
    (0..data.len().min(PACKET * 2)).find(|&at| {
        data[at] == 0x47
            && data.get(at + PACKET).is_none_or(|&b| b == 0x47)
            && data.get(at + 2 * PACKET).is_none_or(|&b| b == 0x47)
    })
}

/// The time stamp an ID3 tag at the start of packed audio carries, and the audio after the tag.
fn id3_timestamp(data: &[u8]) -> (Option<i64>, &[u8]) {
    const OWNER: &[u8] = b"com.apple.streaming.transportStreamTimestamp\0";
    if data.get(..3) != Some(b"ID3".as_slice()) || data.len() < 10 {
        return (None, data);
    }
    let syncsafe = |b: &[u8]| {
        b.iter()
            .fold(0usize, |acc, &x| (acc << 7) | usize::from(x & 0x7F))
    };
    let end = (10 + syncsafe(&data[6..10])).min(data.len());
    let tag = &data[10..end];
    let stamp = tag
        .windows(OWNER.len())
        .position(|w| w == OWNER)
        .and_then(|at| tag.get(at + OWNER.len()..at + OWNER.len() + 8))
        .and_then(|b| b.try_into().ok())
        .map(|b: [u8; 8]| i64::from_be_bytes(b) & (WRAP - 1));
    (stamp, &data[end..])
}

fn packed_kind(body: &[u8]) -> Option<Kind> {
    match body {
        [0xFF, second, ..] if second & 0xF6 == 0xF0 => Some(Kind::Aac),
        [0x0B, 0x77, _, _, _, bsid, ..] => Some(if bsid >> 3 > 10 {
            Kind::Eac3
        } else {
            Kind::Ac3
        }),
        _ => None,
    }
}

/// True when the bytes look like packed audio: an ID3 tag or a bare audio frame.
pub fn looks_like_packed_audio(data: &[u8]) -> bool {
    packed_kind(id3_timestamp(data).1).is_some()
}

/// True when the bytes look like MPEG-TS.
pub fn looks_like_ts(data: &[u8]) -> bool {
    data.len() >= PACKET && first_packet(data).is_some_and(|at| at < PACKET)
}

const AC3_KBPS: [u32; 19] = [
    32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640,
];

/// The length of the AC-3 or E-AC-3 frame at the start of `data`.
fn dolby_frame_len(data: &[u8], kind: Kind) -> Option<usize> {
    if data.get(..2)? != [0x0B, 0x77] {
        return None;
    }
    if kind == Kind::Eac3 {
        let frmsiz = (usize::from(data.get(2)? & 0x07) << 8) | usize::from(*data.get(3)?);
        return Some((frmsiz + 1) * 2);
    }
    let byte = *data.get(4)?;
    let code = usize::from(byte & 0x3F);
    let kbps = *AC3_KBPS.get(code / 2)?;
    let words = match byte >> 6 {
        0 => kbps * 2,
        1 => kbps * 320 / 147 + u32::try_from(code & 1).ok()?,
        2 => kbps * 3,
        _ => return None,
    };
    usize::try_from(words * 2).ok()
}

/// The length of the ADTS frame at the start of `data`, its header length and its config.
fn adts_frame(data: &[u8]) -> Option<(usize, usize, [u8; 2])> {
    let h = data.get(..7)?;
    if h[0] != 0xFF || h[1] & 0xF6 != 0xF0 {
        return None;
    }
    let header = if h[1] & 1 == 1 { 7 } else { 9 };
    let profile = u16::from(h[2] >> 6);
    let index = u16::from((h[2] >> 2) & 0x0F);
    let channels = u16::from((h[2] & 1) << 2 | h[3] >> 6);
    let len = (usize::from(h[3] & 0x03) << 11) | (usize::from(h[4]) << 3) | usize::from(h[5] >> 5);
    if len < header || index > 12 {
        return None;
    }
    let config = ((profile + 1) << 11 | index << 7 | channels.max(1) << 3).to_be_bytes();
    Some((len, header, config))
}

impl TsReader {
    pub fn new(audio_langs: Vec<String>) -> Self {
        Self {
            audio_langs,
            pmt_pid: None,
            video: None,
            audio: None,
            packed: None,
        }
    }

    /// Reads one packed-audio segment (HLS "packed audio": ADTS AAC, AC-3 or E-AC-3 behind an ID3
    /// tag whose `PRIV` frame holds the 33-bit time stamp).
    pub fn packed_audio(&mut self, data: &[u8]) -> Result<Parsed, String> {
        let (pts, body) = id3_timestamp(data);
        let kind = packed_kind(body).ok_or("not a packed audio segment")?;
        let track = self.packed.get_or_insert_with(|| Track::new(0, kind));
        let pts = pts.map(|p| track.unwrap.apply(p));
        Self::audio_pes(track, pts, body);
        Ok(Parsed {
            video: None,
            audio: Self::take_piece(track),
        })
    }

    /// Reads one segment. Samples come out in the order they were sent.
    pub fn segment(&mut self, data: &[u8]) -> Result<Parsed, String> {
        let start = first_packet(data).ok_or("not an MPEG-TS segment")?;
        for packet in data[start..].as_chunks::<PACKET>().0 {
            if packet[0] != 0x47 {
                continue;
            }
            self.packet(packet);
        }
        // HLS segments end on a frame boundary: what is still gathering is complete.
        for track in [self.video.as_mut(), self.audio.as_mut()]
            .into_iter()
            .flatten()
        {
            if let Some(pes) = track.pending.take() {
                Self::finish_pes(track, &pes);
            }
            if track.kind.is_video() {
                if let Some((unit, pes)) = track.open_unit.take() {
                    Self::video_unit(track, unit, pes);
                }
                Self::close_picture(track);
            }
        }
        let video = self.video.as_mut().and_then(Self::take_piece);
        let audio = self.audio.as_mut().and_then(Self::take_piece);
        Ok(Parsed { video, audio })
    }

    fn take_piece(track: &mut Track) -> Option<Piece> {
        let samples = std::mem::take(&mut track.samples);
        let format = track.format.clone()?;
        (!samples.is_empty()).then_some(Piece { format, samples })
    }

    fn packet(&mut self, packet: &[u8]) {
        let start = packet[1] & 0x40 != 0;
        let pid = (u16::from(packet[1] & 0x1F) << 8) | u16::from(packet[2]);
        let control = (packet[3] >> 4) & 0x03;
        let mut offset = 4;
        if control & 0x02 != 0 {
            offset += 1 + usize::from(packet[4]);
        }
        if control & 0x01 == 0 || offset >= PACKET {
            return;
        }
        let payload = &packet[offset..];
        if pid == 0 {
            if start {
                self.pat(payload);
            }
        } else if Some(pid) == self.pmt_pid {
            if start {
                self.pmt(payload);
            }
        } else {
            for track in [self.video.as_mut(), self.audio.as_mut()]
                .into_iter()
                .flatten()
            {
                if track.pid == pid {
                    Self::payload(track, payload, start);
                }
            }
        }
    }

    fn section(payload: &[u8]) -> Option<&[u8]> {
        let pointer = usize::from(*payload.first()?);
        let table = payload.get(1 + pointer..)?;
        let len = (usize::from(*table.get(1)? & 0x0F) << 8) | usize::from(*table.get(2)?);
        // The section without its 3-byte header and 4-byte CRC.
        table.get(3..(3 + len).saturating_sub(4))
    }

    fn pat(&mut self, payload: &[u8]) {
        let Some(section) = Self::section(payload) else {
            return;
        };
        for entry in section.get(5..).unwrap_or_default().as_chunks::<4>().0 {
            let program = u16::from_be_bytes([entry[0], entry[1]]);
            if program != 0 {
                self.pmt_pid = Some((u16::from(entry[2] & 0x1F) << 8) | u16::from(entry[3]));
                return;
            }
        }
    }

    fn pmt(&mut self, payload: &[u8]) {
        let Some(section) = Self::section(payload) else {
            return;
        };
        let Some(info_len) = section
            .get(7..9)
            .map(|b| (usize::from(b[0] & 0x0F) << 8) | usize::from(b[1]))
        else {
            return;
        };
        let mut rest = section.get(9 + info_len..).unwrap_or_default();
        let mut audio: Vec<(u16, Kind, Option<String>)> = Vec::new();
        let mut video: Option<(u16, Kind)> = None;
        while rest.len() >= 5 {
            let stream_type = rest[0];
            let pid = (u16::from(rest[1] & 0x1F) << 8) | u16::from(rest[2]);
            let len = (usize::from(rest[3] & 0x0F) << 8) | usize::from(rest[4]);
            let descriptors = rest.get(5..5 + len).unwrap_or_default();
            if let Some(kind) = Kind::from_pmt(stream_type, descriptors) {
                if kind.is_video() {
                    video = video.or(Some((pid, kind)));
                } else {
                    audio.push((pid, kind, language_of(descriptors)));
                }
            }
            rest = rest.get(5 + len..).unwrap_or_default();
        }
        if self.video.is_none()
            && let Some((pid, kind)) = video
        {
            self.video = Some(Track::new(pid, kind));
        }
        if self.audio.is_none() {
            let wanted = self.audio_langs.iter().find_map(|lang| {
                audio
                    .iter()
                    .find(|(_, _, l)| l.as_deref() == Some(lang.as_str()))
            });
            if let Some((pid, kind, _)) = wanted.or_else(|| audio.first()) {
                self.audio = Some(Track::new(*pid, *kind));
            }
        }
    }

    fn payload(track: &mut Track, payload: &[u8], start: bool) {
        if start {
            if let Some(pes) = track.pending.take() {
                Self::finish_pes(track, &pes);
            }
            if payload.get(..3) != Some(&[0, 0, 1]) || payload.len() < 9 {
                return;
            }
            let flags = payload[7];
            let header_len = usize::from(payload[8]);
            let pts = (flags & 0x80 != 0)
                .then(|| read_timestamp(&payload[9..]))
                .flatten();
            let dts = (flags & 0x40 != 0)
                .then(|| read_timestamp(payload.get(14..).unwrap_or_default()))
                .flatten();
            let body = payload.get(9 + header_len..).unwrap_or_default();
            track.pending = Some(Pes {
                pts,
                dts,
                data: body.to_vec(),
            });
        } else if let Some(pes) = track.pending.as_mut()
            && pes.data.len() + payload.len() <= MAX_PES
        {
            pes.data.extend_from_slice(payload);
        }
    }

    fn finish_pes(track: &mut Track, pes: &Pes) {
        let pts = pes.pts.map(|p| track.unwrap.apply(p));
        let dts = pes.dts.map(|d| track.unwrap.apply(d)).or(pts);
        match track.kind {
            Kind::H264 | Kind::Hevc => Self::video_pes(track, pts, dts, &pes.data),
            Kind::Aac | Kind::Ac3 | Kind::Eac3 => Self::audio_pes(track, pts, &pes.data),
        }
    }

    /// Splits a PES body into NAL units. Bytes before its first start code finish the unit the
    /// previous PES left open; its last unit stays open until the next start code.
    fn video_pes(track: &mut Track, pts: Option<i64>, dts: Option<i64>, data: &[u8]) {
        let index = track.pes_count;
        track.pes_count += 1;
        if let (Some(pts), Some(dts)) = (pts, dts) {
            track.pes_times.push_back((index, pts, dts));
            while track.pes_times.len() > 64 {
                track.pes_times.pop_front();
            }
        }
        let starts = nal::start_codes(data);
        let Some(&(first_code, _)) = starts.first() else {
            if let Some((unit, _)) = track.open_unit.as_mut() {
                unit.extend_from_slice(data);
            }
            return;
        };
        if let Some((mut unit, pes)) = track.open_unit.take() {
            unit.extend_from_slice(&data[..first_code]);
            Self::video_unit(track, nal::trim_trailing_zeros(unit), pes);
        }
        for (n, &(_, body)) in starts.iter().enumerate() {
            match starts.get(n + 1) {
                Some(&(next_code, _)) => {
                    let unit = nal::trim_trailing_zeros(data[body..next_code].to_vec());
                    Self::video_unit(track, unit, index);
                }
                None => track.open_unit = Some((data[body..].to_vec(), index)),
            }
        }
    }

    /// Adds one whole NAL unit to the picture being gathered, closing the picture before it when
    /// this unit starts a new one.
    fn video_unit(track: &mut Track, unit: Vec<u8>, pes: u64) {
        let Some(&first) = unit.first() else {
            return;
        };
        let hevc = track.kind == Kind::Hevc;
        let unit_type = if hevc {
            (first >> 1) & 0x3F
        } else {
            first & 0x1F
        };
        let slice = if hevc {
            unit_type <= 31
        } else {
            matches!(unit_type, 1 | 5)
        };
        // A slice that starts a picture: first_mb_in_slice is 0 (H.264), or
        // first_slice_segment_in_pic_flag is set (HEVC).
        let first_slice = slice
            && if hevc {
                unit.get(2).is_some_and(|b| b & 0x80 != 0)
            } else {
                unit.get(1).is_some_and(|b| b & 0x80 != 0)
            };
        let leads = if hevc {
            matches!(unit_type, 32..=35 | 39)
        } else {
            matches!(unit_type, 6..=9)
        };
        if track.picture.has_slice && (leads || first_slice) {
            Self::close_picture(track);
        }
        if track.picture.pes.is_none() {
            track.picture.pes = Some(pes);
        }
        match (hevc, unit_type) {
            (false, 7) | (true, 33) => track.sets.sps = Some(unit),
            (false, 8) | (true, 34) => track.sets.pps = Some(unit),
            (true, 32) => track.sets.vps = Some(unit),
            (false, 9) | (true, 35) => {}
            _ => {
                track.picture.has_slice |= slice;
                track.picture.key |= if hevc {
                    (16..=21).contains(&unit_type)
                } else {
                    unit_type == 5
                };
                track.picture.units.push(unit);
            }
        }
    }

    /// Ends the picture being gathered and adds it as a sample with its PES's times.
    fn close_picture(track: &mut Track) {
        let picture = std::mem::take(&mut track.picture);
        if !picture.has_slice {
            return;
        }
        let times = picture.pes.and_then(|pes| {
            let at = track
                .pes_times
                .iter()
                .position(|(index, ..)| *index == pes)?;
            track.pes_times.remove(at).map(|(_, pts, dts)| (pts, dts))
        });
        // A picture starting in a PES whose times another picture already took gets the next
        // frame's time.
        let (pts, dts) = match (times, track.samples.last()) {
            (Some(times), _) => times,
            (None, Some(previous)) => {
                let step = track
                    .samples
                    .len()
                    .checked_sub(2)
                    .map_or(3750, |i| previous.dts - track.samples[i].dts)
                    .max(1);
                let dts = previous.dts + step;
                (dts + i64::from(previous.cto), dts)
            }
            (None, None) => return,
        };
        if track.format.is_none() {
            track.format = Self::video_format(track);
        }
        if track.format.is_none() {
            // No parameter sets yet: a decoder couldn't start here, so the picture is dropped.
            return;
        }
        if picture.key {
            track.seen_key = true;
        }
        let first_of_segment = track.samples.is_empty();
        let units: Vec<&[u8]> = picture.units.iter().map(Vec::as_slice).collect();
        track.samples.push(Sample {
            dts,
            cto: i32::try_from(pts - dts).unwrap_or(0),
            duration: None,
            key: picture.key || (!track.seen_key && first_of_segment),
            data: nal::length_prefixed(&units),
        });
    }

    fn video_format(track: &Track) -> Option<Format> {
        let sets = &track.sets;
        match track.kind {
            Kind::H264 => {
                let (sps, pps) = (sets.sps.as_deref()?, sets.pps.as_deref()?);
                let picture = nal::avc_picture(sps).unwrap_or_default();
                Some(media::avc_format(
                    &nal::avcc(sps, pps)?,
                    picture.width,
                    picture.height,
                ))
            }
            Kind::Hevc => {
                let (vps, sps, pps) = (
                    sets.vps.as_deref()?,
                    sets.sps.as_deref()?,
                    sets.pps.as_deref()?,
                );
                let picture = nal::hevc_sps(sps)?.picture;
                Some(media::hevc_format(
                    &nal::hvcc(vps, sps, pps)?,
                    picture.width,
                    picture.height,
                ))
            }
            _ => None,
        }
    }

    fn audio_pes(track: &mut Track, pts: Option<i64>, data: &[u8]) {
        if track.leftover.is_empty() {
            // A PES that starts a frame names that frame's time; follow it when it moved.
            if let (Some(pts), Some(rate)) = (pts, track.format.as_ref().map(|f| f.timescale)) {
                let at = pts * i64::from(rate) / CLOCK;
                let drifted = track
                    .next_audio
                    .is_none_or(|next| (next - at).abs() > i64::from(rate) / 20);
                if drifted {
                    track.next_audio = Some(at);
                }
            }
        }
        let mut buffer = std::mem::take(&mut track.leftover);
        buffer.extend_from_slice(data);
        let mut at = 0;
        while at < buffer.len() {
            let rest = &buffer[at..];
            let frame = match track.kind {
                Kind::Aac => {
                    adts_frame(rest).map(|(len, header, config)| (len, header, Some(config)))
                }
                _ => dolby_frame_len(rest, track.kind).map(|len| (len, 0, None)),
            };
            let Some((len, header, config)) = frame else {
                // Not on a frame start: look for the next sync word.
                at += 1;
                continue;
            };
            if rest.len() < len {
                break;
            }
            let frame_bytes = &rest[..len];
            if track.format.is_none() {
                track.format = Self::audio_format(track.kind, frame_bytes, config);
                if let (Some(format), Some(pts)) = (track.format.as_ref(), pts) {
                    track.next_audio = Some(pts * i64::from(format.timescale) / CLOCK);
                }
            }
            if track.format.is_none() {
                at += len;
                continue;
            }
            let per_frame = Self::samples_per_frame(track.kind, frame_bytes);
            let Some(dts) = track.next_audio else {
                at += len;
                continue;
            };
            track.next_audio = Some(dts + i64::from(per_frame));
            track.samples.push(Sample {
                dts,
                cto: 0,
                duration: Some(per_frame),
                key: true,
                data: frame_bytes[header..].to_vec(),
            });
            at += len;
        }
        track.leftover = buffer.get(at..).unwrap_or_default().to_vec();
    }

    fn samples_per_frame(kind: Kind, frame: &[u8]) -> u32 {
        match kind {
            Kind::Eac3 => codecs::eac3_info(frame).map_or(1536, |info| info.samples),
            Kind::Ac3 => 1536,
            _ => 1024,
        }
    }

    fn audio_format(kind: Kind, frame: &[u8], config: Option<[u8; 2]>) -> Option<Format> {
        let (codec, entry, rate) = match kind {
            Kind::Aac => {
                let config = config?;
                let rate = codecs::aac_rate(&config)?;
                let channels = u16::from((config[1] >> 3) & 0x0F).max(1);
                (Codec::Aac, codecs::aac_entry(&config, channels, rate), rate)
            }
            Kind::Ac3 => {
                let info = codecs::ac3_info(frame)?;
                (Codec::Ac3, codecs::ac3_entry(&info), info.rate)
            }
            Kind::Eac3 => {
                let info = codecs::eac3_info(frame)?;
                (Codec::Eac3, codecs::eac3_entry(&info), info.rate)
            }
            _ => return None,
        };
        Some(Format {
            role: Role::Audio,
            codec,
            timescale: rate,
            entry,
            width: 0,
            height: 0,
        })
    }
}

#[cfg(test)]
#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_possible_wrap
)]
pub(crate) mod tests {
    use super::*;

    pub const SPS: [u8; 26] = [
        0x67, 0x64, 0x00, 0x1F, 0xAC, 0xD9, 0x40, 0x50, 0x05, 0xBB, 0x01, 0x10, 0x00, 0x00, 0x03,
        0x00, 0x10, 0x00, 0x00, 0x03, 0x03, 0x00, 0xF1, 0x83, 0x19, 0x60,
    ];
    pub const PPS: [u8; 6] = [0x68, 0xEB, 0xE3, 0xCB, 0x22, 0xC0];

    fn timestamp(marker: u8, value: i64) -> [u8; 5] {
        let v = value & (WRAP - 1);
        [
            marker << 4 | ((v >> 29) & 0x0E) as u8 | 1,
            (v >> 22) as u8,
            ((v >> 14) & 0xFE) as u8 | 1,
            (v >> 7) as u8,
            ((v << 1) & 0xFE) as u8 | 1,
        ]
    }

    fn pes(stream_id: u8, pts: i64, dts: Option<i64>, body: &[u8]) -> Vec<u8> {
        let mut out = vec![0, 0, 1, stream_id, 0, 0, 0x80];
        if let Some(dts) = dts {
            out.extend_from_slice(&[0xC0, 10]);
            out.extend_from_slice(&timestamp(3, pts));
            out.extend_from_slice(&timestamp(1, dts));
        } else {
            out.extend_from_slice(&[0x80, 5]);
            out.extend_from_slice(&timestamp(2, pts));
        }
        out.extend_from_slice(body);
        out
    }

    /// Cuts a PES into 188-byte packets on `pid`, padding the last with an adaptation field.
    fn packets(pid: u16, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        for (n, chunk) in data.chunks(184).enumerate() {
            let mut packet = vec![
                0x47,
                (pid >> 8) as u8 | if n == 0 { 0x40 } else { 0 },
                pid as u8,
            ];
            if chunk.len() == 184 {
                packet.push(0x10);
            } else {
                let fill = 184 - chunk.len();
                packet.push(0x30);
                packet.push((fill - 1) as u8);
                if fill > 1 {
                    packet.push(0);
                    packet.extend(std::iter::repeat_n(0xFF, fill - 2));
                }
            }
            packet.extend_from_slice(chunk);
            out.extend(packet);
        }
        out
    }

    fn psi(pid: u16, table: &[u8]) -> Vec<u8> {
        let mut section = table.to_vec();
        section.extend_from_slice(&[0, 0, 0, 0]);
        let len = section.len() - 3;
        section[1] = 0xB0 | (len >> 8) as u8;
        section[2] = len as u8;
        let mut payload = vec![0];
        payload.extend(section);
        payload.resize(184, 0xFF);
        let mut packet = vec![0x47, 0x40 | (pid >> 8) as u8, pid as u8, 0x10];
        packet.extend(payload);
        packet
    }

    pub fn tables(audio: u8) -> Vec<u8> {
        let pat = [0x00, 0, 0, 0, 1, 0xC1, 0, 0, 0, 1, 0xF0, 0x00];
        let mut pmt = vec![0x02, 0, 0, 0, 1, 0xC1, 0, 0, 0xE1, 0x00, 0xF0, 0x00];
        pmt.extend_from_slice(&[0x1B, 0xE1, 0x00, 0xF0, 0x00]);
        pmt.extend_from_slice(&[
            audio, 0xE1, 0x01, 0xF0, 0x06, 0x0A, 0x04, b'i', b't', b'a', 0,
        ]);
        [psi(0, &pat), psi(0x1000, &pmt)].concat()
    }

    pub fn frame(key: bool) -> Vec<u8> {
        let mut out = vec![0, 0, 0, 1, 9, 0xF0];
        if key {
            out.extend_from_slice(&[0, 0, 0, 1]);
            out.extend_from_slice(&SPS);
            out.extend_from_slice(&[0, 0, 0, 1]);
            out.extend_from_slice(&PPS);
            out.extend_from_slice(&[0, 0, 1, 0x65, 0x88, 0x84, 0x21]);
        } else {
            out.extend_from_slice(&[0, 0, 1, 0x41, 0x9A, 0x02]);
        }
        out
    }

    pub fn adts(payload: usize) -> Vec<u8> {
        // AAC-LC, 48 kHz (index 3), stereo, no CRC.
        let len = 7 + payload;
        let mut out = vec![
            0xFF,
            0xF1,
            0x4C,
            0x80 | ((len >> 11) as u8 & 0x03),
            (len >> 3) as u8,
            ((len as u8 & 0x07) << 5) | 0x1F,
            0xFC,
        ];
        out.extend(std::iter::repeat_n(0x21, payload));
        out
    }

    /// A segment with `frames` video frames at 25 fps from `start` and AAC audio beside them.
    pub fn segment(start: i64, frames: usize) -> Vec<u8> {
        let mut out = tables(0x0F);
        for n in 0..frames {
            let dts = start + n as i64 * 3600;
            let video = pes(0xE0, dts + 7200, Some(dts), &frame(n == 0));
            out.extend(packets(0x100, &video));
        }
        let audio_frames = frames * 3600 * 48_000 / 90_000 / 1024;
        let mut audio = Vec::new();
        for _ in 0..audio_frames {
            audio.extend(adts(100));
        }
        out.extend(packets(0x101, &pes(0xC0, start, None, &audio)));
        out
    }

    #[test]
    fn reads_h264_and_aac_from_a_segment() {
        let mut reader = TsReader::new(vec!["it".into()]);
        let parsed = reader.segment(&segment(900_000, 25)).unwrap();
        let video = parsed.video.unwrap();
        assert_eq!(video.format.codec, Codec::H264);
        assert_eq!((video.format.width, video.format.height), (1280, 720));
        assert_eq!(video.samples.len(), 25);
        assert!(video.samples[0].key);
        assert!(!video.samples[1].key);
        assert_eq!(video.samples[0].dts, 900_000);
        assert_eq!(video.samples[0].cto, 7200);
        // AUD, SPS and PPS leave the sample; the IDR slice stays, length-prefixed.
        assert_eq!(video.samples[0].data, [0, 0, 0, 4, 0x65, 0x88, 0x84, 0x21]);
        let audio = parsed.audio.unwrap();
        assert_eq!(audio.format.codec, Codec::Aac);
        assert_eq!(audio.format.timescale, 48_000);
        assert_eq!(audio.samples[0].dts, 480_000);
        assert_eq!(audio.samples[1].dts, 481_024);
        assert_eq!(audio.samples[0].data.len(), 100);
    }

    #[test]
    fn keeps_time_across_segments_and_the_clock_wrap() {
        let mut reader = TsReader::new(Vec::new());
        let near_wrap = WRAP - 3600 * 10;
        let first = reader.segment(&segment(near_wrap, 25)).unwrap();
        let second = reader
            .segment(&segment((near_wrap + 25 * 3600) % WRAP, 25))
            .unwrap();
        let last = first.video.unwrap().samples.last().unwrap().dts;
        let next = second.video.unwrap().samples[0].dts;
        assert_eq!(next - last, 3600);
    }

    #[test]
    fn reads_packed_audio_with_its_id3_time_stamp() {
        let owner = b"com.apple.streaming.transportStreamTimestamp\0";
        let mut frame = b"PRIV".to_vec();
        frame.extend_from_slice(&[0, 0, 0, (owner.len() + 8) as u8, 0, 0]);
        frame.extend_from_slice(owner);
        frame.extend_from_slice(&900_000u64.to_be_bytes());
        let mut segment = b"ID3\x04\0\0\0\0\0".to_vec();
        segment.push(frame.len() as u8);
        segment.extend(frame);
        for _ in 0..3 {
            segment.extend(adts(50));
        }
        assert!(looks_like_packed_audio(&segment));
        let mut reader = TsReader::new(Vec::new());
        let audio = reader.packed_audio(&segment).unwrap().audio.unwrap();
        assert_eq!(audio.samples.len(), 3);
        assert_eq!(audio.samples[0].dts, 480_000);
        assert_eq!(audio.samples[2].dts, 482_048);
    }

    #[test]
    fn reads_ac3_frame_lengths() {
        // 48 kHz, frmsizecod 20 (192 kbps): 384 words.
        assert_eq!(
            dolby_frame_len(&[0x0B, 0x77, 0, 0, 20, 0], Kind::Ac3),
            Some(768)
        );
        // 44.1 kHz, frmsizecod 0 and 1 (32 kbps): 69 and 70 words.
        assert_eq!(
            dolby_frame_len(&[0x0B, 0x77, 0, 0, 0x40, 0], Kind::Ac3),
            Some(138)
        );
        assert_eq!(
            dolby_frame_len(&[0x0B, 0x77, 0, 0, 0x41, 0], Kind::Ac3),
            Some(140)
        );
        assert_eq!(
            dolby_frame_len(&[0x0B, 0x77, 0x01, 0x7F, 0, 0], Kind::Eac3),
            Some(768)
        );
    }

    #[test]
    fn junk_is_refused_or_skipped_without_panicking() {
        let mut reader = TsReader::new(Vec::new());
        assert!(reader.segment(&[1, 2, 3]).is_err());
        let mut damaged = segment(0, 10);
        for (n, byte) in damaged.iter_mut().enumerate() {
            if n % 97 == 5 {
                *byte ^= 0x5A;
            }
        }
        let _ = reader.segment(&damaged);
    }
}
