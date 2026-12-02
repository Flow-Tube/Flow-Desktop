//! A look at each stream before it is offered: its playlist or manifest (and for HLS one media
//! file) is fetched with the stream's own headers. Streams that don't answer are dropped, and the
//! picture height, audio languages and codecs extensions rarely report are read from the stream
//! itself, so the ranker and the player know what they are getting.

use std::sync::LazyLock;

use regex::Regex;
use reqwest::Url;

use crate::media_ext::language::primary_language;
use crate::media_ext::permissions::Allowlist;
use crate::media_ext::playback::mkv::{self, Unplayable};
use crate::media_ext::playback::{AudioTrack, Checker, Fixes, Stream, StreamKind};

/// What this device's player can decode beyond H.264 and AAC.
#[derive(Debug, Clone, Copy, Default)]
#[allow(clippy::struct_excessive_bools)] // One flag per codec.
pub struct Decoders {
    pub hevc: bool,
    pub av1: bool,
    pub ac3: bool,
    pub eac3: bool,
}

/// Why a stream wasn't offered: it doesn't answer, or this player can't show it (another can).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Rejected {
    Dead(String),
    Unplayable(String),
}

impl std::fmt::Display for Rejected {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Dead(why) | Self::Unplayable(why) => f.write_str(why),
        }
    }
}

impl From<String> for Rejected {
    fn from(why: String) -> Self {
        Self::Dead(why)
    }
}

impl From<&str> for Rejected {
    fn from(why: &str) -> Self {
        Self::Dead(why.to_string())
    }
}

/// Reads an MKV's head and picks its tracks; one named MKV that is really an MP4 plays as one.
async fn look_at_mkv(
    stream: &mut Stream,
    checker: &Checker,
    url: &Url,
    decoders: Decoders,
    audio: &[String],
) -> Result<(), Rejected> {
    let wants = mkv::Wants {
        hevc: decoders.hevc,
        ac3: decoders.ac3,
        eac3: decoders.eac3,
        audio: audio.to_vec(),
    };
    match mkv::probe(&checker.source(url.clone()), &wants).await {
        Ok(probe) => {
            if let Some(video) = probe.video().filter(|v| v.height > 0) {
                stream.height = Some(video.height);
            }
            if let Some(lang) = probe.audio().and_then(|a| a.language.as_deref()) {
                stream.audio_langs = vec![primary_language(lang)];
            }
            stream.mkv_choice = Some(probe.choice);
            Ok(())
        }
        Err(Unplayable::Mp4) => {
            stream.kind = StreamKind::Mp4;
            Ok(())
        }
        Err(Unplayable::Unsupported(why)) => Err(Rejected::Unplayable(why)),
        Err(Unplayable::Network(why)) => Err(Rejected::Dead(why)),
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Looked {
    pub heights: Vec<u32>,
    pub audio_langs: Vec<String>,
    pub codecs: Vec<String>,
    /// A media file the stream names, checked after the playlist.
    pub sample: Option<Url>,
}

fn attribute(tag: &str, name: &str) -> Option<String> {
    let pattern = format!("{name}=");
    let at = tag.find(&pattern)? + pattern.len();
    let rest = &tag[at..];
    let value = if let Some(quoted) = rest.strip_prefix('"') {
        &quoted[..quoted.find('"')?]
    } else {
        rest.split([',', ' ', '>']).next()?
    };
    Some(value.to_string())
}

fn push_unique(list: &mut Vec<String>, value: String) {
    if !value.is_empty() && !list.contains(&value) {
        list.push(value);
    }
}

/// Heights, audio languages and codecs from an HLS playlist, and the first file to check: the
/// first variant of a master playlist, or the init or first segment of a media playlist.
pub fn read_hls(text: &str, base: &Url) -> Looked {
    let mut looked = Looked::default();
    for line in text.lines().map(str::trim) {
        if let Some(info) = line.strip_prefix("#EXT-X-STREAM-INF:") {
            if let Some(height) = attribute(info, "RESOLUTION")
                .and_then(|r| r.split_once('x').and_then(|(_, h)| h.parse().ok()))
            {
                looked.heights.push(height);
            }
            for codec in attribute(info, "CODECS").unwrap_or_default().split(',') {
                push_unique(&mut looked.codecs, codec.trim().to_string());
            }
        } else if let Some(media) = line.strip_prefix("#EXT-X-MEDIA:") {
            if attribute(media, "TYPE").as_deref() == Some("AUDIO")
                && let Some(lang) = attribute(media, "LANGUAGE")
            {
                push_unique(&mut looked.audio_langs, lang);
            }
        } else if let Some(map) = line.strip_prefix("#EXT-X-MAP:") {
            if looked.sample.is_none() {
                looked.sample = attribute(map, "URI").and_then(|uri| base.join(&uri).ok());
            }
        } else if !line.is_empty() && !line.starts_with('#') && looked.sample.is_none() {
            looked.sample = base.join(line).ok();
        }
    }
    looked
}

static TAG: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"<(AdaptationSet|Representation)\b[^>]*>").ok());

