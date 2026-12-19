//! The members this device meets on the LAN (spec/live.md, Discovery): when it last met each one,
//! and where it reached each one last, kept across launches so a member that mDNS can't find
//! (multicast dropped by the Wi-Fi) can still be dialed, and so the last sync with each still
//! shows after a restart.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU16, Ordering};

use serde::Serialize;
use serde::de::DeserializeOwned;
use sqlx::SqlitePool;
use tauri::{AppHandle, Manager};
use tokio::net::TcpListener;
use tokio::sync::Notify;
use tokio::sync::futures::Notified;

use super::auto_sync::SyncTrigger;
use super::engine::now_ms;
use super::lan_sync::Met;
use super::service::sync_soon_for;
use crate::db::settings::{get_setting, set_setting};

const ADDRESSES: &str = "sync2_lan_addresses";
const LAST_MET: &str = "sync2_lan_met";
const PORT: &str = "sync2_lan_port";
/// The port a first launch tries, so a firewall rule for it works. Shared with the packaged
/// firewalld service and ufw profile.
pub const LINKED_PORT: u16 = 47900;
/// A member met this recently counts as on the same network.
const NEARBY_MS: i64 = 10 * 60 * 1000;

pub type Addresses = BTreeMap<String, (String, u16)>;
/// When this device last synced with each member, by `did`.
pub type Meetings = BTreeMap<String, i64>;

/// The port this device's LAN service listens on, 0 until it started.
static SERVICE_PORT: AtomicU16 = AtomicU16::new(0);

/// The port this device's LAN service listens on, which pairing over the LAN tells the other
/// device.
pub fn service_port() -> Option<u16> {
    Some(SERVICE_PORT.load(Ordering::Relaxed)).filter(|port| *port != 0)
}

#[derive(Default)]
pub struct LanPeers {
    /// Members met lately: a member that stops answering is dropped, so it isn't counted nearby.
    seen: Mutex<BTreeMap<String, i64>>,
    /// Every member's last meeting, which a member going quiet doesn't undo.
    last_met: Mutex<Meetings>,
    addresses: Mutex<Addresses>,
    reach: Notify,
}

fn peers(app: &AppHandle) -> &LanPeers {
    app.state::<LanPeers>().inner()
}

/// When this device last met each member on the LAN.
pub fn met(app: &AppHandle) -> BTreeMap<String, i64> {
    peers(app)
        .seen
        .lock()
        .map(|seen| seen.clone())
        .unwrap_or_default()
}

/// When this device last synced with each member on the LAN, also before this launch.
pub fn last_met(app: &AppHandle) -> Meetings {
    peers(app)
        .last_met
        .lock()
        .map(|last| last.clone())
        .unwrap_or_default()
}

/// The members met on the LAN in the last few minutes.
pub fn nearby(app: &AppHandle) -> BTreeSet<String> {
    let since = now_ms() - NEARBY_MS;
    met(app)
        .into_iter()
        .filter(|(_, at)| *at >= since)
        .map(|(did, _)| did)
        .collect()
}

/// Where each member was reached last.
pub fn addresses(app: &AppHandle) -> Addresses {
    peers(app)
        .addresses
        .lock()
        .map(|addresses| addresses.clone())
        .unwrap_or_default()
}

/// Records a session with a member, and syncs when it brought something.
pub fn note(app: &AppHandle, met: &Met) {
    let peers = peers(app);
    let at = now_ms();
    if let Ok(mut seen) = peers.seen.lock() {
        seen.insert(met.peer.clone(), at);
    }
    if let Ok(mut last) = peers.last_met.lock() {
        last.insert(met.peer.clone(), at);
    }
    if let Some(reach) = &met.reach {
        remember(app, &met.peer, reach.clone());
    }
    // A new roster entry alone is enough: it may be the removal of this device.
    if met.taken > 0 || met.entries > 0 {
        sync_soon_for(app, SyncTrigger::LanMeeting);
    }
}

