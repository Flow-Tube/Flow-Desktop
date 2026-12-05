//! Fragmented MP4 output: an init segment (`ftyp` + `moov` with `mvex`) and one `moof` + `mdat`
//! per HLS segment, the shape hls.js and Media Source Extensions take.

use crate::commands::downloads::muxer::boxes::{Payload, container, full_box, mp4_box};

#[derive(Debug, Clone)]
pub struct TrackOut {
    pub id: u32,
    pub video: bool,
    pub timescale: u32,
    /// The `stsd` sample entry (`avc1`, `hvc1`, `mp4a`, `ac-3`, `ec-3`).
    pub entry: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sample {
    pub size: u32,
    pub duration: u32,
    /// Presentation minus decode time, in the track's timescale.
    pub offset: i32,
    pub key: bool,
}

/// One track's part of a fragment: its samples from `base` (decode time) and their bytes.
pub struct Run {
    pub track: u32,
    pub base: u64,
    pub samples: Vec<Sample>,
    pub data: Vec<u8>,
}

const MATRIX: [u32; 9] = [0x0001_0000, 0, 0, 0, 0x0001_0000, 0, 0, 0, 0x4000_0000];

fn tkhd(track: &TrackOut) -> Vec<u8> {
    let mut body = Payload::new();
    body.u32(0)
        .u32(0)
        .u32(track.id)
        .u32(0)
        .u32(0)
        .zeros(8)
        .u16(0)
        .u16(0);
    body.u16(if track.video { 0 } else { 0x0100 }).u16(0);
    for value in MATRIX {
        body.u32(value);
    }
    body.u32(track.width << 16).u32(track.height << 16);
    full_box(b"tkhd", 0, 3, &body.finish())
}

fn mdia(track: &TrackOut) -> Vec<u8> {
    let mut mdhd = Payload::new();
    // Undetermined language ("und", packed).
    mdhd.u32(0)
        .u32(0)
        .u32(track.timescale)
        .u32(0)
        .u16(0x55C4)
        .u16(0);
    let mut hdlr = Payload::new();
    hdlr.u32(0)
        .bytes(if track.video { b"vide" } else { b"soun" })
        .zeros(12)
        .bytes(b"Flow\0");
    let header = if track.video {
        full_box(b"vmhd", 0, 1, &[0; 8])
    } else {
        full_box(b"smhd", 0, 0, &[0; 4])
    };
    let mut dref = Payload::new();
    dref.u32(1).bytes(&full_box(b"url ", 0, 1, &[]));
    let mut stsd = Payload::new();
    stsd.u32(1).bytes(&track.entry);
    let stbl = container(
        b"stbl",
        &[
            full_box(b"stsd", 0, 0, &stsd.finish()),
            full_box(b"stts", 0, 0, &[0; 4]),
            full_box(b"stsc", 0, 0, &[0; 4]),
            full_box(b"stsz", 0, 0, &[0; 8]),
            full_box(b"stco", 0, 0, &[0; 4]),
        ],
    );
    let minf = container(
        b"minf",
        &[
            header,
            container(b"dinf", &[full_box(b"dref", 0, 0, &dref.finish())]),
            stbl,
        ],
    );
    container(
        b"mdia",
        &[
            full_box(b"mdhd", 0, 0, &mdhd.finish()),
            full_box(b"hdlr", 0, 0, &hdlr.finish()),
            minf,
        ],
    )
}

/// The init segment for these tracks; `duration_ms` is the whole title's length.
pub fn init(tracks: &[TrackOut], duration_ms: u64) -> Vec<u8> {
    let mut ftyp = Payload::new();
    ftyp.bytes(b"isom").u32(0x200).bytes(b"isomiso6mp41");
    let mut mvhd = Payload::new();
    mvhd.u32(0)
        .u32(0)
        .u32(1000)
        .u32(u32::try_from(duration_ms).unwrap_or(u32::MAX));
    mvhd.u32(0x0001_0000).u16(0x0100).zeros(10);
    for value in MATRIX {
        mvhd.u32(value);
    }
    mvhd.zeros(24)
        .u32(tracks.iter().map(|t| t.id).max().unwrap_or(0) + 1);
    let mut children = vec![full_box(b"mvhd", 0, 0, &mvhd.finish())];
    for track in tracks {
        children.push(container(b"trak", &[tkhd(track), mdia(track)]));
    }
    let trex: Vec<Vec<u8>> = tracks
        .iter()
        .map(|track| {
            let mut body = Payload::new();
            body.u32(track.id).u32(1).u32(0).u32(0).u32(0);
            full_box(b"trex", 0, 0, &body.finish())
        })
        .collect();
    children.push(container(b"mvex", &trex));
    [
        mp4_box(b"ftyp", &ftyp.finish()),
        container(b"moov", &children),
    ]
    .concat()
}

const KEY_FLAGS: u32 = 0x0200_0000;
const DELTA_FLAGS: u32 = 0x0101_0000;

fn moof(sequence: u32, runs: &[Run], offsets: &[i32]) -> Vec<u8> {
    let mut mfhd = Payload::new();
    mfhd.u32(sequence);
    let mut children = vec![full_box(b"mfhd", 0, 0, &mfhd.finish())];
    for (run, &offset) in runs.iter().zip(offsets) {
        let mut tfhd = Payload::new();
        tfhd.u32(run.track);
        let mut tfdt = Payload::new();
        tfdt.u64(run.base);
        let mut trun = Payload::new();
        trun.u32(u32::try_from(run.samples.len()).unwrap_or(u32::MAX))
            .i32(offset);
        for sample in &run.samples {
            trun.u32(sample.duration)
                .u32(sample.size)
                .u32(if sample.key { KEY_FLAGS } else { DELTA_FLAGS })
                .i32(sample.offset);
        }
        children.push(container(
            b"traf",
            &[
                // default-base-is-moof: data offsets count from this moof.
                full_box(b"tfhd", 0, 0x02_0000, &tfhd.finish()),
                full_box(b"tfdt", 1, 0, &tfdt.finish()),
                // Data offset, duration, size, flags and signed composition offset per sample.
                full_box(b"trun", 1, 0x0F01, &trun.finish()),
            ],
        ));
    }
    container(b"moof", &children)
}

/// One fragment: a `moof` describing every run, then an `mdat` with their bytes in order.
pub fn fragment(sequence: u32, runs: &[Run]) -> Vec<u8> {
    let placeholder = vec![0; runs.len()];
    let moof_len = moof(sequence, runs, &placeholder).len();
    let mut offsets = Vec::with_capacity(runs.len());
    let mut at = moof_len + 8;
    for run in runs {
        offsets.push(i32::try_from(at).unwrap_or(i32::MAX));
        at += run.data.len();
    }
    let data: Vec<u8> = runs
        .iter()
        .flat_map(|run| run.data.iter().copied())
        .collect();
    let mdat_len = u32::try_from(8 + data.len()).unwrap_or(u32::MAX);
    let mut out = moof(sequence, runs, &offsets);
    out.extend_from_slice(&mdat_len.to_be_bytes());
    out.extend_from_slice(b"mdat");
    out.extend(data);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn boxes(mut data: &[u8]) -> Vec<String> {
        let mut out = Vec::new();
        while data.len() >= 8 {
            let size = u32::from_be_bytes(data[..4].try_into().unwrap()) as usize;
            out.push(String::from_utf8_lossy(&data[4..8]).to_string());
            data = &data[size.min(data.len())..];
        }
        out
    }

    #[test]
    fn writes_init_and_fragments() {
        let video = TrackOut {
            id: 1,
            video: true,
            timescale: 90_000,
            entry: mp4_box(b"avc1", &[0; 8]),
            width: 1280,
            height: 720,
        };
        let init = init(&[video], 10_000);
        assert_eq!(boxes(&init), ["ftyp", "moov"]);
        let run = Run {
            track: 1,
            base: 3600,
            samples: vec![
                Sample {
                    size: 3,
                    duration: 3750,
                    offset: 0,
                    key: true,
                },
                Sample {
                    size: 2,
                    duration: 3750,
                    offset: -3750,
                    key: false,
                },
            ],
            data: vec![1, 2, 3, 4, 5],
        };
        let fragment = fragment(7, &[run]);
        assert_eq!(boxes(&fragment), ["moof", "mdat"]);
        // The run's data offset points at the mdat's payload.
        let moof_len = u32::from_be_bytes(fragment[..4].try_into().unwrap()) as usize;
        assert_eq!(&fragment[moof_len + 8..], &[1, 2, 3, 4, 5]);
        let trun = fragment.windows(4).position(|w| w == b"trun").unwrap();
        let offset = i32::from_be_bytes(fragment[trun + 12..trun + 16].try_into().unwrap());
        assert_eq!(usize::try_from(offset).unwrap(), moof_len + 8);
    }
}
