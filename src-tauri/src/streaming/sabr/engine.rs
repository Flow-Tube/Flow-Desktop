//! The network side of a SABR session: posts requests while the player needs media, feeds the
//! answers to [`SabrSession`] and serves the player byte ranges out of it.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures_util::StreamExt;
use tokio::sync::Notify;
use tokio::time::{Instant, sleep, timeout, timeout_at};
use tracing::{debug, info, warn};

use super::media::Plan;
use super::session::SabrSession;
use super::ump::UmpParser;
use super::{SabrError, SabrFormat, SabrResult, SabrSessionDescriptor, decode_b64_loose};

/// How long a read waits. Under the 20 s after which dash.js gives up on a request by itself.
const READ_WAIT: Duration = Duration::from_secs(18);
/// dash.js asks for both tracks within a few milliseconds; one request then serves them.
const GATHER: Duration = Duration::from_millis(40);
/// The server ends an answer by itself, so silence this long means a dead connection.
const ANSWER_IDLE: Duration = Duration::from_secs(10);
/// The longest wait the server may ask for.
const MAX_BACKOFF: Duration = Duration::from_secs(10);
const MAX_RETRIES: u32 = 5;
/// Answers in a row without media before the session counts as stuck.
const MAX_EMPTY_ANSWERS: u32 = 6;

// How many times we re-mint the PO token and retry when the server escalates to
// ATTESTATION_REQUIRED before giving up on the session.
const MAX_ATTESTATION_REFRESHES: u32 = 3;

/// The web clients whose SABR sessions take Flow's own `BotGuard` token. When that token can't be
/// refreshed, every one of their sessions stops at the same minute.
const WEB_SABR_CLIENTS: [&str; 2] = ["MWEB", "WEB"];

/// Attestation ran out with no way to renew it, so a retry under the same web clients stops at the
/// same point. They go last for a while and the next resolve tries the direct clients first.
fn bench_web_sabr_clients(session_id: &str) {
    info!(session = %session_id, "SABR attestation can't be renewed; trying the web clients last for a while");
    for client in WEB_SABR_CLIENTS {
        crate::api::innertube::core::gate_tracker::gate(client);
    }
}

/// Bytes of a part, from where the read starts to the end of the part.
pub struct Chunk {
    part: Arc<Vec<u8>>,
    skip: usize,
}

impl Chunk {
    #[must_use]
    pub fn bytes(&self) -> &[u8] {
        &self.part[self.skip..]
    }
}

pub struct SabrEngine {
    session_id: String,
    descriptor: SabrSessionDescriptor,
    client: reqwest::Client,
    session: Mutex<SabrSession>,
    error: Mutex<Option<SabrError>>,
    arrived: Notify,
    wanted: Notify,
    cancelled: AtomicBool,
}

/// A read that is waiting, withdrawn when the player gives up on it.
struct Waiting<'a> {
    engine: &'a SabrEngine,
    id: u64,
}

impl Drop for Waiting<'_> {
    fn drop(&mut self) {
        self.engine.session().media.withdraw(self.id);
    }
}

impl SabrEngine {
    /// Opens the session's network loop, which idles until something is read.
    pub fn start(session_id: String, descriptor: SabrSessionDescriptor) -> Arc<Self> {
        let client = crate::api::app_proxy::with_app_network(reqwest::Client::builder())
            .pool_idle_timeout(Duration::from_secs(60))
            .connect_timeout(ANSWER_IDLE)
            .build()
            .unwrap_or_default();
        let engine = Arc::new(Self {
            session: Mutex::new(SabrSession::new(&descriptor)),
            session_id,
            descriptor,
            client,
            error: Mutex::new(None),
            arrived: Notify::new(),
            wanted: Notify::new(),
            cancelled: AtomicBool::new(false),
        });
        tokio::spawn(engine.clone().run());
        engine
    }

