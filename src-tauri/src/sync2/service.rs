//! Syncing with the group's store in the background: shortly after start, then on a timer, one
//! run at a time. Merged changes reach the open pages through the same refresh event as
//! FLOW-SYNC/1.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Mutex;

use super::actions::{
    Local, local, login_refused, open_session, set_login_refused, state_pool, stop_if_shut_out,
    stopped, try_pending_login,
};
use super::auto_sync::{SyncTrigger, allows};
use super::batches::{IncomingBatch, apply_batches};
use super::engine::{EngineError, Result, Session, now_ms};
use super::error_log;
use super::group_store::GroupStore;
use super::kept::{applied as applied_kept, keep, kept, kept_count};
use super::left_out::{
    SyncChoice, applies, collections_of, left_out, read_back, sent_collections, taken_back,
};
use super::live_hub::forget_keys;
use super::missed_notes::{notes_caught_up, notes_missed};
use super::names::device_names;
use super::profile_actions::name_linked;
use super::profile_links::reading;
use super::server::StoreError;
use super::snapshot::{PROFILES_KEY, note_merged, snapshot_due};
use super::state::{link_read, links_to_read, load_group, save_floors};
use super::synced::note_store_synced;
use super::webdav_login::save_pending_login;
use crate::sync::canonical::Collection;
use crate::sync::export::export_collections;
use crate::sync::runtime::{
    enrich_outgoing_albums, flush_and_hold_brains, flush_brains, reload_brains,
};
use crate::sync::session::EVENT_REFRESH;

pub const EVENT_SYNCED: &str = "sync2://synced";
/// A run started; [`EVENT_SYNCED`] says when it ended.
pub const EVENT_SYNCING: &str = "sync2://syncing";
/// Devices asking to join, seen during a sync, so the app can tell the user on any page.
pub const EVENT_JOIN_REQUESTS: &str = "sync2://join-requests";
const FIRST_RUN_DELAY: Duration = Duration::from_secs(15);
const INTERVAL: Duration = Duration::from_mins(5);
const LOCAL_EDIT_DELAY: Duration = Duration::from_secs(10);

/// When the last run ended, and the kind of error it ended with, if any. A run that ended well
/// isn't necessarily a sync: see [`super::synced`].
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastSync {
    pub at_ms: i64,
    pub error: Option<String>,
    /// The group's server or `WebDAV` folder answered the run.
    pub store_answered: bool,
}

/// Keeps a timer run and a run the user asked for from overlapping.
#[derive(Default)]
pub struct BackgroundSync {
    running: Mutex<()>,
    last: std::sync::Mutex<Option<LastSync>>,
    /// Counts [`sync_after`] calls, so only the latest one runs.
    scheduled: AtomicU64,
    /// One of the calls waiting runs whether or not this device syncs on its own.
    forced: AtomicBool,
}

/// Records applied from one device in one run.
#[derive(Debug, Clone, Serialize)]
pub struct Received {
    pub name: String,
    pub count: u64,
}

/// What a run applied, and the group it ran for when the group's store answered it.
#[derive(Default)]
struct Ran {
    received: Vec<Received>,
    answered_for: Option<String>,
}

pub fn is_syncing(app: &AppHandle) -> bool {
    app.state::<BackgroundSync>().running.try_lock().is_err()
}

pub fn last_sync(app: &AppHandle) -> Option<LastSync> {
    app.state::<BackgroundSync>()
        .last
        .lock()
        .ok()
        .and_then(|last| last.clone())
}

/// Syncs once when this device is in a group, and returns what it applied from each device. Only
/// a sync the user asked for shows that; background runs show just the indicator.
pub async fn sync_now(app: &AppHandle) -> Result<Vec<Received>> {
    let state = app.state::<BackgroundSync>();
    let _running = state.running.lock().await;
    let pool = state_pool(app);
    if load_group(&pool).await?.is_none()
        || stopped(&pool).await?.is_some()
        || login_refused(&pool).await?
    {
        return Ok(Vec::new());
    }
    let _ = app.emit(EVENT_SYNCING, ());
    let (result, answered_for) = match run(app).await {
        Ok(ran) => (Ok(ran.received), ran.answered_for),
        Err(error) => (Err(error), None),
    };
    forget_keys(app).await;
    if let Err(error) = &result
        && let Err(failed) = stop_if_shut_out(&pool, error).await
    {
        tracing::warn!(target: "flow::sync2", kind = failed.kind(), "could not stop syncing");
    }
    if matches!(result, Err(EngineError::Store(StoreError::Unauthorized))) {
        if try_pending_login(app).await.unwrap_or(false) {
            sync_soon(app);
        } else {
            set_login_refused(&pool, true).await?;
        }
    }
    let last = LastSync {
        at_ms: now_ms(),
        error: result.as_ref().err().map(|e| e.kind().to_owned()),
        store_answered: answered_for.is_some(),
    };
    if let Some(group_id) = &answered_for {
        note_store_synced(&pool, group_id, last.at_ms).await;
    }
    if let Some(kind) = &last.error
        && let Err(failed) = error_log::note(&pool, kind, last.at_ms).await
    {
        tracing::warn!(target: "flow::sync2", kind = failed.kind(), "sync error not logged");
    }
    if let Ok(mut slot) = state.last.lock() {
        *slot = Some(last.clone());
    }
    let _ = app.emit(EVENT_SYNCED, last);
    result
}

