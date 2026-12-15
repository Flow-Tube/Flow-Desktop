//! Daily watch time shared with linked devices (the `watch_time` collection, spec/protocol.md):
//! this profile's own days as records, and the days other devices sent, merged and read back for
//! the recap and the Wellbeing chart. Rows are keyed by a ledger id that goes with the recap in
//! backups, never by a device id, so a device that links again isn't counted twice.

use std::cmp::Ordering;
use std::collections::BTreeMap;

use chrono::NaiveDate;
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};

use super::model::{MusicMonth, VideoMonth};
use super::summary::{LedgerRow, RecapSource};
use crate::sync::canonical::WatchTimeRecord;

/// One device's time on its days, for the Wellbeing chart.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherDevice {
    pub ledger: String,
    pub name: String,
    pub day_ms: BTreeMap<NaiveDate, i64>,
}

/// This profile's ledger id, made the first time it is asked for.
pub async fn ledger_id(pool: &SqlitePool) -> Result<String, sqlx::Error> {
    let mut conn = pool.acquire().await?;
    if let Some(id) = held_ledger(&mut conn).await? {
        return Ok(id);
    }
    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query("INSERT OR IGNORE INTO recap_ledger (id, ledger) VALUES (1, ?)")
        .bind(&id)
        .execute(&mut *conn)
        .await?;
    Ok(held_ledger(&mut conn).await?.unwrap_or(id))
}

/// The ledger id, if this profile has one yet.
pub async fn held_ledger(conn: &mut SqliteConnection) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar("SELECT ledger FROM recap_ledger WHERE id = 1")
        .fetch_optional(conn)
        .await
}

/// Takes a restored backup's ledger id, and drops what other devices sent under it: those days
/// are this profile's own again.
pub async fn restore_ledger(pool: &SqlitePool, ledger: &str) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("INSERT OR REPLACE INTO recap_ledger (id, ledger) VALUES (1, ?)")
        .bind(ledger)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM linked_watch_time WHERE ledger = ?")
        .bind(ledger)
        .execute(&mut *tx)
        .await?;
    tx.commit().await
}

fn month_days(key: &str, day_ms: &BTreeMap<u32, i64>, into: &mut BTreeMap<NaiveDate, i64>) {
    let Some((year, month)) = key
        .split_once('-')
        .and_then(|(y, m)| Some((y.parse().ok()?, m.parse().ok()?)))
    else {
        return;
    };
    for (day, ms) in day_ms {
        if let Some(date) = NaiveDate::from_ymd_opt(year, month, *day) {
            *into.entry(date).or_insert(0) += ms;
        }
    }
}

/// This profile's own days from its two ledgers, one record per local day with any time.
#[must_use]
pub fn own_days(
    ledger: &str,
    device: &str,
    hlc: &str,
    video: &[LedgerRow<VideoMonth>],
    music: &[LedgerRow<MusicMonth>],
) -> Vec<WatchTimeRecord> {
    let mut video_days = BTreeMap::new();
    for (key, month, _) in video {
        month_days(key, &month.day_ms, &mut video_days);
    }
    let mut music_days = BTreeMap::new();
    for (key, month, _) in music {
        month_days(key, &month.day_ms, &mut music_days);
    }
    let mut dates: Vec<NaiveDate> = video_days
        .keys()
        .chain(music_days.keys())
        .copied()
        .collect();
    dates.sort_unstable();
    dates.dedup();
    dates
        .into_iter()
        .map(|date| {
            let text = date.to_string();
            WatchTimeRecord {
                id: format!("{ledger}:{text}"),
                ledger: ledger.to_owned(),
                date: text,
                device: device.to_owned(),
                video_ms: video_days.get(&date).copied().unwrap_or(0).max(0),
                music_ms: music_days.get(&date).copied().unwrap_or(0).max(0),
                hlc: hlc.to_owned(),
            }
        })
        .filter(|record| record.video_ms > 0 || record.music_ms > 0)
        .collect()
}

