//! H.264 and HEVC access units as an MP4 needs them: Annex B start codes turned into four-byte
//! lengths, and the parameter sets turned into an `avcC` or `hvcC` record with the picture size.

/// Where each start code in `data` begins, and where the unit after it begins.
pub fn start_codes(data: &[u8]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut i = 0;
    while i + 3 <= data.len() {
        if data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1 {
            // A four-byte start code's leading zero belongs to the code, not the unit before.
            let code = if i > 0 && data[i - 1] == 0 { i - 1 } else { i };
            out.push((code, i + 3));
            i += 3;
        } else {
            i += 1;
        }
    }
    out
}

/// A unit without the zero bytes that may pad it before the next start code.
pub fn trim_trailing_zeros(mut unit: Vec<u8>) -> Vec<u8> {
    while unit.last() == Some(&0) {
        unit.pop();
    }
    unit
}

/// The unit with its emulation-prevention bytes (`00 00 03`) removed.
pub fn rbsp(unit: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(unit.len());
    let mut zeros = 0;
    for &byte in unit {
        if zeros >= 2 && byte == 3 {
            zeros = 0;
            continue;
        }
        zeros = if byte == 0 { zeros + 1 } else { 0 };
        out.push(byte);
    }
    out
}

struct Bits<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Bits<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }

    fn bit(&mut self) -> Option<u32> {
        let byte = *self.data.get(self.pos / 8)?;
        let bit = (byte >> (7 - self.pos % 8)) & 1;
        self.pos += 1;
        Some(u32::from(bit))
    }

    fn bits(&mut self, count: usize) -> Option<u32> {
        let mut value = 0u32;
        for _ in 0..count {
            value = value << 1 | self.bit()?;
        }
        Some(value)
    }

    fn skip(&mut self, count: usize) -> Option<()> {
        self.pos += count;
        (self.pos <= self.data.len() * 8).then_some(())
    }

    /// Exp-Golomb unsigned.
    fn ue(&mut self) -> Option<u32> {
        let mut zeros = 0;
        while self.bit()? == 0 {
            zeros += 1;
            if zeros > 31 {
                return None;
            }
        }
        let rest = self.bits(zeros)?;
        Some((1u32 << zeros) - 1 + rest)
    }

    fn se(&mut self) -> Option<i32> {
        let value = self.ue()?;
        let magnitude = i32::try_from(value.div_ceil(2)).ok()?;
        Some(if value % 2 == 1 {
            magnitude
        } else {
            -magnitude
        })
    }
}

/// What a sequence parameter set says about the picture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Picture {
    pub width: u32,
    pub height: u32,
}

fn skip_scaling_list(bits: &mut Bits, size: usize) -> Option<()> {
    let (mut last, mut next) = (8i32, 8i32);
    for _ in 0..size {
        if next != 0 {
            next = (last + bits.se()? + 256) % 256;
        }
        if next != 0 {
            last = next;
        }
    }
    Some(())
}

const HIGH_PROFILES: [u32; 12] = [100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134];

/// The picture size an H.264 SPS describes (the unit includes its one-byte header).
pub fn avc_picture(sps: &[u8]) -> Option<Picture> {
    let data = rbsp(sps.get(1..)?);
    let mut bits = Bits::new(&data);
    let profile = bits.bits(8)?;
    bits.skip(16)?;
    bits.ue()?;
    let mut chroma = 1;
    if HIGH_PROFILES.contains(&profile) || profile == 135 {
        chroma = bits.ue()?;
        if chroma == 3 {
            bits.skip(1)?;
        }
        bits.ue()?;
        bits.ue()?;
        bits.skip(1)?;
        if bits.bit()? == 1 {
            for i in 0..if chroma == 3 { 12 } else { 8 } {
                if bits.bit()? == 1 {
                    skip_scaling_list(&mut bits, if i < 6 { 16 } else { 64 })?;
                }
            }
        }
    }
    bits.ue()?;
    match bits.ue()? {
        0 => {
            bits.ue()?;
        }
        1 => {
            bits.skip(1)?;
            bits.se()?;
            bits.se()?;
            for _ in 0..bits.ue()?.min(255) {
                bits.se()?;
            }
        }
        _ => {}
    }
    bits.ue()?;
    bits.skip(1)?;
    let width_mbs = bits.ue()? + 1;
    let height_units = bits.ue()? + 1;
    let frame_only = bits.bit()?;
    if frame_only == 0 {
        bits.skip(1)?;
    }
    bits.skip(1)?;
    let (mut crop_x, mut crop_y) = (0, 0);
    if bits.bit()? == 1 {
        let (left, right, top, bottom) = (bits.ue()?, bits.ue()?, bits.ue()?, bits.ue()?);
        let (unit_x, unit_y) = if chroma == 0 {
            (1, 2 - frame_only)
        } else {
            (2, 2 * (2 - frame_only))
        };
        crop_x = unit_x * (left + right);
        crop_y = unit_y * (top + bottom);
    }
    Some(Picture {
        width: (width_mbs * 16).checked_sub(crop_x)?,
        height: ((2 - frame_only) * height_units * 16).checked_sub(crop_y)?,
    })
}

