//! The segment index a format's head ends with: `sidx` in MP4, `Cues` in `WebM`. It maps the byte
//! ranges dash.js asks for to the times a SABR request is made of.

use crate::media_ext::playback::mkv::layout;

/// One media segment: its bytes in the file and the time it covers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Segment {
    pub start: u64,
    /// One past the last byte.
    pub end: u64,
    pub start_ms: i64,
    pub end_ms: i64,
}

/// The segments of a file of `size` bytes whose head (init data and index) is `head`.
#[must_use]
pub fn parse(head: &[u8], size: u64, duration_ms: i64) -> Option<Vec<Segment>> {
    let segments = if head.get(4..8) == Some(b"ftyp") {
        parse_sidx(head)
    } else {
        parse_cues(head, size, duration_ms)
    }?;
    (!segments.is_empty()).then_some(segments)
}

fn be(data: &[u8], at: usize, len: usize) -> Option<u64> {
    let bytes = data.get(at..at.checked_add(len)?)?;
    Some(bytes.iter().fold(0, |acc, &b| (acc << 8) | u64::from(b)))
}

fn parse_sidx(head: &[u8]) -> Option<Vec<Segment>> {
    let mut at = 0;
    loop {
        let size = usize::try_from(be(head, at, 4)?).ok()?;
        if head.get(at + 4..at + 8)? == b"sidx" {
            return read_sidx(head.get(at..at.checked_add(size)?)?, (at + size) as u64);
        }
        // A box that claims less than its own header would loop forever.
        at = at.checked_add(size.max(8))?;
    }
}

/// `sidx` counts its references from `anchor`, the first byte after the box.
fn read_sidx(sidx: &[u8], anchor: u64) -> Option<Vec<Segment>> {
    let timescale = be(sidx, 16, 4).filter(|scale| *scale > 0)?;
    let wide = if sidx.get(8)? == &0 { 4 } else { 8 };
    let mut ticks = be(sidx, 20, wide)?;
    let mut start = anchor + be(sidx, 20 + wide, wide)?;
    let first = 20 + 2 * wide + 4;
    let count = usize::try_from(be(sidx, first - 2, 2)?).ok()?;
    let to_ms = |ticks: u64| i64::try_from(u128::from(ticks) * 1000 / u128::from(timescale)).ok();
    (0..count)
        .map(|n| {
            let at = first + n * 12;
            let end = start + (be(sidx, at, 4)? & 0x7FFF_FFFF);
            let end_ticks = ticks + be(sidx, at + 4, 4)?;
            let segment = Segment {
                start,
                end,
                start_ms: to_ms(ticks)?,
                end_ms: to_ms(end_ticks)?,
            };
            start = end;
            ticks = end_ticks;
            Some(segment)
        })
        .collect()
}

fn parse_cues(head: &[u8], size: u64, duration_ms: i64) -> Option<Vec<Segment>> {
    let layout = layout::read_head(head).ok()?;
    let to_ms =
        |ticks: u64| i64::try_from(u128::from(ticks) * u128::from(layout.tick_ns) / 1_000_000).ok();
    layout
        .cues
        .iter()
        .enumerate()
        .map(|(n, cue)| {
            let next = layout.cues.get(n + 1);
            Some(Segment {
                start: layout.segment_start + cue.cluster,
                end: next.map_or(size, |next| layout.segment_start + next.cluster),
                start_ms: to_ms(cue.ticks)?,
                end_ms: next.map_or(Some(duration_ms), |next| to_ms(next.ticks))?,
            })
        })
        .collect()
}

#[cfg(test)]
pub mod tests {
    use super::*;

    fn boxed(name: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut out = u32::try_from(body.len() + 8)
            .unwrap()
            .to_be_bytes()
            .to_vec();
        out.extend(name);
        out.extend(body);
        out
    }

    /// An MP4 head whose `sidx` lists `(bytes, milliseconds)` segments.
    pub fn mp4_head(segments: &[(u32, u32)]) -> Vec<u8> {
        let mut sidx = vec![0; 4];
        for value in [1u32, 1000, 0, 0] {
            sidx.extend(value.to_be_bytes());
        }
        sidx.extend([0, 0]);
        sidx.extend(u16::try_from(segments.len()).unwrap().to_be_bytes());
        for (bytes, ms) in segments {
            sidx.extend(bytes.to_be_bytes());
            sidx.extend(ms.to_be_bytes());
            sidx.extend([0x90, 0, 0, 0]);
        }
        [
            boxed(b"ftyp", b"dash"),
            boxed(b"moov", &[0; 20]),
            boxed(b"sidx", &sidx),
        ]
        .concat()
    }

    #[test]
    fn reads_an_mp4_index_from_the_end_of_the_head() {
        let head = mp4_head(&[(100, 6000), (50, 4000)]);
        let first = head.len() as u64;
        assert_eq!(
            parse(&head, first + 150, 10_000).unwrap(),
            [
                Segment {
                    start: first,
                    end: first + 100,
                    start_ms: 0,
                    end_ms: 6000
                },
                Segment {
                    start: first + 100,
                    end: first + 150,
                    start_ms: 6000,
                    end_ms: 10_000
                },
            ]
        );
    }

    #[test]
    fn reads_a_webm_index_and_ends_it_at_the_file_and_duration() {
        let head = layout::tests::head(&[(0, 500), (10_001, 900)]);
        let base = layout::read_head(&head).unwrap().segment_start;
        assert_eq!(
            parse(&head, base + 1400, 19_000).unwrap(),
            [
                Segment {
                    start: base + 500,
                    end: base + 900,
                    start_ms: 0,
                    end_ms: 10_001
                },
                Segment {
                    start: base + 900,
                    end: base + 1400,
                    start_ms: 10_001,
                    end_ms: 19_000
                },
            ]
        );
    }

    #[test]
    fn a_head_without_an_index_or_cut_short_is_refused() {
        let head = mp4_head(&[(100, 6000), (50, 4000)]);
        assert_eq!(parse(&head[..head.len() - 5], 999, 10_000), None);
        assert_eq!(parse(&boxed(b"ftyp", b"dash"), 999, 10_000), None);
        assert_eq!(parse(b"not media at all", 999, 10_000), None);
        assert_eq!(parse(&mp4_head(&[]), 999, 10_000), None);
    }
}
