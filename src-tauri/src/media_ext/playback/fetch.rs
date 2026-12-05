//! The relay used by something other than the player: a download asks for playlists, keys,
//! segments and whole files exactly as the player would, and gets the relay's answer (hook,
//! header fixes, disguised segments, fallbacks and all) without going through the proxy port.

use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::task::{Context, Poll};

use tokio::io::AsyncWrite;

use super::{Fixes, PlaylistHook, Session, Stream, relay};
use crate::media_ext::error::ExtError;
use crate::media_ext::permissions::Allowlist;

/// A session for one stream that isn't registered on the proxy: only its holder can use it.
pub(crate) fn session(
    stream: &Stream,
    allow: Allowlist,
    hook: Option<PlaylistHook>,
    fixes: Fixes,
) -> Result<Arc<Session>, ExtError> {
    let mut session = Session::new(stream, allow, hook)?;
    session.retag_hev1 = fixes.retag_hev1;
    Ok(Arc::new(session))
}

/// A whole answer: its status, the header values a download needs, and the body.
#[derive(Debug)]
pub(crate) struct Reply {
    pub status: u16,
    pub content_length: Option<u64>,
    pub body: Vec<u8>,
}

impl Reply {
    /// A 2xx whose body is as long as it said it would be.
    pub fn complete(&self) -> bool {
        (200..300).contains(&self.status)
            && self
                .content_length
                .is_none_or(|len| len == self.body.len() as u64)
    }
}

struct Head {
    status: u16,
    content_length: Option<u64>,
    content_range_total: Option<u64>,
}

fn parse_head(head: &str) -> Option<Head> {
    let mut lines = head.lines();
    let status = lines.next()?.split(' ').nth(1)?.parse().ok()?;
    let mut parsed = Head {
        status,
        content_length: None,
        content_range_total: None,
    };
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        if name.eq_ignore_ascii_case("content-length") {
            parsed.content_length = value.parse().ok();
        } else if name.eq_ignore_ascii_case("content-range") {
            parsed.content_range_total = value.rsplit('/').next().and_then(|t| t.parse().ok());
        }
    }
    Some(parsed)
}

/// Fetches `url` on the session into memory, for playlists, keys and segments.
pub(crate) async fn get(session: &Session, url: &str, range: Option<&str>) -> Reply {
    let mut out = Vec::new();
    let _ = relay::relay_upstream(&mut out, session, Some(url), range, false).await;
    let split = out.windows(4).position(|w| w == b"\r\n\r\n");
    let head = split
        .and_then(|at| std::str::from_utf8(&out[..at]).ok())
        .and_then(parse_head);
    match (head, split) {
        (Some(head), Some(at)) => Reply {
            status: head.status,
            content_length: head.content_length,
            body: out.split_off(at + 4),
        },
        _ => Reply {
            status: 502,
            content_length: None,
            body: Vec::new(),
        },
    }
}

/// What a streamed answer said before its body.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct StreamedHead {
    pub status: u16,
    pub content_length: Option<u64>,
    pub content_range_total: Option<u64>,
}

/// Passes a relay answer's body to `inner`, keeping its head apart and counting the bytes.
struct BodyWriter<'a, W> {
    inner: &'a mut W,
    /// The answer's head, until its blank line has been seen.
    head: Vec<u8>,
    parsed: Option<StreamedHead>,
    counter: Arc<AtomicU64>,
    /// Bodies of failed answers are thrown away rather than written to the file.
    discard: bool,
    /// A range was asked for, so a whole-file answer must not be appended.
    expect_partial: bool,
}

impl<W: AsyncWrite + Unpin> AsyncWrite for BodyWriter<'_, W> {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        let this = &mut *self;
        if this.parsed.is_none() {
            // Only the head's bytes are taken here; the rest of `buf` comes back as body.
            let before = this.head.len();
            this.head.extend_from_slice(buf);
            let Some(at) = this.head.windows(4).position(|w| w == b"\r\n\r\n") else {
                return Poll::Ready(Ok(buf.len()));
            };
            let end = at + 4;
            this.head.truncate(end);
            let parsed = std::str::from_utf8(&this.head[..at])
                .ok()
                .and_then(parse_head)
                .map_or(
                    StreamedHead {
                        status: 502,
                        ..StreamedHead::default()
                    },
                    |h| StreamedHead {
                        status: h.status,
                        content_length: h.content_length,
                        content_range_total: h.content_range_total,
                    },
                );
            this.discard = !(200..300).contains(&parsed.status)
                || (this.expect_partial && parsed.status != 206);
            this.parsed = Some(parsed);
            return Poll::Ready(Ok(end - before));
        }
        if this.discard {
            return Poll::Ready(Ok(buf.len()));
        }
        let polled = Pin::new(&mut *this.inner).poll_write(cx, buf);
        if let Poll::Ready(Ok(n)) = polled {
            this.counter.fetch_add(n as u64, Ordering::Relaxed);
        }
        polled
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut *self.inner).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut *self.inner).poll_shutdown(cx)
    }
}

/// Streams `url`'s body into `out` (a file being saved), counting bytes into `counter`. With a
/// range, only a 206 answer is written: a host that sends the whole file again isn't appended.
pub(crate) async fn stream_to<W: AsyncWrite + Unpin>(
    session: &Session,
    url: &str,
    range: Option<&str>,
    out: &mut W,
    counter: Arc<AtomicU64>,
) -> std::io::Result<StreamedHead> {
    let mut writer = BodyWriter {
        inner: out,
        head: Vec::new(),
        parsed: None,
        counter,
        discard: false,
        expect_partial: range.is_some(),
    };
    relay::relay_upstream(&mut writer, session, Some(url), range, false).await?;
    Ok(writer.parsed.unwrap_or(StreamedHead {
        status: 502,
        ..StreamedHead::default()
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_relay_head() {
        let head = parse_head(
            "HTTP/1.1 206 Partial Content\r\nContent-Length: 10\r\nContent-Range: bytes 0-9/500",
        )
        .unwrap();
        assert_eq!(
            (head.status, head.content_length, head.content_range_total),
            (206, Some(10), Some(500))
        );
    }
}