/// An `avcC` record for one SPS and one PPS, with four-byte lengths.
pub fn avcc(sps: &[u8], pps: &[u8]) -> Option<Vec<u8>> {
    let mut out = vec![1, *sps.get(1)?, *sps.get(2)?, *sps.get(3)?, 0xFF, 0xE1];
    out.extend_from_slice(&u16::try_from(sps.len()).ok()?.to_be_bytes());
    out.extend_from_slice(sps);
    out.push(1);
    out.extend_from_slice(&u16::try_from(pps.len()).ok()?.to_be_bytes());
    out.extend_from_slice(pps);
    Some(out)
}

/// What an HEVC SPS says: the picture, and the fields `hvcC` repeats.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HevcSps {
    pub picture: Picture,
    /// `general_profile_space` through `general_level_idc`: 12 bytes, copied as they are.
    general: [u8; 12],
    sub_layers: u8,
    nesting: bool,
    chroma: u8,
    luma_depth: u8,
    chroma_depth: u8,
}

/// Reads an HEVC SPS (the unit includes its two-byte header).
pub fn hevc_sps(sps: &[u8]) -> Option<HevcSps> {
    let data = rbsp(sps.get(2..)?);
    let first = *data.first()?;
    let max_sub_layers = (first >> 1) & 7;
    let general: [u8; 12] = data.get(1..13)?.try_into().ok()?;
    let mut bits = Bits::new(&data);
    bits.skip(8 + 96)?;
    let mut present = Vec::new();
    for _ in 0..max_sub_layers {
        present.push((bits.bit()?, bits.bit()?));
    }
    if max_sub_layers > 0 {
        bits.skip(2 * (8 - usize::from(max_sub_layers)))?;
    }
    for (profile, level) in present {
        if profile == 1 {
            bits.skip(88)?;
        }
        if level == 1 {
            bits.skip(8)?;
        }
    }
    bits.ue()?;
    let chroma = bits.ue()?;
    if chroma == 3 {
        bits.skip(1)?;
    }
    let width = bits.ue()?;
    let height = bits.ue()?;
    let (mut crop_x, mut crop_y) = (0, 0);
    if bits.bit()? == 1 {
        let (left, right, top, bottom) = (bits.ue()?, bits.ue()?, bits.ue()?, bits.ue()?);
        let sub_width = if chroma == 1 || chroma == 2 { 2 } else { 1 };
        let sub_height = if chroma == 1 { 2 } else { 1 };
        crop_x = sub_width * (left + right);
        crop_y = sub_height * (top + bottom);
    }
    let luma_depth = bits.ue()?;
    let chroma_depth = bits.ue()?;
    Some(HevcSps {
        picture: Picture {
            width: width.checked_sub(crop_x)?,
            height: height.checked_sub(crop_y)?,
        },
        general,
        sub_layers: max_sub_layers + 1,
        nesting: first & 1 == 1,
        chroma: u8::try_from(chroma.min(3)).ok()?,
        luma_depth: u8::try_from(luma_depth.min(7)).ok()?,
        chroma_depth: u8::try_from(chroma_depth.min(7)).ok()?,
    })
}

/// An `hvcC` record holding one VPS, SPS and PPS, with four-byte lengths.
pub fn hvcc(vps: &[u8], sps: &[u8], pps: &[u8]) -> Option<Vec<u8>> {
    let info = hevc_sps(sps)?;
    let mut out = vec![1];
    out.extend_from_slice(&info.general);
    out.extend_from_slice(&[
        0xF0,
        0x00,
        0xFC,
        0xFC | info.chroma,
        0xF8 | info.luma_depth,
        0xF8 | info.chroma_depth,
        0,
        0,
        (info.sub_layers.min(7) << 3) | (u8::from(info.nesting) << 2) | 3,
        3,
    ]);
    for (kind, unit) in [(32u8, vps), (33, sps), (34, pps)] {
        out.push(0x80 | kind);
        out.extend_from_slice(&1u16.to_be_bytes());
        out.extend_from_slice(&u16::try_from(unit.len()).ok()?.to_be_bytes());
        out.extend_from_slice(unit);
    }
    Some(out)
}