async fn run(app: &AppHandle) -> Result<Ran> {
    let local = local(app).await?;
    let Some(record) = load_group(&local.pool).await? else {
        return Ok(Ran::default());
    };
    let mut session = open_session(&local, &record).await?;
    let mut refused = None;
    let Some(received) = exchange(app, &local, &mut session, &mut refused).await? else {
        return Ok(Ran::default());
    };
    let uploaded = session.store().upload_pending().await;
    let answered_for = session.store().reached().then(|| record.group_id.clone());
    session.collect_garbage(&local.pool).await?;
    // A server without join requests (older than flow-sync#41) shouldn't fail the sync.
    if let Some(server) = session.store().server()
        && let Ok(requests) = server.join_requests().await
        && !requests.is_empty()
    {
        let _ = app.emit(EVENT_JOIN_REQUESTS, requests);
    }
    uploaded?;
    refused.map_or(
        Ok(Ran {
            received,
            answered_for,
        }),
        Err,
    )
}

/// A store that refuses a write still answers reads, so the run goes on and reports it at the end.
fn note_refused(result: Result<()>, refused: &mut Option<EngineError>) -> Result<()> {
    match result {
        Err(error) if error.refused_write() => {
            *refused = Some(error);
            Ok(())
        }
        other => other,
    }
}

/// Pushes the running profile's changes, applies everyone else's to it, and keeps the batches of
/// linked profiles that aren't running. `None` while a restored device can't choose its link yet.
async fn exchange(
    app: &AppHandle,
    local: &Local,
    session: &mut Session<'_, GroupStore>,
    refused: &mut Option<EngineError>,
) -> Result<Option<Vec<Received>>> {
    let (pool, data) = (&local.pool, &local.data);
    if !session.adopt_link(pool, &local.default_profile).await? {
        return Ok(None);
    }
    let reading = reading(
        pool,
        &session.record().link,
        &local.running_profile,
        &local.default_profile,
    )
    .await?;
    session.set_reading(reading.clone());
    let mut applied = Applied::default();
    if let Some(link) = &reading.active {
        apply_kept(app, local, link, &mut applied).await?;
    }
    read_joined_links(app, local, session, &mut applied).await?;
    read_missed_notes(app, local, session, &mut applied).await?;
    let back = taken_back(pool).await?;
    let mut held_back = collections_of(&left_out(pool).await?);
    if !read_taken_back(app, local, session, &back, &mut applied).await? {
        held_back.extend(collections_of(&back));
    }

    let exported = if reading.active.is_some() {
        flush_brains(app).await;
        let sent = sent_collections(&held_back);
        let mut exported = export_collections(data, &local.meta.app, &sent).await?;
        enrich_outgoing_albums(app, &mut exported).await;
        exported
    } else {
        Vec::new()
    };
    let sent = async {
        session.push(pool, exported).await?;
        name_linked(app, pool, &local.meta.app).await?;
        session.push_profiles(pool).await
    };
    note_refused(sent.await, refused)?;

    let pulled = session.pull(pool).await?;
    let groups: Vec<_> = pulled
        .batches
        .iter()
        .map(|(sender, batches)| (sender.as_str(), batches.as_slice()))
        .collect();
    apply(app, local, &groups, &mut applied).await?;
    if !applied.changed.is_empty() {
        let _ = app.emit(EVENT_REFRESH, &applied.changed);
    }
    if let Some(login) = &pulled.login {
        save_pending_login(login).await?;
    }
    note_refused(session.finish(pool, pulled).await, refused)?;
    let received = applied.received(session).await;
    // A snapshot holds every collection, so one isn't written while any is held back.
    if let Some(link) = &reading.active
        && held_back.is_empty()
        && snapshot_due(pool, link).await?
        && kept_count(pool, link).await? == 0
        && !links_to_read(pool).await?.contains(link)
    {
        let exported = export_collections(data, &local.meta.app, &Collection::LINKED).await?;
        note_refused(session.write_snapshot(pool, exported).await, refused)?;
    }
    if snapshot_due(pool, PROFILES_KEY).await? {
        note_refused(session.write_profiles_snapshot(pool).await, refused)?;
    }
    Ok(Some(received))
}