/// Heights, audio languages and codecs from a DASH manifest.
pub fn read_dash(text: &str) -> Looked {
    let mut looked = Looked::default();
    let Some(tag) = TAG.as_ref() else {
        return looked;
    };
    let mut audio_set = false;
    for found in tag.find_iter(text) {
        let element = found.as_str();
        let is_set = element.starts_with("<AdaptationSet");
        let audio = attribute(element, "contentType").as_deref() == Some("audio")
            || attribute(element, "mimeType").is_some_and(|m| m.starts_with("audio/"));
        if is_set {
            audio_set = audio;
            if audio && let Some(lang) = attribute(element, "lang") {
                push_unique(&mut looked.audio_langs, lang);
            }
        }
        if let Some(codecs) = attribute(element, "codecs") {
            push_unique(&mut looked.codecs, codecs);
        }
        if !is_set
            && !audio_set
            && !audio
            && let Some(height) = attribute(element, "height").and_then(|h| h.parse().ok())
        {
            looked.heights.push(height);
        }
    }
    looked
}

fn variant_count(text: &str) -> usize {
    text.matches("#EXT-X-STREAM-INF").count()
}

fn is_hevc(codec: &str) -> bool {
    codec.starts_with("hvc1") || codec.starts_with("hev1")
}

/// The extra audio tracks that answer; a dead one is dropped and the stream plays on its own audio.
async fn live_tracks(checker: &Checker, tracks: Vec<AudioTrack>) -> Vec<AudioTrack> {
    let mut live = Vec::new();
    for track in tracks {
        if let Ok(url) = Url::parse(&track.url)
            && checker.first_bytes(&url).await.is_ok()
        {
            live.push(track);
        }
    }
    live
}