/// The units joined with four-byte length prefixes, as an MP4 sample holds them.
pub fn length_prefixed(units: &[&[u8]]) -> Vec<u8> {
    let mut out = Vec::with_capacity(units.iter().map(|u| u.len() + 4).sum());
    for unit in units {
        out.extend_from_slice(&u32::try_from(unit.len()).unwrap_or(0).to_be_bytes());
        out.extend_from_slice(unit);
    }
    out
}

#[cfg(test)]
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
mod tests {
    use super::*;

    // A 1280x720 High-profile SPS and its PPS, as x264 writes them.
    const SPS_720: [u8; 26] = [
        0x67, 0x64, 0x00, 0x1F, 0xAC, 0xD9, 0x40, 0x50, 0x05, 0xBB, 0x01, 0x10, 0x00, 0x00, 0x03,
        0x00, 0x10, 0x00, 0x00, 0x03, 0x03, 0x00, 0xF1, 0x83, 0x19, 0x60,
    ];
    const PPS: [u8; 6] = [0x68, 0xEB, 0xE3, 0xCB, 0x22, 0xC0];

    #[test]
    fn finds_start_codes_of_both_lengths() {
        let data = [
            0, 0, 0, 1, 9, 0xF0, 0, 0, 1, 0x65, 1, 2, 0, 0, 0, 1, 0x41, 7,
        ];
        assert_eq!(start_codes(&data), [(0, 4), (6, 9), (12, 16)]);
        assert_eq!(trim_trailing_zeros(vec![0x65, 1, 0, 0]), [0x65, 1]);
        assert_eq!(length_prefixed(&[&[0x65, 1, 2]]), [0, 0, 0, 3, 0x65, 1, 2]);
    }

    #[test]
    fn removes_emulation_prevention() {
        assert_eq!(rbsp(&[1, 0, 0, 3, 1, 0, 0, 3, 0]), [1, 0, 0, 1, 0, 0, 0]);
    }

    #[test]
    fn reads_the_size_of_an_h264_picture() {
        assert_eq!(
            avc_picture(&SPS_720),
            Some(Picture {
                width: 1280,
                height: 720
            })
        );
        let record = avcc(&SPS_720, &PPS).unwrap();
        assert_eq!(&record[..6], &[1, 0x64, 0x00, 0x1F, 0xFF, 0xE1]);
        assert_eq!(record.len(), 6 + 2 + SPS_720.len() + 1 + 2 + PPS.len());
    }

    #[test]
    fn reads_an_hevc_sps_and_builds_its_record() {
        // Main profile, level 4 (120), 1920x1080 (coded 1920x1088, 8 lines cropped), from x265.
        let sps = [
            0x42, 0x01, 0x01, 0x01, 0x60, 0x00, 0x00, 0x03, 0x00, 0x90, 0x00, 0x00, 0x03, 0x00,
            0x00, 0x03, 0x00, 0x78, 0xA0, 0x03, 0xC0, 0x80, 0x10, 0xE5, 0x96, 0x56, 0x69, 0x24,
            0xCA, 0xF0, 0x16, 0x80, 0x80, 0x00, 0x00, 0x03, 0x00, 0x80, 0x00, 0x00, 0x0C, 0x04,
        ];
        let info = hevc_sps(&sps).unwrap();
        assert_eq!(
            info.picture,
            Picture {
                width: 1920,
                height: 1080
            }
        );
        assert_eq!(info.general[0], 0x01);
        assert_eq!(info.general[11], 120);
        let record = hvcc(&[0x40, 0x01, 0x0C], &sps, &[0x44, 0x01, 0xC1]).unwrap();
        assert_eq!(record[0], 1);
        assert_eq!(record[22], 3);
        assert_eq!(record[23], 0x80 | 32);
    }

    #[test]
    fn garbage_is_refused_without_panicking() {
        for len in 0..40 {
            let junk: Vec<u8> = (0..len).map(|i| (i * 37 % 251) as u8).collect();
            let _ = avc_picture(&junk);
            let _ = hevc_sps(&junk);
            let _ = start_codes(&junk);
        }
    }
}
