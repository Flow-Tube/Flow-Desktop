//! `watch_time`: this profile's daily totals go out as Android writes them, and other devices' days
//! merge in by keeping the larger time, never this profile's own.

use flow_desktop_lib::sync::canonical::Collection;
use flow_desktop_lib::sync::export::export_collections;
use flow_desktop_lib::sync2::batches::{apply_batches, mark_sent, outgoing_batches, parse_batch};
use sqlx::SqlitePool;
use sqlx::sqlite::SqlitePoolOptions;

const HEAD: &str = "00000000000000000000000000000000000000000000000000000000000000aa";
const LINK: &str = "default-link";

async fn memory_pool() -> SqlitePool {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();
    pool
}

fn phone_day(date: &str, video_ms: i64, music_ms: i64, hlc: &str, device: &str) -> String {
    format!(
        r#"{{"date":"{date}","device":"{device}","hlc":"{hlc}","id":"phone-ledger:{date}","ledger":"phone-ledger","musicMs":{music_ms},"videoMs":{video_ms}}}"#
    )
}

async fn receive(pool: &SqlitePool, lines: &[String]) {
    let content = format!(
        "{{\"collection\":\"watch_time\",\"head\":\"{HEAD}\",\"link\":\"{LINK}\"}}\n{}",
        lines.join("\n")
    );
    let batch = parse_batch(content.as_bytes()).unwrap();
    assert_eq!(batch.collection, Some(Collection::WatchTime));
    apply_batches(pool, "device-b", "phone-did", &[batch], 0)
        .await
        .unwrap();
}

async fn held(pool: &SqlitePool) -> Vec<(String, String, String, i64, i64)> {
    sqlx::query_as(
        "SELECT ledger, date, device, video_ms, music_ms FROM linked_watch_time ORDER BY date",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn another_devices_days_merge_by_keeping_the_larger_time() {
    let pool = memory_pool().await;
    receive(
        &pool,
        &[
            phone_day("2026-12-14", 4_000, 900, "100:0:phone", "Pixel"),
            phone_day("2026-12-15", 1_000, 0, "100:0:phone", "Pixel"),
        ],
    )
    .await;
    receive(
        &pool,
        &[phone_day(
            "2026-12-14",
            3_000,
            1_200,
            "200:0:phone",
            "Pixel 9",
        )],
    )
    .await;

    let rows = held(&pool).await;
    assert_eq!(
        rows,
        [
            (
                "phone-ledger".into(),
                "2026-12-14".into(),
                "Pixel 9".into(),
                4_000,
                1_200
            ),
            (
                "phone-ledger".into(),
                "2026-12-15".into(),
                "Pixel".into(),
                1_000,
                0
            ),
        ]
    );
    receive(
        &pool,
        &[phone_day(
            "2026-12-14",
            3_000,
            1_200,
            "200:0:phone",
            "Pixel 9",
        )],
    )
    .await;
    assert_eq!(held(&pool).await, rows, "applying again changes nothing");
}

#[tokio::test]
async fn own_days_go_out_once_and_come_back_ignored() {
    let pool = memory_pool().await;
    sqlx::query("INSERT INTO recap_months (source, month, record) VALUES ('video', '2026-12', ?)")
        .bind(r#"{"views":1,"watchedMs":5000,"dayMs":{"14":5000}}"#)
        .execute(&pool)
        .await
        .unwrap();

    let exported = export_collections(&pool, "device-a", &[Collection::WatchTime])
        .await
        .unwrap();
    let line = String::from_utf8(exported[0].ndjson.clone()).unwrap();
    let ledger: String = sqlx::query_scalar("SELECT ledger FROM recap_ledger")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(
        line.starts_with(r#"{"date":"2026-12-14","device":""#)
            && line.contains(&format!(
                r#""id":"{ledger}:2026-12-14","ledger":"{ledger}","musicMs":0,"videoMs":5000}}"#
            )),
        "{line}"
    );

    let first = outgoing_batches(&pool, exported, HEAD, LINK, 0)
        .await
        .unwrap();
    assert_eq!(first.batches.len(), 1);
    mark_sent(&pool, &first).await.unwrap();
    let again = export_collections(&pool, "device-a", &[Collection::WatchTime])
        .await
        .unwrap();
    let second = outgoing_batches(&pool, again, HEAD, LINK, 1).await.unwrap();
    assert!(second.batches.is_empty(), "a new stamp alone sends nothing");

    receive(&pool, &[line]).await;
    assert!(
        held(&pool).await.is_empty(),
        "this profile's own days stay out"
    );
}
