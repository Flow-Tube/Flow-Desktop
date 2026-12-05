//! String ↔ byte conversions with Node `Buffer` semantics, which the extensions were written
//! against: lenient base64, truncating hex, latin1 as the low byte of each UTF-16 unit.

use serde::Deserialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Enc {
    Utf8,
    Hex,
    Base64,
    Base64url,
    Latin1,
}

pub fn decode(text: &str, enc: Enc) -> Vec<u8> {
    match enc {
        Enc::Utf8 => text.as_bytes().to_vec(),
        Enc::Latin1 => text
            .encode_utf16()
            .map(|unit| (unit & 0xff) as u8)
            .collect(),
        Enc::Hex => hex_decode(text),
        Enc::Base64 | Enc::Base64url => base64_decode(text),
    }
}

pub fn encode(bytes: &[u8], enc: Enc) -> String {
    match enc {
        Enc::Utf8 => String::from_utf8_lossy(bytes).into_owned(),
        Enc::Latin1 => bytes.iter().map(|&byte| char::from(byte)).collect(),
        Enc::Hex => hex::encode(bytes),
        Enc::Base64 => base64_encode(bytes, false, true),
        Enc::Base64url => base64_encode(bytes, true, false),
    }
}

const STANDARD: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const URL_SAFE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub fn base64_encode(bytes: &[u8], url_safe: bool, pad: bool) -> String {
    let alphabet = if url_safe { URL_SAFE } else { STANDARD };
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [
            chunk.first().copied().unwrap_or(0),
            chunk.get(1).copied().unwrap_or(0),
            chunk.get(2).copied().unwrap_or(0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        let chars = chunk.len() + 1;
        for i in 0..4 {
            if i < chars {
                let index = ((n >> (18 - 6 * i)) & 63) as usize;
                out.push(char::from(alphabet.get(index).copied().unwrap_or(b'A')));
            } else if pad {
                out.push('=');
            }
        }
    }
    out
}

/// Node's decoder: both alphabets, characters outside them skipped, stops at the first `=`,
/// and a dangling sixth-bit group is dropped.
pub fn base64_decode(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let mut acc: u32 = 0;
    let mut bits = 0;
    for byte in text.bytes() {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            _ => continue,
        };
        acc = (acc << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((acc >> bits) & 0xff) as u8);
        }
    }
    out
}

fn hex_decode(text: &str) -> Vec<u8> {
    let digits = text.as_bytes();
    let mut out = Vec::with_capacity(digits.len() / 2);
    for &[high, low] in digits.as_chunks::<2>().0 {
        let (Some(high), Some(low)) = (hex_value(high), hex_value(low)) else {
            break;
        };
        out.push(high << 4 | low);
    }
    out
}

fn hex_value(digit: u8) -> Option<u8> {
    char::from(digit)
        .to_digit(16)
        .and_then(|value| u8::try_from(value).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_decoding_matches_node() {
        let cases = [
            ("YWJj", "616263"),
            ("YWI", "6162"),
            ("YWI=", "6162"),
            ("Y WJ\njYQ", "61626361"),
            ("YQ==YWJj", "61"),
            ("YW!Jj", "616263"),
            ("Y", ""),
            ("-_8", "fbff"),
        ];
        for (input, hex) in cases {
            assert_eq!(encode(&base64_decode(input), Enc::Hex), hex, "{input}");
        }
    }

    #[test]
    fn hex_stops_at_the_first_bad_pair() {
        assert_eq!(decode("abc", Enc::Hex), [0xab]);
        assert_eq!(decode("abzz12", Enc::Hex), [0xab]);
        assert_eq!(decode("ABcd", Enc::Hex), [0xab, 0xcd]);
    }

    #[test]
    fn latin1_takes_the_low_byte_of_each_utf16_unit() {
        assert_eq!(
            encode(&decode("é\u{100}😀", Enc::Latin1), Enc::Hex),
            "e9003d00"
        );
        assert_eq!(encode(&[0xe9, 0x41], Enc::Latin1), "éA");
    }

    #[test]
    fn utf8_output_is_lossy_like_node() {
        assert_eq!(
            encode(&[0xff, 0xfe, 0x41, 0xe2, 0x82], Enc::Utf8),
            "\u{fffd}\u{fffd}A\u{fffd}"
        );
    }

    #[test]
    fn base64_encoding_variants() {
        assert_eq!(encode(&[1, 2, 250], Enc::Base64url), "AQL6");
        assert_eq!(encode(b"ab", Enc::Base64), "YWI=");
        assert_eq!(encode(b"ab", Enc::Base64url), "YWI");
        assert_eq!(base64_encode(b"ab", true, true), "YWI=");
        assert_eq!(base64_encode(&[0xfb, 0xff], false, false), "+/8");
    }
}
