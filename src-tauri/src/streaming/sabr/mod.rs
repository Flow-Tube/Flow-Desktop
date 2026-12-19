//! SABR (Server Adaptive Bit Rate) streaming engine.
//!
//! YouTube is migrating playback away from direct media URLs / DASH / HLS toward
//! SABR, where the client POSTs a protobuf `VideoPlaybackAbrRequest` and the
//! server streams back media wrapped in UMP (Universal Media Protocol) frames.
//! This module implements that protocol in Rust, behind the local media proxy,
//! and exposes plain local HTTP endpoints (a DASH manifest + init/segment URLs)
//! that the existing dash.js-based player can consume without knowing SABR exists.
//!
//! Layering (bottom-up):
//!   - `pb`       — minimal protobuf wire codec (no protoc/prost dependency)
//!   - `ump`      — UMP varint + streaming frame parser
//!   - `messages` — typed SABR request/response messages
//!   - `errors`   — error taxonomy + retry/reload classification
//!   - `index`    — a format's segment index (`sidx` / `Cues`)
//!   - `media`    — the media held per format, and what to ask for next
//!   - `session`  — request building and answer handling, without I/O
//!   - `engine`   — the network loop, and byte-range reads for the proxy

pub mod engine;
pub mod errors;
pub mod index;
pub mod media;
pub mod messages;
pub mod pb;
pub mod session;
pub mod ump;

pub use errors::{SabrError, SabrResult};

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

use futures_util::future::BoxFuture;

use crate::api::innertube::core::{clients, page_token};
use crate::models::video::{AudioTrack, StreamVariant};
use engine::SabrEngine;

/// One of a player response's adaptive formats, as a SABR session addresses it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SabrFormat {
    pub itag: i32,
    pub last_modified: u64,
    pub xtags: Option<String>,
    pub mime_type: String,
    pub width: u64,
    pub height: u64,
    pub approx_duration_ms: u64,
    pub is_audio: bool,
    pub audio_is_default: bool,
    /// Bytes before the first segment: the init data and the index.
    pub head_len: u64,
    /// Bytes in the whole file.
    pub content_length: u64,
}

impl SabrFormat {
    /// The same encode of the same track, whichever response it came in.
    #[must_use]
    pub fn same_file(&self, other: &Self) -> bool {
        (self.itag, self.last_modified, self.content_length)
            == (other.itag, other.last_modified, other.content_length)
            && self.xtags == other.xtags
    }
}

/// Stands before a format's number in a [`SabrSessionDescriptor`]'s choices.
pub const FORMAT_ADDRESS: &str = "sabr:";

// Immutable inputs needed to drive a SABR session, assembled by extraction.
#[derive(Debug, Clone)]
pub struct SabrSessionDescriptor {
    pub video_id: String,
    pub server_abr_streaming_url: String,
    pub visitor_data: Option<String>,
    pub po_token: Option<String>,
    // Base64-decoded `videoPlaybackUstreamerConfig`.
    pub ustreamer_config: Vec<u8>,
    pub client_profile: ClientProfile,
    pub formats: Vec<SabrFormat>,
    /// What the player can choose from. Each `local_url` is a [`FORMAT_ADDRESS`] with the place
    /// of its format in `formats`, until the session has an address of its own.
    pub variants: Vec<StreamVariant>,
    pub audio_tracks: Vec<AudioTrack>,
}

/// Decodes standard or URL-safe base64, padded or not.
#[must_use]
pub fn decode_b64_loose(input: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    let normalized = input.replace('-', "+").replace('_', "/");
    base64::engine::general_purpose::STANDARD_NO_PAD
        .decode(normalized.trim_end_matches('='))
        .ok()
}

// The InnerTube client identity that produced the player response, echoed back
// in SABR requests so the server keeps serving the same session.
#[derive(Debug, Clone)]
pub struct ClientProfile {
    pub name: &'static str,
    /// The site whose page the client's requests come from.
    pub origin: &'static str,
    pub client_name_id: i32,
    pub client_version: String,
    pub user_agent: String,
    pub device_make: String,
    pub device_model: String,
    pub os_name: String,
    pub os_version: String,
}

