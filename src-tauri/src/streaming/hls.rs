//! AAC from `YouTube` is fragmented MP4, which `WebKit` reads to the end before it reports anything:
//! at googlevideo's pace for it (about 150 KB/s) a song takes 8 to 18 s to start. Served as an HLS
//! playlist over the same bytes (the init segment, then one segment per fragment, from the file's
//! `sidx`), it starts after the first fragment, about a second.

use std::fmt::Write;
use std::sync::OnceLock;
use std::time::Duration;

use mp4_atom::{Decode, FourCC, Header, Sidx};

/// Only macOS's `WebKit` needs it. `WebKitGTK` refuses the playlist (`audio/x-mpegurl` is not
/// supported, #806) and starts the plain file in about a second from the proxy's fill, and
/// Chromium reads a fragmented file as it arrives.
pub const SERVE_AAC_AS_HLS: bool = cfg!(target_os = "macos");

/// Enough of the file to hold `ftyp`, `moov` and `sidx` when the stream does not report `index_range_end`.
const HEAD_BYTES: u64 = 32 * 1024;
/// Upper bound on an index-range fetch so a malformed `index_range_end` never buffers a whole file.
const MAX_HEAD_BYTES: u64 = 2 * 1024 * 1024;
/// Give up on a stalled index fetch rather than hanging stream resolution.
const HEAD_FETCH_TIMEOUT: Duration = Duration::from_secs(5);

struct Segment {
    offset: u64,
    size: u32,
    seconds: f64,
}

/// Where the init segment ends, and each fragment's place, length and duration.
fn fragments(head: &[u8]) -> Option<(u64, Vec<Segment>)> {
    let mut rest = head;
    let mut init_end = None;
    loop {
        let start = (head.len() - rest.len()) as u64;
        let mut body = rest;
        let header = Header::decode(&mut body).ok()?;
        let length = rest.len() - body.len() + header.size?;
        let end = start + length as u64;
        if header.kind == FourCC::new(b"moov") {
            init_end = Some(end);
        }
        if header.kind == FourCC::new(b"sidx") {
            let sidx = Sidx::decode(&mut rest).ok()?;
            // A reference to another index (a hierarchical sidx) isn't a fragment.
            if sidx.timescale == 0
                || sidx.references.is_empty()
                || sidx.references.iter().any(|r| r.reference_type)
            {
                return None;
            }
            let mut offset = end + sidx.first_offset;
            let segments = sidx
                .references
                .iter()
                .map(|reference| {
                    let segment = Segment {
                        offset,
                        size: reference.referenced_size,
                        seconds: f64::from(reference.subsegment_duration)
                            / f64::from(sidx.timescale),
                    };
                    offset += u64::from(reference.referenced_size);
                    segment
                })
                .collect();
            return Some((init_end?, segments));
        }
        rest = rest.get(length..)?;
    }
}

/// A VOD playlist over the file at `media`, or `None` when `head` doesn't index it.
fn playlist(head: &[u8], media: &str) -> Option<String> {
    let (init_end, segments) = fragments(head)?;
    let longest = segments
        .iter()
        .map(|s| s.seconds)
        .fold(0.0, f64::max)
        .ceil();
    let mut text = format!(
        "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:{longest}\n#EXT-X-PLAYLIST-TYPE:VOD\n\
         #EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-MAP:URI=\"{media}\",BYTERANGE=\"{init_end}@0\"\n"
    );
    for segment in &segments {
        let _ = write!(
            text,
            "#EXTINF:{:.3},\n#EXT-X-BYTERANGE:{}@{}\n{media}\n",
            segment.seconds, segment.size, segment.offset
        );
    }
    text.push_str("#EXT-X-ENDLIST\n");
    Some(text)
}

/// Inclusive last byte to request when reading a stream's `ftyp`/`moov`/`sidx` header.
fn head_range_end(index_range_end: Option<u64>) -> u64 {
    index_range_end
        .filter(|&end| end > 0)
        .unwrap_or(HEAD_BYTES - 1)
        .min(MAX_HEAD_BYTES - 1)
}

/// The playlist for the stream served at `media` on this proxy, reading only up to `index_range_end`
/// (or `HEAD_BYTES` when unknown). Refuses non-`206 Partial Content` replies so a server that
/// ignores `Range` never forces the whole file into memory.
pub async fn aac_playlist_for_range(
    port: u16,
    media: &str,
    index_range_end: Option<u64>,
) -> Option<String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    let last = head_range_end(index_range_end);
    let response = CLIENT
        .get_or_init(reqwest::Client::new)
        .get(format!("http://127.0.0.1:{port}{media}"))
        .header("Range", format!("bytes=0-{last}"))
        .timeout(HEAD_FETCH_TIMEOUT)
        .send()
        .await
        .ok()?;
    // Anything other than 206 Partial Content would stream the whole file: refuse it.
    if response.status().as_u16() != 206 {
        return None;
    }
    let head = response.bytes().await.ok()?;
    playlist(&head, media)
}

