//! MKV codecs the remux carries into MP4, with the sample entry each becomes: H.264 and HEVC
//! video, AAC, AC-3 and E-AC-3 audio. Anything else is left to an external player.

use crate::commands::downloads::muxer::boxes::{Payload, full_box, mp4_box};

use super::layout::Track;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Codec {
    Avc,
    Hevc,
    Aac,
    Ac3,
    Eac3,
}

impl Codec {
    pub fn of(track: &Track) -> Option<Self> {
        let id = track.codec.as_str();
        match id {
            "V_MPEG4/ISO/AVC" => Some(Self::Avc),
            "V_MPEGH/ISO/HEVC" => Some(Self::Hevc),
            "A_AC3" => Some(Self::Ac3),
            "A_EAC3" => Some(Self::Eac3),
            _ if id.starts_with("A_AAC") => Some(Self::Aac),
            _ => None,
        }
    }

    pub fn is_video(self) -> bool {
        matches!(self, Self::Avc | Self::Hevc)
    }
}

const AAC_RATES: [u32; 13] = [
    96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8_000,
    7_350,
];
const AC3_RATES: [u32; 3] = [48_000, 44_100, 32_000];

/// The `AudioSpecificConfig` an AAC track carries, or one built from its rate and channels for
/// old files that name the profile in the codec id instead.
pub fn aac_config(track: &Track) -> Vec<u8> {
    if track.private.len() >= 2 {
        return track.private.clone();
    }
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    // Rates are small and positive.
    let rate = track.sample_rate as u32;
    let index = AAC_RATES
        .iter()
        .position(|&r| r == rate)
        .and_then(|i| u16::try_from(i).ok())
        .unwrap_or(3);
    let object: u16 = if track.codec.contains("/SBR") { 5 } else { 2 };
    let channels = u16::try_from(track.channels.min(7)).unwrap_or(2);
    (object << 11 | index << 7 | channels << 3)
        .to_be_bytes()
        .to_vec()
}

/// The sample rate an AAC config decodes at (the core rate for HE-AAC).
pub fn aac_rate(config: &[u8]) -> Option<u32> {
    let bits = u32::from(*config.first()?) << 8 | u32::from(*config.get(1)?);
    let object = bits >> 11;
    if object == 31 {
        return None;
    }
    let index = (bits >> 7) & 0x0F;
    if index == 15 {
        let wide = u32::from_be_bytes([
            *config.get(1)?,
            *config.get(2)?,
            *config.get(3)?,
            *config.get(4)?,
        ]);
        return Some((wide >> 15) & 0x00FF_FFFF);
    }
    AAC_RATES.get(index as usize).copied()
}

/// What an AC-3 frame header says, for the `dac3` box and the timing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Ac3Info {
    pub rate: u32,
    pub channels: u16,
    pub samples: u32,
    config: [u8; 3],
}

struct Bits<'a> {
    data: &'a [u8],
    pos: usize,
}

impl Bits<'_> {
    fn read(&mut self, count: usize) -> Option<u32> {
        let mut value = 0u32;
        for _ in 0..count {
            let byte = *self.data.get(self.pos / 8)?;
            let bit = (byte >> (7 - self.pos % 8)) & 1;
            value = value << 1 | u32::from(bit);
            self.pos += 1;
        }
        Some(value)
    }
}

const ACMOD_CHANNELS: [u16; 8] = [2, 1, 2, 3, 3, 4, 4, 5];