impl ClientProfile {
    /// Derive the SABR identity from the registry entry of the client whose player
    /// response opened the session, so the two can never disagree.
    #[must_use]
    pub fn from_client(client: &clients::YouTubeClient) -> Self {
        Self {
            name: client.name,
            origin: page_token::origin(client.name),
            client_name_id: client.client_name_id(),
            client_version: client.current_version().to_string(),
            user_agent: client.user_agent.to_string(),
            device_make: client.device_make.unwrap_or_default().to_string(),
            device_model: client.device_model.unwrap_or_default().to_string(),
            os_name: client.os_name.unwrap_or_default().to_string(),
            os_version: client.os_version.unwrap_or_default().to_string(),
        }
    }

    #[cfg(test)]
    pub fn web() -> Self {
        Self::from_client(&clients::WEB)
    }
}

const IDLE_TTL: Duration = Duration::from_secs(10 * 60);
const MAX_ACTIVE: usize = 4;
const MAX_PREPARED: usize = 32;

struct Entry {
    descriptor: SabrSessionDescriptor,
    /// Running once the player has read something; a session left idle is started again.
    engine: Option<Arc<SabrEngine>>,
    used: Instant,
}

impl Entry {
    fn stop(&mut self) {
        if let Some(engine) = self.engine.take() {
            engine.cancel();
        }
    }
}

/// What a session asks for when the server refuses to go on with it.
#[derive(Debug, Clone)]
pub struct Renewal {
    pub video_id: String,
    pub client_name: &'static str,
    /// The token was refused, so the next one has to come from a new page.
    pub new_page: bool,
}

/// A new player response for a session, as the same client, or `None` when it can't be had.
pub type SabrRenewer =
    Arc<dyn Fn(Renewal) -> BoxFuture<'static, Option<SabrSessionDescriptor>> + Send + Sync>;

/// Owns the SABR sessions. Preparing one costs nothing: it only starts asking `YouTube` for media
/// once the player reads from it.
#[derive(Clone, Default)]
pub struct SabrSessionManager {
    entries: Arc<Mutex<HashMap<String, Entry>>>,
    renewer: Arc<OnceLock<SabrRenewer>>,
}

impl SabrSessionManager {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_renewer(&self, renewer: SabrRenewer) {
        let _ = self.renewer.set(renewer);
    }

    fn entries(&self) -> MutexGuard<'_, HashMap<String, Entry>> {
        self.entries.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Registers a session and returns its id. The same video with the same formats keeps its
    /// id: the player may resolve a stream twice, and its first media URLs stay valid.
    pub fn prepare(&self, descriptor: SabrSessionDescriptor) -> String {
        let mut entries = self.entries();
        let known = entries.iter_mut().find(|(_, entry)| {
            entry.descriptor.video_id == descriptor.video_id
                && entry.descriptor.formats == descriptor.formats
        });
        if let Some((id, entry)) = known {
            // A running session keeps what it opened with. One that failed starts over.
            if entry.engine.as_ref().is_none_or(|e| e.has_failed()) {
                entry.stop();
                entry.descriptor = descriptor;
            }
            entry.used = Instant::now();
            return id.clone();
        }
        if entries.len() >= MAX_PREPARED {
            drop_oldest(&mut entries);
        }
        // Unguessable, so a web page can't read what is playing from the local server.
        let id = uuid::Uuid::new_v4().to_string();
        entries.insert(
            id.clone(),
            Entry {
                descriptor,
                engine: None,
                used: Instant::now(),
            },
        );
        id
    }

    /// The running session behind `id`, started on its first read.
    #[must_use]
    pub fn activate(&self, id: &str) -> Option<Arc<SabrEngine>> {
        let mut entries = self.entries();
        let entry = entries.get_mut(id)?;
        entry.used = Instant::now();
        if let Some(engine) = &entry.engine {
            return Some(engine.clone());
        }
        let engine = SabrEngine::start(
            id.to_string(),
            &entry.descriptor,
            self.renewer.get().cloned(),
        );
        entry.engine = Some(engine.clone());
        let running = entries.values().filter(|e| e.engine.is_some()).count();
        if running > MAX_ACTIVE {
            let oldest = entries
                .values_mut()
                .filter(|e| e.engine.is_some())
                .min_by_key(|e| e.used);
            if let Some(oldest) = oldest {
                oldest.stop();
            }
        }
        Some(engine)
    }

