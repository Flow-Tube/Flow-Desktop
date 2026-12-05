//! Replays recorded fixture cases (extension repo `fixture-format.md`, format 1) on the real
//! sandbox, for `flow-ext test`.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;
use serde_json::value::RawValue;

use super::cache::MemoryCache;
use super::error::{ErrorKind, ExtError};
use super::io::{
    BrowserFetched, BrowserOpts, BrowserResult, Done, HostIo, HttpRequest, HttpResponse, IoError,
    Pending,
};
use super::manifest::Manifest;
use super::sandbox::{CallEnv, Entry, Fixed, Sandbox, Script};

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CaseKind {
    Provider,
    Extractor,
    Playlist,
    /// A provider's browse rows (G27).
    Sections,
}

#[derive(Deserialize)]
pub struct Case {
    pub format: u32,
    pub kind: CaseKind,
    pub now: f64,
    pub seed: f64,
    #[serde(default)]
    pub config: BTreeMap<String, Value>,
    pub input: Box<RawValue>,
    #[serde(default)]
    pub requests: Vec<RecordedRequest>,
    #[serde(default)]
    pub browser: Vec<RecordedBrowser>,
    pub expect: Value,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RecordedRequest {
    method: String,
    url: String,
    body: Option<String>,
    match_body: Option<bool>,
    #[serde(default)]
    status: u16,
    #[serde(rename = "url_final")]
    url_final: Option<String>,
    #[serde(default)]
    headers: serde_json::Map<String, Value>,
    set_cookies: Option<Vec<String>>,
    #[serde(default)]
    text: String,
    error: Option<String>,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RecordedBrowser {
    url: String,
    #[serde(flatten)]
    opts: BrowserOpts,
    #[serde(default)]
    final_url: String,
    #[serde(default)]
    html: String,
    #[serde(default)]
    cookies: Vec<String>,
    requests: Option<Vec<String>>,
    fetched: Option<BrowserFetched>,
    error: Option<String>,
}

fn host_of(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .unwrap_or_default()
}

/// Recorded I/O handed out first-unused, like the extension repo's shim.
pub struct ReplayIo {
    requests: Vec<RecordedRequest>,
    pages: Vec<RecordedBrowser>,
    used: Mutex<(Vec<bool>, Vec<bool>, Vec<String>)>,
}

impl ReplayIo {
    pub fn new(case: &Case) -> Self {
        Self {
            used: Mutex::new((
                vec![false; case.requests.len()],
                vec![false; case.browser.len()],
                Vec::new(),
            )),
            requests: case.requests.clone(),
            pages: case.browser.clone(),
        }
    }

    /// Calls nothing matched, then recorded entries nothing used.
    pub fn leftovers(&self) -> (Vec<String>, Vec<String>) {
        let used = self
            .used
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let unused = self
            .requests
            .iter()
            .zip(&used.0)
            .filter(|(_, used)| !**used)
            .map(|(r, _)| format!("{} {}", r.method, r.url))
            .chain(
                self.pages
                    .iter()
                    .zip(&used.1)
                    .filter(|(_, used)| !**used)
                    .map(|(p, _)| format!("browser {}", p.url)),
            )
            .collect();
        (used.2.clone(), unused)
    }
}

fn browser_key(
    url: &str,
    o: &BrowserOpts,
) -> (
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
) {
    (
        url.to_string(),
        o.wait_for_selector.clone(),
        o.wait_for_cookie.clone(),
        o.capture_requests.clone(),
        o.fetch.as_ref().map(|f| f.url.clone()),
    )
}

impl HostIo for ReplayIo {
    fn fetch(&self, _ext: &str, request: HttpRequest, done: Done<HttpResponse>) -> Pending {
        let mut used = self
            .used
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let found = self.requests.iter().enumerate().find(|(i, r)| {
            !used.0.get(*i).copied().unwrap_or(true)
                && r.method == request.method
                && r.url == request.url
                && (r.match_body == Some(false) || r.body == request.body)
        });
        let Some((i, rec)) = found else {
            let miss = format!("unrecorded request {} {}", request.method, request.url);
            used.2.push(miss.clone());
            drop(used);
            done(Err(IoError::Plain(miss)));
            return None;
        };
        if let Some(slot) = used.0.get_mut(i) {
            *slot = true;
        }
        drop(used);
        if let Some(error) = &rec.error {
            done(Err(IoError::Flow(ErrorKind::Network, error.clone())));
            return None;
        }
        let url = rec.url_final.clone().unwrap_or_else(|| rec.url.clone());
        let set_cookies = rec.set_cookies.clone().unwrap_or_default();
        done(Ok(HttpResponse {
            status: rec.status,
            jar_updates: vec![(host_of(&url), set_cookies.clone())],
            url,
            headers: rec
                .headers
                .iter()
                .map(|(k, v)| {
                    (
                        k.clone(),
                        v.as_str().map_or_else(|| v.to_string(), str::to_string),
                    )
                })
                .collect(),
            set_cookies,
            text: rec.text.clone(),
        }));
        None
    }

    fn sleep(&self, _duration: Duration, done: Done<()>) -> Pending {
        done(Ok(()));
        None
    }

    fn browser(
        &self,
        _ext: &str,
        url: String,
        opts: BrowserOpts,
        done: Done<BrowserResult>,
    ) -> Pending {
        let key = browser_key(&url, &opts);
        let mut used = self
            .used
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let found = self.pages.iter().enumerate().find(|(i, p)| {
            !used.1.get(*i).copied().unwrap_or(true) && browser_key(&p.url, &p.opts) == key
        });
        let Some((i, page)) = found else {
            let miss = format!("unrecorded browser.load {url}");
            used.2.push(miss.clone());
            drop(used);
            done(Err(IoError::Plain(miss)));
            return None;
        };
        if let Some(slot) = used.1.get_mut(i) {
            *slot = true;
        }
        drop(used);
        done(match &page.error {
            Some(error) => Err(IoError::Flow(ErrorKind::Blocked, error.clone())),
            None => Ok(BrowserResult {
                url: page.final_url.clone(),
                html: page.html.clone(),
                cookies: page.cookies.clone(),
                requests: page.requests.clone(),
                fetched: page.fetched.clone(),
            }),
        });
        None
    }
}

/// Runs one case and checks it the way the shim does; `Err` says why it failed.
pub fn run_case(
    sandbox: &Sandbox,
    manifest: &Manifest,
    source: &str,
    case: &Case,
    timeout: Duration,
) -> Result<(), String> {
    if case.format != 1 {
        return Err(format!("unknown fixture format {}", case.format));
    }
    let entry = match case.kind {
        CaseKind::Provider => Entry::Resolve,
        CaseKind::Extractor => Entry::Extract,
        CaseKind::Playlist => Entry::Playlist,
        CaseKind::Sections => Entry::Sections,
    };
    let script = Arc::new(Script::new(
        manifest.clone(),
        source.to_string(),
        &case.config,
    ));
    let io = Arc::new(ReplayIo::new(case));
    let env = CallEnv {
        io: io.clone(),
        cache: Arc::new(MemoryCache::default()),
        fixed: Some(Fixed {
            now: case.now,
            seed: case.seed,
        }),
        timeout,
        accept_language: String::new(),
        profile: None,
    };
    let got = match sandbox.call(script, entry, case.input.get(), env) {
        Ok(text) => serde_json::from_str::<Value>(&text)
            .map_err(|error| format!("result is not JSON: {error}"))?,
        Err(ExtError::Flow { kind, .. }) => serde_json::json!({ "error": kind.as_str() }),
        Err(other) => return Err(other.to_string()),
    };
    let (misses, unused) = io.leftovers();
    let mut problems = misses;
    if !unused.is_empty() {
        problems.push(format!(
            "recorded but never requested:\n  {}",
            unused.join("\n  ")
        ));
    }
    if got != case.expect {
        problems.push(format!(
            "result differs\n  expected: {}\n  got:      {}",
            case.expect, got
        ));
    } else if !problems.is_empty() {
        problems.push("result matches".into());
    }
    if !problems.is_empty() {
        return Err(problems.join("\n"));
    }
    Ok(())
}