/// Keeps where `did` can be reached: the address of its last session, or of the pairing with it.
pub fn remember(app: &AppHandle, did: &str, address: (String, u16)) {
    if let Ok(mut addresses) = peers(app).addresses.lock() {
        addresses.insert(did.to_owned(), address);
    }
}

/// Marks `did` as recently seen on the LAN (for example right after pairing on the LAN).
pub fn mark_seen(app: &AppHandle, did: &str) {
    if let Ok(mut seen) = peers(app).seen.lock() {
        seen.insert(did.to_owned(), now_ms());
    }
}

/// A member that couldn't be reached is no longer counted as on the network.
pub fn unreached(app: &AppHandle, did: &str) {
    if let Ok(mut seen) = peers(app).seen.lock() {
        seen.remove(did);
    }
}

/// Asks the LAN service to dial every member it kept an address for now, past the once-a-minute
/// limit, as after a removal so they pull it straight away.
pub fn reach_now(app: &AppHandle) {
    peers(app).reach.notify_one();
}

/// Completes once [`reach_now`] was asked for.
pub fn reach_wanted(app: &AppHandle) -> Notified<'_> {
    peers(app).reach.notified()
}

/// Where the `removed` devices were reached last, each address once. Read before the removal,
/// which makes this device forget them.
pub fn removal_targets(addresses: &Addresses, removed: &[String]) -> Vec<(String, u16)> {
    let targets: BTreeSet<_> = addresses
        .iter()
        .filter(|(did, _)| removed.contains(did))
        .map(|(_, address)| address.clone())
        .collect();
    targets.into_iter().collect()
}

/// Forgets everything about devices that are no longer `members`, as after a leave or a removal.
pub fn keep_only(app: &AppHandle, members: &BTreeSet<String>) {
    let peers = peers(app);
    if let Ok(mut seen) = peers.seen.lock() {
        seen.retain(|did, _| members.contains(did));
    }
    if let Ok(mut last) = peers.last_met.lock() {
        last.retain(|did, _| members.contains(did));
    }
    if let Ok(mut addresses) = peers.addresses.lock() {
        addresses.retain(|did, _| members.contains(did));
    }
}

async fn load_kept<T: DeserializeOwned + Default>(pool: &SqlitePool, key: &str) -> T {
    get_setting(pool, key)
        .await
        .ok()
        .flatten()
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default()
}

/// Writes `now` for the next launch when it changed since `saved`.
async fn save_kept<T: Serialize + PartialEq>(pool: &SqlitePool, key: &str, now: T, saved: &mut T) {
    if now != *saved
        && let Ok(json) = serde_json::to_string(&now)
        && set_setting(pool, key, &json).await.is_ok()
    {
        *saved = now;
    }
}

/// Puts what the last launch kept under what was learned since: each entry learned since wins.
fn take_kept<V: Clone>(into: &Mutex<BTreeMap<String, V>>, kept: &BTreeMap<String, V>) {
    if let Ok(mut into) = into.lock() {
        for (did, value) in kept {
            into.entry(did.clone()).or_insert_with(|| value.clone());
        }
    }
}

/// What the last launch kept, the addresses and the meetings, which it adds under what was learned
/// since.
pub struct Kept {
    addresses: Addresses,
    last_met: Meetings,
}

/// Takes what the last launch kept, and returns it to compare with later in [`save_kept_lan`].
pub async fn load_kept_lan(app: &AppHandle, pool: &SqlitePool) -> Kept {
    let kept = Kept {
        addresses: load_kept(pool, ADDRESSES).await,
        last_met: load_kept(pool, LAST_MET).await,
    };
    take_kept(&peers(app).addresses, &kept.addresses);
    take_kept(&peers(app).last_met, &kept.last_met);
    kept
}

/// Keeps the addresses and meetings for the next launch, each when it changed since `saved`.
pub async fn save_kept_lan(app: &AppHandle, pool: &SqlitePool, saved: &mut Kept) {
    save_kept(pool, ADDRESSES, addresses(app), &mut saved.addresses).await;
    save_kept(pool, LAST_MET, last_met(app), &mut saved.last_met).await;
}

