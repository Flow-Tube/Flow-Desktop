use std::sync::Arc;

use wiremock::matchers::{header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::relay::serve;
use super::*;
use crate::media_ext::manifest::Manifest;
use crate::media_ext::sandbox::Script;

fn stream(url: &str, extra: &serde_json::Value) -> Stream {
    let mut base = serde_json::json!({"url": url, "kind": "hls", "label": "720p"});
    if let (Some(base), Some(extra)) = (base.as_object_mut(), extra.as_object()) {
        base.extend(extra.clone());
    }
    serde_json::from_value(base).unwrap()
}

fn local_allow() -> Allowlist {
    Allowlist::new_unchecked_for_tests(Vec::<String>::new())
}

struct Reply {
    status: u16,
    head: String,
    body: Vec<u8>,
}

async fn get(token: &str, url: Option<&str>, range: Option<&str>) -> Reply {
    let mut out = Vec::new();
    serve(&mut out, token, url, None, range, false)
        .await
        .unwrap();
    let split = out.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
    let head = String::from_utf8(out[..split].to_vec()).unwrap();
    let status = head[9..12].parse().unwrap();
    Reply {
        status,
        head,
        body: out[split + 4..].to_vec(),
    }
}

#[tokio::test]
async fn segments_carry_the_stream_headers_and_its_own_user_agent() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/seg.ts"))
        .and(header("referer", "https://site.tld/"))
        .and(header("range", "bytes=0-3"))
        .respond_with(
            ResponseTemplate::new(206)
                .insert_header("content-range", "bytes 0-3/10")
                .insert_header("content-type", "video/mp2t")
                .set_body_bytes(b"\x47abc".to_vec()),
        )
        .expect(1)
        .mount(&server)
        .await;
    let url = format!("{}/seg.ts", server.uri());
    let token = test_session(
        &stream(
            &url,
            &serde_json::json!({"headers": {"Referer": "https://site.tld/", "Host": "evil", "Range": "x"}}),
        ),
        local_allow(),
        None,
    );
    assert_eq!(
        stream_progress(&token),
        Some(StreamProgress {
            received: 0,
            expected: 0
        })
    );
    let reply = get(&token, None, Some("bytes=0-3")).await;
    assert_eq!(reply.status, 206);
    assert!(reply.head.contains("Content-Range: bytes 0-3/10"));
    assert_eq!(reply.body, b"\x47abc");
    // The start watchdog sees what arrived and what the host said was coming.
    assert_eq!(
        stream_progress(&token),
        Some(StreamProgress {
            received: 4,
            expected: 4
        })
    );
    assert_eq!(stream_progress("no-such-token"), None);
    // wiremock's header matcher splits on commas, which the browser UA contains.
    let requests = server.received_requests().await.unwrap();
    assert_eq!(requests[0].headers.get("user-agent").unwrap(), USER_AGENT);
    assert!(
        requests[0]
            .headers
            .get("host")
            .unwrap()
            .to_str()
            .unwrap()
            .starts_with("127.0.0.1")
    );
}