/// The collections a run changed, and how many records each sender changed here.
#[derive(Default)]
struct Applied {
    changed: BTreeSet<String>,
    counts: BTreeMap<String, u64>,
}

impl Applied {
    async fn received(self, session: &mut Session<'_, GroupStore>) -> Vec<Received> {
        let names = if self.counts.is_empty() {
            BTreeMap::new()
        } else {
            device_names(session).await.unwrap_or_default()
        };
        self.counts
            .into_iter()
            .map(|(sender, count)| Received {
                name: names
                    .get(&sender)
                    .map(|m| m.name.clone())
                    .unwrap_or_default(),
                count,
            })
            .collect()
    }
}

/// Applies the batches kept for `link` while its profile wasn't running, in the order they were
/// read, one transaction each.
async fn apply_kept(
    app: &AppHandle,
    local: &Local,
    link: &str,
    applied: &mut Applied,
) -> Result<()> {
    let kept = kept(&local.pool, link).await?;
    if kept.is_empty() {
        return Ok(());
    }
    let groups: Vec<_> = kept
        .iter()
        .map(|(_, sender, batch)| (sender.as_str(), std::slice::from_ref(batch)))
        .collect();
    apply(app, local, &groups, applied).await?;
    let ids: Vec<i64> = kept.iter().map(|(id, _, _)| *id).collect();
    applied_kept(&local.pool, &ids).await?;
    let bytes = kept.iter().map(|(_, _, batch)| batch.size).sum();
    note_merged(&local.pool, link, bytes).await
}

/// Reads the links profiles joined from their snapshots: applied for the running profile, kept
/// for the others. A link the store can't give in full yet is tried again next run.
async fn read_joined_links(
    app: &AppHandle,
    local: &Local,
    session: &mut Session<'_, GroupStore>,
    applied: &mut Applied,
) -> Result<()> {
    let pool = &local.pool;
    for link in links_to_read(pool).await? {
        if !session.reading().reads(&link) {
            link_read(pool, &link).await?;
            continue;
        }
        let Some(read) = session.read_link(pool, &link).await? else {
            continue;
        };
        if session.reading().active.as_deref() == Some(link.as_str()) {
            let groups: Vec<_> = read
                .batches
                .iter()
                .map(|k| (k.sender.as_str(), std::slice::from_ref(&k.batch)))
                .collect();
            apply(app, local, &groups, applied).await?;
        } else {
            keep(pool, &read.batches).await?;
        }
        save_floors(pool, &read.floors).await?;
        link_read(pool, &link).await?;
    }
    Ok(())
}

/// Reads again, from each link's newest snapshot and then its logs, the collections taken back
/// since they were left out: applied for the running profile, kept for the others. Says whether
/// every link could be read; one the store can't give in full yet is tried again next run.
async fn read_taken_back(
    app: &AppHandle,
    local: &Local,
    session: &mut Session<'_, GroupStore>,
    back: &BTreeSet<SyncChoice>,
    applied: &mut Applied,
) -> Result<bool> {
    if back.is_empty() {
        return Ok(true);
    }
    let pool = &local.pool;
    let collections = collections_of(back);
    let links: Vec<String> = session.reading().links().map(str::to_owned).collect();
    for link in links {
        let Some(read) = session.read_link(pool, &link).await? else {
            return Ok(false);
        };
        let batches: Vec<_> = read
            .batches
            .into_iter()
            .filter(|k| k.batch.collection.is_some_and(|c| collections.contains(&c)))
            .collect();
        if session.reading().active.as_deref() == Some(link.as_str()) {
            let groups: Vec<_> = batches
                .iter()
                .map(|k| (k.sender.as_str(), std::slice::from_ref(&k.batch)))
                .collect();
            apply(app, local, &groups, applied).await?;
        } else {
            keep(pool, &batches).await?;
        }
    }
    read_back(pool, back).await?;
    Ok(true)
}