/// The playlist for the audio served at `media` on this proxy, from the start of the file.
pub async fn aac_playlist(port: u16, media: &str) -> Option<String> {
    aac_playlist_for_range(port, media, None).await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `ftyp`, an empty `moov`, and a `sidx` of two fragments at 44.1 kHz.
    fn head() -> Vec<u8> {
        let mut file = Vec::new();
        file.extend_from_slice(&[0, 0, 0, 16]);
        file.extend_from_slice(b"ftypdash\0\0\0\0");
        file.extend_from_slice(&[0, 0, 0, 8]);
        file.extend_from_slice(b"moov");
        let sidx_start = file.len();
        file.extend_from_slice(&[0, 0, 0, 0]);
        file.extend_from_slice(b"sidx");
        file.extend_from_slice(&[0, 0, 0, 0]); // version 0, flags
        file.extend_from_slice(&1u32.to_be_bytes()); // reference id
        file.extend_from_slice(&44_100u32.to_be_bytes()); // timescale
        file.extend_from_slice(&0u32.to_be_bytes()); // earliest presentation time
        file.extend_from_slice(&10u32.to_be_bytes()); // first offset
        file.extend_from_slice(&0u16.to_be_bytes());
        file.extend_from_slice(&2u16.to_be_bytes());
        for (size, duration) in [(1000u32, 441_000u32), (500, 220_500)] {
            file.extend_from_slice(&size.to_be_bytes());
            file.extend_from_slice(&duration.to_be_bytes());
            file.extend_from_slice(&0x9000_0000u32.to_be_bytes());
        }
        let sidx_size = u32::try_from(file.len() - sidx_start).unwrap();
        file[sidx_start..sidx_start + 4].copy_from_slice(&sidx_size.to_be_bytes());
        file
    }

    #[test]
    fn a_fragmented_file_becomes_a_byte_range_playlist() {
        let head = head();
        let sidx_end = head.len() as u64;
        let text = playlist(&head, "/stream/song").unwrap();
        let first = sidx_end + 10;
        assert_eq!(
            text,
            format!(
                "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:10\n#EXT-X-PLAYLIST-TYPE:VOD\n\
                 #EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-MAP:URI=\"/stream/song\",BYTERANGE=\"24@0\"\n\
                 #EXTINF:10.000,\n#EXT-X-BYTERANGE:1000@{first}\n/stream/song\n\
                 #EXTINF:5.000,\n#EXT-X-BYTERANGE:500@{}\n/stream/song\n#EXT-X-ENDLIST\n",
                first + 1000
            )
        );
    }

    #[test]
    fn a_file_without_an_index_stays_a_plain_file() {
        let head = head();
        assert!(playlist(&head[..24], "/stream/song").is_none());
    }

    #[test]
    fn head_range_end_uses_index_hint_and_bounds_extremes() {
        assert_eq!(head_range_end(None), HEAD_BYTES - 1);
        assert_eq!(head_range_end(Some(0)), HEAD_BYTES - 1);
        assert_eq!(head_range_end(Some(1455)), 1455);
        assert_eq!(head_range_end(Some(80_000)), 80_000);
        assert_eq!(head_range_end(Some(u64::MAX)), MAX_HEAD_BYTES - 1);
    }

    async fn serve_once(status: &'static str, body: Vec<u8>) -> (u16, tokio::task::JoinHandle<String>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let task = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut req = Vec::new();
            let mut buf = [0u8; 512];
            while !req.windows(4).any(|w| w == b"\r\n\r\n") && req.len() < 4096 {
                let n = socket.read(&mut buf).await.unwrap_or(0);
                if n == 0 {
                    break;
                }
                req.extend_from_slice(&buf[..n]);
            }
            let header = format!(
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = socket.write_all(header.as_bytes()).await;
            let _ = socket.write_all(&body).await;
            String::from_utf8_lossy(&req).into_owned()
        });
        (port, task)
    }

    #[tokio::test]
    async fn aac_playlist_for_range_requests_index_hint_and_accepts_206() {
        let (port, req_task) = serve_once("206 Partial Content", head()).await;
        let text = aac_playlist_for_range(port, "/stream/video", Some(99))
            .await
            .expect("206 response should produce a playlist");
        let req = req_task.await.unwrap();
        assert!(
            req.to_ascii_lowercase().contains("range: bytes=0-99\r\n"),
            "unexpected request: {req}"
        );
        assert!(text.contains("#EXT-X-MAP:URI=\"/stream/video\",BYTERANGE=\"24@0\""));
    }

    #[tokio::test]
    async fn aac_playlist_for_range_rejects_full_file_200_response() {
        let (port, req_task) = serve_once("200 OK", head()).await;
        assert!(
            aac_playlist_for_range(port, "/stream/video", Some(99))
                .await
                .is_none()
        );
        let _ = req_task.await;
    }
}
