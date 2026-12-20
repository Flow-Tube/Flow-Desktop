//! The network side of a SABR session: posts requests while the player needs media, feeds the
//! answers to [`SabrSession`] and serves the player byte ranges out of it.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures_util::StreamExt;
use tokio::sync::Notify;
use tokio::time::{Instant, sleep, timeout, timeout_at};
use tracing::{debug, info, warn};

use super::errors::Remedy;
use super::media::Plan;
use super::session::SabrSession;
use super::ump::UmpParser;
use super::{Renewal, SabrError, SabrFormat, SabrRenewer, SabrResult, SabrSessionDescriptor};

/// How long a read waits while nothing comes in, and in all. On a slow line one 1080p segment
/// took 45 s, so a read goes on while bytes arrive. The player's own limit for a request
/// (`SABR_REQUEST_TIMEOUT_MS` in `sabrQuality.ts`) is above both.
const READ_SILENCE: Duration = Duration::from_secs(18);
const READ_WAIT: Duration = Duration::from_secs(60);
/// dash.js asks for both tracks within a few milliseconds; one request then serves them.
const GATHER: Duration = Duration::from_millis(40);
/// The server ends an answer by itself, so silence this long means a dead connection.
const ANSWER_IDLE: Duration = Duration::from_secs(10);
/// The longest wait the server may ask for.
const MAX_BACKOFF: Duration = Duration::from_secs(10);
/// The longest pause between tries while the connection is down.
const MAX_RETRY_PAUSE: Duration = Duration::from_secs(8);
/// Answers in a row without media before the session counts as stuck.
const MAX_EMPTY_ANSWERS: u32 = 6;
/// New player responses a session may ask for in a row (Flow for Android's limit), and how long
/// it has to play before it may ask again.
const MAX_RENEWALS: u32 = 2;
const RENEWALS_REFILL: Duration = Duration::from_secs(10 * 60);

/// Keeps a session YouTube refuses for good from asking for new player responses forever.
#[derive(Default)]
struct RenewalBudget {
    used: u32,
    last: Option<Instant>,
}