/// Once after updating from a build that dropped notes: reads them again, for every profile that
/// syncs, before this run's export and snapshot.
async fn read_missed_notes(
    app: &AppHandle,
    local: &Local,
    session: &mut Session<'_, GroupStore>,
    applied: &mut Applied,
) -> Result<()> {
    let pool = &local.pool;
    if !notes_missed(pool).await? {
        return Ok(());
    }
    let links: Vec<String> = session.reading().links().map(str::to_owned).collect();
    for link in links {
        let read = session.missed_notes(pool, &link).await?;
        if session.reading().active.as_deref() == Some(link.as_str()) {
            let groups: Vec<_> = read
                .iter()
                .map(|k| (k.sender.as_str(), std::slice::from_ref(&k.batch)))
                .collect();
            apply(app, local, &groups, applied).await?;
        } else {
            keep(pool, &read).await?;
        }
    }
    notes_caught_up(pool).await?;
    Ok(())
}

/// Applies batches to the running profile, each group in one transaction.
async fn apply(
    app: &AppHandle,
    local: &Local,
    groups: &[(&str, &[IncomingBatch])],
    applied: &mut Applied,
) -> Result<()> {
    if groups.is_empty() {
        return Ok(());
    }
    let left_out = collections_of(&left_out(&local.pool).await?);
    flush_and_hold_brains(app).await;
    let mut result = Ok(());
    for &(sender, batches) in groups {
        // Dropped batches of a collection left out still count as consumed.
        let taken: Vec<IncomingBatch>;
        let batches = if batches.iter().all(|b| applies(b, &left_out)) {
            batches
        } else {
            taken = batches
                .iter()
                .filter(|b| applies(b, &left_out))
                .cloned()
                .collect();
            &taken
        };
        match apply_batches(&local.data, &local.meta.app, sender, batches, now_ms()).await {
            Ok(report) => {
                let count = report
                    .stats
                    .iter()
                    .map(|s| s.added + s.updated + s.tombstoned)
                    .sum::<u64>();
                if count > 0 {
                    *applied.counts.entry((*sender).to_owned()).or_default() += count;
                }
                applied
                    .changed
                    .extend(report.stats.into_iter().map(|s| s.collection_key));
            }
            Err(error) => {
                result = Err(error.into());
                break;
            }
        }
    }
    // Also after a failed apply, which releases the held brain.
    reload_brains(app).await;
    result
}

/// Syncs once without waiting, for example right after this device joined a group.
pub fn sync_soon(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move { log_failure(sync_now(&app).await) });
}

/// Syncs once without waiting for `trigger`, when this device syncs on its own or the trigger
/// runs anyway.
pub fn sync_soon_for(app: &AppHandle, trigger: SyncTrigger) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if allows(&app, trigger).await {
            log_failure(sync_now(&app).await);
        }
    });
}

/// Sends a change the user made to how this device syncs, once such changes stop for a few seconds.
pub fn follow_up_soon(app: &AppHandle) {
    sync_after(app, LOCAL_EDIT_DELAY, SyncTrigger::FollowUp);
}

/// Syncs once `delay` after the last of several calls in a row, such as a burst of edits or of
/// changes announced by the server. A run already under way is never interrupted. The run is
/// skipped when this device doesn't sync on its own, unless a call in the burst runs anyway.
pub fn sync_after(app: &AppHandle, delay: Duration, trigger: SyncTrigger) {
    let state = app.state::<BackgroundSync>();
    if trigger.runs(false) {
        state.forced.store(true, Ordering::SeqCst);
    }
    let mine = state.scheduled.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(delay).await;
        let state = app.state::<BackgroundSync>();
        if state.scheduled.load(Ordering::SeqCst) != mine {
            return;
        }
        if state.forced.swap(false, Ordering::SeqCst) || allows(&app, trigger).await {
            log_failure(sync_now(&app).await);
        }
    });
}

fn log_failure<T>(result: Result<T>) {
    match result {
        // The keychain's answer is logged once where the keys are read, not again on every run
        // while it stands: an iPhone woken while locked would repeat it each time.
        Err(EngineError::Keychain(error)) => {
            tracing::debug!(target: "flow::sync2", problem = ?error.problem, "sync waits on the keychain");
        }
        Err(error) => tracing::warn!(target: "flow::sync2", kind = error.kind(), "sync failed"),
        Ok(_) => {}
    }
}

/// Runs [`sync_now`] shortly after start, unless a catch-up already ran, and then every few
/// minutes for the app's lifetime, each while this device syncs on its own.
pub fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_RUN_DELAY).await;
        let mut timer = tokio::time::interval(INTERVAL);
        timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        timer.tick().await;
        if !is_syncing(&app) && last_sync(&app).is_none() && allows(&app, SyncTrigger::Open).await {
            log_failure(sync_now(&app).await);
        }
        loop {
            timer.tick().await;
            if allows(&app, SyncTrigger::Interval).await {
                log_failure(sync_now(&app).await);
            }
        }
    });
}
