//! The hidden web view a page's challenge runs in.
//!
//! It opens `robots.txt`, the lightest page of the site: a normal `YouTube` page
//! enforces Trusted Types, which refuses to run the challenge's script. Results
//! are read back by evaluating script, so the page needs no bridge into Flow and
//! makes no request to it.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{Value, json};
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{Manager, WebviewWindow};
use tokio::sync::oneshot;
use tracing::warn;

use super::bootstrap::PageBootstrap;
use crate::api::innertube::core::hidden_webview::app_handle;

/// Not `flow-*`: windows of that name get the app's own permissions.
const LABEL_PREFIX: &str = "page-token-";
const PAGE_TIMEOUT: Duration = Duration::from_secs(8);
const CHALLENGE_TIMEOUT: Duration = Duration::from_secs(12);
const MINT_TIMEOUT: Duration = Duration::from_secs(3);
/// One evaluation's answer; a busy or crashed page gives none.
const EVAL_TIMEOUT: Duration = Duration::from_millis(1500);
const POLL_INTERVAL: Duration = Duration::from_millis(60);
const DEFAULT_TTL_SECS: u64 = 43_200;

static CLOSING: AtomicBool = AtomicBool::new(false);

/// Whether a web view can be opened at all.
pub fn can_open() -> bool {
    app_handle().is_some() && !CLOSING.load(Ordering::SeqCst)
}

/// Closes the hidden web views, and opens no more, as the main window closes:
/// Flow quits with its last window, and these would keep it running unseen.
pub fn close_for_exit(app: &tauri::AppHandle) {
    CLOSING.store(true, Ordering::SeqCst);
    for (label, window) in app.webview_windows() {
        if label.starts_with(LABEL_PREFIX) {
            let _ = window.destroy();
        }
    }
}

pub struct Minter {
    id: u64,
    window: WebviewWindow,
}

impl Drop for Minter {
    fn drop(&mut self) {
        let _ = self.window.destroy();
    }
}