#[tokio::test]
async fn playlists_are_made_absolute_and_only_named_hosts_are_fetched() {
    let server = MockServer::start().await;
    // Served as an image, as some hosts do; the body decides.
    Mock::given(path("/v/index.png"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("content-type", "image/png")
                .set_body_string("#EXTM3U\n#EXTINF:4,\nseg1.ts\n"),
        )
        .mount(&server)
        .await;
    let url = format!("{}/v/index.png", server.uri());
    let token = test_session(&stream(&url, &serde_json::json!({})), local_allow(), None);
    let reply = get(&token, None, None).await;
    assert_eq!(reply.status, 200);
    assert!(reply.head.contains("application/vnd.apple.mpegurl"));
    assert_eq!(
        String::from_utf8(reply.body).unwrap(),
        format!("#EXTM3U\n#EXTINF:4,\n{}/v/seg1.ts\n", server.uri())
    );
    let elsewhere = get(&token, Some("https://unrelated.example/x.ts"), None).await;
    assert_eq!(elsewhere.status, 403);
}

#[tokio::test]
async fn a_hook_rewrites_each_playlist_before_it_is_resolved() {
    let server = MockServer::start().await;
    Mock::given(path("/master.m3u8"))
        .respond_with(ResponseTemplate::new(200).set_body_string("#EXTM3U\n/segment/abc\n"))
        .mount(&server)
        .await;
    let url = format!("{}/master.m3u8", server.uri());
    let hook: PlaylistHook = Arc::new(|text: String, url: String| {
        Box::pin(async move {
            assert!(url.ends_with("/master.m3u8"));
            Ok(text.replace("/segment/abc", "real/seg.ts"))
        })
    });
    let token = test_session(
        &stream(
            &url,
            &serde_json::json!({"playback": {"hook": {"key": "k"}}}),
        ),
        local_allow(),
        Some(hook),
    );
    let reply = get(&token, None, None).await;
    assert_eq!(
        String::from_utf8(reply.body).unwrap(),
        format!("#EXTM3U\n{}/real/seg.ts\n", server.uri())
    );

    let failing: PlaylistHook = Arc::new(|_, _| Box::pin(async { Err("boom".to_string()) }));
    let token = test_session(
        &stream(&url, &serde_json::json!({"playback": {"hook": true}})),
        local_allow(),
        Some(failing),
    );
    assert_eq!(get(&token, None, None).await.status, 502);
}

#[tokio::test]
async fn a_hooked_stream_with_subtitles_opens_and_its_playlist_is_hooked() {
    let server = MockServer::start().await;
    Mock::given(path("/master.m3u8"))
        .respond_with(ResponseTemplate::new(200).set_body_string("#EXTM3U\nTOKEN\n"))
        .mount(&server)
        .await;
    Mock::given(path("/en.vtt"))
        .respond_with(
            ResponseTemplate::new(200).set_body_string("WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n"),
        )
        .mount(&server)
        .await;
    let hook: PlaylistHook =
        Arc::new(|text: String, _| Box::pin(async move { Ok(text.replace("TOKEN", "seg.ts")) }));
    let hooked = stream(
        &format!("{}/master.m3u8", server.uri()),
        &serde_json::json!({
            "playback": {"hook": {"key": "k"}},
            "subtitles": [{"url": format!("{}/en.vtt", server.uri()), "format": "vtt", "lang": "en"}]
        }),
    );
    let opened = open_stream(&hooked, local_allow(), Some(hook), Fixes::default(), 4000)
        .await
        .unwrap();
    assert_eq!(opened.subtitles.len(), 1);
    let reply = get(&opened.token, None, None).await;
    assert_eq!(
        String::from_utf8(reply.body).unwrap(),
        format!("#EXTM3U\n{}/seg.ts\n", server.uri())
    );
    revoke(&opened.token);
}

#[tokio::test]
async fn the_real_extractor_hook_runs_in_the_sandbox() {
    let manifest: Manifest = serde_json::from_value(serde_json::json!({
        "id": "dev.test.extractor.hook", "name": "H", "version": "1.0.0", "api": "0.2", "kind": "extractor",
        "permissions": {"hosts": ["site.tld"]}, "handles": ["site.tld"]
    }))
    .unwrap();
    let source = r#"export default {
        async extract() { return []; },
        playlist(text, ctx) { return text.replace("TOKEN", ctx.hook.segment); }
    };"#;
    let script = Arc::new(Script::new(
        manifest,
        source.into(),
        &std::collections::BTreeMap::default(),
    ));
    let hook =
        crate::media_ext::runtime::playlist_hook(script, serde_json::json!({"segment": "a.ts"}));
    assert_eq!(
        hook("#EXTM3U\nTOKEN\n".into(), "https://x/".into())
            .await
            .unwrap(),
        "#EXTM3U\na.ts\n"
    );
}

