use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::*;
use crate::media_ext::manifest::Manifest;
use crate::media_ext::runtime::AppCaller;
use url::Url;

fn loaded(id: &str, kind: &str, handles: &[&str], source: &str) -> Loaded {
    let manifest: Manifest = serde_json::from_value(serde_json::json!({
        "id": id, "name": id.rsplit('.').next().unwrap(), "version": "1.0.0", "api": "0.2", "kind": kind,
        "permissions": {"hosts": ["site.tld"]}, "handles": handles
    }))
    .unwrap();
    Loaded {
        id: id.into(),
        kind: manifest.kind,
        priority: 0,
        status: None,
        script: Arc::new(Script::new(
            manifest,
            source.into(),
            &std::collections::BTreeMap::default(),
        )),
    }
}

fn prefs() -> Prefs {
    Prefs {
        max_height: 1080,
        audio: vec!["en".into()],
        subtitles: vec!["en".into()],
        prefer_original: false,
        connection_bps: None,
    }
}

struct Run {
    updates: Arc<Mutex<Vec<ResolveUpdate>>>,
    calls: Arc<AtomicUsize>,
    resolve_id: String,
}

async fn resolve(media_id: &str, extensions: Vec<Loaded>) -> Run {
    let updates = Arc::new(Mutex::new(Vec::new()));
    let calls = Arc::new(AtomicUsize::new(0));
    let sink = updates.clone();
    let counter = calls.clone();
    let resolve_id = start(
        Request {
            media_id: media_id.into(),
            media: r#"{"kind":"movie","tmdb":603,"title":"The Matrix","titles":[]}"#.into(),
            extensions,
            addons: Vec::new(),
            stats: HashMap::new(),
            my_languages_only: false,
            max_size_bytes: None,
            prefs: prefs(),
            decoders: check::Decoders::default(),
            runtime_secs: None,
        },
        Arc::new(AppCaller),
        Arc::new(move |_, _, _| {
            counter.fetch_add(1, Ordering::Relaxed);
        }),
        Arc::new(move |update| sink.lock().unwrap().push(update)),
    );
    for _ in 0..200 {
        if updates.lock().unwrap().last().is_some_and(|u| u.done) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    Run {
        updates,
        calls,
        resolve_id,
    }
}

const FILMS: &str = r#"export default { async resolve(media) {
    return [
        { url: "https://embed.host.tld/e/1", label: "Server 1", audioLangs: ["en"] },
        { url: "https://unknown.tld/x", label: "No host" },
        { url: "https://films.tld/direct.mp4", kind: "mp4", label: "Direct 480p", height: 480 },
    ];
} };"#;

const HOST: &str = r#"export default { async extract(src) {
    return [
        { url: "https://cdn.host.tld/" + src.url.split("/").pop() + "/1080.m3u8", kind: "hls", label: "1080p", height: 1080 },
        { url: "https://cdn.host.tld/2160.m3u8", kind: "hls", label: "4K", height: 2160 },
    ];
} };"#;

#[tokio::test]
async fn links_go_through_their_host_and_streams_come_back_ranked() {
    let run = resolve(
        "title:m603-a",
        vec![
            loaded("dev.t.provider.films", "provider", &[], FILMS),
            loaded(
                "dev.t.provider.blocked",
                "provider",
                &[],
                r#"export default { async resolve() { throw flow.error.blocked("captcha"); } };"#,
            ),
            loaded(
                "dev.t.provider.empty",
                "provider",
                &[],
                "export default { async resolve() { throw flow.error.notFound(); } };",
            ),
            loaded("dev.t.extractor.host", "extractor", &["*.host.tld"], HOST),
        ],
    )
    .await;
    let updates = run.updates.lock().unwrap();
    let last = updates.last().unwrap();
    assert!(last.done && last.error_kind.is_none());
    let labels: Vec<_> = last.streams.iter().map(|s| s.label.as_str()).collect();
    assert_eq!(labels, ["1080p", "4K", "Direct 480p"]);
    // The host's stream inherits the link's languages and names both extensions.
    assert_eq!(last.streams[0].audio_langs, ["en"]);
    assert_eq!(
        (
            last.streams[0].source.as_str(),
            last.streams[0].host.as_deref()
        ),
        ("films", Some("host"))
    );
    assert_eq!(last.streams[2].host, None);
    // Blocked is reported; "not found" is an ordinary empty answer.
    let failed: Vec<_> = last
        .failures
        .iter()
        .map(|f| (f.source.as_str(), f.kind.as_str()))
        .collect();
    assert_eq!(failed, [("blocked", "extensionBlocked")]);
    // Streams show as they pass their check, before the last source has answered.
    let before_done = &updates[..updates.len() - 1];
    assert!(before_done.iter().all(|u| !u.done));
    assert!(before_done.iter().any(|u| !u.streams.is_empty()));
    assert!(
        before_done.iter().map(|u| u.streams.len()).is_sorted(),
        "streams are only added"
    );
    let best = candidate(&run.resolve_id, last.streams[0].id).unwrap();
    assert!(best.stream.url.ends_with("/1/1080.m3u8"));
    assert_eq!(best.producer.id, "dev.t.extractor.host");
}