    /// Drops every session of `video_id`. A refresh asks for fresh links
    /// because the old ones stopped working, and `prepare` would otherwise hand
    /// back the session built on them.
    pub fn discard_video(&self, video_id: &str) {
        self.entries().retain(|_, entry| {
            let keep = entry.descriptor.video_id != video_id;
            if !keep {
                entry.stop();
            }
            keep
        });
    }

    /// Stops sessions nobody has read lately, which frees their buffers. A session renews its own
    /// links, so it has no other end: a fixed life cut off every video still playing then.
    pub(crate) fn stop_idle(&self) {
        for entry in self.entries().values_mut() {
            if entry.used.elapsed() > IDLE_TTL {
                entry.stop();
            }
        }
    }
}

fn drop_oldest(entries: &mut HashMap<String, Entry>) {
    let oldest = entries
        .iter()
        .min_by_key(|(_, entry)| (entry.engine.is_some(), entry.used))
        .map(|(id, _)| id.clone());
    if let Some(mut entry) = oldest.and_then(|id| entries.remove(&id)) {
        entry.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::session::tests::descriptor;
    use super::*;

    fn video(video_id: &str) -> SabrSessionDescriptor {
        SabrSessionDescriptor {
            video_id: video_id.into(),
            ..descriptor()
        }
    }

    #[test]
    fn b64_loose_handles_urlsafe_and_padding() {
        assert_eq!(decode_b64_loose("aGk=").unwrap(), b"hi");
        assert_eq!(decode_b64_loose("aGk").unwrap(), b"hi");
        assert_eq!(decode_b64_loose("-_8").unwrap(), [0xFB, 0xFF]);
    }

    #[test]
    fn a_refresh_gets_a_new_session() {
        let manager = SabrSessionManager::new();
        let first = manager.prepare(video("video"));
        assert_eq!(manager.prepare(video("video")), first);
        let other = manager.prepare(video("other"));
        manager.discard_video("video");
        assert_ne!(manager.prepare(video("video")), first);
        assert_eq!(manager.prepare(video("other")), other);
    }

    #[test]
    fn a_second_resolve_replaces_the_links_but_not_the_address() {
        let manager = SabrSessionManager::new();
        let id = manager.prepare(video("video"));
        let mut fresh = video("video");
        fresh.ustreamer_config = vec![9];
        assert_eq!(manager.prepare(fresh), id);
        assert_eq!(manager.entries()[&id].descriptor.ustreamer_config, [9]);

        let mut other_formats = video("video");
        other_formats.formats.pop();
        assert_ne!(manager.prepare(other_formats), id);
    }

    #[tokio::test]
    async fn a_running_session_keeps_its_links_and_stops_when_idle() {
        let manager = SabrSessionManager::new();
        let id = manager.prepare(video("video"));
        assert!(manager.activate("unknown").is_none());
        let engine = manager.activate(&id).unwrap();
        assert!(Arc::ptr_eq(&engine, &manager.activate(&id).unwrap()));
        let mut fresh = video("video");
        fresh.ustreamer_config = vec![9];
        manager.prepare(fresh);
        assert_ne!(manager.entries()[&id].descriptor.ustreamer_config, [9]);

        let long_ago = Instant::now().checked_sub(2 * IDLE_TTL);
        if let Some(long_ago) = long_ago {
            manager.entries().get_mut(&id).unwrap().used = long_ago;
            manager.stop_idle();
            assert!(manager.entries()[&id].engine.is_none());
            assert!(manager.activate(&id).is_some(), "it starts again when read");
        }
    }

    #[tokio::test]
    async fn only_a_few_sessions_run_at_once() {
        let manager = SabrSessionManager::new();
        for n in 0..=MAX_ACTIVE {
            let id = manager.prepare(video(&format!("video{n}")));
            assert!(manager.activate(&id).is_some());
        }
        let running = |manager: &SabrSessionManager| {
            let entries = manager.entries();
            entries.values().filter(|e| e.engine.is_some()).count()
        };
        assert_eq!(running(&manager), MAX_ACTIVE);
        for n in 0..2 * MAX_PREPARED {
            manager.prepare(video(&format!("more{n}")));
        }
        assert_eq!(manager.entries().len(), MAX_PREPARED);
        assert_eq!(running(&manager), MAX_ACTIVE);
    }
}