    fn session(&self) -> MutexGuard<'_, SabrSession> {
        self.session.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn error(&self) -> Option<SabrError> {
        self.error
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// The format a media URL's number stands for.
    pub fn format(&self, at: usize) -> Option<&SabrFormat> {
        self.descriptor.formats.get(at)
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        self.wanted.notify_one();
        self.arrived.notify_waiters();
    }

    /// The session ended on an error, so a new resolve must start a session of its own.
    pub fn has_failed(&self) -> bool {
        self.error().is_some()
    }

    // --- the player's side ----------------------------------------------------

    /// The bytes of `format` from `offset` to the end of the part that holds it, waiting for
    /// them to arrive. `None` past the end of the file.
    ///
    /// # Errors
    /// When the session ended, or the bytes didn't arrive in time.
    pub async fn read(&self, format: usize, offset: u64) -> SabrResult<Option<Chunk>> {
        let deadline = Instant::now() + READ_WAIT;
        let mut waiting: Option<Waiting> = None;
        loop {
            let arrived = self.arrived.notified();
            tokio::pin!(arrived);
            arrived.as_mut().enable();
            {
                let mut session = self.session();
                let Some(part) = session.media.part_at(format, offset) else {
                    return Ok(None);
                };
                if let Some((part, skip)) = session.media.take(format, part, offset) {
                    drop(session);
                    self.wanted.notify_one();
                    return Ok(Some(Chunk { part, skip }));
                }
                // Once the head is in, the same read waits for its segment.
                if let Some(waiting) = &waiting {
                    session.media.redirect(waiting.id, part);
                } else {
                    let id = session.media.demand(format, part);
                    waiting = Some(Waiting { engine: self, id });
                }
            }
            if let Some(error) = self.error() {
                return Err(error);
            }
            if self.cancelled.load(Ordering::SeqCst) {
                return Err(SabrError::Cancelled);
            }
            self.wanted.notify_one();
            if timeout_at(deadline, arrived).await.is_err() {
                return Err(SabrError::SegmentTimeout);
            }
        }
    }

    // --- the server's side ----------------------------------------------------

    async fn run(self: Arc<Self>) {
        info!(session = %self.session_id, video = %self.descriptor.video_id, "sabr_session_created");
        let mut retries = 0;
        let mut empty_answers = 0;
        let mut attestation_refreshes = 0;

        while !self.cancelled.load(Ordering::SeqCst) {
            if self.session().media.plan().is_none() {
                self.wanted.notified().await;
                continue;
            }
            sleep(GATHER).await;
            let Some(plan) = self.session().media.plan() else {
                continue;
            };
            let error = match self.request(&plan).await {
                Ok(true) => {
                    retries = 0;
                    empty_answers = 0;
                    None
                }
                Ok(false) => {
                    empty_answers += 1;
                    (empty_answers >= MAX_EMPTY_ANSWERS).then_some(SabrError::BackoffExceeded)
                }
                // The server grants a short grace window then demands fresh attestation.
                Err(SabrError::AttestationRequired)
                    if attestation_refreshes < MAX_ATTESTATION_REFRESHES =>
                {
                    attestation_refreshes += 1;
                    let refreshed = self.refresh_po_token().await;
                    warn!(session = %self.session_id, attempt = attestation_refreshes, refreshed, "sabr_attestation_refresh");
                    (!refreshed).then_some(SabrError::AttestationRequired)
                }
                Err(error) if error.is_retryable() && retries < MAX_RETRIES => {
                    warn!(session = %self.session_id, %error, "sabr_retry");
                    sleep(Duration::from_millis(500 << retries)).await;
                    retries += 1;
                    None
                }
                Err(error) => Some(error),
            };
            if let Some(error) = error {
                self.fail(error);
                break;
            }
            let backoff = Duration::from_millis(self.session().take_backoff_ms());
            if !backoff.is_zero() {
                debug!(session = %self.session_id, ?backoff, "sabr_backoff");
                sleep(backoff.min(MAX_BACKOFF)).await;
            }
        }
        info!(session = %self.session_id, "sabr_session_finished");
    }

    fn fail(&self, error: SabrError) {
        warn!(session = %self.session_id, code = error.code(), %error, "sabr_error");
        if matches!(error, SabrError::AttestationRequired) {
            bench_web_sabr_clients(&self.session_id);
        }
        *self.error.lock().unwrap_or_else(PoisonError::into_inner) = Some(error);
        self.arrived.notify_waiters();
    }

    /// Asks for `plan` and stores the answer as it comes in. Whether it brought any media, or
    /// was cut short because the player moved elsewhere.
    async fn request(&self, plan: &Plan) -> SabrResult<bool> {
        let (url, body) = self.session().start_request(plan);
        debug!(session = %self.session_id, ?plan, "sabr_request_started");

        let mut request = self
            .client
            .post(&url)
            .header("User-Agent", &self.descriptor.client_profile.user_agent)
            .header("Content-Type", "application/x-protobuf")
            .header("Accept", "*/*")
            .header("Accept-Encoding", "identity")
            .header("Origin", "https://www.youtube.com")
            .header("Referer", "https://www.youtube.com/")
            .body(body);
        if let Some(visitor) = self.descriptor.visitor_data.as_deref()
            && !visitor.is_empty()
        {
            request = request.header("X-Goog-Visitor-Id", visitor);
        }
        let network = |error: reqwest::Error| SabrError::Network(error.without_url().to_string());
        let response = timeout(2 * ANSWER_IDLE, request.send())
            .await
            .map_err(|_| SabrError::RemoteReset)?
            .map_err(network)?;
        if !response.status().is_success() {
            return Err(SabrError::HttpStatus(response.status().as_u16()));
        }

        let mut parser = UmpParser::new();
        let mut stream = response.bytes_stream();
        let mut brought_media = false;
        loop {
            let chunk = tokio::select! {
                chunk = timeout(ANSWER_IDLE, stream.next()) => chunk.map_err(|_| SabrError::RemoteReset)?,
                () = self.wanted.notified() => {
                    if self.cancelled.load(Ordering::SeqCst) || self.session().media.outruns(plan) {
                        debug!(session = %self.session_id, "sabr_request_outrun");
                        return Ok(true);
                    }
                    continue;
                }
            };
            let Some(chunk) = chunk else {
                return Ok(brought_media);
            };
            parser.push(&chunk.map_err(network)?);
            let mut arrived = false;
            {
                let mut session = self.session();
                while let Some(part) = parser.next_part() {
                    arrived |= session.apply(&part)?;
                }
            }
            if arrived {
                brought_media = true;
                self.arrived.notify_waiters();
            }
        }
    }

    /// Mint a new PO token, bound to the video id like the one the session opened with, and
    /// install it for subsequent requests. Returns whether a token was obtained.
    async fn refresh_po_token(&self) -> bool {
        let token =
            crate::api::innertube::core::botguard::remint_po_token(&self.descriptor.video_id).await;
        let Some(token) = token.as_deref().and_then(decode_b64_loose) else {
            return false;
        };
        self.session().set_po_token(token);
        true
    }
}
