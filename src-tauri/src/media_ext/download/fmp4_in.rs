//! Fragmented MP4 as HLS and our own files carry it: the init section's tracks (their sample
//! entries copied whole) and each `moof` + `mdat` read into samples.

use super::media::{Codec, Format, Parsed, Piece, Role, Sample};

/// The top-level boxes of `data` as (type, offset, whole length).
pub fn boxes(data: &[u8]) -> Vec<([u8; 4], usize, usize)> {
    let mut out = Vec::new();
    let mut at = 0;
    while at + 8 <= data.len() {
        let mut size =
            u32::from_be_bytes([data[at], data[at + 1], data[at + 2], data[at + 3]]) as usize;
        let kind: [u8; 4] = [data[at + 4], data[at + 5], data[at + 6], data[at + 7]];
        if size == 1 {
            let Some(large) = data.get(at + 8..at + 16) else {
                break;
            };
            size = usize::try_from(u64::from_be_bytes(large.try_into().unwrap_or([0; 8])))
                .unwrap_or(usize::MAX);
        } else if size == 0 {
            size = data.len() - at;
        }
        if size < 8 || at + size > data.len() {
            break;
        }
        out.push((kind, at, size));
        at += size;
    }
    out
}

/// The body of the first child box of type `kind`.
fn child(data: &[u8], kind: [u8; 4]) -> Option<&[u8]> {
    boxes(data)
        .into_iter()
        .find(|(k, ..)| *k == kind)
        .map(|(_, at, len)| &data[at + 8..at + len])
}

fn children(data: &[u8], kind: [u8; 4]) -> Vec<&[u8]> {
    boxes(data)
        .into_iter()
        .filter(|(k, ..)| *k == kind)
        .map(|(_, at, len)| &data[at + 8..at + len])
        .collect()
}

fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

fn u64_at(data: &[u8], at: usize) -> Option<u64> {
    Some(u64::from_be_bytes(data.get(at..at + 8)?.try_into().ok()?))
}

/// One track of an init section.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InitTrack {
    pub id: u32,
    pub format: Format,
    default_duration: u32,
    default_size: u32,
    default_flags: u32,
}

/// Reads an init section (`ftyp` + `moov`): video and audio tracks with a codec we can write.
pub fn init(data: &[u8]) -> Result<Vec<InitTrack>, String> {
    let moov = child(data, *b"moov").ok_or("the init section has no moov")?;
    let mut defaults = std::collections::HashMap::new();
    if let Some(mvex) = child(moov, *b"mvex") {
        for trex in children(mvex, *b"trex") {
            if let (Some(id), Some(duration), Some(size), Some(flags)) = (
                u32_at(trex, 4),
                u32_at(trex, 12),
                u32_at(trex, 16),
                u32_at(trex, 20),
            ) {
                defaults.insert(id, (duration, size, flags));
            }
        }
    }
    let mut out = Vec::new();
    for trak in children(moov, *b"trak") {
        let Some(track) = init_track(trak, &defaults) else {
            continue;
        };
        out.push(track);
    }
    if out
        .iter()
        .any(|t| matches!(&t.format.entry.get(4..8), Some(b"encv" | b"enca")))
    {
        return Err("the stream is encrypted".into());
    }
    Ok(out)
}

fn init_track(
    trak: &[u8],
    defaults: &std::collections::HashMap<u32, (u32, u32, u32)>,
) -> Option<InitTrack> {
    let tkhd = child(trak, *b"tkhd")?;
    let id = if tkhd.first()? == &1 {
        u32_at(tkhd, 20)?
    } else {
        u32_at(tkhd, 12)?
    };
    let mdia = child(trak, *b"mdia")?;
    let mdhd = child(mdia, *b"mdhd")?;
    let timescale = if mdhd.first()? == &1 {
        u32_at(mdhd, 20)?
    } else {
        u32_at(mdhd, 12)?
    };
    let handler = child(mdia, *b"hdlr")?.get(8..12)?;
    let role = match handler {
        b"vide" => Role::Video,
        b"soun" => Role::Audio,
        _ => return None,
    };
    let stbl = child(child(mdia, *b"minf")?, *b"stbl")?;
    let stsd = child(stbl, *b"stsd")?;
    let (_, at, len) = *boxes(stsd.get(8..)?).first()?;
    let entry = stsd.get(8 + at..8 + at + len)?.to_vec();
    let codec = Codec::of_entry(&entry)?;
    let (width, height) = if role == Role::Video {
        (
            u32::from(u16::from_be_bytes(entry.get(32..34)?.try_into().ok()?)),
            u32::from(u16::from_be_bytes(entry.get(34..36)?.try_into().ok()?)),
        )
    } else {
        (0, 0)
    };
    let (default_duration, default_size, default_flags) =
        defaults.get(&id).copied().unwrap_or((0, 0, 0));
    Some(InitTrack {
        id,
        format: Format {
            role,
            codec,
            timescale,
            entry,
            width,
            height,
        },
        default_duration,
        default_size,
        default_flags,
    })
}

