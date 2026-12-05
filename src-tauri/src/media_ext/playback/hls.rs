//! Playlist and manifest text the `/mext/` route hands the player: every address made absolute
//! (so the player sends it back through the proxy) and every host it names collected (so the
//! proxy will fetch it for this session).

use std::sync::LazyLock;

use regex::Regex;
use reqwest::Url;

/// True when the body opens like an HLS playlist; hosts disguise playlists as images or text.
pub fn looks_like_playlist(head: &[u8]) -> bool {
    let head = head.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(head);
    let start = head
        .iter()
        .position(|b| !b.is_ascii_whitespace())
        .unwrap_or(head.len());
    head[start..].starts_with(b"#EXTM3U")
}

fn resolve(reference: &str, base: &Url) -> Option<Url> {
    base.join(reference.trim())
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https"))
}

/// Resolves segment lines and `URI="…"` attributes against `base`. Anything that doesn't resolve
/// to http(s), such as `skd://` keys or `data:` URIs, is left as it was.
pub fn absolutize(text: &str, base: &Url) -> (String, Vec<Url>) {
    let mut named = Vec::new();
    let mut out = String::with_capacity(text.len() + text.len() / 4);
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            out.push_str(line);
        } else if trimmed.starts_with('#') {
            out.push_str(&rewrite_uri_attributes(line, base, &mut named));
        } else if let Some(url) = resolve(trimmed, base) {
            out.push_str(url.as_str());
            named.push(url);
        } else {
            out.push_str(line);
        }
        out.push('\n');
    }
    (out, named)
}

fn rewrite_uri_attributes(line: &str, base: &Url, named: &mut Vec<Url>) -> String {
    const MARK: &str = "URI=\"";
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(at) = rest.find(MARK) {
        let value_start = at + MARK.len();
        let Some(len) = rest[value_start..].find('"') else {
            break;
        };
        out.push_str(&rest[..value_start]);
        let value = &rest[value_start..value_start + len];
        match resolve(value, base) {
            Some(url) => {
                out.push_str(url.as_str());
                named.push(url);
            }
            None => out.push_str(value),
        }
        out.push('"');
        rest = &rest[value_start + len + 1..];
    }
    out.push_str(rest);
    out
}

/// The same address, or the same path with no query of its own. A different query is a different
/// playlist: `VixCloud` serves every rendition from one path, told apart only by the query.
fn leads_back(entry: &Url, base: &Url) -> bool {
    entry == base
        || (entry.query().is_none()
            && (entry.scheme(), entry.host_str(), entry.path())
                == (base.scheme(), base.host_str(), base.path()))
}

/// True when every entry of a playlist leads back to the playlist itself. Banned clients get
/// such a decoy (`FsVid`, `Vidzy`): a bare `index.m3u8` that names itself; playing it would loop.
pub fn points_to_itself(text: &str, base: &Url) -> bool {
    let entries: Vec<Url> = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .filter_map(|line| base.join(line).ok())
        .collect();
    !entries.is_empty() && entries.iter().all(|entry| leads_back(entry, base))
}

static ABSOLUTE_URL: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r#"https?://[^\s"'<>]+"#).ok());

fn xml_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// A DASH manifest with a root `BaseURL` naming where it came from, because the player only sees
/// the proxy's address and would resolve relative segments against that.
pub fn dash_manifest(text: &str, base: &Url) -> (String, Vec<Url>) {
    let named: Vec<Url> = ABSOLUTE_URL.as_ref().map_or_else(Vec::new, |re| {
        re.find_iter(text)
            .filter_map(|m| Url::parse(&m.as_str().replace("&amp;", "&")).ok())
            .collect()
    });
    if text.contains("<BaseURL") {
        return (text.to_string(), named);
    }
    let Some(open) = text.find("<MPD") else {
        return (text.to_string(), named);
    };
    let Some(close) = text[open..].find('>').map(|i| open + i + 1) else {
        return (text.to_string(), named);
    };
    let mut out = String::with_capacity(text.len() + 64);
    out.push_str(&text[..close]);
    out.push_str("<BaseURL>");
    out.push_str(&xml_escape(base.as_str()));
    out.push_str("</BaseURL>");
    out.push_str(&text[close..]);
    (out, named)
}

