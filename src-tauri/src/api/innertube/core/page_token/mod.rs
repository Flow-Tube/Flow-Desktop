//! PO tokens minted from a `YouTube` home page's own attestation challenge.
//!
//! googlevideo attests a whole SABR session that carries one. A token from the
//! separate `Waa/Create` challenge ([`super::webview_pot`]) stays pending there,
//! and the session is cut at about a minute.
//!
//! The challenge only yields a minter on the site that served it, so it runs in a
//! hidden web view on that site: `youtube.com` for WEB, `m.youtube.com` for MWEB.
//! One web view per site serves every video until its token source expires or
//! nobody has asked for a while. The token belongs to the visitor the page was
//! served for, which its player request and SABR session must present.
//!
//! Ported from Flow for Android's `PagePoToken`.

mod bootstrap;
mod minter;

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use tokio::sync::Mutex;
use tracing::{debug, info, warn};

use bootstrap::{Binding, PageBootstrap};
use minter::Minter;

pub use minter::close_for_exit;

/// A cold mint opens a web view, downloads the page and runs the challenge.
const MINT_TIMEOUT: Duration = Duration::from_secs(20);
/// Renewed this long before the token source expires.
const EXPIRY_MARGIN: Duration = Duration::from_mins(10);
/// A web view nobody asked this long is closed to free its memory.
const IDLE_LIMIT: Duration = Duration::from_mins(15);

/// One `YouTube` site whose home page carries a challenge for its own web client.
struct Surface {
    client_name: &'static str,
    origin: &'static str,
    home_url: &'static str,
    cookie: &'static str,
    watch_config: &'static str,
    live: Mutex<Option<LivePage>>,
    discarded: AtomicBool,
}

struct LivePage {
    minter: Minter,
    boot: PageBootstrap,
    expires_at: Instant,
    last_used: Instant,
}

static WEB: Surface = Surface {
    client_name: "WEB",
    origin: "https://www.youtube.com",
    home_url: "https://www.youtube.com/?app=desktop&persist_app=1",
    cookie: "PREF=hl=en&gl=US&app=desktop; SOCS=CAE=",
    watch_config: "WEB_PLAYER_CONTEXT_CONFIG_ID_KEVLAR_WATCH",
    live: Mutex::const_new(None),
    discarded: AtomicBool::new(false),
};

static MWEB: Surface = Surface {
    client_name: "MWEB",
    origin: "https://m.youtube.com",
    home_url: "https://m.youtube.com/?app=m&persist_app=1",
    cookie: "PREF=hl=en&gl=US&app=m; SOCS=CAE=",
    watch_config: "WEB_PLAYER_CONTEXT_CONFIG_ID_MWEB_WATCH",
    live: Mutex::const_new(None),
    discarded: AtomicBool::new(false),
};

fn surface(client_name: &str) -> Option<&'static Surface> {
    [&WEB, &MWEB]
        .into_iter()
        .find(|surface| surface.client_name == client_name)
}

/// A token and the visitor its player request must present.
#[derive(Clone)]
pub struct PageToken {
    pub po_token: String,
    pub visitor_data: String,
}

/// The site `client_name` belongs to, as its requests name it.
#[must_use]
pub fn origin(client_name: &str) -> &'static str {
    surface(client_name).map_or("https://www.youtube.com", |surface| surface.origin)
}

/// A token for `video_id` as `client_name`, or None for a client no home page is
/// served as, without a GUI, or when the page or its challenge failed.
pub async fn mint(client_name: &str, video_id: &str) -> Option<PageToken> {
    let surface = surface(client_name)?;
    if !minter::can_open() {
        return None;
    }
    let video_id = video_id.to_owned();
    // On its own task, so a caller that stops waiting doesn't throw away a web
    // view that is nearly ready for the next video.
    let minting = tokio::spawn(async move { surface.mint(&video_id).await });
    match tokio::time::timeout(MINT_TIMEOUT, minting).await {
        Ok(Ok(Ok(token))) => Some(token),
        Ok(Ok(Err(reason))) => {
            warn!(
                client = surface.client_name,
                reason, "Page token unavailable"
            );
            None
        }
        Ok(Err(_)) | Err(_) => {
            warn!(client = surface.client_name, "Page token timed out");
            None
        }
    }
}

/// The next [`mint`] for `client_name` starts from a new page, for a visitor
/// `YouTube` has walled.
pub fn discard(client_name: &str) {
    if let Some(surface) = surface(client_name) {
        surface.discarded.store(true, Ordering::SeqCst);
    }
}

