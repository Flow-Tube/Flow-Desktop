//! The EBML element reading the remux needs: element headers, variable-size integers and the
//! simple value types. Ids keep their length marker, as the Matroska spec writes them.

/// An element's header: its id, its data size (`None` when unknown, as live files write
/// clusters) and how many bytes the header took.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Header {
    pub id: u32,
    pub size: Option<u64>,
    pub len: usize,
}

/// A variable-size integer: its value (`None` when every value bit is set, meaning unknown) and
/// its length in bytes.
pub fn vint(buf: &[u8]) -> Option<(Option<u64>, usize)> {
    let first = *buf.first()?;
    if first == 0 {
        return None;
    }
    let len = first.leading_zeros() as usize + 1;
    let bytes = buf.get(..len)?;
    let mask = u8::try_from(0xFFu16 >> len).unwrap_or(0);
    let value = bytes[1..]
        .iter()
        .fold(u64::from(first & mask), |acc, &b| (acc << 8) | u64::from(b));
    let unknown = value == (1u64 << (7 * len)) - 1;
    Some(((!unknown).then_some(value), len))
}

/// A signed variable-size integer, as EBML lacing stores size differences.
pub fn signed_vint(buf: &[u8]) -> Option<(i64, usize)> {
    let (value, len) = vint(buf)?;
    let raw = i64::try_from(value.unwrap_or((1u64 << (7 * len)) - 1)).ok()?;
    Some((raw - ((1i64 << (7 * len - 1)) - 1), len))
}

pub fn header(buf: &[u8]) -> Option<Header> {
    let first = *buf.first()?;
    let id_len = first.leading_zeros() as usize + 1;
    if id_len > 4 {
        return None;
    }
    let id = buf
        .get(..id_len)?
        .iter()
        .fold(0u32, |acc, &b| (acc << 8) | u32::from(b));
    let (size, size_len) = vint(&buf[id_len..])?;
    Some(Header {
        id,
        size,
        len: id_len + size_len,
    })
}

/// The children of a master element's data, in order; stops at the first one cut off.
pub fn children(mut data: &[u8]) -> Vec<(u32, &[u8])> {
    let mut out = Vec::new();
    while let Some(head) = header(data) {
        let Some(size) = head.size.and_then(|s| usize::try_from(s).ok()) else {
            break;
        };
        let Some(body) = data.get(head.len..head.len + size) else {
            break;
        };
        out.push((head.id, body));
        data = &data[head.len + size..];
    }
    out
}

pub fn uint(data: &[u8]) -> u64 {
    data.iter()
        .take(8)
        .fold(0u64, |acc, &b| (acc << 8) | u64::from(b))
}

pub fn float(data: &[u8]) -> Option<f64> {
    match data.len() {
        4 => Some(f64::from(f32::from_be_bytes(data.try_into().ok()?))),
        8 => Some(f64::from_be_bytes(data.try_into().ok()?)),
        _ => None,
    }
}

pub fn text(data: &[u8]) -> String {
    String::from_utf8_lossy(data)
        .trim_end_matches('\0')
        .to_string()
}

#[cfg(test)]
#[allow(clippy::cast_possible_truncation)] // Taking one byte of a value at a time.
pub mod write {
    //! A tiny EBML writer for building test files.

    pub fn size(value: u64) -> Vec<u8> {
        let len = (1..=8)
            .find(|&n| value < (1u64 << (7 * n)) - 1)
            .unwrap_or(8);
        let mut out: Vec<u8> = (0..len).rev().map(|i| (value >> (8 * i)) as u8).collect();
        out[0] |= 0x80 >> (len - 1);
        out
    }

    pub fn element(id: u32, data: &[u8]) -> Vec<u8> {
        let mut out: Vec<u8> = id
            .to_be_bytes()
            .into_iter()
            .skip_while(|&b| b == 0)
            .collect();
        out.extend(size(data.len() as u64));
        out.extend_from_slice(data);
        out
    }

    pub fn uint(id: u32, value: u64) -> Vec<u8> {
        let bytes: Vec<u8> = value
            .to_be_bytes()
            .into_iter()
            .skip_while(|&b| b == 0)
            .collect();
        element(id, if bytes.is_empty() { &[0] } else { &bytes })
    }

    pub fn master(id: u32, children: &[Vec<u8>]) -> Vec<u8> {
        element(id, &children.concat())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_vints_and_headers() {
        assert_eq!(vint(&[0x81]), Some((Some(1), 1)));
        assert_eq!(vint(&[0x40, 0x02]), Some((Some(2), 2)));
        assert_eq!(vint(&[0xFF]), Some((None, 1)));
        assert_eq!(
            vint(&[0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]),
            Some((None, 8))
        );
        assert_eq!(vint(&[0x00]), None);
        let head = header(&[0x1A, 0x45, 0xDF, 0xA3, 0x84]).unwrap();
        assert_eq!((head.id, head.size, head.len), (0x1A45_DFA3, Some(4), 5));
        assert_eq!(signed_vint(&[0x80 | 0x3F]), Some((0, 1)));
        assert_eq!(signed_vint(&[0x80 | 0x3C]), Some((-3, 1)));
    }

    #[test]
    fn writer_round_trips() {
        let built = write::master(
            0x1654_AE6B,
            &[write::uint(0xD7, 2), write::element(0x86, b"V_X")],
        );
        let head = header(&built).unwrap();
        let kids = children(&built[head.len..]);
        assert_eq!(kids.len(), 2);
        assert_eq!((kids[0].0, uint(kids[0].1)), (0xD7, 2));
        assert_eq!((kids[1].0, text(kids[1].1)), (0x86, "V_X".to_string()));
    }
}
