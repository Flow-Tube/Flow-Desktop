use std::path::PathBuf;

use ed25519_dalek::SigningKey;
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use wiremock::matchers::path;
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::index::tests::{payload, pubkey_of, signed, signing_key};
use super::{catalog, sync};
use crate::db::media_ext as store;

async fn pool() -> SqlitePool {
    let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();
    pool
}

fn temp_dir() -> PathBuf {
    std::env::temp_dir().join(format!("flow-media-ext-{}", uuid::Uuid::new_v4()))
}

fn hash(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

struct Published {
    entries: Vec<serde_json::Value>,
}

/// Serves an extension at `/<name>/` and returns its index entry.
async fn publish(
    server: &MockServer,
    name: &str,
    kind: &str,
    version: &str,
    api: &str,
    source: &str,
) -> serde_json::Value {
    let id = format!("dev.test.{kind}.{name}");
    let manifest = serde_json::json!({
        "id": id, "name": name, "version": version, "api": api, "kind": kind,
        "permissions": {"hosts": ["site.tld"]}, "handles": ["site.tld"], "config": {"lang": "en"},
        "main": format!("{name}.js"), "sha256": hash(source.as_bytes()),
    })
    .to_string();
    Mock::given(path(format!("/list/{name}/manifest.json")))
        .respond_with(ResponseTemplate::new(200).set_body_string(manifest.clone()))
        .mount(server)
        .await;
    Mock::given(path(format!("/list/{name}/{name}.js")))
        .respond_with(ResponseTemplate::new(200).set_body_string(source.to_string()))
        .mount(server)
        .await;
    serde_json::json!({
        "id": id, "version": version, "kind": kind,
        "manifest": format!("{name}/manifest.json"), "main": format!("{name}/{name}.js"),
        "sha256": hash(source.as_bytes()), "manifest_sha256": hash(manifest.as_bytes()),
    })
}

async fn serve_index(server: &MockServer, key: &SigningKey, key_id: &str, list: &Published) {
    let mut body = payload(key, key_id, &serde_json::Value::Array(list.entries.clone()));
    body["status"] = "status.json".into();
    body["config_overrides"] =
        serde_json::json!({"dev.test.provider.good": {"lang": "it", "hosts": ["mirror.tld"]}});
    server.reset().await;
    Mock::given(path("/list/index.json"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(signed(key, key_id, &body)))
        .mount(server)
        .await;
    Mock::given(path("/list/status.json"))
        .respond_with(ResponseTemplate::new(200).set_body_string(
            r#"{"checked":"x","extensions":{"dev.test.provider.good":{"status":"blocked"},"dev.test.extractor.host":{"status":"bogus"}}}"#,
        ))
        .mount(server)
        .await;
}

#[tokio::test]
#[allow(clippy::too_many_lines)] // One list's whole life, step by step.
async fn a_list_is_previewed_added_updated_and_tampering_is_caught() {
    let server = MockServer::start().await;
    let key = signing_key(7);
    let good_v1 = "export default { async resolve() { return []; } };";
    let mut list = Published {
        entries: Vec::new(),
    };
    serve_index(&server, &key, "k", &list).await;
    list.entries = vec![
        publish(&server, "good", "provider", "1.0.0", "0.2", good_v1).await,
        publish(
            &server,
            "host",
            "extractor",
            "1.0.0",
            "0.2",
            "export default { async extract() { return []; } };",
        )
        .await,
        publish(&server, "future", "provider", "1.0.0", "0.9", "x").await,
    ];
    let mut unpinned = publish(&server, "loose", "provider", "1.0.0", "0.2", "y").await;
    unpinned.as_object_mut().unwrap().remove("manifest_sha256");
    list.entries.push(unpinned);
    let mut forged = publish(&server, "forged", "provider", "1.0.0", "0.2", "z").await;
    forged["manifest_sha256"] = hash(b"something else").into();
    list.entries.push(forged);
    // serve_index resets the server, so publish again after it.
    serve_index(&server, &key, "k", &list).await;
    for (name, kind, version, api, source) in [
        ("good", "provider", "1.0.0", "0.2", good_v1),
        (
            "host",
            "extractor",
            "1.0.0",
            "0.2",
            "export default { async extract() { return []; } };",
        ),
        ("future", "provider", "1.0.0", "0.9", "x"),
        ("loose", "provider", "1.0.0", "0.2", "y"),
        ("forged", "provider", "1.0.0", "0.2", "z"),
    ] {
        publish(&server, name, kind, version, api, source).await;
    }

    let folder = format!("{}/list/", server.uri());
    let preview = sync::preview(&folder).await.unwrap();
    assert_eq!(preview.url, format!("{}/list/index.json", server.uri()));
    assert_eq!((preview.providers, preview.extractors), (4, 1));
    assert_eq!(preview.fingerprint.len(), 6);

    let pool = pool().await;
    let dir = temp_dir();
    let report = sync::add(&pool, &dir, &folder, &preview.key_id, &preview.pubkey, 1)
        .await
        .unwrap();
    assert_eq!(report.installed, 2);
    let reasons: Vec<_> = report
        .skipped
        .iter()
        .map(|s| (s.id.as_str(), s.reason.as_str()))
        .collect();
    assert_eq!(
        reasons,
        [
            (
                "dev.test.provider.forged",
                "its manifest doesn't match the index"
            ),
            ("dev.test.provider.future", "it needs extension API 0.9"),
            (
                "dev.test.provider.loose",
                "the index doesn't pin its manifest"
            ),
        ]
    );
    let rows = store::installed(&pool).await.unwrap();
    assert!(
        rows.iter().all(|row| !row.enabled),
        "nothing is switched on by itself"
    );
    let good = rows
        .iter()
        .find(|r| r.id == "dev.test.provider.good")
        .unwrap();
    assert_eq!(good.status.as_deref(), Some("blocked"));
    assert!(catalog::enabled(&pool, &dir).await.unwrap().is_empty());

    store::set_enabled(&pool, &["dev.test.provider.good".into()], true)
        .await
        .unwrap();
    let loaded = catalog::enabled(&pool, &dir).await.unwrap();
    assert_eq!(loaded.len(), 1);
    assert_eq!(loaded[0].script.source, good_v1);
    assert_eq!(
        loaded[0].script.config.get("lang").map(String::as_str),
        Some("it")
    );
    assert!(loaded[0].script.allow.allows("mirror.tld"));

    // A new version replaces the old script and keeps the user's switch.
    let good_v2 = "export default { async resolve() { return [1]; } };";
    list.entries[0] = publish(&server, "good", "provider", "1.1.0", "0.2", good_v2).await;
    serve_index(&server, &key, "k", &list).await;
    for (name, kind, version, source) in [
        ("good", "provider", "1.1.0", good_v2),
        (
            "host",
            "extractor",
            "1.0.0",
            "export default { async extract() { return []; } };",
        ),
    ] {
        publish(&server, name, kind, version, "0.2", source).await;
    }
    let repo = store::repo(&pool, &preview.url).await.unwrap().unwrap();
    sync::update(&pool, &dir, &repo, 2).await.unwrap();
    let loaded = catalog::enabled(&pool, &dir).await.unwrap();
    assert_eq!(loaded[0].script.source, good_v2);
    assert!(
        !dir.join(format!("{}.js", hash(good_v1.as_bytes())))
            .exists()
    );

    // A file changed on disk no longer loads.
    std::fs::write(
        dir.join(format!("{}.js", hash(good_v2.as_bytes()))),
        "tampered",
    )
    .unwrap();
    assert!(catalog::enabled(&pool, &dir).await.unwrap().is_empty());

    // The list starts signing with another key: refused, and the reason is kept.
    let other = signing_key(8);
    serve_index(&server, &other, "k2", &list).await;
    let error = sync::update(&pool, &dir, &repo, 3).await.unwrap_err();
    assert_eq!(error.kind(), "extensionRepoUntrusted");
    let repo = store::repo(&pool, &preview.url).await.unwrap().unwrap();
    assert_eq!(
        repo.last_error_kind.as_deref(),
        Some("extensionRepoUntrusted")
    );
    assert_eq!(
        store::installed(&pool).await.unwrap().len(),
        2,
        "a refused index changes nothing"
    );

    // Lists checked within 12 hours are skipped unless forced.
    assert!(
        sync::update_due(&pool, &dir, false, 4)
            .await
            .unwrap()
            .is_empty()
    );
    let _ = std::fs::remove_dir_all(&dir);
    assert_ne!(pubkey_of(&key), pubkey_of(&other));
}

#[tokio::test]
async fn a_changed_list_between_preview_and_add_is_refused() {
    let server = MockServer::start().await;
    let first = signing_key(1);
    serve_index(
        &server,
        &first,
        "k",
        &Published {
            entries: Vec::new(),
        },
    )
    .await;
    let preview = sync::preview(&format!("{}/list/index.json", server.uri()))
        .await
        .unwrap();
    let second = signing_key(2);
    serve_index(
        &server,
        &second,
        "k",
        &Published {
            entries: Vec::new(),
        },
    )
    .await;
    let pool = pool().await;
    let error = sync::add(
        &pool,
        &temp_dir(),
        &preview.url,
        &preview.key_id,
        &preview.pubkey,
        1,
    )
    .await
    .unwrap_err();
    assert_eq!(error.kind(), "extensionRepoUntrusted");
    assert!(store::repos(&pool).await.unwrap().is_empty());
}

#[test]
fn addresses_must_be_https() {
    assert!(sync::index_url("http://example.com/index.json").is_err());
    assert!(sync::index_url("ftp://example.com/").is_err());
    assert_eq!(
        sync::index_url("https://example.com/repo")
            .unwrap()
            .as_str(),
        "https://example.com/repo/index.json"
    );
    assert_eq!(
        sync::index_url(" https://example.com/r/list.json#x ")
            .unwrap()
            .as_str(),
        "https://example.com/r/list.json"
    );
}

mod hostile {
    use proptest::prelude::*;

    use super::super::index::tests::{pubkey_of, signed, signing_key};
    use super::super::{index, sync};
    use crate::media_ext::fuzz_support::{finishes, json};
    use crate::media_ext::manifest::Manifest;
    use crate::media_ext::permissions::Allowlist;

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        #[test]
        fn unsigned_bytes_never_panic(bytes in prop::collection::vec(any::<u8>(), 0..1024), key_id in any::<String>(), pubkey in any::<String>()) {
            finishes(move || {
                let _ = index::open_first_time(&bytes);
                let _ = index::open_pinned(&bytes, &key_id, &pubkey);
                let _ = index::fingerprint(&pubkey);
                let _ = index::api_compatible(&key_id);
                let _ = sync::index_url(&key_id);
            });
        }

        // Signed with a known key, so hostile content gets past the signature to the payload reader.
        #[test]
        fn signed_hostile_payloads_never_panic(extensions in json(), overrides in json(), api in "[0-9.]{0,6}|[ -~]{0,8}") {
            let key = signing_key(9);
            let payload = serde_json::json!({
                "name": "x", "api": api, "key_id": "k", "pubkey": pubkey_of(&key),
                "updated": "2026-12-01T00:00:00Z", "extensions": extensions, "config_overrides": overrides
            });
            let bytes = signed(&key, "k", &payload);
            let pubkey = pubkey_of(&key);
            finishes(move || {
                let _ = index::open_first_time(&bytes);
                let _ = index::open_pinned(&bytes, "k", &pubkey);
            });
        }

        #[test]
        fn manifests_and_host_lists_never_panic(value in json(), hosts in prop::collection::vec(any::<String>(), 0..6), host in any::<String>()) {
            finishes(move || {
                if let Ok(manifest) = serde_json::from_value::<Manifest>(value) {
                    let _ = manifest.allowlist(&hosts).allows(&host);
                    let _ = manifest.config_with(&std::collections::BTreeMap::new());
                }
                Allowlist::new(hosts).allows(&host)
            });
        }
    }
}
