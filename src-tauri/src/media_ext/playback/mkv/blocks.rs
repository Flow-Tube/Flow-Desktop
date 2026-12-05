//! Frames from a run of clusters: `SimpleBlock`s and `BlockGroup`s, with Xiph, fixed and EBML
//! lacing split into single frames.

use super::ebml;
use super::layout::CLUSTER;

const TIMESTAMP: u32 = 0xE7;
const SIMPLE_BLOCK: u32 = 0xA3;
const BLOCK_GROUP: u32 = 0xA0;
const BLOCK: u32 = 0xA1;
const BLOCK_DURATION: u32 = 0x9B;
const REFERENCE_BLOCK: u32 = 0xFB;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Frame {
    pub track: u64,
    /// Presentation time in ticks; laced frames share their block's.
    pub ticks: i64,
    /// Which frame of its block's lace this is.
    pub lace: usize,
    pub key: bool,
    pub data: Vec<u8>,
    pub duration_ticks: Option<u64>,
}

/// Lace sizes for `count` frames in `body`, and where the frame data starts.
fn lace_sizes(kind: u8, body: &[u8]) -> Option<(Vec<usize>, usize)> {
    if kind == 0 {
        return Some((vec![body.len()], 0));
    }
    let count = usize::from(*body.first()?) + 1;
    let mut pos = 1;
    let mut sizes = Vec::with_capacity(count);
    match kind {
        // Xiph: each size is a run of 255s ended by a smaller byte.
        1 => {
            for _ in 0..count - 1 {
                let mut size = 0usize;
                loop {
                    let byte = *body.get(pos)?;
                    pos += 1;
                    size += usize::from(byte);
                    if byte != 255 {
                        break;
                    }
                }
                sizes.push(size);
            }
        }
        // Fixed: equal parts.
        2 => {
            let each = (body.len() - pos) / count;
            return Some((vec![each; count], pos));
        }
        // EBML: the first size, then signed differences.
        _ => {
            let (first, len) = ebml::vint(&body[pos..])?;
            pos += len;
            let mut size = i64::try_from(first?).ok()?;
            sizes.push(usize::try_from(size).ok()?);
            for _ in 1..count - 1 {
                let (delta, len) = ebml::signed_vint(&body[pos..])?;
                pos += len;
                size += delta;
                sizes.push(usize::try_from(size).ok()?);
            }
        }
    }
    let used: usize = sizes.iter().sum();
    sizes.push(body.len().checked_sub(pos + used)?);
    Some((sizes, pos))
}

/// One block's frames, for the tracks wanted.
fn block(
    data: &[u8],
    cluster_ticks: i64,
    key: Option<bool>,
    duration: Option<u64>,
    wanted: &[u64],
    out: &mut Vec<Frame>,
) {
    let Some((Some(track), len)) = ebml::vint(data) else {
        return;
    };
    if !wanted.contains(&track) {
        return;
    }
    let Some(rest) = data.get(len..) else {
        return;
    };
    let (Some(&hi), Some(&lo), Some(&flags)) = (rest.first(), rest.get(1), rest.get(2)) else {
        return;
    };
    let relative = i64::from(i16::from_be_bytes([hi, lo]));
    let body = &rest[3..];
    let Some((sizes, mut pos)) = lace_sizes((flags >> 1) & 0x03, body) else {
        return;
    };
    let key = key.unwrap_or(flags & 0x80 != 0);
    for (lace, size) in sizes.into_iter().enumerate() {
        let Some(frame) = body.get(pos..pos + size) else {
            return;
        };
        out.push(Frame {
            track,
            ticks: cluster_ticks + relative,
            lace,
            key,
            data: frame.to_vec(),
            duration_ticks: duration,
        });
        pos += size;
    }
}

