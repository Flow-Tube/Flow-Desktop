//! An extension's subtitles, fetched with the stream's headers, converted to `WebVTT` with the
//! local-media converters and served from memory on the `/mext/` route.

use std::sync::Arc;
use std::time::Duration;

use futures_util::future::FutureExt as _;
use reqwest::Url;

use super::warm::Warm;
use super::{
    OpenedSubtitle, Session, Subtitle, SubtitleFormat, register_inline, register_pending, relay,
};
use crate::local_media::subtitles::{ass_to_vtt, srt_to_vtt};
use crate::local_media::text::decode_text;

const MAX_SUBTITLE_BYTES: usize = 4 * 1024 * 1024;
const MAX_SUBTITLES: usize = 40;
const VTT: &str = "text/vtt; charset=utf-8";

pub fn to_vtt(bytes: &[u8], format: SubtitleFormat) -> Option<String> {
    let text = decode_text(bytes, None);
    let vtt = match format {
        SubtitleFormat::Vtt if text.trim_start().starts_with("WEBVTT") => text,
        SubtitleFormat::Vtt => format!("WEBVTT\n\n{text}"),
        SubtitleFormat::Srt => srt_to_vtt(&text),
        SubtitleFormat::Ass => ass_to_vtt(&text),
    };
    vtt.contains("-->").then_some(vtt)
}

async fn fetch(session: &Session, subtitle: &Subtitle) -> Option<String> {
    let url = Url::parse(&subtitle.url).ok()?;
    let (mut response, _) = relay::send(session, url, None).await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if body.len() + chunk.len() > MAX_SUBTITLE_BYTES {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    to_vtt(&body, subtitle.format)
}

/// How long opening a stream waits for its subtitle files. Those in by then are checked (broken
/// ones left out); slower ones are listed anyway and served when they arrive, so one slow file no
/// longer holds the picture back.
const SUBTITLE_WAIT: Duration = Duration::from_millis(1_500);

/// The stream's subtitles, served from memory on the `/mext/` route.
pub(crate) async fn open_all(
    session: Arc<Session>,
    subtitles: &[Subtitle],
    proxy_port: u16,
) -> Vec<OpenedSubtitle> {
    let fetches: Vec<(&Subtitle, Warm)> = subtitles
        .iter()
        .take(MAX_SUBTITLES)
        .map(|subtitle| {
            let (session, owned) = (session.clone(), subtitle.clone());
            let body = async move {
                fetch(&session, &owned)
                    .await
                    .map(|vtt| Arc::new(vtt.into_bytes()))
            }
            .boxed()
            .shared();
            (subtitle, body)
        })
        .collect();
    // Keeps the slow ones going after the wait, so they are ready when picked.
    tokio::spawn(futures_util::future::join_all(
        fetches.iter().map(|(_, body)| body.clone()),
    ));
    let _ = tokio::time::timeout(
        SUBTITLE_WAIT,
        futures_util::future::join_all(fetches.iter().map(|(_, body)| body.clone())),
    )
    .await;
    fetches
        .into_iter()
        .filter_map(|(subtitle, body)| {
            let token = match body.peek() {
                Some(Some(vtt)) => register_inline(vtt.to_vec(), VTT),
                Some(None) => return None,
                None => register_pending(body, VTT),
            };
            Some(OpenedSubtitle {
                url: format!("http://127.0.0.1:{proxy_port}/mext/{token}"),
                lang: subtitle.lang.clone(),
                label: subtitle.label.clone(),
                default: subtitle.default,
                forced: subtitle.forced,
            })
        })
        .collect()
}
