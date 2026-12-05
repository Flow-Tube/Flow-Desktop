//! HLS playlists as a download reads them: the variant to save, its audio and subtitle
//! renditions, and each segment with its key, init section and byte range. The relay already made
//! every address absolute.

use std::collections::HashMap;

use crate::media_ext::language::primary_language;

/// An HLS tag's attributes; quoted values may hold commas.
pub fn attributes(line: &str) -> HashMap<String, String> {
    let list = line.split_once(':').map_or("", |(_, rest)| rest);
    let mut out = HashMap::new();
    let mut rest = list;
    while let Some((name, after)) = rest.split_once('=') {
        let (value, next) = if let Some(quoted) = after.strip_prefix('"') {
            let end = quoted.find('"').unwrap_or(quoted.len());
            let tail = quoted.get(end + 1..).unwrap_or_default();
            (&quoted[..end], tail.strip_prefix(',').unwrap_or(tail))
        } else {
            after.split_once(',').unwrap_or((after, ""))
        };
        out.insert(name.trim().to_ascii_uppercase(), value.to_string());
        rest = next;
    }
    out
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Variant {
    pub uri: String,
    pub bandwidth: u64,
    pub height: u32,
    pub audio: Option<String>,
    pub subtitles: Option<String>,
    /// Dolby audio (AC-3, E-AC-3); fewer players and devices take it than AAC.
    pub dolby: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RenditionKind {
    Audio,
    Subtitles,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rendition {
    pub kind: RenditionKind,
    pub group: String,
    /// The primary language subtag, when the playlist names one.
    pub lang: Option<String>,
    pub name: String,
    pub default: bool,
    pub forced: bool,
    /// `None` for audio carried inside the variant itself.
    pub uri: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Master {
    pub variants: Vec<Variant>,
    pub renditions: Vec<Rendition>,
}

/// The variants and renditions of a multivariant playlist; `None` for a media playlist.
pub fn master(text: &str) -> Option<Master> {
    let mut out = Master::default();
    let mut pending: Option<HashMap<String, String>> = None;
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if line.starts_with("#EXT-X-STREAM-INF") {
            pending = Some(attributes(line));
        } else if line.starts_with("#EXT-X-MEDIA:") {
            let a = attributes(line);
            let kind = match a.get("TYPE").map(String::as_str) {
                Some("AUDIO") => RenditionKind::Audio,
                Some("SUBTITLES") => RenditionKind::Subtitles,
                _ => continue,
            };
            out.renditions.push(Rendition {
                kind,
                group: a.get("GROUP-ID").cloned().unwrap_or_default(),
                lang: a
                    .get("LANGUAGE")
                    .map(|l| primary_language(l))
                    .filter(|l| !l.is_empty() && l != "und"),
                name: a.get("NAME").cloned().unwrap_or_default(),
                default: a.get("DEFAULT").map(String::as_str) == Some("YES"),
                forced: a.get("FORCED").map(String::as_str) == Some("YES"),
                uri: a.get("URI").cloned(),
            });
        } else if !line.starts_with('#')
            && let Some(a) = pending.take()
        {
            out.variants.push(Variant {
                uri: line.to_string(),
                bandwidth: a.get("BANDWIDTH").and_then(|b| b.parse().ok()).unwrap_or(0),
                height: a
                    .get("RESOLUTION")
                    .and_then(|r| r.split_once('x'))
                    .and_then(|(_, h)| h.parse().ok())
                    .unwrap_or(0),
                audio: a.get("AUDIO").cloned(),
                subtitles: a.get("SUBTITLES").cloned(),
                dolby: a
                    .get("CODECS")
                    .is_some_and(|c| c.contains("ac-3") || c.contains("ec-3")),
            });
        }
    }
    (!out.variants.is_empty()).then_some(out)
}

/// The best variant within `max_height`, or the smallest when none fits. At one height AAC sound
/// comes before Dolby, then the higher bit rate.
pub fn choose_variant(master: &Master, max_height: u32) -> Option<&Variant> {
    let fits: Vec<&Variant> = master
        .variants
        .iter()
        .filter(|v| v.height <= max_height)
        .collect();
    if fits.is_empty() {
        master
            .variants
            .iter()
            .min_by_key(|v| (v.height, v.bandwidth))
    } else {
        fits.into_iter()
            .max_by_key(|v| (v.height, !v.dolby, v.bandwidth))
    }
}

/// The audio rendition of `group` in the first wanted language, else its default, else its first.
pub fn choose_audio<'a>(
    master: &'a Master,
    group: &str,
    langs: &[String],
) -> Option<&'a Rendition> {
    let group: Vec<&Rendition> = master
        .renditions
        .iter()
        .filter(|r| r.kind == RenditionKind::Audio && r.group == group)
        .collect();
    langs
        .iter()
        .find_map(|lang| {
            group
                .iter()
                .find(|r| r.lang.as_deref() == Some(lang.as_str()))
        })
        .or_else(|| group.iter().find(|r| r.default))
        .or_else(|| group.first())
        .copied()
}

/// The subtitle renditions of `group` in the wanted languages, forced ones included.
pub fn choose_subtitles<'a>(
    master: &'a Master,
    group: &str,
    langs: &[String],
) -> Vec<&'a Rendition> {
    master
        .renditions
        .iter()
        .filter(|r| r.kind == RenditionKind::Subtitles && r.group == group && r.uri.is_some())
        .filter(|r| r.lang.as_ref().is_some_and(|l| langs.contains(l)))
        .collect()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Key {
    Aes128 {
        uri: String,
        iv: Option<[u8; 16]>,
    },
    /// SAMPLE-AES or a DRM key: nothing Flow can save.
    Unsupported,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Segment {
    pub uri: String,
    pub duration: f64,
    /// `(length, offset)` when the segment is a piece of a bigger file.
    pub range: Option<(u64, u64)>,
    pub key: Option<Key>,
    /// The init section, with its byte range.
    pub map: Option<(String, Option<(u64, u64)>)>,
    pub sequence: u64,
}

impl Segment {
    pub fn range_header(&self) -> Option<String> {
        self.range
            .map(|(len, offset)| format!("bytes={offset}-{}", offset + len.max(1) - 1))
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Media {
    pub segments: Vec<Segment>,
    pub total_secs: f64,
}

fn byte_range(value: &str, previous_end: u64) -> Option<(u64, u64)> {
    let (len, offset) = match value.split_once('@') {
        Some((len, offset)) => (len.trim().parse().ok()?, offset.trim().parse().ok()?),
        None => (value.trim().parse().ok()?, previous_end),
    };
    Some((len, offset))
}

fn iv(value: &str) -> Option<[u8; 16]> {
    let hex_text = value
        .trim()
        .trim_start_matches("0x")
        .trim_start_matches("0X");
    let bytes = hex::decode(format!("{hex_text:0>32}")).ok()?;
    bytes.try_into().ok()
}

/// The segments of a media playlist.
pub fn media(text: &str) -> Result<Media, String> {
    let mut out = Media::default();
    let mut sequence = 0u64;
    let mut duration: Option<f64> = None;
    let mut range: Option<(u64, u64)> = None;
    let mut range_end = 0u64;
    let mut key: Option<Key> = None;
    let mut map: Option<(String, Option<(u64, u64)>)> = None;
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if let Some(value) = line.strip_prefix("#EXT-X-MEDIA-SEQUENCE:") {
            sequence = value.trim().parse().unwrap_or(0);
        } else if let Some(value) = line.strip_prefix("#EXTINF:") {
            duration = value.split(',').next().and_then(|d| d.trim().parse().ok());
        } else if let Some(value) = line.strip_prefix("#EXT-X-BYTERANGE:") {
            range = byte_range(value, range_end);
        } else if line.starts_with("#EXT-X-KEY:") {
            let a = attributes(line);
            key = match a.get("METHOD").map(String::as_str) {
                Some("NONE") | None => None,
                Some("AES-128") => match a.get("URI") {
                    Some(uri) => Some(Key::Aes128 {
                        uri: uri.clone(),
                        iv: a.get("IV").and_then(|v| iv(v)),
                    }),
                    None => Some(Key::Unsupported),
                },
                Some(_) => Some(Key::Unsupported),
            };
        } else if line.starts_with("#EXT-X-MAP:") {
            let a = attributes(line);
            map = a.get("URI").map(|uri| {
                (
                    uri.clone(),
                    a.get("BYTERANGE").and_then(|r| byte_range(r, 0)),
                )
            });
        } else if !line.starts_with('#') {
            let length = duration.take().unwrap_or(0.0).max(0.0);
            if let Some((len, offset)) = range {
                range_end = offset + len;
            }
            out.total_secs += length;
            out.segments.push(Segment {
                uri: line.to_string(),
                duration: length,
                range: range.take(),
                key: key.clone(),
                map: map.clone(),
                sequence,
            });
            sequence += 1;
        }
    }
    if out.segments.is_empty() {
        return Err("the playlist lists no segments".into());
    }
    Ok(out)
}

/// The 16-byte IV for a segment: the playlist's, or its sequence number.
pub fn segment_iv(segment: &Segment, given: Option<[u8; 16]>) -> [u8; 16] {
    given.unwrap_or_else(|| u128::from(segment.sequence).to_be_bytes())
}

/// Decrypts an AES-128-CBC segment. A body without valid padding is kept whole.
pub fn decrypt(data: &[u8], key: &[u8], iv: &[u8; 16]) -> Result<Vec<u8>, String> {
    use aes::cipher::block_padding::{NoPadding, Pkcs7};
    use aes::cipher::{BlockModeDecrypt, KeyIvInit};
    if key.len() != 16 {
        return Err("the stream's key isn't 16 bytes".into());
    }
    let cipher = || {
        cbc::Decryptor::<aes::Aes128>::new_from_slices(key, iv)
            .map_err(|_| "bad key or IV".to_string())
    };
    cipher()?.decrypt_padded_vec::<Pkcs7>(data).or_else(|_| {
        cipher()?
            .decrypt_padded_vec::<NoPadding>(data)
            .map_err(|_| "the segment isn't a whole number of blocks".to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const MASTER: &str = "#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",LANGUAGE=\"ita\",NAME=\"Italiano\",DEFAULT=YES,URI=\"https://h/a-it.m3u8\"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",LANGUAGE=\"eng\",NAME=\"English\",URI=\"https://h/a-en.m3u8\"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",LANGUAGE=\"eng\",NAME=\"English\",URI=\"https://h/s-en.m3u8\"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",LANGUAGE=\"eng\",NAME=\"English (forced)\",FORCED=YES,URI=\"https://h/s-enf.m3u8\"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",LANGUAGE=\"fre\",NAME=\"Français\",URI=\"https://h/s-fr.m3u8\"
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,AUDIO=\"a\",SUBTITLES=\"s\"
https://h/1080.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720,AUDIO=\"a\",SUBTITLES=\"s\"
https://h/720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2700000,RESOLUTION=1280x720,CODECS=\"avc1.64001f,ac-3\",AUDIO=\"a\",SUBTITLES=\"s\"
https://h/720-dolby.m3u8
";

    #[test]
    fn picks_the_variant_audio_and_subtitles() {
        let master = master(MASTER).unwrap();
        assert_eq!(
            choose_variant(&master, 1080).unwrap().uri,
            "https://h/1080.m3u8"
        );
        assert_eq!(
            choose_variant(&master, 720).unwrap().uri,
            "https://h/720.m3u8"
        );
        assert_eq!(
            choose_variant(&master, 480).unwrap().uri,
            "https://h/720.m3u8"
        );
        let english = choose_audio(&master, "a", &["en".into()]).unwrap();
        assert_eq!(english.uri.as_deref(), Some("https://h/a-en.m3u8"));
        assert_eq!(
            choose_audio(&master, "a", &["de".into()]).unwrap().name,
            "Italiano"
        );
        let subs = choose_subtitles(&master, "s", &["en".into()]);
        assert_eq!(subs.len(), 2);
        assert!(subs[1].forced);
        assert!(super::master("#EXTM3U\n#EXTINF:4,\na.ts\n").is_none());
    }

    #[test]
    fn reads_segments_with_keys_maps_and_ranges() {
        let text = "#EXTM3U
#EXT-X-MEDIA-SEQUENCE:7
#EXT-X-MAP:URI=\"https://h/init.mp4\",BYTERANGE=\"700@0\"
#EXT-X-KEY:METHOD=AES-128,URI=\"https://h/k\",IV=0x01
#EXTINF:4.0,
#EXT-X-BYTERANGE:1000@700
https://h/all.mp4
#EXTINF:2.5,
#EXT-X-BYTERANGE:500
https://h/all.mp4
#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"skd://x\"
#EXTINF:3,
https://h/c.ts
#EXT-X-ENDLIST
";
        let media = media(text).unwrap();
        assert_eq!(media.segments.len(), 3);
        assert!((media.total_secs - 9.5).abs() < 1e-9);
        let first = &media.segments[0];
        assert_eq!(first.sequence, 7);
        assert_eq!(first.range_header().as_deref(), Some("bytes=700-1699"));
        assert_eq!(first.map.as_ref().unwrap().1, Some((700, 0)));
        let mut iv = [0u8; 16];
        iv[15] = 1;
        assert_eq!(
            first.key,
            Some(Key::Aes128 {
                uri: "https://h/k".into(),
                iv: Some(iv)
            })
        );
        assert_eq!(media.segments[1].range, Some((500, 1700)));
        assert_eq!(media.segments[2].key, Some(Key::Unsupported));
        assert_eq!(segment_iv(&media.segments[2], None)[15], 9);
    }

    #[test]
    fn decrypts_aes_128_segments() {
        use aes::cipher::block_padding::Pkcs7;
        use aes::cipher::{BlockModeEncrypt, KeyIvInit};
        let (key, iv) = ([7u8; 16], [9u8; 16]);
        let plain = b"0123456789abcdefXYZ".to_vec();
        let sealed = cbc::Encryptor::<aes::Aes128>::new_from_slices(&key, &iv)
            .unwrap()
            .encrypt_padded_vec::<Pkcs7>(&plain);
        assert_eq!(decrypt(&sealed, &key, &iv).unwrap(), plain);
        assert!(decrypt(&sealed, &[1; 8], &iv).is_err());
    }
}