/// An AC-3 frame's header (`syncinfo` and the start of `bsi`).
pub fn ac3_info(frame: &[u8]) -> Option<Ac3Info> {
    if frame.get(..2)? != [0x0B, 0x77] {
        return None;
    }
    let mut bits = Bits {
        data: frame,
        pos: 32,
    };
    let fscod = bits.read(2)?;
    let frmsizecod = bits.read(6)?;
    let bsid = bits.read(5)?;
    let bsmod = bits.read(3)?;
    let acmod = bits.read(3)?;
    if acmod & 1 != 0 && acmod != 1 {
        bits.read(2)?;
    }
    if acmod & 4 != 0 {
        bits.read(2)?;
    }
    if acmod == 2 {
        bits.read(2)?;
    }
    let lfe = bits.read(1)?;
    let rate = *AC3_RATES.get(fscod as usize)?;
    let packed =
        fscod << 22 | bsid << 17 | bsmod << 14 | acmod << 11 | lfe << 10 | (frmsizecod >> 1) << 5;
    let [_, a, b, c] = packed.to_be_bytes();
    Some(Ac3Info {
        rate,
        channels: ACMOD_CHANNELS[acmod as usize] + u16::try_from(lfe).ok()?,
        samples: 1536,
        config: [a, b, c],
    })
}

/// What an E-AC-3 frame header says, for the `dec3` box and the timing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Eac3Info {
    pub rate: u32,
    pub channels: u16,
    pub samples: u32,
    config: Vec<u8>,
}

pub fn eac3_info(frame: &[u8]) -> Option<Eac3Info> {
    if frame.get(..2)? != [0x0B, 0x77] {
        return None;
    }
    let mut bits = Bits {
        data: frame,
        pos: 16,
    };
    let _strmtyp = bits.read(2)?;
    let _substream = bits.read(3)?;
    let frmsiz = bits.read(11)?;
    let fscod = bits.read(2)?;
    let (rate, blocks) = if fscod == 3 {
        let reduced = bits.read(2)?;
        (*AC3_RATES.get(reduced as usize)? / 2, 6)
    } else {
        let numblkscod = bits.read(2)?;
        (
            *AC3_RATES.get(fscod as usize)?,
            [1, 2, 3, 6][numblkscod as usize],
        )
    };
    let acmod = bits.read(3)?;
    let lfe = bits.read(1)?;
    let bsid = bits.read(5)?;
    let samples = blocks * 256;
    let frame_bytes = (frmsiz + 1) * 2;
    let data_rate =
        (u64::from(frame_bytes) * 8 * u64::from(rate) / u64::from(samples) / 1000).min(8191);
    let fscod_out = if fscod == 3 { 3 } else { fscod };
    let mut out = Payload::new();
    // data_rate(13) num_ind_sub(3); then fscod(2) bsid(5) reserved(1) asvc(1) bsmod(3) acmod(3)
    // lfeon(1) reserved(3) num_dep_sub(4) reserved(1).
    out.u16(u16::try_from(data_rate << 3).ok()?);
    let independent = fscod_out << 22 | bsid << 17 | acmod << 9 | lfe << 8;
    let [_, a, b, c] = independent.to_be_bytes();
    out.u8(a).u8(b).u8(c);
    Some(Eac3Info {
        rate,
        channels: ACMOD_CHANNELS[acmod as usize] + u16::try_from(lfe).ok()?,
        samples,
        config: out.finish(),
    })
}

pub fn visual_entry(
    kind: [u8; 4],
    width: u32,
    height: u32,
    config_kind: [u8; 4],
    config: &[u8],
) -> Vec<u8> {
    let mut body = Payload::new();
    body.zeros(6).u16(1).u16(0).u16(0).zeros(12);
    body.u16(u16::try_from(width).unwrap_or(u16::MAX))
        .u16(u16::try_from(height).unwrap_or(u16::MAX));
    body.u32(0x0048_0000)
        .u32(0x0048_0000)
        .u32(0)
        .u16(1)
        .zeros(32)
        .u16(0x0018)
        .u16(0xFFFF);
    body.bytes(&mp4_box(&config_kind, config));
    mp4_box(&kind, &body.finish())
}