#[tokio::test]
async fn a_second_ask_for_the_same_title_comes_from_the_cache() {
    let extensions = || {
        vec![
            loaded("dev.t.provider.films", "provider", &[], FILMS),
            loaded("dev.t.extractor.host", "extractor", &["*.host.tld"], HOST),
        ]
    };
    let first = resolve("title:m603-cache", extensions()).await;
    assert!(first.calls.load(Ordering::Relaxed) > 0);
    let second = resolve("title:m603-cache", extensions()).await;
    assert_eq!(second.calls.load(Ordering::Relaxed), 0);
    assert_eq!(
        second.updates.lock().unwrap().last().unwrap().streams.len(),
        3
    );
}

#[tokio::test]
async fn nothing_found_says_why() {
    let run = resolve(
        "title:m1-blocked",
        vec![loaded(
            "dev.t.provider.wall",
            "provider",
            &[],
            r#"export default { async resolve() { throw flow.error.blocked("cf"); } };"#,
        )],
    )
    .await;
    assert_eq!(
        run.updates
            .lock()
            .unwrap()
            .last()
            .unwrap()
            .error_kind
            .as_deref(),
        Some("extensionBlocked")
    );
    let none = resolve("title:m1-none", Vec::new()).await;
    let last = none.updates.lock().unwrap().last().cloned().unwrap();
    assert_eq!(
        (last.done, last.error_kind.as_deref()),
        (true, Some("noSourcesFound"))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn stremio_addons_add_streams_and_external_results() {
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/conf/stream/movie/tt0133093.json"))
        .respond_with(ResponseTemplate::new(200).set_body_string(
            r#"{"streams":[
                {"name":"Direct 1080p","title":"Matrix.1080p\n💾 2 GB","url":"https://cdn.tld/m.mp4"},
                {"name":"Direct 2160p","title":"Matrix.2160p\n💾 40 GB","url":"https://cdn.tld/big.mp4"},
                {"name":"T 720p","title":"Matrix.720p\n👤 9 💾 1 GB","infoHash":"03dd34fea0ff15a451c1723062a901aa3a0ad458"},
                {"name":"T 1080p","title":"Matrix.1080p\n👤 50 💾 3 GB","infoHash":"8dc393c100ef0c0d010cfefdcebe572e26c4f775"}
            ]}"#,
        ))
        .mount(&server)
        .await;
    let manifest = Url::parse(&format!("{}/conf/manifest.json", server.uri())).unwrap();
    let addon = Addon::new(
        "stremio:test".into(),
        "Test add-on".into(),
        "1".into(),
        &manifest,
    );
    let updates = Arc::new(Mutex::new(Vec::new()));
    let sink = updates.clone();
    start(
        Request {
            media_id: "title:m603".into(),
            media:
                r#"{"kind":"movie","tmdb":603,"imdb":"tt0133093","title":"The Matrix","titles":[]}"#
                    .into(),
            extensions: Vec::new(),
            addons: vec![addon],
            stats: HashMap::new(),
            my_languages_only: false,
            max_size_bytes: Some(10_000_000_000),
            prefs: prefs(),
            decoders: check::Decoders::default(),
            runtime_secs: None,
        },
        Arc::new(AppCaller),
        Arc::new(|_, _, _| {}),
        Arc::new(move |update| sink.lock().unwrap().push(update)),
    );
    for _ in 0..200 {
        if updates.lock().unwrap().last().is_some_and(|u| u.done) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    let last = updates.lock().unwrap().last().cloned().unwrap();
    assert!(last.done && last.error_kind.is_none());
    // The 40 GB stream is over the limit.
    let streams: Vec<(&str, &str)> = last
        .streams
        .iter()
        .map(|s| (s.label.as_str(), s.source.as_str()))
        .collect();
    assert_eq!(streams, [("Matrix.1080p", "Test add-on")]);
    let external: Vec<(Option<u32>, Option<u32>)> = last
        .external
        .iter()
        .map(|e| (e.result.height, e.result.seeders))
        .collect();
    assert_eq!(external, [(Some(1080), Some(50)), (Some(720), Some(9))]);
}

#[test]
fn providers_with_a_record_are_asked_first() {
    let source = "export default { async resolve() { return []; } };";
    let exts: Vec<Loaded> = ["a", "b", "c", "d", "e"]
        .iter()
        .map(|id| loaded(&format!("p.{id}"), "provider", &["movie"], source))
        .collect();
    let stat = |successes, failures, avg_ms| SourceStats {
        successes,
        failures,
        avg_ms,
    };
    let stats: HashMap<String, SourceStats> = [
        ("p.a", stat(0, 4, 900)),
        ("p.c", stat(5, 0, 3_000)),
        ("p.d", stat(5, 0, 800)),
        ("p.e", stat(1, 9, 100)),
    ]
    .into_iter()
    .map(|(id, s)| (id.to_string(), s))
    .collect();
    let Split {
        providers, origins, ..
    } = split(&exts, Vec::new(), &stats);
    let order: Vec<String> = ask_order(&providers, &origins, &stats)
        .iter()
        .map(|e| e.id.clone())
        .collect();
    // Reliable and quick, reliable and slow, mostly failing, never heard from, only failing.
    assert_eq!(order, ["p.d", "p.c", "p.e", "p.b", "p.a"]);
}

#[test]
fn sources_in_other_languages_are_left_out() {
    let wanted = ["ja".to_string(), "en".to_string()];
    let langs = |l: &[&str]| l.iter().map(|s| (*s).to_string()).collect::<Vec<_>>();
    assert!(
        speaks(&langs(&[]), &wanted),
        "a source that doesn't say may carry anything"
    );
    assert!(speaks(&langs(&["it", "en"]), &wanted));
    assert!(speaks(&langs(&["EN-us"]), &wanted));
    assert!(!speaks(&langs(&["es", "es-419"]), &wanted));
    assert!(!speaks(&langs(&["de"]), &wanted));
}

mod hostile {
    use proptest::prelude::*;

    use super::super::{is_stream, items, stream_from};
    use crate::media_ext::fuzz_support::{finishes, json};

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        // What an extension returns is untrusted: any JSON, or not JSON at all.
        #[test]
        fn extension_output_never_panics(value in json(), link in proptest::option::of(json()), text in any::<String>()) {
            finishes(move || {
                let _ = items(&text);
                if let Ok(list) = items(&value.to_string()) {
                    for item in list {
                        if is_stream(&item) {
                            let _ = stream_from(item, link.as_ref());
                        }
                    }
                }
                let _ = stream_from(value, None);
            });
        }

        // Extra audio tracks with any address and language (G29).
        #[test]
        fn odd_audio_tracks_never_panic(urls in proptest::collection::vec(any::<String>(), 0..20), langs in proptest::collection::vec(proptest::option::of(any::<String>()), 0..20)) {
            finishes(move || {
                let tracks: Vec<serde_json::Value> = urls
                    .iter()
                    .zip(langs.iter().chain(std::iter::repeat(&None)))
                    .map(|(url, lang)| serde_json::json!({"url": url, "lang": lang}))
                    .collect();
                let item = serde_json::json!({"url": "https://cdn.example/a.m3u8", "kind": "hls", "label": "x", "audioTracks": tracks});
                if let Some(stream) = stream_from(item, None) {
                    assert!(stream.audio_tracks.len() <= 8);
                    assert!(stream.audio_tracks.iter().all(|t| t.url.starts_with("http")));
                    let _ = stream.all_audio_langs();
                }
            });
        }
    }
}

#[test]
fn extra_audio_tracks_are_tidied_and_counted_as_languages() {
    let item = serde_json::json!({
        "url": "https://cdn.example/v.m3u8", "kind": "hls", "label": "x", "audioLangs": ["de"],
        "audioTracks": [
            {"url": "https://cdn.example/eng.mp3", "lang": "eng"},
            {"url": "https://cdn.example/eng.mp3", "lang": "en"},
            {"url": "ftp://cdn.example/x.mp3"},
            {"url": "https://cdn.example/und.mp3"}
        ]
    });
    let stream = super::stream_from(item, None).unwrap();
    assert_eq!(stream.audio_tracks.len(), 2);
    assert_eq!(stream.audio_tracks[0].lang.as_deref(), Some("en"));
    assert_eq!(stream.audio_tracks[1].lang, None);
    assert_eq!(stream.all_audio_langs(), ["de", "en"]);
}