#[tokio::test]
async fn stripped_segments_lose_their_fake_header_and_ignore_ranges() {
    let server = MockServer::start().await;
    let mut body = vec![0x89u8; 252];
    body.extend_from_slice(b"\x47TS-PAYLOAD");
    Mock::given(path("/seg.png"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("content-type", "image/png")
                .set_body_bytes(body),
        )
        .mount(&server)
        .await;
    let url = format!("{}/seg.png", server.uri());
    let token = test_session(
        &stream(
            &url,
            &serde_json::json!({"playback": {"stripPrefix": {"bytes": 252, "hosts": ["127.0.0.1"]}}}),
        ),
        local_allow(),
        None,
    );
    let reply = get(&token, None, Some("bytes=0-10")).await;
    assert_eq!(reply.status, 200);
    assert!(reply.head.contains("Content-Type: video/mp2t"));
    assert!(reply.head.contains("Content-Length: 11"));
    assert_eq!(reply.body, b"\x47TS-PAYLOAD");
    let requests = server.received_requests().await.unwrap();
    assert!(requests[0].headers.get("range").is_none());
}

#[tokio::test]
async fn a_failed_segment_tries_the_fallback_addresses_in_order() {
    let server = MockServer::start().await;
    Mock::given(path("/anime/ep1/seg.ts"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    Mock::given(path("/mirror/ep1/seg.ts"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(b"ok".to_vec()))
        .mount(&server)
        .await;
    let url = format!("{}/anime/ep1/seg.ts", server.uri());
    let token = test_session(
        &stream(
            &url,
            &serde_json::json!({"playback": {"fallbacks": [
                {"match": "^(http://[^/]+)/nothing/(.*)$", "replace": "$1/never/$2"},
                {"match": "^(http://[^/]+)/anime/(.*)$", "replace": "${1}/mirror/$2"}
            ]}}),
        ),
        local_allow(),
        None,
    );
    let reply = get(&token, None, None).await;
    assert_eq!(reply.status, 200);
    assert_eq!(reply.body, b"ok");
}

#[tokio::test]
async fn local_addresses_are_refused_even_when_a_stream_names_them() {
    let server = MockServer::start().await;
    let url = format!("{}/seg.ts", server.uri());
    let token = test_session(
        &stream(&url, &serde_json::json!({})),
        Allowlist::new(["127.0.0.1".to_string()]),
        None,
    );
    assert_eq!(get(&token, None, None).await.status, 403);
    assert!(server.received_requests().await.unwrap().is_empty());
    assert_eq!(get("no-such-token", None, None).await.status, 404);
}

#[tokio::test]
async fn subtitles_are_converted_and_served_from_memory() {
    let server = MockServer::start().await;
    Mock::given(path("/en.srt"))
        .respond_with(
            ResponseTemplate::new(200).set_body_string("1\n00:00:01,000 --> 00:00:02,500\nHello\n"),
        )
        .mount(&server)
        .await;
    let stream = stream(
        &format!("{}/index.m3u8", server.uri()),
        &serde_json::json!({"subtitles": [
            {"url": format!("{}/en.srt", server.uri()), "format": "srt", "lang": "en", "default": true},
            {"url": format!("{}/missing.vtt", server.uri()), "format": "vtt"}
        ]}),
    );
    let opened = open_stream(&stream, local_allow(), None, Fixes::default(), 4000)
        .await
        .unwrap();
    assert!(opened.url.starts_with(&format!(
        "http://127.0.0.1:4000/mext/{}?url=http%3A%2F%2F127.0.0.1",
        opened.token
    )));
    assert_eq!(opened.subtitles.len(), 1);
    let token = opened.subtitles[0].url.rsplit('/').next().unwrap();
    let reply = get(token, None, None).await;
    assert!(reply.head.contains("text/vtt"));
    assert_eq!(
        String::from_utf8(reply.body).unwrap(),
        "WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nHello\n"
    );
    revoke(&opened.token);
    assert_eq!(get(&opened.token, None, None).await.status, 404);
}

#[test]
fn unusable_playback_specs_are_refused() {
    let url = "https://cdn.example/a.m3u8";
    let refused =
        |extra: serde_json::Value| Session::new(&stream(url, &extra), local_allow(), None).is_err();
    assert!(refused(serde_json::json!({"playback": {"hook": 1}})));
    assert!(refused(
        serde_json::json!({"playback": {"stripPrefix": {"bytes": 0, "hosts": []}}})
    ));
    assert!(refused(
        serde_json::json!({"playback": {"fallbacks": [{"match": "(", "replace": ""}]}})
    ));
    assert!(refused(serde_json::json!({"headers": {"bad name": "x"}})));
    assert!(
        Session::new(
            &stream("file:///etc/passwd", &serde_json::json!({})),
            local_allow(),
            None
        )
        .is_err()
    );
    let session = Session::new(
        &stream(url, &serde_json::json!({"headers": {"User-Agent": "Custom"}, "playback": {"stripPrefix": {"bytes": 252, "hosts": ["*.tiktokcdn.com"]}}})),
        local_allow(),
        None,
    )
    .unwrap();
    assert_eq!(session.user_agent, "Custom");
    assert!(
        session
            .strip_for(&Url::parse("https://v16.tiktokcdn.com/x").unwrap())
            .is_some()
    );
    assert!(
        session
            .strip_for(&Url::parse("https://eviltiktokcdn.com/x").unwrap())
            .is_none()
    );
}

#[tokio::test]
async fn the_proxy_serves_the_mext_route_end_to_end() {
    let server = MockServer::start().await;
    Mock::given(path("/live/index.m3u8"))
        .respond_with(ResponseTemplate::new(200).set_body_string("#EXTM3U\n#EXTINF:2,\na.ts\n"))
        .mount(&server)
        .await;
    Mock::given(path("/live/a.ts"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(b"\x47seg".to_vec()))
        .mount(&server)
        .await;
    let (manager, listeners) = crate::streaming::proxy::StreamingManager::new();
    let port = manager.get_port();
    tokio::spawn(crate::streaming::proxy::start_proxy_server(
        manager,
        listeners.media,
    ));
    let opened = open_stream(
        &stream(
            &format!("{}/live/index.m3u8", server.uri()),
            &serde_json::json!({}),
        ),
        local_allow(),
        None,
        Fixes::default(),
        port,
    )
    .await
    .unwrap();
    let client = reqwest::Client::new();
    let playlist = client.get(&opened.url).send().await.unwrap();
    assert_eq!(playlist.headers()["access-control-allow-origin"], "*");
    let text = playlist.text().await.unwrap();
    let segment = text.lines().find(|l| l.ends_with("a.ts")).unwrap();
    let prefix = &opened.url[..opened.url.find("?url=").unwrap() + 5];
    let encoded: String = url::form_urlencoded::byte_serialize(segment.as_bytes()).collect();
    let body = client
        .get(format!("{prefix}{encoded}"))
        .send()
        .await
        .unwrap()
        .bytes()
        .await
        .unwrap();
    assert_eq!(&body[..], b"\x47seg");
}

#[tokio::test]
#[ignore = "live network: a public HLS test stream"]
async fn a_public_test_stream_plays_through_the_route() {
    let (manager, listeners) = crate::streaming::proxy::StreamingManager::new();
    let port = manager.get_port();
    tokio::spawn(crate::streaming::proxy::start_proxy_server(
        manager,
        listeners.media,
    ));
    let opened = open_stream(
        &stream(
            "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
            &serde_json::json!({}),
        ),
        Allowlist::new(Vec::<String>::new()),
        None,
        Fixes::default(),
        port,
    )
    .await
    .unwrap();
    let prefix = opened.url[..opened.url.find("?url=").unwrap() + 5].to_string();
    let through = |url: &str| {
        let encoded: String = url::form_urlencoded::byte_serialize(url.as_bytes()).collect();
        format!("{prefix}{encoded}")
    };
    let client = reqwest::Client::new();
    let master = client
        .get(&opened.url)
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    let variant = master
        .lines()
        .find(|l| l.starts_with("https://"))
        .unwrap()
        .to_string();
    let media = client
        .get(through(&variant))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    let segment = media
        .lines()
        .find(|l| l.starts_with("https://"))
        .unwrap()
        .to_string();
    let bytes = client
        .get(through(&segment))
        .send()
        .await
        .unwrap()
        .bytes()
        .await
        .unwrap();
    assert_eq!(bytes[0], 0x47, "an MPEG-TS sync byte");
    println!(
        "variant {variant}\nsegment {segment} ({} bytes)",
        bytes.len()
    );
}

#[tokio::test]
async fn warmed_replies_are_served_without_asking_the_host_again() {
    let server = MockServer::start().await;
    let base = server.uri();
    let master = format!(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\n{base}/360.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080\n{base}/1080.m3u8\n"
    );
    let media = format!(
        "#EXTM3U\n#EXTINF:6.0,\n{base}/a.ts\n#EXTINF:6.0,\n{base}/b.ts\n#EXTINF:6.0,\n{base}/c.ts\n"
    );
    let reply = |body: Vec<u8>, kind: &str| {
        ResponseTemplate::new(200)
            .insert_header("content-type", kind)
            .set_body_bytes(body)
    };
    for (route, body, kind, times) in [
        (
            "/master.m3u8",
            master.into_bytes(),
            "application/vnd.apple.mpegurl",
            1,
        ),
        (
            "/360.m3u8",
            media.into_bytes(),
            "application/vnd.apple.mpegurl",
            1,
        ),
        ("/a.ts", b"\x47seg-a".to_vec(), "video/mp2t", 1),
        ("/b.ts", b"\x47seg-b".to_vec(), "video/mp2t", 1),
        ("/c.ts", b"\x47seg-c".to_vec(), "video/mp2t", 0),
        ("/1080.m3u8", Vec::new(), "application/vnd.apple.mpegurl", 0),
    ] {
        Mock::given(method("GET"))
            .and(path(route))
            .respond_with(reply(body, kind))
            .expect(times)
            .mount(&server)
            .await;
    }
    let token = test_session(
        &stream(&format!("{base}/master.m3u8"), &serde_json::json!({})),
        local_allow(),
        None,
    );
    // Nothing measured yet, so the lightest level, from the start.
    super::warm::warm(get_entry(&token), 0.0, 1080, None).await;
    let first = get(&token, None, None).await;
    assert_eq!(first.status, 200);
    assert!(String::from_utf8_lossy(&first.body).contains("360.m3u8"));
    let segment = get(&token, Some(&format!("{base}/a.ts")), None).await;
    assert_eq!(segment.body, b"\x47seg-a");
    // Served once: a second ask for the master goes to the host.
    assert!(super::warm::take(&session_of(&token), &format!("{base}/master.m3u8")).is_none());
    // The host saw each warmed address once (checked by `expect` when the server drops).
}

fn get_entry(token: &str) -> Arc<Entry> {
    super::get(token).unwrap()
}

fn session_of(token: &str) -> impl std::ops::Deref<Target = Session> {
    struct Held(Arc<Entry>);
    impl std::ops::Deref for Held {
        type Target = Session;
        fn deref(&self) -> &Session {
            match &*self.0 {
                Entry::Stream(session) => session,
                _ => unreachable!("a test session is a stream"),
            }
        }
    }
    Held(get_entry(token))
}

#[tokio::test]
async fn a_slow_subtitle_doesnt_hold_the_stream_back() {
    let server = MockServer::start().await;
    Mock::given(path("/slow.srt"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_delay(std::time::Duration::from_secs(3))
                .set_body_string("1\n00:00:01,000 --> 00:00:02,500\nLate\n"),
        )
        .mount(&server)
        .await;
    let stream = stream(
        &format!("{}/index.m3u8", server.uri()),
        &serde_json::json!({"subtitles": [
            {"url": format!("{}/slow.srt", server.uri()), "format": "srt", "lang": "en"}
        ]}),
    );
    let started = std::time::Instant::now();
    let opened = open_stream(&stream, local_allow(), None, Fixes::default(), 4000)
        .await
        .unwrap();
    assert!(started.elapsed() < std::time::Duration::from_millis(2_500));
    // Listed at once, and served when it arrives.
    assert_eq!(opened.subtitles.len(), 1);
    let token = opened.subtitles[0].url.rsplit('/').next().unwrap();
    let reply = get(token, None, None).await;
    assert_eq!(reply.status, 200);
    assert!(String::from_utf8(reply.body).unwrap().contains("Late"));
}

mod hostile {
    use proptest::prelude::*;

    use super::super::{hls, subtitles};
    use crate::media_ext::fuzz_support::{finishes, playlist_text};
    use crate::media_ext::playback::SubtitleFormat;
    use reqwest::Url;

    fn base() -> impl Strategy<Value = Url> {
        prop_oneof![
            Just("https://cdn.tld/a/b/master.m3u8"),
            Just("http://127.0.0.1:9/x"),
            Just("https://h.tld/"),
        ]
        .prop_map(|u| Url::parse(u).unwrap())
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        #[test]
        fn playlist_rewriting_never_panics_or_hangs(text in playlist_text(), base in base()) {
            finishes(move || {
                let (body, named) = hls::absolutize(&text, &base);
                let _ = hls::points_to_itself(&text, &base);
                let _ = hls::retag_hev1_codecs(&body);
                named.len()
            });
        }

        #[test]
        fn dash_manifests_never_panic(text in any::<String>(), base in base()) {
            finishes(move || hls::dash_manifest(&text, &base).1.len());
        }

        #[test]
        fn segment_sniffing_never_panics(mut body in prop::collection::vec(any::<u8>(), 0..2048)) {
            finishes(move || {
                let _ = hls::looks_like_playlist(&body);
                let _ = hls::image_signature(&body);
                if let Some((skip, _)) = hls::media_start(&body) {
                    assert!(skip <= body.len());
                }
                hls::retag_hev1_init(&mut body);
            });
        }

        #[test]
        fn subtitle_conversion_never_panics(bytes in prop::collection::vec(any::<u8>(), 0..4096), format in 0u8..4) {
            let format = match format {
                0 => SubtitleFormat::Vtt,
                1 => SubtitleFormat::Srt,
                _ => SubtitleFormat::Ass,
            };
            finishes(move || subtitles::to_vtt(&bytes, format).map(|v| v.len()));
        }
    }
}

#[test]
fn a_session_may_fetch_the_hosts_named_for_subtitles_and_audio() {
    let stream = stream(
        "https://video.example/a.m3u8",
        &serde_json::json!({
            "subtitles": [{"url": "https://subs.example/en.vtt", "format": "vtt"}],
            "audioTracks": [{"url": "https://audio.example/en.mp3", "lang": "en"}, {"url": "http://127.0.0.1/x.mp3"}]
        }),
    );
    let session = Session::new(&stream, Allowlist::new(Vec::<String>::new()), None).unwrap();
    for allowed in [
        "https://subs.example/en.vtt",
        "https://audio.example/en.mp3",
        "https://video.example/b.ts",
    ] {
        assert!(
            session.may_fetch(&reqwest::Url::parse(allowed).unwrap()),
            "{allowed}"
        );
    }
    assert!(!session.may_fetch(&reqwest::Url::parse("http://127.0.0.1/x.mp3").unwrap()));
    assert!(!session.may_fetch(&reqwest::Url::parse("https://other.example/y").unwrap()));
}
