//! The `/mext/<token>?url=` handler. It fetches on the extension client (which decompresses),
//! follows redirects itself, runs the playlist hook, strips fake image headers and tries the
//! stream's fallback addresses (G24). It shares no code path with `streaming::proxy::relay_remote`.

use std::time::Duration;

use reqwest::Url;
use tokio::io::{AsyncWrite, AsyncWriteExt};

use super::{Entry, Session, hls};

const MAX_REDIRECTS: usize = 10;
const MAX_FALLBACK_TRIES: usize = 3;
const MAX_TEXT_BYTES: usize = 8 * 1024 * 1024;
/// Enough of a body to tell a playlist from a segment.
const SNIFF_BYTES: usize = 16;
/// How far into an image-looking segment real video is looked for.
const DISGUISE_SCAN_BYTES: usize = 64 * 1024;
/// Init segments are a few kilobytes; one bigger than this isn't retagged.
const MAX_INIT_BYTES: usize = 256 * 1024;
const HEADERS_TIMEOUT: Duration = Duration::from_secs(20);
#[cfg(not(test))]
const STALL_TIMEOUT: Duration = Duration::from_secs(20);
#[cfg(test)]
const STALL_TIMEOUT: Duration = Duration::from_millis(500);
/// How long the player waits on a reply still being fetched ahead before asking the host itself.
const WARM_WAIT: Duration = Duration::from_secs(2);
/// The hook's own deadline is 500 ms; this also covers waiting for a free worker.
const HOOK_TIMEOUT: Duration = Duration::from_secs(3);

pub(super) struct Failure {
    pub(super) status: u16,
    pub(super) message: String,
}

impl std::fmt::Display for Failure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl Failure {
    pub(super) fn gateway(message: impl Into<String>) -> Self {
        Self {
            status: 502,
            message: message.into(),
        }
    }
}

fn reason(status: u16) -> &'static str {
    reqwest::StatusCode::from_u16(status)
        .ok()
        .and_then(|s| s.canonical_reason())
        .unwrap_or("Unknown")
}

pub(super) async fn write_head<W: AsyncWrite + Unpin>(
    out: &mut W,
    status: u16,
    headers: &[(&str, String)],
) -> std::io::Result<()> {
    let mut head = format!("HTTP/1.1 {status} {}\r\n", reason(status));
    for (name, value) in headers {
        head.push_str(name);
        head.push_str(": ");
        head.push_str(value);
        head.push_str("\r\n");
    }
    head.push_str(crate::streaming::proxy::CORS_HEADERS);
    head.push_str("Cache-Control: no-store\r\nConnection: close\r\n\r\n");
    out.write_all(head.as_bytes()).await
}

pub(super) async fn write_full<W: AsyncWrite + Unpin>(
    out: &mut W,
    status: u16,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) -> std::io::Result<()> {
    write_head(
        out,
        status,
        &[
            ("Content-Type", content_type.to_string()),
            ("Content-Length", body.len().to_string()),
        ],
    )
    .await?;
    if !head_only {
        out.write_all(body).await?;
    }
    Ok(())
}

pub(super) async fn write_failure<W: AsyncWrite + Unpin>(
    out: &mut W,
    failure: &Failure,
) -> std::io::Result<()> {
    write_full(
        out,
        failure.status,
        "text/plain",
        failure.message.as_bytes(),
        false,
    )
    .await
}

/// Serves one request on the `/mext/` route; `part` names a piece of a remuxed MKV.
pub async fn serve<W: AsyncWrite + Unpin>(
    out: &mut W,
    token: &str,
    target: Option<&str>,
    part: Option<&str>,
    range: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    let Some(entry) = super::get(token) else {
        return write_failure(
            out,
            &Failure {
                status: 404,
                message: "Playback session not found or expired".into(),
            },
        )
        .await;
    };
    match &*entry {
        Entry::Inline { body, content_type } => {
            write_full(out, 200, content_type, body, head_only).await
        }
        Entry::Pending { body, content_type } => match body.clone().await {
            Some(body) => write_full(out, 200, content_type, &body, head_only).await,
            None => {
                write_failure(
                    out,
                    &Failure {
                        status: 404,
                        message: "That file couldn't be fetched".into(),
                    },
                )
                .await
            }
        },
        Entry::Stream(session) => relay(out, session, target, range, head_only).await,
        Entry::Remux(remux) => super::remux::serve(out, remux, token, part, head_only).await,
        Entry::Saved(saved) => super::saved::serve(out, saved, token, part, range, head_only).await,
    }
}