impl RenewalBudget {
    fn spend(&mut self, now: Instant) -> bool {
        if self
            .last
            .is_some_and(|last| now.duration_since(last) > RENEWALS_REFILL)
        {
            self.used = 0;
        }
        self.last = Some(now);
        self.used += 1;
        self.used <= MAX_RENEWALS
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
    video_id: String,
    client_name: &'static str,
    formats: Vec<SabrFormat>,
    renewer: Option<SabrRenewer>,
    client: reqwest::Client,
    session: Mutex<SabrSession>,
    /// When the server last sent anything.
    heard: Mutex<Instant>,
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
    pub fn start(
        session_id: String,
        descriptor: &SabrSessionDescriptor,
        renewer: Option<SabrRenewer>,
    ) -> Arc<Self> {
        let client = crate::api::app_proxy::with_app_network(reqwest::Client::builder())
            .pool_idle_timeout(Duration::from_secs(60))
            .connect_timeout(ANSWER_IDLE)
            .build()
            .unwrap_or_default();
        let engine = Arc::new(Self {
            session: Mutex::new(SabrSession::new(descriptor)),
            session_id,
            video_id: descriptor.video_id.clone(),
            client_name: descriptor.client_profile.name,
            formats: descriptor.formats.clone(),
            renewer,
            client,
            heard: Mutex::new(Instant::now()),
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

    fn heard(&self) -> MutexGuard<'_, Instant> {
        self.heard.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn error(&self) -> Option<SabrError> {
        self.error
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// The format a media URL's number stands for.
    pub fn format(&self, at: usize) -> Option<&SabrFormat> {
        self.formats.get(at)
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
        let asked = Instant::now();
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
            let limit = |heard: Instant| (asked.max(heard) + READ_SILENCE).min(asked + READ_WAIT);
            let deadline = limit(*self.heard());
            if timeout_at(deadline, arrived).await.is_err()
                && limit(*self.heard()) <= Instant::now()
            {
                return Err(SabrError::SegmentTimeout);
            }
        }
    }

    // --- the server's side ----------------------------------------------------

    async fn run(self: Arc<Self>) {
        info!(session = %self.session_id, video = %self.video_id, client = self.client_name, "sabr_session_created");
        let mut retries = 0;
        let mut empty_answers = 0;
        let mut renewals = RenewalBudget::default();

        while !self.cancelled.load(Ordering::SeqCst) {
            if self.session().media.plan().is_none() {
                self.wanted.notified().await;
                continue;
            }
            sleep(GATHER).await;
            let Some(plan) = self.session().media.plan() else {
                continue;
            };
            let failure = match self.request(&plan).await {
                Ok(true) => {
                    retries = 0;
                    empty_answers = 0;
                    None
                }
                Ok(false) => {
                    empty_answers += 1;
                    (empty_answers >= MAX_EMPTY_ANSWERS).then_some(SabrError::BackoffExceeded)
                }
                Err(error) => Some(error),
            };
            if let Some(error) = failure {
                warn!(session = %self.session_id, code = error.code(), %error, "sabr_error");
                match error.remedy() {
                    // Reads give up by themselves, so a connection that is down only pauses this.
                    Remedy::Retry => {
                        let pause = Duration::from_millis(500 << retries.min(4));
                        sleep(pause.min(MAX_RETRY_PAUSE)).await;
                        retries += 1;
                    }
                    Remedy::Renew { new_page }
                        if renewals.spend(Instant::now()) && self.renew(new_page).await =>
                    {
                        empty_answers = 0;
                    }
                    Remedy::Renew { .. } | Remedy::GiveUp => {
                        self.fail(error);
                        break;
                    }
                }
            }
            let backoff = Duration::from_millis(self.session().take_backoff_ms());
            if !backoff.is_zero() {
                debug!(session = %self.session_id, ?backoff, "sabr_backoff");
                sleep(backoff.min(MAX_BACKOFF)).await;
            }
        }
        info!(session = %self.session_id, "sabr_session_finished");
    }

    /// Goes on with a new player response. False when there is none, or none that has the files
    /// being played.
    async fn renew(&self, new_page: bool) -> bool {
        let Some(renewer) = &self.renewer else {
            return false;
        };
        let descriptor = renewer(Renewal {
            video_id: self.video_id.clone(),
            client_name: self.client_name,
            new_page,
        })
        .await;
        let renewed = descriptor.is_some_and(|descriptor| self.session().renew(&descriptor));
        info!(session = %self.session_id, new_page, renewed, "sabr_renewal");
        renewed
    }

    fn fail(&self, error: SabrError) {
        // Even a token from a new page was refused, so the next resolve tries this client last.
        if matches!(error, SabrError::AttestationRequired) {
            crate::api::innertube::core::gate_tracker::gate(self.client_name);
        }
        *self.error.lock().unwrap_or_else(PoisonError::into_inner) = Some(error);
        self.arrived.notify_waiters();
    }

    /// Asks for `plan` and stores the answer as it comes in. Whether it brought any media, or
    /// was cut short because the player moved elsewhere.
    async fn request(&self, plan: &Plan) -> SabrResult<bool> {
        let request = self.session().start_request(plan);
        debug!(session = %self.session_id, ?plan, "sabr_request_started");

        let mut post = self
            .client
            .post(&request.url)
            .header("User-Agent", &request.user_agent)
            .header("Content-Type", "application/x-protobuf")
            .header("Accept", "*/*")
            .header("Accept-Encoding", "identity")
            .header("Origin", request.origin)
            .header("Referer", format!("{}/", request.origin))
            .body(request.body);
        if let Some(visitor) = &request.visitor_data {
            post = post.header("X-Goog-Visitor-Id", visitor);
        }
        let network = |error: reqwest::Error| SabrError::Network(error.without_url().to_string());
        let response = timeout(2 * ANSWER_IDLE, post.send())
            .await
            .map_err(|_| SabrError::RemoteReset)?
            .map_err(network)?;
        if !response.status().is_success() {
            return Err(SabrError::HttpStatus(response.status().as_u16()));
        }

        let mut parser = UmpParser::new();
        let mut stream = response.bytes_stream();
        let mut brought_media = false;
        // Counted from the last bytes: the player asking again says nothing about the connection.
        let mut silent_until = Instant::now() + ANSWER_IDLE;
        loop {
            let chunk = tokio::select! {
                chunk = timeout_at(silent_until, stream.next()) => chunk.map_err(|_| SabrError::RemoteReset)?,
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
            let now = Instant::now();
            *self.heard() = now;
            silent_until = now + ANSWER_IDLE;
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
}

#[cfg(test)]
mod tests {
    use super::super::media::tests::{VIDEO, head, offset};
    use super::super::pb::PbWriter;
    use super::super::session::tests::descriptor;
    use super::super::ump;
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn part(part_type: u32, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        ump::write_varint(&mut out, part_type);
        ump::write_varint(&mut out, u32::try_from(data.len()).unwrap());
        out.extend(data);
        out
    }

    fn message(write: impl FnOnce(&mut PbWriter)) -> Vec<u8> {
        let mut writer = PbWriter::new();
        write(&mut writer);
        writer.into_bytes()
    }

    /// The video's head, or one of its segments, as the server sends it.
    fn media(segment: Option<usize>) -> Vec<u8> {
        let header = message(|w| {
            w.write_int32(1, 1);
            match segment {
                Some(at) => w.write_int64(6, i64::try_from(offset(at)).unwrap()),
                None => w.write_bool(8, true),
            }
            let format = &descriptor().formats[VIDEO];
            let id = super::super::messages::FormatId::new(format.itag, format.last_modified, None);
            w.write_message(13, &id.encode());
        });
        let bytes = segment.map_or_else(head, |at| vec![u8::try_from(at).unwrap(); 100]);
        [
            part(ump::MEDIA_HEADER, &header),
            part(ump::MEDIA, &[vec![1], bytes].concat()),
            part(ump::MEDIA_END, &[1]),
        ]
        .concat()
    }

    fn attestation_required() -> Vec<u8> {
        part(
            ump::STREAM_PROTECTION_STATUS,
            &message(|w| w.write_int32(1, 3)),
        )
    }

    /// Serves each answer once, in order, and the last one from then on.
    async fn serve(answers: Vec<(u16, Vec<u8>)>) -> SabrSessionDescriptor {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/videoplayback", listener.local_addr().unwrap());
        tokio::spawn(async move {
            for at in 0.. {
                let (status, body) = &answers[at.min(answers.len() - 1)];
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = vec![0; 8192];
                let _ = socket.read(&mut request).await.unwrap();
                let head = format!(
                    "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = socket.write_all(&[head.as_bytes(), body].concat()).await;
            }
        });
        SabrSessionDescriptor {
            server_abr_streaming_url: url,
            ..descriptor()
        }
    }

    /// Hands out `renewed` each time, and keeps what was asked for.
    fn renewer(renewed: SabrSessionDescriptor) -> (SabrRenewer, Arc<Mutex<Vec<Renewal>>>) {
        let asked = Arc::new(Mutex::new(Vec::new()));
        let log = asked.clone();
        let renewer: SabrRenewer = Arc::new(move |renewal| {
            log.lock().unwrap().push(renewal);
            let renewed = renewed.clone();
            Box::pin(async move { Some(renewed) })
        });
        (renewer, asked)
    }

    async fn first_segment(engine: &SabrEngine) -> SabrResult<Vec<u8>> {
        let chunk = engine.read(VIDEO, offset(0)).await?;
        Ok(chunk.expect("inside the file").bytes().to_vec())
    }

    #[tokio::test]
    async fn a_read_waits_for_its_bytes() {
        let wait = part(ump::NEXT_REQUEST_POLICY, &message(|w| w.write_int32(4, 5)));
        let descriptor = serve(vec![
            (200, wait),
            (503, Vec::new()),
            (200, [media(None), media(Some(0))].concat()),
        ])
        .await;
        let engine = SabrEngine::start("s".into(), &descriptor, None);
        assert_eq!(first_segment(&engine).await.unwrap(), [0; 100]);
        assert!(!engine.has_failed());
        engine.cancel();
    }

    #[tokio::test]
    async fn a_refused_token_is_replaced_from_a_new_page_and_playback_goes_on() {
        let good = serve(vec![(200, [media(None), media(Some(0))].concat())]).await;
        let (renewer, asked) = renewer(good);
        let refused = serve(vec![(200, attestation_required())]).await;
        let engine = SabrEngine::start("s".into(), &refused, Some(renewer));
        assert_eq!(first_segment(&engine).await.unwrap(), [0; 100]);
        engine.cancel();
        let asked = asked.lock().unwrap();
        assert_eq!(asked.len(), 1);
        assert!(asked[0].new_page);
        assert_eq!(asked[0].client_name, "WEB");
    }

    #[tokio::test]
    async fn a_session_refused_again_and_again_fails() {
        let refused = serve(vec![(403, Vec::new())]).await;
        let (renewer, asked) = renewer(refused.clone());
        let engine = SabrEngine::start("s".into(), &refused, Some(renewer));
        let error = first_segment(&engine).await.unwrap_err();
        assert!(matches!(error, SabrError::HttpStatus(403)));
        assert!(engine.has_failed());
        let asked = asked.lock().unwrap();
        assert_eq!(asked.len(), MAX_RENEWALS as usize);
        assert!(asked.iter().all(|renewal| !renewal.new_page));
    }

    #[tokio::test(start_paused = true)]
    async fn a_read_waits_for_as_long_as_bytes_come_in() {
        let engine = SabrEngine::start("s".into(), &descriptor(), None);
        engine.cancelled.store(true, Ordering::SeqCst);
        tokio::task::yield_now().await;
        engine.cancelled.store(false, Ordering::SeqCst);

        let silent = Instant::now();
        assert!(engine.read(VIDEO, 0).await.is_err());
        assert_eq!(silent.elapsed().as_secs(), READ_SILENCE.as_secs());

        let trickling = Instant::now();
        let feed = engine.clone();
        let trickle = tokio::spawn(async move {
            loop {
                sleep(Duration::from_secs(10)).await;
                *feed.heard() = Instant::now();
            }
        });
        assert!(engine.read(VIDEO, 0).await.is_err());
        assert_eq!(trickling.elapsed().as_secs(), READ_WAIT.as_secs());
        trickle.abort();
    }

    #[tokio::test]
    async fn a_silent_answer_is_dropped_even_while_the_player_keeps_asking() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let descriptor = SabrSessionDescriptor {
            server_abr_streaming_url: format!("http://{}/", listener.local_addr().unwrap()),
            ..descriptor()
        };
        let engine = SabrEngine::start("s".into(), &descriptor, None);
        let reader = engine.clone();
        let reads = tokio::spawn(async move {
            loop {
                let _ = reader.read(VIDEO, 0).await;
            }
        });
        let (mut silent, _) = listener.accept().await.unwrap();
        let head = b"HTTP/1.1 200 X\r\nContent-Length: 999\r\n\r\n";
        silent.write_all(head).await.unwrap();
        // A paused clock runs ahead of real sockets, so the answer has to be open first.
        sleep(Duration::from_millis(200)).await;
        tokio::time::pause();

        let asker = engine.clone();
        let asks = tokio::spawn(async move {
            loop {
                sleep(Duration::from_secs(4)).await;
                asker.wanted.notify_one();
            }
        });
        let next = timeout(Duration::from_secs(60), listener.accept()).await;
        assert!(next.is_ok(), "the silent answer was never dropped");
        asks.abort();
        reads.abort();
        engine.cancel();
    }

    #[tokio::test]
    async fn a_read_the_player_gave_up_on_asks_for_nothing() {
        let descriptor = serve(vec![(200, Vec::new())]).await;
        let engine = SabrEngine::start("s".into(), &descriptor, None);
        let read = engine.read(VIDEO, 0);
        assert!(timeout(Duration::from_millis(1), read).await.is_err());
        assert_eq!(engine.session().media.plan(), None);
        engine.cancel();
    }

    #[test]
    fn renewals_run_out_and_come_back_after_a_while() {
        let mut budget = RenewalBudget::default();
        let start = Instant::now();
        assert!(budget.spend(start));
        assert!(budget.spend(start));
        assert!(!budget.spend(start));
        assert!(budget.spend(start + RENEWALS_REFILL + Duration::from_secs(1)));
    }
}
