//! Downloads played back from disk on the `/mext/` route, with no network. Flow's own MP4 files
//! are served as HLS, one part per fragment, so the title player takes them as it takes a stream;
//! a saved MKV goes through the same remux as a streamed one; any other file is served with byte
//! ranges.

use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio::io::{AsyncReadExt as _, AsyncSeekExt as _, AsyncWrite, AsyncWriteExt as _};
use tokio::sync::OnceCell;

use super::mkv::{self, Remuxer};
use super::relay::{self, Failure};
use super::{DEFAULT_LIFETIME, Entry, StreamKind, insert};
use crate::media_ext::download::fmp4_in;

/// One fragment of a saved MP4: where it is in the file, and how long it plays.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Part {
    pub offset: u64,
    pub len: u64,
    pub secs: f64,
}

pub(crate) enum Saved {
    Fragmented {
        path: PathBuf,
        init_len: u64,
        parts: Vec<Part>,
    },
    Matroska {
        source: FileSource,
        remuxer: OnceCell<Result<Arc<Remuxer>, String>>,
    },
    Plain {
        path: PathBuf,
        content_type: &'static str,
    },
}

/// Byte ranges of a file on disk, for the MKV remux.
pub(crate) struct FileSource {
    pub path: PathBuf,
}

impl mkv::Source for FileSource {
    async fn read(&self, start: u64, end: u64) -> Result<(Vec<u8>, Option<u64>), String> {
        let mut file = tokio::fs::File::open(&self.path)
            .await
            .map_err(|e| e.to_string())?;
        let total = file.metadata().await.map_err(|e| e.to_string())?.len();
        if start >= total {
            return Ok((Vec::new(), Some(total)));
        }
        let want =
            usize::try_from(end.min(total - 1) - start + 1).map_err(|_| "range too large")?;
        file.seek(SeekFrom::Start(start))
            .await
            .map_err(|e| e.to_string())?;
        let mut body = vec![0; want];
        file.read_exact(&mut body)
            .await
            .map_err(|e| e.to_string())?;
        Ok((body, Some(total)))
    }
}

async fn read_at(file: &mut tokio::fs::File, offset: u64, len: usize) -> std::io::Result<Vec<u8>> {
    file.seek(SeekFrom::Start(offset)).await?;
    let mut buf = vec![0; len];
    file.read_exact(&mut buf).await?;
    Ok(buf)
}

/// The first video `tfdt` of a `moof`, when it has a video run.
fn video_time(moof: &[u8], video_id: u32) -> Option<u64> {
    let body = moof.get(8..)?;
    fmp4_in::boxes(body)
        .into_iter()
        .find_map(|(kind, at, len)| {
            if &kind != b"traf" {
                return None;
            }
            let traf = &body[at + 8..at + len];
            let children = fmp4_in::boxes(traf);
            let tfhd = children.iter().find(|(k, ..)| k == b"tfhd")?;
            let id = u32::from_be_bytes(traf.get(tfhd.1 + 12..tfhd.1 + 16)?.try_into().ok()?);
            if id != video_id {
                return None;
            }
            let tfdt = children.iter().find(|(k, ..)| k == b"tfdt")?;
            let tfdt = &traf[tfdt.1 + 8..tfdt.1 + tfdt.2];
            if tfdt.first() == Some(&1) {
                Some(u64::from_be_bytes(tfdt.get(4..12)?.try_into().ok()?))
            } else {
                Some(u64::from(u32::from_be_bytes(
                    tfdt.get(4..8)?.try_into().ok()?,
                )))
            }
        })
}