async fn relay<W: AsyncWrite + Unpin>(
    out: &mut W,
    session: &Session,
    target: Option<&str>,
    range: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    // A reply fetched ahead of the player (`warm.rs`) is served as is; one still on its way is
    // waited for briefly, since a host that stalled on it would stall the player too.
    if range.is_none()
        && !head_only
        && let Some(warm) = super::warm::take(session, target.unwrap_or(&session.url))
        && let Ok(Some(reply)) = tokio::time::timeout(WARM_WAIT, warm).await
    {
        return out.write_all(&reply).await;
    }
    relay_upstream(out, session, target, range, head_only).await
}

/// The relay without the warmed replies: always asks the stream's host.
pub(super) async fn relay_upstream<W: AsyncWrite + Unpin>(
    out: &mut W,
    session: &Session,
    target: Option<&str>,
    range: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    let Some(url) = Url::parse(target.unwrap_or(&session.url)).ok() else {
        return write_failure(
            out,
            &Failure {
                status: 400,
                message: "Bad stream URL".into(),
            },
        )
        .await;
    };
    if !session.may_fetch(&url) {
        return write_failure(
            out,
            &Failure {
                status: 403,
                message: "Host not allowed for this stream".into(),
            },
        )
        .await;
    }
    // A stripped segment is served whole from its first real byte, so a range can't be honoured.
    let range = if session.strip_for(&url).is_some() {
        None
    } else {
        range
    };
    let (mut response, final_url) = match fetch_with_fallbacks(session, &url, range).await {
        Ok(fetched) => fetched,
        Err(failure) => {
            tracing::debug!(target: "flow_desktop::media_ext", host = url.host_str().unwrap_or_default(), status = failure.status, "a stream request failed");
            return write_failure(out, &failure).await;
        }
    };

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let is_dash = content_type.contains("dash+xml")
        || std::path::Path::new(final_url.path())
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("mpd"));

    let mut first = Vec::new();
    if let Err(failure) = read_at_least(&mut response, &mut first, SNIFF_BYTES).await {
        return write_failure(out, &failure).await;
    }
    if is_dash || hls::looks_like_playlist(&first) {
        return match playlist(session, &mut response, first, &final_url, is_dash).await {
            Ok((body, content_type)) => {
                write_full(out, 200, content_type, body.as_bytes(), head_only).await
            }
            Err(failure) => write_failure(out, &failure).await,
        };
    }
    // A fallback or redirect can land on a host whose segments carry the fake header.
    let declared = session
        .strip_for(&final_url)
        .or_else(|| session.strip_for(&url))
        .map(|s| (s.bytes, "video/mp2t"));
    let strip = match declared {
        Some(strip) => Some(strip),
        // Hosts disguise segments as images; a fake picture header before real video is dropped.
        None if response.status().as_u16() == 200 && hls::image_signature(&first) => {
            if let Err(failure) =
                read_at_least(&mut response, &mut first, DISGUISE_SCAN_BYTES).await
            {
                return write_failure(out, &failure).await;
            }
            hls::media_start(&first)
        }
        None => None,
    };
    if session.retag_hev1 && first.get(4..8) == Some(b"ftyp".as_slice()) {
        if let Err(failure) = read_at_least(&mut response, &mut first, MAX_INIT_BYTES).await {
            return write_failure(out, &failure).await;
        }
        hls::retag_hev1_init(&mut first);
    }
    segment(out, response, first, strip, head_only, &session.progress).await
}