fn audio_entry(kind: [u8; 4], channels: u16, rate: u32, config: &[u8]) -> Vec<u8> {
    let mut body = Payload::new();
    body.zeros(6)
        .u16(1)
        .zeros(8)
        .u16(channels)
        .u16(16)
        .u16(0)
        .u16(0);
    body.u32(if rate > 0xFFFF { 0 } else { rate << 16 });
    body.bytes(config);
    mp4_box(&kind, &body.finish())
}

/// An MPEG-4 descriptor, its length in the four-byte form (7 bits a byte, top bit "more").
fn descriptor(tag: u8, body: &[u8]) -> Vec<u8> {
    let len = u32::try_from(body.len()).unwrap_or(0);
    let septet = |shift: u32| u8::try_from((len >> shift) & 0x7F).unwrap_or(0);
    let mut out = vec![
        tag,
        0x80 | septet(21),
        0x80 | septet(14),
        0x80 | septet(7),
        septet(0),
    ];
    out.extend_from_slice(body);
    out
}

fn esds(config: &[u8]) -> Vec<u8> {
    let mut decoder = Payload::new();
    decoder.u8(0x40).u8(0x15).zeros(3).u32(0).u32(0);
    decoder.bytes(&descriptor(0x05, config));
    let mut es = Payload::new();
    es.u16(1).u8(0);
    es.bytes(&descriptor(0x04, &decoder.finish()));
    es.bytes(&descriptor(0x06, &[0x02]));
    full_box(b"esds", 0, 0, &descriptor(0x03, &es.finish()))
}

pub fn avc_entry(track: &Track) -> Vec<u8> {
    visual_entry(
        *b"avc1",
        track.width,
        track.height,
        *b"avcC",
        &track.private,
    )
}

pub fn hevc_entry(track: &Track) -> Vec<u8> {
    visual_entry(
        *b"hvc1",
        track.width,
        track.height,
        *b"hvcC",
        &track.private,
    )
}

pub fn aac_entry(config: &[u8], channels: u16, rate: u32) -> Vec<u8> {
    audio_entry(*b"mp4a", channels, rate, &esds(config))
}

pub fn ac3_entry(info: &Ac3Info) -> Vec<u8> {
    audio_entry(
        *b"ac-3",
        info.channels,
        info.rate,
        &mp4_box(b"dac3", &info.config),
    )
}

pub fn eac3_entry(info: &Eac3Info) -> Vec<u8> {
    audio_entry(
        *b"ec-3",
        info.channels,
        info.rate,
        &mp4_box(b"dec3", &info.config),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_aac_configs() {
        // AAC-LC, 48 kHz, stereo.
        assert_eq!(aac_rate(&[0x11, 0x90]), Some(48_000));
        // HE-AAC signalled as AAC-LC at 24 kHz plus SBR: the core rate.
        assert_eq!(aac_rate(&[0x13, 0x10]), Some(24_000));
    }

    #[test]
    fn reads_ac3_and_eac3_headers() {
        // 48 kHz, 192 kbps (frmsizecod 20), bsid 8, acmod 2 (stereo), no LFE.
        let ac3 = [0x0B, 0x77, 0, 0, 0b0001_0100, 0b0100_0000, 0b0100_0000, 0];
        let info = ac3_info(&ac3).unwrap();
        assert_eq!((info.rate, info.channels, info.samples), (48_000, 2, 1536));
        assert_eq!(info.config, [0x10, 0x11, 0x40]);
        // E-AC-3: frmsiz 383 (768 bytes), 48 kHz, 6 blocks, acmod 7 + LFE, bsid 16.
        let eac3 = [
            0x0B,
            0x77,
            0b0000_0001,
            0b0111_1111,
            0b0011_1111,
            0b1000_0000,
            0,
            0,
        ];
        let info = eac3_info(&eac3).unwrap();
        assert_eq!((info.rate, info.channels, info.samples), (48_000, 6, 1536));
        assert_eq!(info.config.len(), 5);
        assert_eq!(
            u16::from_be_bytes([info.config[0], info.config[1]]) >> 3,
            192
        );
    }
}
