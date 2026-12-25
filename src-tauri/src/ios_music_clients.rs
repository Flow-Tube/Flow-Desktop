//! Which `YouTube` client a song's link came from, and which clients' links do not play right now.
//!
//! A client can answer with links googlevideo then refuses, after a VPN came on or off for instance. Asking
//! it again only brings the next dead link, so a client whose link failed is asked last for a while.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

const ASKED_LAST_FOR: Duration = Duration::from_secs(10 * 60);
/// Songs whose client is remembered; an old one is of no use any more.
const MAX_SONGS: usize = 64;

#[derive(Default)]
struct Clients {
    by_song: HashMap<String, String>,
    failed: HashMap<String, Instant>,
}

fn clients() -> MutexGuard<'static, Clients> {
    static CLIENTS: OnceLock<Mutex<Clients>> = OnceLock::new();
    CLIENTS.get_or_init(Mutex::default).lock().unwrap_or_else(PoisonError::into_inner)
}

/// A client gave a playable answer for this song.
pub fn note_client(video_id: &str, client: &str) {
    let mut clients = clients();
    if clients.by_song.len() >= MAX_SONGS {
        clients.by_song.clear();
    }
    clients.by_song.insert(video_id.to_string(), client.to_string());
}

/// `ladder` with the clients whose links failed lately at its end, otherwise in its own order.
pub fn failed_last<T>(ladder: Vec<T>, name: impl Fn(&T) -> &str) -> Vec<T> {
    let clients = clients();
    let has_failed = |client: &T| clients.failed.get(name(client)).is_some_and(|at| at.elapsed() < ASKED_LAST_FOR);
    let (failed, working): (Vec<T>, Vec<T>) = ladder.into_iter().partition(has_failed);
    working.into_iter().chain(failed).collect()
}

fn note_failure(video_id: &str) {
    let mut clients = clients();
    if let Some(client) = clients.by_song.get(video_id).cloned() {
        tracing::warn!(client, "music link did not play; asking this client last for a while");
        clients.failed.insert(client, Instant::now());
    }
}

/// The link last given for this song did not play.
#[tauri::command]
pub fn ios_music_link_failed(video_id: String) {
    note_failure(&video_id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_client_whose_link_failed_is_asked_last() {
        let ladder = || vec!["test-a", "test-b", "test-c"];
        assert_eq!(failed_last(ladder(), |client| client), ladder());
        note_client("song", "test-a");
        note_failure("another song");
        assert_eq!(failed_last(ladder(), |client| client), ladder());
        note_failure("song");
        assert_eq!(failed_last(ladder(), |client| client), ["test-b", "test-c", "test-a"]);
    }
}