/// Reads a saved MP4's layout without its media: the init section's length and each fragment's
/// place and length of play. A fragment holding only audio joins the one before it.
pub(crate) async fn scan(path: &Path) -> Result<(u64, Vec<Part>), String> {
    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|e| e.to_string())?;
    let total = file.metadata().await.map_err(|e| e.to_string())?.len();
    let mut at = 0u64;
    let mut init_len = 0u64;
    let mut init_box = Vec::new();
    let mut fragments: Vec<(u64, Option<u64>)> = Vec::new();
    while at + 8 <= total {
        let head = read_at(&mut file, at, 8).await.map_err(|e| e.to_string())?;
        let size = u64::from(u32::from_be_bytes([head[0], head[1], head[2], head[3]]));
        let kind = [head[4], head[5], head[6], head[7]];
        let size = if size == 1 {
            let large = read_at(&mut file, at + 8, 8)
                .await
                .map_err(|e| e.to_string())?;
            u64::from_be_bytes(large.try_into().map_err(|_| "short box")?)
        } else if size == 0 {
            total - at
        } else {
            size
        };
        if size < 8 || at + size > total {
            break;
        }
        match &kind {
            b"moov" => {
                init_box = read_at(
                    &mut file,
                    at,
                    usize::try_from(size).map_err(|_| "moov too large")?,
                )
                .await
                .map_err(|e| e.to_string())?;
                init_len = at + size;
            }
            b"moof" => {
                let header = read_at(
                    &mut file,
                    at,
                    usize::try_from(size).map_err(|_| "moof too large")?,
                )
                .await
                .map_err(|e| e.to_string())?;
                fragments.push((at, video_time(&header, 1)));
            }
            b"mfra" => break,
            _ => {}
        }
        at += size;
    }
    let end = at;
    let tracks = fmp4_in::init(&init_box).map_err(|e| e.clone())?;
    let video = tracks
        .iter()
        .find(|t| t.format.role == crate::media_ext::download::media::Role::Video)
        .ok_or("the file has no video")?;
    let timescale = f64::from(video.format.timescale.max(1));
    let duration_secs = mvhd_secs(&init_box).unwrap_or(0.0);
    let mut parts: Vec<Part> = Vec::new();
    let starts: Vec<(u64, u64)> = fragments
        .iter()
        .filter_map(|(offset, time)| time.map(|t| (*offset, t)))
        .collect();
    for (n, &(offset, time)) in starts.iter().enumerate() {
        let next = starts.get(n + 1);
        let len = next.map_or(end, |(o, _)| *o) - offset;
        #[allow(clippy::cast_precision_loss)] // Media times are far below 2^52 ticks.
        let secs = match next {
            Some((_, later)) => later.saturating_sub(time) as f64 / timescale,
            None => (duration_secs - time as f64 / timescale).max(0.1),
        };
        parts.push(Part { offset, len, secs });
    }
    if parts.is_empty() {
        return Err("the file has no fragments".into());
    }
    Ok((init_len, parts))
}

fn mvhd_secs(moov: &[u8]) -> Option<f64> {
    let body = moov.get(8..)?;
    let (_, at, len) = fmp4_in::boxes(body)
        .into_iter()
        .find(|(k, ..)| k == b"mvhd")?;
    let mvhd = &body[at + 8..at + len];
    let (scale, duration) = if mvhd.first() == Some(&1) {
        (
            u32::from_be_bytes(mvhd.get(20..24)?.try_into().ok()?),
            u64::from_be_bytes(mvhd.get(24..32)?.try_into().ok()?),
        )
    } else {
        (
            u32::from_be_bytes(mvhd.get(12..16)?.try_into().ok()?),
            u64::from(u32::from_be_bytes(mvhd.get(16..20)?.try_into().ok()?)),
        )
    };
    #[allow(clippy::cast_precision_loss)]
    Some(duration as f64 / f64::from(scale.max(1)))
}

fn plain_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("webm" | "mkv") => "video/webm",
        Some("mov") => "video/quicktime",
        Some("mp3") => "audio/mpeg",
        Some("m4a" | "aac") => "audio/mp4",
        Some("ogg" | "opus") => "audio/ogg",
        _ => "video/mp4",
    }
}

/// Registers a saved file for the player. `layout` is the download's (`fragmented` or `file`).
/// Returns the token, the address the player opens and how it plays.
pub(crate) async fn open(
    path: &Path,
    layout: &str,
    container: &str,
    proxy_port: u16,
) -> Result<(String, String, StreamKind), String> {
    let saved = if layout == "fragmented" {
        let (init_len, parts) = scan(path).await?;
        Saved::Fragmented {
            path: path.to_path_buf(),
            init_len,
            parts,
        }
    } else if container == "mkv" {
        Saved::Matroska {
            source: FileSource {
                path: path.to_path_buf(),
            },
            remuxer: OnceCell::new(),
        }
    } else {
        Saved::Plain {
            path: path.to_path_buf(),
            content_type: plain_type(path),
        }
    };
    let hls = !matches!(saved, Saved::Plain { .. });
    let token = insert(Entry::Saved(saved), DEFAULT_LIFETIME);
    let url = if hls {
        format!("http://127.0.0.1:{proxy_port}/mext/{token}?part=index.m3u8")
    } else {
        format!("http://127.0.0.1:{proxy_port}/mext/{token}")
    };
    Ok((
        token,
        url,
        if hls {
            StreamKind::Hls
        } else {
            StreamKind::Mp4
        },
    ))
}

/// Why a library video can't play in the Movies & TV player.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum LocalRefusal {
    /// Not a container this player reads (AVI, WMV...).
    Container,
    /// An MKV whose codecs the remux can't carry (DTS, `TrueHD`, AV1...).
    Codecs(String),
}

