//! The versions `YouTube`'s own sites send today for WEB, MWEB and `WEB_REMIX`.
//!
//! Each site names its client's version in its `sw.js`. A version pinned in
//! [`super::clients`] goes stale between releases, and an old one is answered
//! differently: in testing MWEB's was nearly two years behind its site's. So the
//! live version is read once per run, and the pinned one only fills in until then
//! or when the read fails.
//!
//! Ported from Flow for Android's `WebClients`.

use std::sync::OnceLock;
use std::time::{Duration, Instant};

use tokio::sync::Mutex;
use tracing::{debug, info};

use super::clients::{MWEB, WEB, WEB_REMIX, YouTubeClient};

const READ_TIMEOUT: Duration = Duration::from_secs(6);
const RETRY_AFTER: Duration = Duration::from_mins(10);

const NAME_KEY: &str = "INNERTUBE_CLIENT_NAME\":\"";
const VERSION_KEYS: [&str; 3] = [
    "INNERTUBE_CONTEXT_CLIENT_VERSION\":\"",
    "innertube_context_client_version\":\"",
    "client.version=",
];

struct Site {
    client: &'static YouTubeClient,
    worker_url: &'static str,
    live: OnceLock<String>,
    failed_at: Mutex<Option<Instant>>,
}

impl Site {
    const fn new(client: &'static YouTubeClient, worker_url: &'static str) -> Self {
        Self {
            client,
            worker_url,
            live: OnceLock::new(),
            failed_at: Mutex::const_new(None),
        }
    }

    async fn read(&self) {
        // Held across the download, so callers arriving together share it.
        let mut failed_at = self.failed_at.lock().await;
        if self.live.get().is_some() || failed_at.is_some_and(|at| at.elapsed() < RETRY_AFTER) {
            return;
        }
        match self.download().await {
            Some(version) => {
                info!(client = self.client.name, %version, "Read the live client version");
                let _ = self.live.set(version);
            }
            None => {
                debug!(
                    client = self.client.name,
                    "Live client version unavailable; keeping the pinned one"
                );
                *failed_at = Some(Instant::now());
            }
        }
    }

    async fn download(&self) -> Option<String> {
        let response = crate::api::http::shared_client()
            .get(self.worker_url)
            .header("User-Agent", self.client.user_agent)
            .timeout(READ_TIMEOUT)
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        parse(&response.text().await.ok()?, self.client.name)
    }
}

static SITES: [Site; 3] = [
    Site::new(&WEB, "https://www.youtube.com/sw.js"),
    Site::new(&MWEB, "https://m.youtube.com/sw.js"),
    Site::new(&WEB_REMIX, "https://music.youtube.com/sw.js"),
];

fn site(client: &YouTubeClient) -> Option<&'static Site> {
    SITES.iter().find(|site| site.client.name == client.name)
}

/// The version `client` is sent with right now.
#[must_use]
pub fn current(client: &YouTubeClient) -> &'static str {
    site(client)
        .and_then(|site| site.live.get())
        .map_or(client.version, String::as_str)
}

/// Read `client`'s live version in the background, so an ordinary request never
/// waits for it.
pub fn read_soon(client: &YouTubeClient) {
    if let Some(site) = site(client)
        && site.live.get().is_none()
        && site.failed_at.try_lock().is_ok()
    {
        tokio::spawn(site.read());
    }
}

/// Wait for `client`'s live version, or for the read to fail.
pub async fn ready(client: &YouTubeClient) {
    if let Some(site) = site(client) {
        site.read().await;
    }
}

/// The version a service worker names, unless it belongs to another client, which
/// is what a redirect to another site's worker looks like.
fn parse(worker: &str, client_name: &str) -> Option<String> {
    if value_after(worker, NAME_KEY).is_some_and(|name| name.split('"').next() != Some(client_name))
    {
        return None;
    }
    VERSION_KEYS.iter().find_map(|key| {
        let rest = value_after(worker, key)?;
        let end = rest
            .find(|c: char| !c.is_ascii_digit() && c != '.')
            .unwrap_or(rest.len());
        let version = &rest[..end];
        (version.len() <= 32 && version.starts_with(|c: char| c.is_ascii_digit()))
            .then(|| version.to_string())
    })
}

fn value_after<'a>(text: &'a str, key: &str) -> Option<&'a str> {
    text.find(key).map(|at| &text[at + key.len()..])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::innertube::core::clients::VISIONOS;

    fn worker(name: &str, version: &str) -> String {
        format!(
            r#"self.ytcfg={{"INNERTUBE_CLIENT_NAME":"{name}","INNERTUBE_CONTEXT_CLIENT_VERSION":"{version}"}}"#
        )
    }

    #[test]
    fn reads_each_form_a_worker_has_used() {
        for body in [
            worker("WEB", "2.20991231.01.00"),
            r#"{"innertube_context_client_version":"2.20991231.01.00"}"#.to_string(),
            "...&client.version=2.20991231.01.00&c=WEB".to_string(),
        ] {
            assert_eq!(parse(&body, "WEB").as_deref(), Some("2.20991231.01.00"));
        }
        assert_eq!(parse("<html>consent</html>", "WEB"), None);
        assert_eq!(parse(&worker("WEB", "beta"), "WEB"), None);
    }

    #[test]
    fn another_clients_worker_is_refused() {
        let music = worker("WEB_REMIX", "1.20991231.01.00");
        assert_eq!(
            parse(&music, "WEB_REMIX").as_deref(),
            Some("1.20991231.01.00")
        );
        assert_eq!(parse(&music, "WEB"), None);
        assert_eq!(parse(&music, "MWEB"), None);
    }

    #[test]
    fn other_clients_keep_their_pinned_version() {
        assert!(site(&VISIONOS).is_none());
        assert_eq!(current(&VISIONOS), VISIONOS.version);
    }
}