impl Minter {
    pub async fn open(origin: &str) -> Result<Self, &'static str> {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        let app = app_handle().ok_or("no window system")?;
        let url: tauri::Url = format!("{origin}/robots.txt")
            .parse()
            .map_err(|_| "bad page address")?;
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let (sender, receiver) = oneshot::channel();
        let builder_app = app.clone();
        app.run_on_main_thread(move || {
            if CLOSING.load(Ordering::SeqCst) {
                return;
            }
            let builder = tauri::WebviewWindowBuilder::new(
                &builder_app,
                format!("{LABEL_PREFIX}{id}"),
                tauri::WebviewUrl::External(url),
            )
            .visible(false)
            .skip_taskbar(true)
            .focused(false)
            // Its own cookies, apart from the app's and gone when it closes.
            .incognito(true)
            // Kept for later videos, so it must not be suspended while hidden.
            .background_throttling(BackgroundThrottlingPolicy::Disabled);
            #[cfg(windows)]
            let builder = builder.additional_browser_args(crate::webview2::BROWSER_ARGS);
            match builder.build() {
                Ok(window) => {
                    if let Err(window) = sender.send(window) {
                        let _ = window.destroy();
                    }
                }
                Err(error) => warn!(%error, "Could not open the page token web view"),
            }
        })
        .map_err(|_| "no main thread")?;
        let window = tokio::time::timeout(PAGE_TIMEOUT, receiver)
            .await
            .ok()
            .and_then(Result::ok)
            .ok_or("web view did not open")?;
        Ok(Self { id, window })
    }

    pub fn id(&self) -> u64 {
        self.id
    }

    /// The web view's own User-Agent, once its page has loaded. The home page is
    /// asked for with it, so the challenge fits the browser that solves it.
    pub async fn user_agent(&self) -> Result<String, &'static str> {
        self.poll(
            "location.hostname.endsWith('youtube.com') && document.readyState !== 'loading' ? navigator.userAgent : null",
            PAGE_TIMEOUT,
        )
        .await
        .ok_or("page did not load")
    }

    /// Runs the challenge and returns how long tokens can be minted from it.
    pub async fn start(
        &self,
        boot: &PageBootstrap,
        interpreter: &str,
    ) -> Result<Duration, &'static str> {
        #[derive(Deserialize)]
        struct Started {
            ttl: Option<u64>,
            error: Option<String>,
        }
        let challenge = json!({
            "eventId": boot.event_id,
            "program": boot.program,
            "globalName": boot.global_name,
            "interpreter": interpreter,
        });
        self.window
            .eval(format!("({CHALLENGE_SCRIPT})({challenge});"))
            .map_err(|_| "web view is gone")?;
        let started: Started = self
            .poll("window.__minter?.started ?? null", CHALLENGE_TIMEOUT)
            .await
            .ok_or("challenge did not finish")?;
        if let Some(error) = started.error {
            warn!(%error, "Page challenge failed");
            return Err("challenge failed");
        }
        Ok(Duration::from_secs(
            started
                .ttl
                .filter(|ttl| *ttl > 0)
                .unwrap_or(DEFAULT_TTL_SECS),
        ))
    }

    pub async fn mint(&self, identifier: &str) -> Result<String, &'static str> {
        let identifier = Value::from(identifier);
        self.window
            .eval(format!("window.__minter?.mint({identifier});"))
            .map_err(|_| "web view is gone")?;
        self.poll(
            &format!("window.__minter?.tokens[{identifier}] ?? null"),
            MINT_TIMEOUT,
        )
        .await
        .ok_or("no token")
    }

    /// Evaluates `script` until it gives something other than null.
    async fn poll<T: serde::de::DeserializeOwned>(
        &self,
        script: &str,
        limit: Duration,
    ) -> Option<T> {
        let deadline = Instant::now() + limit;
        while Instant::now() < deadline {
            if let Some(value) = self.eval(script).await.filter(|value| !value.is_null()) {
                return serde_json::from_value(value).ok();
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
        None
    }

    async fn eval(&self, script: &str) -> Option<Value> {
        let (sender, receiver) = oneshot::channel();
        let sender = Mutex::new(Some(sender));
        self.window
            .eval_with_callback(script, move |result| {
                if let Some(sender) = sender
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .take()
                {
                    let _ = sender.send(result);
                }
            })
            .ok()?;
        let result = tokio::time::timeout(EVAL_TIMEOUT, receiver)
            .await
            .ok()?
            .ok()?;
        serde_json::from_str(&result).ok()
    }
}

/// Runs the challenge as the page's own player does: interpreter, snapshot,
/// integrity token, then a minter kept for every later video.
const CHALLENGE_SCRIPT: &str = r"function (challenge) {
  const KEY = 'O43z0dpjhgX20SCx4KAo';
  const URL = 'https://jnn-pa.googleapis.com/$rpc/google.internal.waa.v1.Waa/GenerateIT';
  const HEADERS = {
    'Content-Type': 'application/json+protobuf',
    'X-Goog-Api-Key': 'AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw',
    'X-User-Agent': 'grpc-web-javascript/0.1',
  };
  const minter = (window.__minter = { started: null, tokens: {}, mint() {} });
  const bytes = (text) =>
    Uint8Array.from(
      atob(text.replace(/-/g, '+').replace(/_/g, '/').replace(/\./g, '=')),
      (c) => c.charCodeAt(0),
    );
  const base64 = (data) =>
    btoa(Array.from(data, (b) => String.fromCharCode(b)).join(''))
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  const run = async () => {
    window.yt = window.yt || {};
    window.yt.config_ = window.yt.config_ || {};
    window.yt.config_.EVENT_ID = challenge.eventId;
    new Function(challenge.interpreter)();
    const vm = window[challenge.globalName];
    if (!vm || typeof vm.a !== 'function') throw new Error('interpreter missing');
    const snapshot = await new Promise((resolve) =>
      vm.a(challenge.program, resolve, true, undefined, () => {}, [[], []]),
    );
    const signals = [];
    const response = await new Promise((resolve) =>
      snapshot(resolve, [undefined, undefined, signals, undefined]),
    );
    const answer = await fetch(URL, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify([KEY, response]),
    });
    if (!answer.ok) throw new Error('GenerateIT ' + answer.status);
    if (typeof signals[0] !== 'function') throw new Error('no minter');
    const [integrity, ttl] = await answer.json();
    const mint = await signals[0](bytes(integrity));
    minter.mint = async (identifier) => {
      minter.tokens[identifier] = base64(await mint(new TextEncoder().encode(identifier)));
    };
    minter.started = { ttl: Number(ttl) || null };
  };
  run().catch((error) => {
    minter.started = { error: String(error && error.message).slice(0, 80) };
  });
}";