const NON_SYNC: u32 = 0x0001_0000;

/// The samples of every `moof` + `mdat` in `data`, sorted into the video and audio track.
pub fn segment(data: &[u8], tracks: &[InitTrack]) -> Result<Parsed, String> {
    let video = tracks.iter().find(|t| t.format.role == Role::Video);
    let audio = tracks.iter().find(|t| t.format.role == Role::Audio);
    let mut parsed = Parsed::default();
    let mut found = false;
    for (kind, at, len) in boxes(data) {
        if &kind != b"moof" {
            continue;
        }
        found = true;
        let moof = &data[at + 8..at + len];
        for traf in children(moof, *b"traf") {
            let Some(id) = child(traf, *b"tfhd").and_then(|t| u32_at(t, 4)) else {
                continue;
            };
            let (track, slot) = if video.is_some_and(|t| t.id == id) {
                (video, &mut parsed.video)
            } else if audio.is_some_and(|t| t.id == id) {
                (audio, &mut parsed.audio)
            } else {
                continue;
            };
            let Some(track) = track else {
                continue;
            };
            let samples = traf_samples(data, at, traf, track)?;
            slot.get_or_insert_with(|| Piece {
                format: track.format.clone(),
                samples: Vec::new(),
            })
            .samples
            .extend(samples);
        }
    }
    if found {
        Ok(parsed)
    } else {
        Err("the segment has no moof".into())
    }
}

