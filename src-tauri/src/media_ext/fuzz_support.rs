//! Shared pieces of the hostile-input tests: a deadline that turns a hang into a failure, and
//! inputs shaped like the formats being read so mutations reach past the first check.

use std::time::Duration;

use proptest::prelude::*;

/// Long enough for a debug build on a busy machine; a parser that loops forever never gets there.
const DEADLINE: Duration = Duration::from_secs(5);

/// Runs `f` on its own thread and fails the test if it panics or doesn't return in time.
pub fn finishes<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(f());
    });
    match rx.recv_timeout(DEADLINE) {
        Ok(value) => value,
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => panic!("hung on hostile input"),
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => panic!("panicked on hostile input"),
    }
}

/// Lines that look like an HLS playlist: real tags with junk values, URIs, and noise.
pub fn playlist_text() -> impl Strategy<Value = String> {
    let line = prop_oneof![
        Just("#EXTM3U".to_string()),
        Just("#EXT-X-ENDLIST".to_string()),
        "#EXTINF:[-0-9.e]{0,8},[ -~]{0,10}",
        "#EXT-X-STREAM-INF:[A-Z=,\"x0-9 ]{0,60}",
        "#EXT-X-MEDIA:[A-Z=,\"a-z0-9 -]{0,80}",
        "#EXT-X-MAP:URI=\"[ -~]{0,30}\"?",
        "#EXT-X-KEY:METHOD=[A-Z0-9-]{0,10},URI=\"?[ -~]{0,30}",
        "#EXT-X-BYTERANGE:[0-9@]{0,12}",
        "(https?://)?[a-z./%?=&0-9-]{0,40}",
        any::<String>(),
    ];
    prop::collection::vec(line, 0..40).prop_map(|lines| lines.join("\n"))
}

/// Any JSON value, a few levels deep, with the field names the readers look for mixed in.
pub fn json() -> impl Strategy<Value = serde_json::Value> {
    let key = prop_oneof![
        "[a-zA-Z_]{1,10}",
        Just("url".to_string()),
        Just("name".to_string()),
        Just("id".to_string()),
        Just("title".to_string()),
        Just("infoHash".to_string()),
        Just("fileIdx".to_string()),
        Just("behaviorHints".to_string()),
        Just("subtitles".to_string()),
        Just("streams".to_string()),
        Just("extensions".to_string()),
        Just("hosts".to_string()),
        Just("version".to_string()),
        Just("kind".to_string()),
    ];
    let leaf = prop_oneof![
        Just(serde_json::Value::Null),
        any::<bool>().prop_map(serde_json::Value::Bool),
        any::<i64>().prop_map(serde_json::Value::from),
        any::<f64>().prop_map(serde_json::Value::from),
        "(https?://)?[ -~]{0,40}".prop_map(serde_json::Value::String),
        any::<String>().prop_map(serde_json::Value::String),
    ];
    leaf.prop_recursive(4, 64, 8, move |inner| {
        prop_oneof![
            prop::collection::vec(inner.clone(), 0..8).prop_map(serde_json::Value::Array),
            prop::collection::btree_map(key.clone(), inner, 0..8)
                .prop_map(|m| serde_json::Value::Object(m.into_iter().collect())),
        ]
    })
}