/// A playlist (after the hook) or DASH manifest, with its addresses absolute and its hosts learned.
async fn playlist(
    session: &Session,
    response: &mut reqwest::Response,
    first: Vec<u8>,
    url: &Url,
    is_dash: bool,
) -> Result<(String, &'static str), Failure> {
    let mut text = read_text(response, first).await?;
    if session.retag_hev1 {
        text = hls::retag_hev1_codecs(&text);
    }
    let (body, named, content_type) = if is_dash {
        let (body, named) = hls::dash_manifest(&text, url);
        (body, named, "application/dash+xml")
    } else {
        let text = run_hook(session, text, url).await?;
        if hls::points_to_itself(&text, url) {
            // Failing it sends the player to the next stream; retrying would only renew the ban.
            return Err(Failure {
                status: 403,
                message: "The playlist only points back to itself".into(),
            });
        }
        let (body, named) = hls::absolutize(&text, url);
        (body, named, "application/vnd.apple.mpegurl")
    };
    for url in &named {
        session.learn(url);
    }
    Ok((body, content_type))
}

/// Streams a media body, dropping `strip` leading bytes when the host disguises segments.
async fn segment<W: AsyncWrite + Unpin>(
    out: &mut W,
    mut response: reqwest::Response,
    first: Vec<u8>,
    strip: Option<(usize, &'static str)>,
    head_only: bool,
    progress: &super::Progress,
) -> std::io::Result<()> {
    let status = response.status().as_u16();
    let passed = |name: reqwest::header::HeaderName| {
        response
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
    };
    // The decompressing client drops `Content-Length` when it decodes, so a present one is exact.
    let length = passed(reqwest::header::CONTENT_LENGTH).and_then(|v| v.parse::<u64>().ok());
    let mut headers: Vec<(&str, String)> = Vec::new();
    if let Some((skip, content_type)) = strip {
        headers.push(("Content-Type", content_type.into()));
        if let Some(length) = length.filter(|_| status == 200) {
            headers.push((
                "Content-Length",
                length.saturating_sub(skip as u64).to_string(),
            ));
        }
    } else {
        if let Some(value) = passed(reqwest::header::CONTENT_TYPE) {
            headers.push(("Content-Type", value));
        }
        if let Some(length) = length {
            headers.push(("Content-Length", length.to_string()));
        }
        if let Some(value) = passed(reqwest::header::CONTENT_RANGE) {
            headers.push(("Content-Range", value));
        }
        headers.push((
            "Accept-Ranges",
            passed(reqwest::header::ACCEPT_RANGES).unwrap_or_else(|| "bytes".into()),
        ));
    }
    write_head(out, if strip.is_some() { 200 } else { status }, &headers).await?;
    if head_only {
        return Ok(());
    }
    if let Some(length) = length {
        progress.expect(length);
    }
    progress.add(first.len());
    let mut skip = strip.map_or(0, |(skip, _)| skip);
    let mut chunk = first;
    loop {
        if skip > 0 {
            let dropped = skip.min(chunk.len());
            chunk.drain(..dropped);
            skip -= dropped;
        }
        if !chunk.is_empty() {
            out.write_all(&chunk).await?;
        }
        match tokio::time::timeout(STALL_TIMEOUT, response.chunk()).await {
            Ok(Ok(Some(next))) => {
                progress.add(next.len());
                chunk = next.to_vec();
            }
            // The client sees a short body and retries the segment; there is nothing to resume.
            Ok(Ok(None) | Err(_)) | Err(_) => return Ok(()),
        }
    }
}

async fn read_at_least(
    response: &mut reqwest::Response,
    into: &mut Vec<u8>,
    want: usize,
) -> Result<(), Failure> {
    while into.len() < want {
        match tokio::time::timeout(STALL_TIMEOUT, response.chunk()).await {
            Ok(Ok(Some(chunk))) => into.extend_from_slice(&chunk),
            Ok(Ok(None)) => return Ok(()),
            Ok(Err(error)) => return Err(Failure::gateway(error.without_url().to_string())),
            Err(_) => return Err(Failure::gateway("the stream host stopped answering")),
        }
    }
    Ok(())
}

async fn read_text(response: &mut reqwest::Response, mut body: Vec<u8>) -> Result<String, Failure> {
    loop {
        match tokio::time::timeout(STALL_TIMEOUT, response.chunk()).await {
            Ok(Ok(Some(chunk))) => {
                if body.len() + chunk.len() > MAX_TEXT_BYTES {
                    return Err(Failure::gateway("playlist too large"));
                }
                body.extend_from_slice(&chunk);
            }
            Ok(Ok(None)) => break,
            Ok(Err(error)) => return Err(Failure::gateway(error.without_url().to_string())),
            Err(_) => return Err(Failure::gateway("the stream host stopped answering")),
        }
    }
    let text = String::from_utf8_lossy(&body);
    Ok(text.strip_prefix('\u{feff}').unwrap_or(&text).to_string())
}

async fn run_hook(session: &Session, text: String, url: &Url) -> Result<String, Failure> {
    let Some(hook) = &session.hook else {
        return Ok(text);
    };
    match tokio::time::timeout(HOOK_TIMEOUT, hook(text, url.to_string())).await {
        Ok(Ok(text)) => Ok(text),
        Ok(Err(message)) => {
            tracing::debug!(target: "flow_desktop::media_ext", %message, "a playlist hook failed");
            Err(Failure::gateway("the playlist hook failed"))
        }
        Err(_) => Err(Failure::gateway("the playlist hook timed out")),
    }
}

/// The first 2xx answer from `url` or, failing that, from each fallback address in turn.
async fn fetch_with_fallbacks(
    session: &Session,
    url: &Url,
    range: Option<&str>,
) -> Result<(reqwest::Response, Url), Failure> {
    let mut last = match send(session, url.clone(), range).await {
        Ok((response, final_url)) if response.status().is_success() => {
            return Ok((response, final_url));
        }
        Ok((response, _)) => Failure {
            status: response.status().as_u16(),
            message: format!("the stream host answered {}", response.status().as_u16()),
        },
        Err(failure) => failure,
    };
    for next in session
        .fallbacks_for(url.as_str())
        .into_iter()
        .take(MAX_FALLBACK_TRIES)
    {
        session.learn(&next);
        match send(session, next, range).await {
            Ok((response, final_url)) if response.status().is_success() => {
                return Ok((response, final_url));
            }
            Ok((response, _)) => {
                last = Failure {
                    status: response.status().as_u16(),
                    message: format!("the stream host answered {}", response.status().as_u16()),
                };
            }
            Err(failure) => last = failure,
        }
    }
    Err(last)
}

/// One GET with the session's headers, following redirects to public hosts only.
pub(super) async fn send(
    session: &Session,
    mut url: Url,
    range: Option<&str>,
) -> Result<(reqwest::Response, Url), Failure> {
    let client = crate::media_ext::live::client().map_err(Failure::gateway)?;
    for _ in 0..=MAX_REDIRECTS {
        if !session.reachable(&url) {
            return Err(Failure {
                status: 403,
                message: "Refused a local or private address".into(),
            });
        }
        let mut request = client
            .get(url.clone())
            .header(reqwest::header::USER_AGENT, &session.user_agent);
        for (name, value) in &session.headers {
            request = request.header(name.as_str(), value.as_str());
        }
        if let Some(range) = range {
            request = request.header(reqwest::header::RANGE, range);
        }
        let response = match tokio::time::timeout(HEADERS_TIMEOUT, request.send()).await {
            Ok(Ok(response)) => response,
            Ok(Err(error)) => return Err(Failure::gateway(error.without_url().to_string())),
            Err(_) => return Err(Failure::gateway("the stream host did not answer")),
        };
        let next = response
            .status()
            .is_redirection()
            .then(|| response.headers().get(reqwest::header::LOCATION))
            .flatten()
            .and_then(|location| location.to_str().ok())
            .and_then(|location| url.join(location).ok());
        match next {
            Some(next) => {
                session.learn(&next);
                url = next;
            }
            None => return Ok((response, url)),
        }
    }
    Err(Failure::gateway("too many redirects"))
}
