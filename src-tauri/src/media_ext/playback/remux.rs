//! The `/mext/<token>?part=` route for MKV files the proxy remuxes (see `mkv`): the playlist,
//! the init segment and each fragment, all read from the file with byte ranges on the stream's
//! session (its headers, user agent and host rules).

use std::sync::Arc;
use std::time::Duration;

use reqwest::Url;
use tokio::io::AsyncWrite;
use tokio::sync::OnceCell;

use super::Session;
use super::mkv::{self, Choice, Remuxer};
use super::relay::{self, Failure};

const READ_TIMEOUT: Duration = Duration::from_secs(20);

/// Reads byte ranges of one file through a session.
pub(crate) struct SessionSource<'a> {
    pub session: &'a Session,
    pub url: Url,
}

fn total_length(response: &reqwest::Response) -> Option<u64> {
    let headers = response.headers();
    match response.status().as_u16() {
        206 => headers
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.rsplit('/').next())
            .and_then(|total| total.parse().ok()),
        _ => response.content_length(),
    }
}

impl mkv::Source for SessionSource<'_> {
    async fn read(&self, start: u64, end: u64) -> Result<(Vec<u8>, Option<u64>), String> {
        let range = format!("bytes={start}-{end}");
        let (mut response, _) = relay::send(self.session, self.url.clone(), Some(&range))
            .await
            .map_err(|failure| failure.to_string())?;
        let status = response.status().as_u16();
        if !(200..300).contains(&status) {
            return Err(format!("the file's host answered {status}"));
        }
        let total = total_length(&response);
        // A host that ignores ranges sends the whole file: skip to `start` and stop at `end`.
        let mut skip = if status == 200 { start } else { 0 };
        let want = usize::try_from(end - start + 1).map_err(|_| "range too large")?;
        let mut body = Vec::with_capacity(want.min(16 * 1024 * 1024));
        while body.len() < want {
            let chunk = match tokio::time::timeout(READ_TIMEOUT, response.chunk()).await {
                Ok(Ok(Some(chunk))) => chunk,
                Ok(Ok(None)) => break,
                Ok(Err(error)) => return Err(error.without_url().to_string()),
                Err(_) => return Err("the file's host stopped answering".into()),
            };
            let mut part = &chunk[..];
            if skip > 0 {
                let dropped = usize::try_from(skip).unwrap_or(usize::MAX).min(part.len());
                part = &part[dropped..];
                skip -= dropped as u64;
            }
            body.extend_from_slice(&part[..part.len().min(want - body.len())]);
        }
        Ok((body, total))
    }
}

/// A remuxed stream: its session and, once the playlist is first asked for, the prepared remux.
pub(crate) struct RemuxSession {
    pub session: Session,
    /// The tracks the check picked, so the player gets the audio it was offered.
    choice: Option<Choice>,
    remuxer: OnceCell<Result<Arc<Remuxer>, String>>,
}

impl RemuxSession {
    pub fn new(session: Session, choice: Option<Choice>) -> Self {
        Self {
            session,
            choice,
            remuxer: OnceCell::new(),
        }
    }

    fn source(&self) -> Result<SessionSource<'_>, String> {
        Ok(SessionSource {
            session: &self.session,
            url: Url::parse(&self.session.url).map_err(|e| e.to_string())?,
        })
    }

    async fn remuxer(&self) -> Result<Arc<Remuxer>, String> {
        self.remuxer
            .get_or_init(|| async {
                let source = self.source()?;
                // The check already judged what this device decodes; here only the layout is read.
                let all = mkv::Wants {
                    hevc: true,
                    ac3: true,
                    eac3: true,
                    audio: Vec::new(),
                };
                let mut probe = mkv::probe(&source, &all).await.map_err(|e| e.to_string())?;
                if let Some(choice) = self.choice {
                    probe.choice = choice;
                }
                Remuxer::prepare(&source, probe)
                    .await
                    .map(Arc::new)
                    .map_err(|e| e.to_string())
            })
            .await
            .clone()
    }
}

/// Serves one part of a remuxed stream.
pub(crate) async fn serve<W: AsyncWrite + Unpin>(
    out: &mut W,
    entry: &RemuxSession,
    token: &str,
    part: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    let remux = match entry.remuxer().await {
        Ok(remux) => remux,
        Err(why) => {
            tracing::info!(target: "flow_desktop::media_ext", %why, "an MKV couldn't be remuxed");
            return relay::write_failure(out, &Failure::gateway(why)).await;
        }
    };
    match entry.source() {
        Ok(source) => serve_parts(out, &remux, &source, token, part, head_only).await,
        Err(why) => relay::write_failure(out, &Failure::gateway(why)).await,
    }
}

/// The playlist, the init segment or one fragment of a prepared remux, read from `source`.
pub(crate) async fn serve_parts<W: AsyncWrite + Unpin, S: mkv::Source>(
    out: &mut W,
    remux: &Remuxer,
    source: &S,
    token: &str,
    part: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    match part.unwrap_or("index.m3u8") {
        "index.m3u8" => {
            let playlist = remux.playlist(|part| format!("/mext/{token}?part={part}"));
            relay::write_full(
                out,
                200,
                "application/vnd.apple.mpegurl",
                playlist.as_bytes(),
                head_only,
            )
            .await
        }
        "init.mp4" => relay::write_full(out, 200, "video/mp4", remux.init(), head_only).await,
        other => {
            let index = other
                .strip_prefix("seg-")
                .and_then(|rest| rest.strip_suffix(".m4s"))
                .and_then(|n| n.parse::<usize>().ok());
            let Some(index) = index.filter(|&i| i < remux.segment_count()) else {
                return relay::write_failure(
                    out,
                    &Failure {
                        status: 404,
                        message: "No such part".into(),
                    },
                )
                .await;
            };
            match remux.segment(source, index).await {
                Ok(bytes) => relay::write_full(out, 200, "video/mp4", &bytes, head_only).await,
                Err(why) => relay::write_failure(out, &Failure::gateway(why)).await,
            }
        }
    }
}