/// `incoming` merged into `held`: the larger time of each kind, and the device name of the higher
/// stamp, compared as Android does (the stamp's text, then the name). Applying it again changes
/// nothing.
#[must_use]
pub fn merged(held: Option<&WatchTimeRecord>, incoming: &WatchTimeRecord) -> WatchTimeRecord {
    let Some(held) = held else {
        return WatchTimeRecord {
            video_ms: incoming.video_ms.max(0),
            music_ms: incoming.music_ms.max(0),
            ..incoming.clone()
        };
    };
    let later = match held
        .hlc
        .cmp(&incoming.hlc)
        .then_with(|| held.device.cmp(&incoming.device))
    {
        Ordering::Less => incoming,
        _ => held,
    };
    WatchTimeRecord {
        video_ms: held.video_ms.max(incoming.video_ms).max(0),
        music_ms: held.music_ms.max(incoming.music_ms).max(0),
        ..later.clone()
    }
}

/// Merges days other devices sent. This profile's own ledger and unreadable dates are left out.
/// Returns how many rows changed.
pub async fn receive(
    conn: &mut SqliteConnection,
    records: &[WatchTimeRecord],
) -> Result<u64, sqlx::Error> {
    let own = held_ledger(conn).await?;
    let mut changed = 0;
    for record in records {
        if own.as_deref() == Some(record.ledger.as_str())
            || record.ledger.is_empty()
            || record.date.parse::<NaiveDate>().is_err()
        {
            continue;
        }
        let held: Option<(String, i64, i64, String)> = sqlx::query_as(
            "SELECT device, video_ms, music_ms, hlc FROM linked_watch_time WHERE ledger = ? AND date = ?",
        )
        .bind(&record.ledger)
        .bind(&record.date)
        .fetch_optional(&mut *conn)
        .await?;
        let held = held.map(|(device, video_ms, music_ms, hlc)| WatchTimeRecord {
            id: record.id.clone(),
            ledger: record.ledger.clone(),
            date: record.date.clone(),
            device,
            video_ms,
            music_ms,
            hlc,
        });
        let next = merged(held.as_ref(), record);
        if held.as_ref() == Some(&next) {
            continue;
        }
        sqlx::query(
            "INSERT OR REPLACE INTO linked_watch_time (ledger, date, device, video_ms, music_ms, hlc)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&next.ledger)
        .bind(&next.date)
        .bind(&next.device)
        .bind(next.video_ms)
        .bind(next.music_ms)
        .bind(&next.hlc)
        .execute(&mut *conn)
        .await?;
        changed += 1;
    }
    Ok(changed)
}

/// Every day other devices sent.
pub async fn other_days(pool: &SqlitePool) -> Result<Vec<WatchTimeRecord>, sqlx::Error> {
    let rows: Vec<(String, String, String, i64, i64, String)> = sqlx::query_as(
        "SELECT ledger, date, device, video_ms, music_ms, hlc FROM linked_watch_time ORDER BY ledger, date",
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(
            |(ledger, date, device, video_ms, music_ms, hlc)| WatchTimeRecord {
                id: format!("{ledger}:{date}"),
                ledger,
                date,
                device,
                video_ms,
                music_ms,
                hlc,
            },
        )
        .collect())
}

fn counted(record: &WatchTimeRecord, source: RecapSource) -> i64 {
    match source {
        RecapSource::All => record.video_ms + record.music_ms,
        RecapSource::Video => record.video_ms,
        RecapSource::Music => record.music_ms,
    }
}

/// Other devices' time per day, the way `source` counts it.
#[must_use]
pub fn time_per_day(days: &[WatchTimeRecord], source: RecapSource) -> BTreeMap<NaiveDate, i64> {
    let mut out = BTreeMap::new();
    for record in days {
        if let Ok(date) = record.date.parse::<NaiveDate>() {
            let ms = counted(record, source);
            if ms > 0 {
                *out.entry(date).or_insert(0) += ms;
            }
        }
    }
    out
}

/// Each device apart, named as on its latest day, the one with the most time first.
#[must_use]
pub fn by_device(days: &[WatchTimeRecord]) -> Vec<OtherDevice> {
    let mut devices: BTreeMap<&str, (NaiveDate, String, BTreeMap<NaiveDate, i64>)> =
        BTreeMap::new();
    for record in days {
        let Ok(date) = record.date.parse::<NaiveDate>() else {
            continue;
        };
        let entry = devices
            .entry(&record.ledger)
            .or_insert_with(|| (date, record.device.clone(), BTreeMap::new()));
        if date >= entry.0 {
            entry.0 = date;
            entry.1.clone_from(&record.device);
        }
        let ms = counted(record, RecapSource::All);
        if ms > 0 {
            *entry.2.entry(date).or_insert(0) += ms;
        }
    }
    let mut out: Vec<OtherDevice> = devices
        .into_iter()
        .map(|(ledger, (_, name, day_ms))| OtherDevice {
            ledger: ledger.to_owned(),
            name,
            day_ms,
        })
        .collect();
    out.sort_by_key(|device| std::cmp::Reverse(device.day_ms.values().sum::<i64>()));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(
        ledger: &str,
        date: &str,
        device: &str,
        video_ms: i64,
        music_ms: i64,
        hlc: &str,
    ) -> WatchTimeRecord {
        WatchTimeRecord {
            id: format!("{ledger}:{date}"),
            ledger: ledger.into(),
            date: date.into(),
            device: device.into(),
            video_ms,
            music_ms,
            hlc: hlc.into(),
        }
    }

    #[test]
    fn merging_keeps_the_larger_time_of_each_kind_and_again_changes_nothing() {
        let first = merged(None, &day("pc", "2026-12-14", "Pixel", 4_000, 900, "1:0:a"));
        let second = merged(
            Some(&first),
            &day("pc", "2026-12-14", "Pixel", 3_000, 1_200, "1:0:a"),
        );
        assert_eq!((second.video_ms, second.music_ms), (4_000, 1_200));
        assert_eq!(
            merged(
                Some(&second),
                &day("pc", "2026-12-14", "Pixel", 3_000, 1_200, "1:0:a")
            ),
            second
        );
    }

    #[test]
    fn the_later_stamp_names_the_device() {
        let held = day("pc", "2026-12-14", "Old name", 0, 0, "1:0:a");
        let renamed = merged(
            Some(&held),
            &day("pc", "2026-12-14", "New name", 0, 0, "2:0:a"),
        );
        assert_eq!(renamed.device, "New name");
        assert_eq!(merged(Some(&renamed), &held).device, "New name");
    }

    #[test]
    fn own_days_come_from_both_ledgers_one_per_day_with_time() {
        let video = vec![(
            "2026-12".to_string(),
            VideoMonth {
                day_ms: BTreeMap::from([(13, 5_000), (14, 2_000)]),
                ..Default::default()
            },
            false,
        )];
        let music = vec![(
            "2026-12".to_string(),
            MusicMonth {
                day_ms: BTreeMap::from([(14, 3_000), (15, 0)]),
                ..Default::default()
            },
            false,
        )];
        let days = own_days("me", "Desktop", "9:0:a", &video, &music);
        assert_eq!(
            days,
            vec![
                day("me", "2026-12-13", "Desktop", 5_000, 0, "9:0:a"),
                day("me", "2026-12-14", "Desktop", 2_000, 3_000, "9:0:a"),
            ]
        );
    }

    #[test]
    fn days_add_up_per_date_counting_only_what_the_recap_shows() {
        let days = [
            day("pc", "2026-12-14", "PC", 4_000, 1_000, "1"),
            day("tv", "2026-12-14", "TV", 2_000, 0, "1"),
        ];
        let date = NaiveDate::from_ymd_opt(2026, 12, 14).unwrap();
        assert_eq!(time_per_day(&days, RecapSource::All)[&date], 7_000);
        assert_eq!(time_per_day(&days, RecapSource::Video)[&date], 6_000);
        assert_eq!(time_per_day(&days, RecapSource::Music)[&date], 1_000);
    }

    #[test]
    fn devices_take_their_latest_name_the_busiest_first() {
        let devices = by_device(&[
            day("tv", "2026-12-14", "TV", 1_000, 0, "1"),
            day("pc", "2026-12-13", "Old desktop", 4_000, 0, "1"),
            day("pc", "2026-12-14", "Desktop", 1_000, 0, "1"),
        ]);
        let names: Vec<&str> = devices.iter().map(|d| d.name.as_str()).collect();
        assert_eq!(names, ["Desktop", "TV"]);
        assert_eq!(devices[0].day_ms.len(), 2);
    }
}
