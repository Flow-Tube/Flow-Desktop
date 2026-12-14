//! When this device last really synced, as Linked devices shows it (#936). A run can end without
//! reaching anyone: a LAN group's run only works on what this device holds, and a server group's
//! run carries on from it while the server is out of reach. So the time comes from the last run the
//! group's store answered, or the last LAN meeting with a member, not from the end of any run.

use sqlx::SqlitePool;
use tauri::AppHandle;

use super::lan_peers::last_met;
use crate::db::settings::{get_setting, set_setting};

/// The group and the time of the last run its store answered, as `<group id> <ms>`, so a time from
/// a group this device left isn't shown for the next one.
const STORE_SYNCED: &str = "sync2_store_synced";

/// Keeps `at_ms` as the last run the store of `group_id` answered.
pub async fn note_store_synced(pool: &SqlitePool, group_id: &str, at_ms: i64) {
    if let Err(error) = set_setting(pool, STORE_SYNCED, &format!("{group_id} {at_ms}")).await {
        tracing::warn!(target: "flow::sync2", kind = error.kind(), "sync time not kept");
    }
}

fn read_store_synced(value: &str, group_id: &str) -> Option<i64> {
    let (group, at) = value.split_once(' ')?;
    (group == group_id).then(|| at.parse().ok()).flatten()
}

async fn store_synced(pool: &SqlitePool, group_id: &str) -> Option<i64> {
    let value = get_setting(pool, STORE_SYNCED).await.ok().flatten()?;
    read_store_synced(&value, group_id)
}

/// The newer of the last run the store answered and the last meeting with any member.
fn newest(store_run: Option<i64>, meetings: impl IntoIterator<Item = i64>) -> Option<i64> {
    meetings.into_iter().chain(store_run).max()
}

/// When this device last synced with the group `group_id`, if it ever did.
pub async fn synced_ms(app: &AppHandle, pool: &SqlitePool, group_id: &str) -> Option<i64> {
    newest(
        store_synced(pool, group_id).await,
        last_met(app).into_values(),
    )
}

#[cfg(test)]
mod tests {
    use super::{newest, read_store_synced};

    #[test]
    fn a_run_that_reached_nobody_keeps_the_last_sync() {
        assert_eq!(newest(None, []), None);
        assert_eq!(newest(Some(100), []), Some(100));
        assert_eq!(newest(None, [40, 90]), Some(90));
        assert_eq!(newest(Some(100), [40, 190]), Some(190));
    }

    #[test]
    fn a_time_from_another_group_is_not_shown() {
        assert_eq!(read_store_synced("group-a 1700", "group-a"), Some(1700));
        assert_eq!(read_store_synced("group-a 1700", "group-b"), None);
        assert_eq!(read_store_synced("damaged", "group-a"), None);
        assert_eq!(read_store_synced("group-a soon", "group-a"), None);
    }
}
