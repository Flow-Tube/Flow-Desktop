//! An extension's subtitles, fetched with the stream's headers, converted to `WebVTT` with the
//! local-media converters and served from memory on the `/mext/` route.

use reqwest::Url;

use super::{OpenedSubtitle, Session, Subtitle, SubtitleFormat, register_inline, relay};
use crate::local_media::subtitles::{ass_to_vtt, srt_to_vtt};
use crate::local_media::text::decode_text;

const MAX_SUBTITLE_BYTES: usize = 4 * 1024 * 1024;
const MAX_SUBTITLES: usize = 40;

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

/// The subtitles that could be fetched and read; the rest are left out.
pub(crate) async fn open_all(
    session: &Session,
    subtitles: &[Subtitle],
    proxy_port: u16,
) -> Vec<OpenedSubtitle> {
    let fetched = futures_util::future::join_all(
        subtitles
            .iter()
            .take(MAX_SUBTITLES)
            .map(|subtitle| async move { (subtitle, fetch(session, subtitle).await) }),
    )
    .await;
    fetched
        .into_iter()
        .filter_map(|(subtitle, vtt)| {
            let token = register_inline(vtt?.into_bytes(), "text/vtt; charset=utf-8");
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