/// The stream with what was learned filled in and the fixes the proxy must apply, or why it
/// should be dropped.
pub async fn check(
    mut stream: Stream,
    allow: &Allowlist,
    decoders: Decoders,
    audio: &[String],
) -> Result<(Stream, Fixes), Rejected> {
    let checker = Checker::new(&stream, allow.clone()).ok_or("not a playable address")?;
    let url = Url::parse(&stream.url).map_err(|e| e.to_string())?;
    let hooked = stream.playback.as_ref().is_some_and(|p| p.hook.is_some());
    let looked = match stream.kind {
        StreamKind::Matroska => {
            look_at_mkv(&mut stream, &checker, &url, decoders, audio).await?;
            Looked::default()
        }
        StreamKind::Mp4 => {
            checker
                .first_bytes(&url)
                .await
                .map_err(|status| format!("answered {status}"))?;
            Looked::default()
        }
        StreamKind::Dash => {
            let (text, _) = checker
                .text(&url)
                .await
                .map_err(|status| format!("answered {status}"))?;
            read_dash(&text)
        }
        StreamKind::Hls => {
            let (text, base) = checker
                .text(&url)
                .await
                .map_err(|status| format!("answered {status}"))?;
            if !super::super::playback::hls::looks_like_playlist(text.as_bytes()) {
                return Err("its playlist isn't a playlist".into());
            }
            let mut looked = read_hls(&text, &base);
            // Only the playlist answers for a hooked stream: its files need the hook to resolve.
            if !hooked && let Some(variant) = looked.sample.take() {
                if text.contains("#EXT-X-STREAM-INF") {
                    let (inner, inner_base) = checker
                        .text(&variant)
                        .await
                        .map_err(|status| format!("its variant answered {status}"))?;
                    let nested = read_hls(&inner, &inner_base);
                    if inner.contains("#EXT-X-STREAM-INF") {
                        // A master inside a master: hls.js can't read it, so the inner one becomes
                        // the stream. One that nests again is a decoy that loops.
                        let Some(media) = nested.sample.clone() else {
                            return Err("its variant playlist is empty".into());
                        };
                        let (deeper, _) = checker
                            .text(&media)
                            .await
                            .map_err(|status| format!("its variant answered {status}"))?;
                        if deeper.contains("#EXT-X-STREAM-INF") || variant_count(&text) > 1 {
                            return Err("its playlists only lead to more playlists".into());
                        }
                        stream.url = variant.to_string();
                        looked = Looked {
                            sample: read_hls(&deeper, &media).sample,
                            ..nested
                        };
                    } else {
                        looked.sample = nested.sample;
                    }
                } else {
                    looked.sample = Some(variant);
                }
                if let Some(sample) = &looked.sample {
                    checker
                        .first_bytes(sample)
                        .await
                        .map_err(|status| format!("its first segment answered {status}"))?;
                }
            }
            looked
        }
    };
    let hevc = looked.codecs.iter().any(|c| is_hevc(c));
    if hevc && !decoders.hevc {
        return Err("it is HEVC, which this device can't play".into());
    }
    if looked.codecs.iter().any(|c| c.starts_with("av01")) && !decoders.av1 {
        return Err("it is AV1, which this device can't play".into());
    }
    if stream.height.is_none() {
        stream.height = looked.heights.iter().copied().max();
    }
    // What the stream itself carries beats the extension's guess.
    if !looked.audio_langs.is_empty() {
        let mut langs: Vec<String> = Vec::new();
        for lang in looked.audio_langs.iter().map(|l| primary_language(l)) {
            push_unique(&mut langs, lang);
        }
        stream.audio_langs = langs;
    }
    stream.audio_tracks = live_tracks(&checker, std::mem::take(&mut stream.audio_tracks)).await;
    let fixes = Fixes {
        retag_hev1: looked.codecs.iter().any(|c| c.starts_with("hev1")),
    };
    Ok((stream, fixes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_master_playlist_gives_heights_languages_codecs_and_a_variant() {
        let base = Url::parse("https://cdn.example/v/master.m3u8").unwrap();
        let looked = read_hls(
            "#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"한국어\",LANGUAGE=\"ko\",URI=\"ko.m3u8\"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"English\",LANGUAGE=\"en\",URI=\"en.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1280x720,CODECS=\"avc1.64001f,mp4a.40.2\",AUDIO=\"a\"\n720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2,RESOLUTION=1920x1080\n1080.m3u8\n",
            &base,
        );
        assert_eq!(looked.heights, [720, 1080]);
        assert_eq!(looked.audio_langs, ["ko", "en"]);
        assert_eq!(looked.codecs, ["avc1.64001f", "mp4a.40.2"]);
        assert_eq!(
            looked.sample.unwrap().as_str(),
            "https://cdn.example/v/720.m3u8"
        );
        let media = read_hls(
            "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:4,\nseg1.m4s\n",
            &base,
        );
        assert_eq!(
            media.sample.unwrap().as_str(),
            "https://cdn.example/v/init.mp4"
        );
    }

    #[test]
    fn a_dash_manifest_gives_video_heights_and_audio_languages() {
        let looked = read_dash(
            r#"<MPD><Period><AdaptationSet id="0" contentType="video" maxHeight="480"><Representation id="2" mimeType="video/mp4" codecs="hev1.1.6.L90.90" width="854" height="480"></Representation></AdaptationSet><AdaptationSet id="1" contentType="audio" lang="eng"><Representation id="3" codecs="mp4a.40.2"></Representation></AdaptationSet></Period></MPD>"#,
        );
        assert_eq!(looked.heights, [480]);
        assert_eq!(looked.audio_langs, ["eng"]);
        assert_eq!(looked.codecs, ["hev1.1.6.L90.90", "mp4a.40.2"]);
    }

    fn stream(url: &str, kind: &str) -> Stream {
        serde_json::from_value(serde_json::json!({"url": url, "kind": kind, "label": "x", "headers": {"Referer": "https://site.tld/"}})).unwrap()
    }

    #[tokio::test]
    async fn dead_streams_are_dropped_and_live_ones_described() {
        use wiremock::matchers::{header, path};
        use wiremock::{Mock, MockServer, ResponseTemplate};
        let server = MockServer::start().await;
        Mock::given(path("/ok/master.m3u8"))
            .respond_with(ResponseTemplate::new(200).set_body_string(
                "#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",LANGUAGE=\"kor\",URI=\"ko.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1920x1080,AUDIO=\"a\"\nv.m3u8\n",
            ))
            .mount(&server)
            .await;
        Mock::given(path("/ok/v.m3u8"))
            .respond_with(
                ResponseTemplate::new(200).set_body_string("#EXTM3U\n#EXTINF:4,\nseg1.ts\n"),
            )
            .mount(&server)
            .await;
        Mock::given(path("/ok/seg1.ts"))
            .and(header("referer", "https://site.tld/"))
            .respond_with(ResponseTemplate::new(206).set_body_bytes(vec![0x47; 188]))
            .mount(&server)
            .await;
        Mock::given(path("/gone/master.m3u8"))
            .respond_with(
                ResponseTemplate::new(200).set_body_string("#EXTM3U\n#EXTINF:4,\nseg1.ts\n"),
            )
            .mount(&server)
            .await;
        Mock::given(path("/gone/seg1.ts"))
            .respond_with(ResponseTemplate::new(403))
            .mount(&server)
            .await;
        Mock::given(path("/hevc.mpd"))
            .respond_with(ResponseTemplate::new(200).set_body_string(r#"<MPD><AdaptationSet contentType="video"><Representation codecs="hev1.1.6.L90.90" height="480"/></AdaptationSet></MPD>"#))
            .mount(&server)
            .await;
        let allow = Allowlist::new_unchecked_for_tests(Vec::<String>::new());
        let (live, fixes) = check(
            stream(&format!("{}/ok/master.m3u8", server.uri()), "hls"),
            &allow,
            Decoders::default(),
            &[],
        )
        .await
        .unwrap();
        assert_eq!(
            (live.height, live.audio_langs.clone(), fixes),
            (Some(1080), vec!["ko".to_string()], Fixes::default())
        );
        let gone = check(
            stream(&format!("{}/gone/master.m3u8", server.uri()), "hls"),
            &allow,
            Decoders::default(),
            &[],
        )
        .await;
        assert_eq!(
            gone.unwrap_err().to_string(),
            "its first segment answered 403"
        );
        let missing = check(
            stream(&format!("{}/nothing.m3u8", server.uri()), "hls"),
            &allow,
            Decoders::default(),
            &[],
        )
        .await;
        assert_eq!(missing.unwrap_err().to_string(), "answered 404");
        let hevc = format!("{}/hevc.mpd", server.uri());
        assert!(
            check(stream(&hevc, "dash"), &allow, Decoders::default(), &[])
                .await
                .is_err()
        );
        let (_, fixes) = check(
            stream(&hevc, "dash"),
            &allow,
            Decoders {
                hevc: true,
                ..Decoders::default()
            },
            &[],
        )
        .await
        .unwrap();
        assert!(fixes.retag_hev1);
    }

    #[tokio::test]
    async fn a_master_inside_a_master_is_flattened_and_a_loop_is_dropped() {
        use wiremock::matchers::path;
        use wiremock::{Mock, MockServer, ResponseTemplate};
        let server = MockServer::start().await;
        let master = |next: &str| {
            format!("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=854x480\n{next}\n")
        };
        for (at, body) in [
            ("/a/master.m3u8", master("inner.m3u8")),
            ("/a/inner.m3u8", master("media.m3u8")),
            ("/a/media.m3u8", "#EXTM3U\n#EXTINF:4,\nseg.ts\n".to_string()),
            ("/loop/master.m3u8", master("index.m3u8")),
            ("/loop/index.m3u8", master("index.m3u8")),
        ] {
            Mock::given(path(at))
                .respond_with(ResponseTemplate::new(200).set_body_string(body))
                .mount(&server)
                .await;
        }
        Mock::given(path("/a/seg.ts"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(vec![0x47; 188]))
            .mount(&server)
            .await;
        let allow = Allowlist::new_unchecked_for_tests(Vec::<String>::new());
        let (flat, _) = check(
            stream(&format!("{}/a/master.m3u8", server.uri()), "hls"),
            &allow,
            Decoders::default(),
            &[],
        )
        .await
        .unwrap();
        assert_eq!(flat.url, format!("{}/a/inner.m3u8", server.uri()));
        assert_eq!(flat.height, Some(480));
        let looped = check(
            stream(&format!("{}/loop/master.m3u8", server.uri()), "hls"),
            &allow,
            Decoders::default(),
            &[],
        )
        .await;
        assert_eq!(
            looped.unwrap_err().to_string(),
            "its playlists only lead to more playlists"
        );
    }

    #[tokio::test]
    async fn a_dead_extra_audio_track_is_dropped_and_the_stream_kept() {
        use wiremock::matchers::path;
        use wiremock::{Mock, MockServer, ResponseTemplate};
        let server = MockServer::start().await;
        Mock::given(path("/v.m3u8"))
            .respond_with(
                ResponseTemplate::new(200).set_body_string("#EXTM3U\n#EXTINF:4,\nseg.ts\n"),
            )
            .mount(&server)
            .await;
        Mock::given(path("/seg.ts"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(vec![0x47; 188]))
            .mount(&server)
            .await;
        Mock::given(path("/eng.mp3"))
            .respond_with(ResponseTemplate::new(206).set_body_bytes(vec![0xFF; 64]))
            .mount(&server)
            .await;
        let mut input = stream(&format!("{}/v.m3u8", server.uri()), "hls");
        for name in ["eng.mp3", "gone.mp3"] {
            input
                .audio_tracks
                .push(crate::media_ext::playback::AudioTrack {
                    url: format!("{}/{name}", server.uri()),
                    lang: Some("en".into()),
                });
        }
        let allow = Allowlist::new_unchecked_for_tests(Vec::<String>::new());
        let (checked, _) = check(input, &allow, Decoders::default(), &[])
            .await
            .unwrap();
        assert_eq!(checked.audio_tracks.len(), 1);
        assert!(checked.audio_tracks[0].url.ends_with("/eng.mp3"));
    }
}
