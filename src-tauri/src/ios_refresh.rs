//! Looks for new uploads while the app is in the background. iOS suspends the poll loop with the app and
//! wakes it for about half a minute when it sees fit; how often depends on how much Flow is used, the
//! battery and the network. The system calls are in `ios/FlowRefresh.m`.

use std::time::Duration;
#[cfg(target_os = "ios")]
use std::{sync::Mutex, sync::OnceLock, time::SystemTime};

#[cfg(target_os = "ios")]
use tauri::{AppHandle, Manager};

#[cfg(target_os = "ios")]
use crate::{
    api::innertube::transport::block::in_background,
    services::notification_service::{interval_minutes, notifications_on, poll_subscriptions},
};

/// How long after `since_last` the next check is due: the rest of the interval, or now.
fn wait(interval: Duration, since_last: Option<Duration>) -> Duration {
    since_last.map_or(Duration::ZERO, |since| interval.saturating_sub(since))
}

#[cfg(target_os = "ios")]
unsafe extern "C" {
    fn flow_refresh_start(run: extern "C" fn());
    fn flow_refresh_done(success: bool);
    fn flow_refresh_plan(seconds: f64);
}

#[cfg(target_os = "ios")]
static APP: OnceLock<AppHandle> = OnceLock::new();
/// By the wall clock, which goes on while the phone sleeps.
#[cfg(target_os = "ios")]
static LAST_CHECK: Mutex<Option<SystemTime>> = Mutex::new(None);

#[cfg(target_os = "ios")]
pub(crate) fn start(app: &AppHandle) {
    let _ = APP.set(app.clone());
    // SAFETY: may be called from any thread, with a function that lives as long as the program.
    unsafe { flow_refresh_start(granted) };
}

/// The subscriptions are being checked now, by whomever.
#[cfg(target_os = "ios")]
pub(crate) fn note_check() {
    if let Ok(mut last) = LAST_CHECK.lock() {
        *last = Some(SystemTime::now());
    }
}

#[cfg(target_os = "ios")]
async fn until_next(pool: &sqlx::SqlitePool) -> Duration {
    let since = LAST_CHECK.lock().ok().and_then(|last| *last).and_then(|last| last.elapsed().ok());
    wait(Duration::from_secs(interval_minutes(pool).await * 60), since)
}

#[cfg(target_os = "ios")]
async fn plan(pool: &sqlx::SqlitePool) {
    let seconds = if notifications_on(pool).await { until_next(pool).await.as_secs_f64() } else { -1.0 };
    // SAFETY: may be called from any thread.
    unsafe { flow_refresh_plan(seconds) };
}

#[cfg(target_os = "ios")]
async fn check(app: &AppHandle, pool: &sqlx::SqlitePool) -> bool {
    let subs_ok = match in_background(poll_subscriptions(app, pool)).await {
        Ok(count) => {
            tracing::info!(count, "Checked the subscriptions on waking up");
            true
        }
        Err(error) => {
            tracing::warn!(%error, "The check on waking up failed");
            false
        }
    };
    crate::ios_updates::check_in_background(app, pool).await;
    subs_ok
}

/// iOS granted time. When it runs out the app is suspended in the middle of the check, which goes on when
/// it wakes again.
#[cfg(target_os = "ios")]
extern "C" fn granted() {
    let Some(app) = APP.get() else { return };
    tauri::async_runtime::spawn(async move {
        let pool = app.state::<sqlx::SqlitePool>();
        let checked = check(app, &pool).await;
        plan(&pool).await;
        // SAFETY: may be called from any thread.
        unsafe { flow_refresh_done(checked) };
    });
}

/// The app left the screen: asks for the next check with the settings as they are now.
#[cfg(target_os = "ios")]
pub(crate) fn left() {
    let Some(app) = APP.get() else { return };
    tauri::async_runtime::spawn(async move { plan(&app.state::<sqlx::SqlitePool>()).await });
}

/// The app is back on screen: the poll loop's timer stood still meanwhile, so an overdue check runs now.
#[cfg(target_os = "ios")]
pub(crate) fn returned() {
    let Some(app) = APP.get() else { return };
    tauri::async_runtime::spawn(async move {
        let pool = app.state::<sqlx::SqlitePool>();
        if until_next(&pool).await.is_zero() {
            check(app, &pool).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_next_check_waits_for_the_rest_of_the_interval() {
        let hour = Duration::from_secs(3600);
        assert_eq!(wait(hour, None), Duration::ZERO);
        assert_eq!(wait(hour, Some(hour / 4)), hour * 3 / 4);
        assert_eq!(wait(hour, Some(hour * 5)), Duration::ZERO);
    }
}