/// Registers one of the viewer's own video files, as a download is registered. An MKV is
/// probed first, so a file the remux can't carry is refused here instead of stalling the player.
pub(crate) async fn open_local(
    path: &Path,
    proxy_port: u16,
) -> Result<(String, String, StreamKind), LocalRefusal> {
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    match extension.as_str() {
        "mkv" => {
            let all = mkv::Wants {
                hevc: true,
                ac3: true,
                eac3: true,
                audio: Vec::new(),
            };
            let source = FileSource {
                path: path.to_path_buf(),
            };
            mkv::probe(&source, &all)
                .await
                .map_err(|why| LocalRefusal::Codecs(why.to_string()))?;
            open(path, "file", "mkv", proxy_port)
                .await
                .map_err(LocalRefusal::Codecs)
        }
        "mp4" | "m4v" | "mov" | "webm" => open(path, "file", &extension, proxy_port)
            .await
            .map_err(LocalRefusal::Codecs),
        _ => Err(LocalRefusal::Container),
    }
}

/// Registers a saved audio file (an extra track kept beside a video) and returns its address.
pub(crate) fn open_audio(path: &Path, proxy_port: u16) -> String {
    let token = insert(
        Entry::Saved(Saved::Plain {
            path: path.to_path_buf(),
            content_type: plain_type(path),
        }),
        DEFAULT_LIFETIME,
    );
    format!("http://127.0.0.1:{proxy_port}/mext/{token}")
}

fn playlist(token: &str, parts: &[Part]) -> String {
    use std::fmt::Write as _;
    let target = parts.iter().map(|p| p.secs).fold(1.0_f64, f64::max).ceil();
    let mut out = format!(
        "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:{target}\n#EXT-X-PLAYLIST-TYPE:VOD\n\
         #EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-MAP:URI=\"/mext/{token}?part=init.mp4\"\n"
    );
    for (n, part) in parts.iter().enumerate() {
        let _ = write!(
            out,
            "#EXTINF:{:.6},\n/mext/{token}?part=seg-{n}.m4s\n",
            part.secs
        );
    }
    out.push_str("#EXT-X-ENDLIST\n");
    out
}

fn not_found() -> Failure {
    Failure {
        status: 404,
        message: "No such part".into(),
    }
}

fn segment_index(part: &str) -> Option<usize> {
    part.strip_prefix("seg-")?
        .strip_suffix(".m4s")?
        .parse()
        .ok()
}

/// Serves one request for a saved file.
pub(crate) async fn serve<W: AsyncWrite + Unpin>(
    out: &mut W,
    saved: &Saved,
    token: &str,
    part: Option<&str>,
    range: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    match saved {
        Saved::Fragmented {
            path,
            init_len,
            parts,
        } => {
            let part = part.unwrap_or("index.m3u8");
            let (offset, len) = match part {
                "index.m3u8" => {
                    let text = playlist(token, parts);
                    return relay::write_full(
                        out,
                        200,
                        "application/vnd.apple.mpegurl",
                        text.as_bytes(),
                        head_only,
                    )
                    .await;
                }
                "init.mp4" => (0, *init_len),
                other => match segment_index(other).and_then(|n| parts.get(n)) {
                    Some(part) => (part.offset, part.len),
                    None => return relay::write_failure(out, &not_found()).await,
                },
            };
            let bytes = match tokio::fs::File::open(path).await {
                Ok(mut file) => read_at(&mut file, offset, usize::try_from(len).unwrap_or(0)).await,
                Err(error) => Err(error),
            };
            match bytes {
                Ok(bytes) => relay::write_full(out, 200, "video/mp4", &bytes, head_only).await,
                Err(error) => relay::write_failure(out, &Failure::gateway(error.to_string())).await,
            }
        }
        Saved::Matroska { source, remuxer } => {
            let prepared = remuxer
                .get_or_init(|| async {
                    let all = mkv::Wants {
                        hevc: true,
                        ac3: true,
                        eac3: true,
                        audio: Vec::new(),
                    };
                    let probe = mkv::probe(source, &all).await.map_err(|e| e.to_string())?;
                    Remuxer::prepare(source, probe)
                        .await
                        .map(Arc::new)
                        .map_err(|e| e.to_string())
                })
                .await
                .clone();
            match prepared {
                Ok(remux) => {
                    super::remux::serve_parts(out, &remux, source, token, part, head_only).await
                }
                Err(why) => relay::write_failure(out, &Failure::gateway(why)).await,
            }
        }
        Saved::Plain { path, content_type } => {
            serve_file(out, path, content_type, range, head_only).await
        }
    }
}