/// The frames in `buf`, which starts at a cluster, for the tracks wanted, in file order.
pub fn frames(buf: &[u8], wanted: &[u64]) -> Vec<Frame> {
    let mut out = Vec::new();
    let mut pos = 0;
    let mut cluster_ticks = 0i64;
    while let Some(head) = ebml::header(&buf[pos..]) {
        if head.id == CLUSTER {
            // Step into the cluster; its children follow, whether its size is known or not.
            pos += head.len;
            continue;
        }
        let Some(size) = head.size.and_then(|s| usize::try_from(s).ok()) else {
            break;
        };
        let Some(data) = buf.get(pos + head.len..pos + head.len + size) else {
            break;
        };
        match head.id {
            TIMESTAMP => cluster_ticks = i64::try_from(ebml::uint(data)).unwrap_or(0),
            SIMPLE_BLOCK => block(data, cluster_ticks, None, None, wanted, &mut out),
            BLOCK_GROUP => {
                let parts = ebml::children(data);
                let duration = parts
                    .iter()
                    .find(|(id, _)| *id == BLOCK_DURATION)
                    .map(|(_, v)| ebml::uint(v));
                let key = !parts.iter().any(|(id, _)| *id == REFERENCE_BLOCK);
                if let Some((_, inner)) = parts.iter().find(|(id, _)| *id == BLOCK) {
                    block(inner, cluster_ticks, Some(key), duration, wanted, &mut out);
                }
            }
            _ => {}
        }
        pos += head.len + size;
    }
    out
}

#[cfg(test)]
pub mod tests {
    use super::super::ebml::write::{element, master, uint};
    use super::*;

    pub fn simple_block(track: u8, relative: i16, key: bool, data: &[u8]) -> Vec<u8> {
        let mut body = vec![0x80 | track];
        body.extend_from_slice(&relative.to_be_bytes());
        body.push(if key { 0x80 } else { 0 });
        body.extend_from_slice(data);
        element(SIMPLE_BLOCK, &body)
    }

    pub fn cluster(ticks: u64, blocks: &[Vec<u8>]) -> Vec<u8> {
        let mut children = vec![uint(TIMESTAMP, ticks)];
        children.extend_from_slice(blocks);
        master(CLUSTER, &children)
    }

    #[test]
    fn reads_simple_blocks_and_groups() {
        let group = master(
            BLOCK_GROUP,
            &[
                element(BLOCK, &[0x82, 0, 10, 0, 7, 7]),
                uint(BLOCK_DURATION, 21),
                uint(REFERENCE_BLOCK, 0),
            ],
        );
        let buf = [
            cluster(
                1000,
                &[
                    simple_block(1, 0, true, b"key"),
                    simple_block(1, 40, false, b"p"),
                    group,
                ],
            ),
            cluster(
                2000,
                &[
                    simple_block(1, -5, false, b"b"),
                    simple_block(3, 0, true, b"subtitle"),
                ],
            ),
        ]
        .concat();
        let frames = frames(&buf, &[1, 2]);
        let seen: Vec<(u64, i64, bool, &[u8])> = frames
            .iter()
            .map(|f| (f.track, f.ticks, f.key, f.data.as_slice()))
            .collect();
        assert_eq!(
            seen,
            [
                (1, 1000, true, &b"key"[..]),
                (1, 1040, false, b"p"),
                (2, 1010, false, &[7, 7]),
                (1, 1995, false, b"b")
            ]
        );
        assert_eq!(frames[2].duration_ticks, Some(21));
    }

    #[test]
    fn splits_laces() {
        // Xiph: three frames of 2, 300 and the rest (3).
        let mut xiph = vec![2, 2, 255, 45];
        xiph.extend(std::iter::repeat_n(1u8, 2 + 300 + 3));
        assert_eq!(lace_sizes(1, &xiph).unwrap(), (vec![2, 300, 3], 4));
        assert_eq!(lace_sizes(2, &[1, 9, 9, 8, 8]).unwrap(), (vec![2, 2], 1));
        // EBML: 4, then 4 + (-1) = 3, then the rest (2).
        let ebml_lace = [2, 0x84, 0x80 | 0x3E, 1, 1, 1, 1, 2, 2, 2, 3, 3];
        assert_eq!(lace_sizes(3, &ebml_lace).unwrap(), (vec![4, 3, 2], 3));
    }
}