/// True when a body starts like a picture: PNG, JPEG, GIF, WebP or BMP.
pub fn image_signature(head: &[u8]) -> bool {
    head.starts_with(b"\x89PNG")
        || head.starts_with(&[0xFF, 0xD8, 0xFF])
        || head.starts_with(b"GIF8")
        || (head.starts_with(b"RIFF") && head.get(8..12) == Some(b"WEBP".as_slice()))
        || head.starts_with(b"BM")
}

const TS_PACKET: usize = 188;

/// Where real video starts in a disguised segment, and its type: three MPEG-TS sync bytes a packet
/// apart, or an MP4 `ftyp`/`styp`/`moof` box. `None` when neither is there.
pub fn media_start(body: &[u8]) -> Option<(usize, &'static str)> {
    let ts = (0..body.len().saturating_sub(2 * TS_PACKET + 1)).find(|&k| {
        body[k] == 0x47 && body[k + TS_PACKET] == 0x47 && body[k + 2 * TS_PACKET] == 0x47
    });
    let mp4 = (0..body.len().saturating_sub(8)).find(|&k| {
        matches!(&body[k + 4..k + 8], b"ftyp" | b"styp" | b"moof")
            && u32::from_be_bytes([body[k], body[k + 1], body[k + 2], body[k + 3]]) >= 8
    });
    match (ts, mp4) {
        (Some(ts), Some(mp4)) if mp4 < ts => Some((mp4, "video/mp4")),
        (Some(ts), _) => Some((ts, "video/mp2t")),
        (None, Some(mp4)) => Some((mp4, "video/mp4")),
        (None, None) => None,
    }
}

/// `hev1` codec strings in a playlist or manifest, as `hvc1`.
pub fn retag_hev1_codecs(text: &str) -> String {
    text.replace("hev1.", "hvc1.")
}