impl Surface {
    async fn mint(&'static self, video_id: &str) -> Result<PageToken, &'static str> {
        let mut live = self.live.lock().await;
        let reusable = !self.discarded.swap(false, Ordering::SeqCst)
            && live
                .as_ref()
                .is_some_and(|page| page.expires_at > Instant::now());
        if reusable && let Some(page) = live.as_mut() {
            match page.token(video_id).await {
                Ok(token) => return Ok(token),
                // The web process can be gone by now; a new one is opened below.
                Err(reason) => debug!(client = self.client_name, reason, "Reopening the page"),
            }
        }
        // Closed before the next one opens.
        drop(live.take());
        let mut page = self.open().await?;
        let token = page.token(video_id).await?;
        self.close_when_idle(page.minter.id());
        *live = Some(page);
        Ok(token)
    }

    async fn open(&self) -> Result<LivePage, &'static str> {
        let started = Instant::now();
        let minter = Minter::open(self.origin).await?;
        let user_agent = minter.user_agent().await?;
        let html = self
            .fetch(self.home_url, &user_agent)
            .await
            .ok_or("home page unavailable")?;
        let boot = PageBootstrap::parse(&html, self.client_name, self.watch_config)?;
        let interpreter = match &boot.interpreter {
            bootstrap::Interpreter::Inline(script) => script.clone(),
            bootstrap::Interpreter::Url(url) => {
                if !is_google_script(url) {
                    return Err("unexpected interpreter address");
                }
                self.fetch(url, &user_agent)
                    .await
                    .ok_or("interpreter unavailable")?
            }
        };
        let ttl = minter.start(&boot, &interpreter).await?;
        info!(
            client = self.client_name,
            elapsed_ms = started.elapsed().as_millis(),
            ttl_s = ttl.as_secs(),
            "Page token source ready"
        );
        let now = Instant::now();
        Ok(LivePage {
            minter,
            boot,
            expires_at: now + ttl.saturating_sub(EXPIRY_MARGIN),
            last_used: now,
        })
    }

    async fn fetch(&self, url: &str, user_agent: &str) -> Option<String> {
        let mut request = crate::api::http::shared_client()
            .get(url)
            .header("User-Agent", user_agent)
            .header("Accept-Language", "en-US");
        if url == self.home_url {
            request = request.header("Cookie", self.cookie);
        }
        let response = request.send().await.ok()?;
        if !response.status().is_success() {
            debug!(client = self.client_name, status = %response.status(), "Page fetch refused");
            return None;
        }
        response.text().await.ok()
    }

    fn close_when_idle(&'static self, id: u64) {
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_mins(1)).await;
                let mut live = self.live.lock().await;
                match live.as_ref() {
                    Some(page) if page.minter.id() == id => {
                        if page.last_used.elapsed() >= IDLE_LIMIT {
                            debug!(client = self.client_name, "Closing the idle page");
                            live.take();
                            return;
                        }
                    }
                    // Replaced by a newer page, which has its own watch.
                    _ => return,
                }
            }
        });
    }
}

impl LivePage {
    async fn token(&mut self, video_id: &str) -> Result<PageToken, &'static str> {
        let identifier = match self.boot.binding {
            Binding::Content => video_id,
            Binding::Session => &self.boot.visitor_data,
        };
        let po_token = self.minter.mint(identifier).await?;
        self.last_used = Instant::now();
        Ok(PageToken {
            po_token,
            visitor_data: self.boot.visitor_data.clone(),
        })
    }
}

/// The page names the script it wants run, so only Google's own hosts are asked.
fn is_google_script(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str().is_some_and(|host| {
                ["google.com", "gstatic.com", "youtube.com"]
                    .iter()
                    .any(|site| host == *site || host.ends_with(&format!(".{site}")))
            })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_web_clients_have_a_page() {
        assert!(surface("WEB").is_some());
        assert_eq!(
            surface("MWEB").map(|s| s.origin),
            Some("https://m.youtube.com")
        );
        assert!(surface("WEB_REMIX").is_none());
        assert!(surface("VISIONOS").is_none());
    }

    #[tokio::test]
    async fn without_a_gui_there_is_no_page_token() {
        assert!(mint("WEB", "video").await.is_none());
    }

    #[test]
    fn the_interpreter_comes_from_google_only() {
        assert!(is_google_script("https://www.google.com/js/th/vm.js"));
        assert!(!is_google_script("http://www.google.com/js/th/vm.js"));
        assert!(!is_google_script("https://notgoogle.com/vm.js"));
        assert!(!is_google_script("https://google.com.evil.test/vm.js"));
    }
}