fn traf_samples(
    data: &[u8],
    moof_at: usize,
    traf: &[u8],
    track: &InitTrack,
) -> Result<Vec<Sample>, String> {
    let tfhd = child(traf, *b"tfhd").ok_or("traf without tfhd")?;
    let flags = u32_at(tfhd, 0).ok_or("short tfhd")? & 0x00FF_FFFF;
    let mut at = 8;
    let mut base = moof_at as u64;
    if flags & 0x01 != 0 {
        base = u64_at(tfhd, at).ok_or("short tfhd")?;
        at += 8;
    }
    if flags & 0x02 != 0 {
        at += 4;
    }
    let mut duration = track.default_duration;
    let mut size = track.default_size;
    let mut sample_flags = track.default_flags;
    if flags & 0x08 != 0 {
        duration = u32_at(tfhd, at).ok_or("short tfhd")?;
        at += 4;
    }
    if flags & 0x10 != 0 {
        size = u32_at(tfhd, at).ok_or("short tfhd")?;
        at += 4;
    }
    if flags & 0x20 != 0 {
        sample_flags = u32_at(tfhd, at).ok_or("short tfhd")?;
    }
    let mut dts = child(traf, *b"tfdt").map_or(Some(0), |tfdt| {
        if tfdt.first() == Some(&1) {
            u64_at(tfdt, 4)
        } else {
            u32_at(tfdt, 4).map(u64::from)
        }
    });
    let mut out = Vec::new();
    let mut next_data = base;
    for trun in children(traf, *b"trun") {
        let header = u32_at(trun, 0).ok_or("short trun")?;
        let (version, run_flags) = (header >> 24, header & 0x00FF_FFFF);
        let count = u32_at(trun, 4).ok_or("short trun")? as usize;
        let mut at = 8;
        // Data offsets count from the base; a run without one follows the run before.
        let mut offset = next_data;
        if run_flags & 0x01 != 0 {
            let raw = u32_at(trun, at).ok_or("short trun")?;
            let relative = i64::from(i32::from_be_bytes(raw.to_be_bytes()));
            offset = base.checked_add_signed(relative).ok_or("bad data offset")?;
            at += 4;
        }
        let mut first_flags = None;
        if run_flags & 0x04 != 0 {
            first_flags = Some(u32_at(trun, at).ok_or("short trun")?);
            at += 4;
        }
        let mut pos = usize::try_from(offset).map_err(|_| "bad data offset")?;
        for n in 0..count.min(1_000_000) {
            let mut take = |flag: u32| -> Result<Option<u32>, String> {
                if run_flags & flag == 0 {
                    return Ok(None);
                }
                let value = u32_at(trun, at).ok_or("short trun")?;
                at += 4;
                Ok(Some(value))
            };
            let d = take(0x100)?.unwrap_or(duration);
            let s = take(0x200)?.unwrap_or(size) as usize;
            let f = take(0x400)?
                .or(if n == 0 { first_flags } else { None })
                .unwrap_or(sample_flags);
            let cto = take(0x800)?.map_or(0, |raw| {
                if version == 0 {
                    i32::try_from(raw).unwrap_or(i32::MAX)
                } else {
                    i32::from_be_bytes(raw.to_be_bytes())
                }
            });
            let bytes = data
                .get(pos..pos + s)
                .ok_or("sample past the segment's end")?;
            pos += s;
            let at_dts = dts.ok_or("no decode time")?;
            out.push(Sample {
                dts: i64::try_from(at_dts).map_err(|_| "decode time too large")?,
                cto,
                duration: Some(d),
                key: track.format.role == Role::Audio || f & NON_SYNC == 0,
                data: bytes.to_vec(),
            });
            dts = at_dts.checked_add(u64::from(d));
        }
        next_data = pos as u64;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media_ext::playback::mkv::fmp4::{self, Run, TrackOut};

    fn tracks() -> Vec<TrackOut> {
        vec![
            TrackOut {
                id: 1,
                video: true,
                timescale: 90_000,
                entry: crate::media_ext::download::media::avc_format(
                    &[1, 0x64, 0, 0x1F, 0xFF, 0xE0, 0],
                    640,
                    360,
                )
                .entry,
                width: 640,
                height: 360,
            },
            TrackOut {
                id: 2,
                video: false,
                timescale: 48_000,
                entry: crate::media_ext::playback::mkv::codecs::aac_entry(&[0x11, 0x90], 2, 48_000),
                width: 0,
                height: 0,
            },
        ]
    }

    #[test]
    fn reads_back_what_the_writer_wrote() {
        let init_bytes = fmp4::init(&tracks(), 4000);
        let read = init(&init_bytes).unwrap();
        assert_eq!(read.len(), 2);
        assert_eq!(read[0].format.codec, Codec::H264);
        assert_eq!((read[0].format.width, read[0].format.height), (640, 360));
        assert_eq!(read[1].format.timescale, 48_000);
        let fragment = fmp4::fragment(
            1,
            &[
                Run {
                    track: 1,
                    base: 9000,
                    samples: vec![
                        fmp4::Sample {
                            size: 3,
                            duration: 3600,
                            offset: 3600,
                            key: true,
                        },
                        fmp4::Sample {
                            size: 2,
                            duration: 3600,
                            offset: 0,
                            key: false,
                        },
                    ],
                    data: vec![1, 2, 3, 4, 5],
                },
                Run {
                    track: 2,
                    base: 4800,
                    samples: vec![fmp4::Sample {
                        size: 4,
                        duration: 1024,
                        offset: 0,
                        key: true,
                    }],
                    data: vec![6, 7, 8, 9],
                },
            ],
        );
        let parsed = segment(&fragment, &read).unwrap();
        let video = parsed.video.unwrap().samples;
        assert_eq!(video.len(), 2);
        assert_eq!(
            (video[0].dts, video[0].cto, video[0].key),
            (9000, 3600, true)
        );
        assert_eq!((video[1].dts, video[1].key), (12_600, false));
        assert_eq!(video[1].data, [4, 5]);
        let audio = parsed.audio.unwrap().samples;
        assert_eq!(
            (audio[0].dts, audio[0].data.clone()),
            (4800, vec![6, 7, 8, 9])
        );
    }

    #[test]
    fn junk_is_refused_without_panicking() {
        assert!(
            init(&[0, 0, 0, 8, b'm', b'o', b'o', b'v'])
                .unwrap_or_default()
                .is_empty()
        );
        assert!(segment(&[0; 64], &[]).is_err());
        let mut cut = fmp4::fragment(
            1,
            &[Run {
                track: 1,
                base: 0,
                samples: vec![fmp4::Sample {
                    size: 50,
                    duration: 1,
                    offset: 0,
                    key: true,
                }],
                data: vec![0; 50],
            }],
        );
        cut.truncate(cut.len() - 10);
        let tracks = init(&fmp4::init(&tracks(), 1)).unwrap();
        let _ = segment(&cut, &tracks);
    }
}