async fn saved_port(pool: &SqlitePool) -> Option<u16> {
    get_setting(pool, PORT)
        .await
        .ok()
        .flatten()
        .and_then(|port| port.parse::<u16>().ok())
}

/// The port Linked devices listens on, or before its service started (no group yet), the one
/// [`listen`] tries first.
pub async fn linked_port(pool: &SqlitePool) -> u16 {
    match service_port() {
        Some(port) => port,
        None => saved_port(pool).await.unwrap_or(LINKED_PORT),
    }
}

/// The first of `ports` that binds, or any free port.
async fn bind_first_free(ports: impl IntoIterator<Item = u16>) -> std::io::Result<TcpListener> {
    for port in ports {
        if let Ok(listener) = TcpListener::bind(("0.0.0.0", port)).await {
            return Ok(listener);
        }
    }
    TcpListener::bind("0.0.0.0:0").await
}

/// Listens on the port used last when it is free, so members that kept it still reach this device,
/// then on [`LINKED_PORT`], then on any free port.
pub async fn listen(pool: &SqlitePool) -> std::io::Result<TcpListener> {
    let last = saved_port(pool).await;
    let listener = bind_first_free(last.into_iter().chain([LINKED_PORT])).await?;
    let port = listener.local_addr()?.port();
    SERVICE_PORT.store(port, Ordering::Relaxed);
    if last != Some(port) {
        let _ = set_setting(pool, PORT, &port.to_string()).await;
    }
    Ok(listener)
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::{
        Addresses, LAST_MET, Meetings, bind_first_free, load_kept, removal_targets, save_kept,
        take_kept,
    };
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn meetings_are_kept_for_the_next_launch() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let mut saved: Meetings = load_kept(&pool, LAST_MET).await;
        assert!(saved.is_empty());
        let met = Meetings::from([("phone".to_owned(), 1_700)]);
        save_kept(&pool, LAST_MET, met.clone(), &mut saved).await;
        assert_eq!(saved, met);
        assert_eq!(load_kept::<Meetings>(&pool, LAST_MET).await, met);
    }

    #[test]
    fn what_was_learned_this_launch_wins_over_what_was_kept() {
        let now = Mutex::new(Meetings::from([("phone".to_owned(), 2_000)]));
        let kept = Meetings::from([("phone".to_owned(), 1_000), ("tablet".to_owned(), 900)]);
        take_kept(&now, &kept);
        assert_eq!(
            *now.lock().unwrap(),
            Meetings::from([("phone".to_owned(), 2_000), ("tablet".to_owned(), 900)])
        );
    }

    #[test]
    fn only_the_removed_devices_are_dialed_each_address_once() {
        let at = |host: &str| (host.to_owned(), 47900);
        let addresses = Addresses::from([
            ("removed".to_owned(), at("192.168.1.14")),
            ("kept".to_owned(), at("192.168.1.15")),
            ("removed-too".to_owned(), at("192.168.1.16")),
            ("removed-again".to_owned(), at("192.168.1.16")),
        ]);
        let removed = ["removed", "removed-too", "removed-again", "unknown"].map(str::to_owned);

        assert_eq!(
            removal_targets(&addresses, &removed),
            [at("192.168.1.14"), at("192.168.1.16")]
        );
    }

    #[tokio::test]
    async fn skips_ports_that_are_taken() {
        let taken = TcpListener::bind("0.0.0.0:0").await.unwrap();
        let busy = taken.local_addr().unwrap().port();
        let free = TcpListener::bind("0.0.0.0:0")
            .await
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let listener = bind_first_free([busy, free]).await.unwrap();
        assert_eq!(listener.local_addr().unwrap().port(), free);
    }

    #[tokio::test]
    async fn binds_some_port_when_every_choice_is_taken() {
        let taken = TcpListener::bind("0.0.0.0:0").await.unwrap();
        let busy = taken.local_addr().unwrap().port();
        let listener = bind_first_free([busy]).await.unwrap();
        assert_ne!(listener.local_addr().unwrap().port(), busy);
    }
}
