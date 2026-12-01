//! The app's extension runtime. It starts the first time something needs it, so no worker thread
//! exists while Movies & TV is off.

use std::sync::{Arc, OnceLock};
use std::time::Duration;

use super::cache::MemoryCache;
use super::error::ExtError;
use super::live::LiveIo;
use super::playback::PlaylistHook;
use super::sandbox::{CallEnv, Entry, Script};
use super::workers::Workers;

pub struct Runtime {
    workers: Workers,
    io: Arc<LiveIo>,
    cache: Arc<MemoryCache>,
}

static RUNTIME: OnceLock<Result<Runtime, ExtError>> = OnceLock::new();

/// A worker is busy for a whole call, network waits included, so a title's providers and video
/// hosts need more of them than there are cores. Each is an idle thread and a small heap; with a
/// few dozen providers on, fewer left calls queued behind ones waiting out their deadline.
const WORKERS: usize = 24;

/// Must first be called from inside the app's tokio runtime, whose handle the I/O runs on.
pub fn get() -> Result<&'static Runtime, ExtError> {
    RUNTIME
        .get_or_init(|| {
            let handle = tokio::runtime::Handle::try_current()
                .map_err(|_| ExtError::Host("no async runtime for extension I/O".into()))?;
            Ok(Runtime {
                workers: Workers::start(WORKERS)?,
                io: Arc::new(LiveIo::new(handle)),
                cache: Arc::new(MemoryCache::default()),
            })
        })
        .as_ref()
        .map_err(Clone::clone)
}

impl Runtime {
    pub fn env(&self, timeout: Duration) -> CallEnv {
        CallEnv {
            io: self.io.clone(),
            cache: self.cache.clone(),
            fixed: None,
            timeout,
            accept_language: crate::api::innertube::core::locale::content_language(),
            profile: None,
        }
    }

    pub async fn call(
        &self,
        script: Arc<Script>,
        entry: Entry,
        input: String,
    ) -> Result<String, ExtError> {
        self.workers
            .call(script, entry, input, self.env(entry.default_timeout()))
            .await
    }
}

/// Runs `script`'s `playlist(text, {url, hook})` for each HLS playlist of a stream (G24).
pub fn playlist_hook(script: Arc<Script>, hook: serde_json::Value) -> PlaylistHook {
    Arc::new(move |text: String, url: String| {
        let script = script.clone();
        let input = serde_json::json!({ "text": text, "url": url, "hook": hook }).to_string();
        Box::pin(async move {
            let output = get()
                .map_err(|e| e.to_string())?
                .call(script, Entry::Playlist, input)
                .await
                .map_err(|e| e.to_string())?;
            match serde_json::from_str(&output) {
                Ok(serde_json::Value::String(text)) => Ok(text),
                _ => Err("playlist() must return a string".into()),
            }
        })
    })
}

/// The resolver's way into the app's runtime.
pub struct AppCaller;

impl super::resolve::Caller for AppCaller {
    fn call(&self, script: Arc<Script>, entry: Entry, input: String) -> super::resolve::CallFuture {
        Box::pin(async move { get()?.call(script, entry, input).await })
    }
}