/// An init segment's `hev1` sample entries renamed `hvc1`. Safe only when the `hvcC` box carries
/// the parameter sets, which the resolver's check confirms before asking for this.
pub fn retag_hev1_init(body: &mut [u8]) {
    let Some(moov) = body.windows(4).position(|w| w == b"moov") else {
        return;
    };
    let mut at = moov;
    while let Some(found) = body[at..].windows(4).position(|w| w == b"hev1") {
        let start = at + found;
        body[start..start + 4].copy_from_slice(b"hvc1");
        at = start + 4;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playlists_are_recognised_through_a_bom_and_whitespace() {
        assert!(looks_like_playlist(b"\xEF\xBB\xBF\n #EXTM3U\n"));
        assert!(!looks_like_playlist(b"\x89PNG\r\n#EXTM3U"));
        assert!(!looks_like_playlist(b""));
    }

    #[test]
    fn segments_keys_and_maps_become_absolute() {
        let base = Url::parse("https://cdn.example/hls/720/index.m3u8?t=1").unwrap();
        let text = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\",IV=0x1\n#EXT-X-MAP:URI=\"/init.mp4\"\n#EXTINF:4,\nseg1.ts\nhttps://other.example/seg2.ts\n#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI=\"skd://fairplay\"\n";
        let (out, named) = absolutize(text, &base);
        assert_eq!(
            out,
            "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"https://cdn.example/hls/720/key.bin\",IV=0x1\n#EXT-X-MAP:URI=\"https://cdn.example/init.mp4\"\n#EXTINF:4,\nhttps://cdn.example/hls/720/seg1.ts\nhttps://other.example/seg2.ts\n#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI=\"skd://fairplay\"\n"
        );
        let hosts: Vec<_> = named.iter().filter_map(Url::host_str).collect();
        assert_eq!(
            hosts,
            ["cdn.example", "cdn.example", "cdn.example", "other.example"]
        );
    }

    #[test]
    fn a_master_playlist_keeps_its_media_renditions() {
        let base = Url::parse("https://a.example/master.m3u8").unwrap();
        let text = "#EXTM3U\r\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"en\",URI=\"audio/en.m3u8\"\r\n#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO=\"a\"\r\nv/720.m3u8\r\n";
        let (out, _) = absolutize(text, &base);
        assert!(out.contains("URI=\"https://a.example/audio/en.m3u8\""));
        assert!(out.contains("\nhttps://a.example/v/720.m3u8\n"));
    }

    #[test]
    fn a_playlist_that_only_names_itself_is_a_decoy() {
        let base = Url::parse("https://u14.vidzy.org/hls2/08/index.m3u8").unwrap();
        assert!(points_to_itself(
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nindex.m3u8\n",
            &base
        ));
        // VixCloud: every rendition at the master's path, with its own query.
        let vix = Url::parse("https://vixcloud.cc/playlist/214325?token=a&lang=it").unwrap();
        assert!(!points_to_itself(
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttps://vixcloud.cc/playlist/214325?type=video&rendition=720p&token=b\n",
            &vix
        ));
        assert!(points_to_itself(
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttps://vixcloud.cc/playlist/214325?token=a&lang=it\n",
            &vix
        ));
        assert!(!points_to_itself(
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv1.m3u8\n",
            &base
        ));
        assert!(!points_to_itself("#EXTM3U\n#EXT-X-ENDLIST\n", &base));
    }

    #[test]
    fn a_dash_manifest_gets_a_root_base_url_once() {
        let base = Url::parse("https://d.example/v/manifest.mpd?a=1&b=2").unwrap();
        let (out, _) = dash_manifest(
            "<?xml version=\"1.0\"?><MPD xmlns=\"urn:mpeg:dash:schema:mpd:2011\"><Period/></MPD>",
            &base,
        );
        assert!(out.contains("<MPD xmlns=\"urn:mpeg:dash:schema:mpd:2011\"><BaseURL>https://d.example/v/manifest.mpd?a=1&amp;b=2</BaseURL><Period/>"));
        let (kept, named) = dash_manifest(
            "<MPD><BaseURL>https://cdn.example/x/</BaseURL></MPD>",
            &base,
        );
        assert!(!kept.contains("d.example"));
        assert_eq!(named[0].host_str(), Some("cdn.example"));
    }

    #[test]
    fn disguised_segments_are_found_behind_their_picture_header() {
        let mut ts = vec![0x89, b'P', b'N', b'G'];
        ts.resize(64, 0);
        for _ in 0..4 {
            ts.push(0x47);
            ts.extend(std::iter::repeat_n(0u8, TS_PACKET - 1));
        }
        assert!(image_signature(&ts));
        assert_eq!(media_start(&ts), Some((64, "video/mp2t")));
        let mut mp4 = vec![0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0];
        mp4.extend_from_slice(&[0, 0, 0, 24]);
        mp4.extend_from_slice(b"ftypiso6");
        mp4.resize(64, 0);
        assert_eq!(media_start(&mp4), Some((8, "video/mp4")));
        assert_eq!(media_start(b"\x89PNG just a picture"), None);
        assert!(!image_signature(b"\x47\x40\x00"));
    }

    #[test]
    fn hev1_is_retagged_in_codecs_and_init_segments() {
        assert_eq!(
            retag_hev1_codecs(r#"codecs="hev1.1.6.L90.90" codecs="mp4a.40.2""#),
            r#"codecs="hvc1.1.6.L90.90" codecs="mp4a.40.2""#
        );
        let mut init = b"....ftypiso5....moov....stsd....hev1....hvcC".to_vec();
        retag_hev1_init(&mut init);
        assert_eq!(&init, b"....ftypiso5....moov....stsd....hvc1....hvcC");
    }
}