/// `bytes=a-b`, `bytes=a-` or `bytes=-n` within a file of `total` bytes.
fn parse_range(range: &str, total: u64) -> Option<(u64, u64)> {
    let spec = range
        .trim()
        .strip_prefix("bytes=")?
        .split(',')
        .next()?
        .trim();
    let (start, end) = spec.split_once('-')?;
    let (start, end) = match (start.trim(), end.trim()) {
        ("", suffix) => {
            let n: u64 = suffix.parse().ok()?;
            (total.saturating_sub(n), total.checked_sub(1)?)
        }
        (start, "") => (start.parse().ok()?, total.checked_sub(1)?),
        (start, end) => (
            start.parse().ok()?,
            end.parse::<u64>().ok()?.min(total.checked_sub(1)?),
        ),
    };
    (start <= end && end < total).then_some((start, end))
}

async fn serve_file<W: AsyncWrite + Unpin>(
    out: &mut W,
    path: &Path,
    content_type: &str,
    range: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return relay::write_failure(out, &not_found()).await;
    };
    let total = file.metadata().await?.len();
    let (status, start, end) = match range.map(|r| parse_range(r, total)) {
        Some(Some((start, end))) => (206, start, end),
        Some(None) => {
            return relay::write_failure(
                out,
                &Failure {
                    status: 416,
                    message: "Range not satisfiable".into(),
                },
            )
            .await;
        }
        None => (200, 0, total.saturating_sub(1)),
    };
    let length = if total == 0 { 0 } else { end - start + 1 };
    let mut headers = vec![
        ("Content-Type", content_type.to_string()),
        ("Content-Length", length.to_string()),
        ("Accept-Ranges", "bytes".to_string()),
    ];
    if status == 206 {
        headers.push(("Content-Range", format!("bytes {start}-{end}/{total}")));
    }
    relay::write_head(out, status, &headers).await?;
    if head_only || length == 0 {
        return Ok(());
    }
    file.seek(SeekFrom::Start(start)).await?;
    let mut left = length;
    let mut buf = vec![0; 256 * 1024];
    while left > 0 {
        let want = usize::try_from(left.min(buf.len() as u64)).unwrap_or(buf.len());
        let read = file.read(&mut buf[..want]).await?;
        if read == 0 {
            break;
        }
        out.write_all(&buf[..read]).await?;
        left -= read as u64;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media_ext::download::media::{Format, Parsed, Piece, Sample, avc_format};
    use crate::media_ext::download::writer::Writer;

    fn segment(at: i64) -> Parsed {
        let format: Format = avc_format(&[1, 0x64, 0, 0x1F, 0xFF, 0xE0, 0], 640, 360);
        Parsed {
            video: Some(Piece {
                format,
                samples: (0..25)
                    .map(|n| Sample {
                        dts: at + n * 3600,
                        cto: 0,
                        duration: None,
                        key: n == 0,
                        data: vec![1; 20],
                    })
                    .collect(),
            }),
            audio: None,
        }
    }

    #[tokio::test]
    async fn a_saved_file_is_served_as_its_fragments() {
        let dir = std::env::temp_dir().join(format!("flow-saved-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("film.mp4");
        let first = segment(0);
        let (mut writer, mut file) = Writer::start(&first, 3000).unwrap();
        file.extend(writer.push(first).unwrap());
        file.extend(writer.push(segment(90_000)).unwrap());
        file.extend(writer.push(segment(180_000)).unwrap());
        file.extend(writer.finish());
        std::fs::write(&path, &file).unwrap();

        let (init_len, parts) = scan(&path).await.unwrap();
        assert_eq!(parts.len(), 3);
        assert!((parts[0].secs - 1.0).abs() < 1e-9);
        assert!((parts[2].secs - 1.0).abs() < 1e-9);
        assert_eq!(parts[1].offset, parts[0].offset + parts[0].len);
        assert_eq!(init_len, parts[0].offset);
        let text = playlist("t", &parts);
        assert!(text.contains("#EXT-X-MAP:URI=\"/mext/t?part=init.mp4\""));
        assert!(text.contains("/mext/t?part=seg-2.m4s"));
        let saved = Saved::Fragmented {
            path: path.clone(),
            init_len,
            parts,
        };
        let mut reply = Vec::new();
        serve(&mut reply, &saved, "t", Some("seg-1.m4s"), None, false)
            .await
            .unwrap();
        let body = &reply[reply.windows(4).position(|w| w == b"\r\n\r\n").unwrap() + 4..];
        assert_eq!(&body[4..8], b"moof");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reads_byte_ranges() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=900-", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=990-2000", 1000), Some((990, 999)));
        assert_eq!(parse_range("bytes=1000-", 1000), None);
    }
}
