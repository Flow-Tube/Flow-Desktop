//! A channel's uploads feed: the one place it is fetched and parsed. RSS gives
//! exact dates, views, descriptions and each upload's kind (its link opens the
//! Shorts player or the watch page), but no length.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};
use std::time::{Duration, Instant};

use reqwest::StatusCode;

use crate::api::innertube::transport::block;
use crate::api::innertube::transport::error::is_unusual_traffic_page;
use crate::models::video::VideoSummary;

const DEFAULT_RETRY_DELAY: Duration = Duration::from_millis(1_500);
const MAX_RETRY_DELAY: Duration = Duration::from_secs(10);
/// How long a feed just read is handed to the next caller instead of asking again. Several screens load the
/// subscription feed at the same moment, and the site answers a burst of the same feeds with 503.
const REUSE_FOR: Duration = Duration::from_secs(30);
/// How long feeds are not asked for after the site refused one even on the retry.
const PAUSE_AFTER_REFUSAL: Duration = Duration::from_secs(60);
/// A publish date this far ahead is a scheduled premiere or stream, not clock skew.
const UPCOMING_MARGIN_SECS: i64 = 60;
const SNIPPET_CHARS: usize = 300;
/// Title markers of uploads only members can play. Titles only: the site's stock
/// "join this channel" call to action sits in ordinary descriptions.
const MEMBERS_ONLY_MARKERS: [&str; 6] = [
    "members only",
    "members-only",
    "member only",
    "member-only",
    "membership only",
    "requires membership",
];

fn xml_text(source: &str, tag: &str) -> Option<String> {
    let start_tag = format!("<{tag}>");
    let end_tag = format!("</{tag}>");
    let start = source.find(&start_tag)? + start_tag.len();
    let end = source[start..].find(&end_tag)? + start;
    Some(decode_xml_entities(source[start..end].trim()))
}

fn xml_attr(source: &str, tag_prefix: &str, attr: &str) -> Option<String> {
    let tag_start = source.find(tag_prefix)?;
    let tag_end = source[tag_start..].find('>')? + tag_start;
    let tag = &source[tag_start..tag_end];
    let attr_prefix = format!("{attr}=\"");
    let value_start = tag.find(&attr_prefix)? + attr_prefix.len();
    let value_end = tag[value_start..].find('"')? + value_start;
    Some(decode_xml_entities(tag[value_start..value_end].trim()))
}

fn decode_xml_entities(value: &str) -> String {
    value
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

fn plural(count: i64, unit: &str) -> String {
    format!("{count} {unit}{} ago", if count == 1 { "" } else { "s" })
}

fn format_relative_published(elapsed: chrono::TimeDelta) -> String {
    let days = elapsed.num_days();
    if days >= 365 {
        plural(days / 365, "year")
    } else if days >= 30 {
        plural(days / 30, "month")
    } else if days >= 7 {
        plural(days / 7, "week")
    } else if days >= 1 {
        plural(days, "day")
    } else if elapsed.num_hours() >= 1 {
        plural(elapsed.num_hours(), "hour")
    } else if elapsed.num_minutes() >= 1 {
        plural(elapsed.num_minutes(), "minute")
    } else {
        "Just now".to_string()
    }
}

fn with_separators(count: u64) -> String {
    let digits = count.to_string();
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    for (index, digit) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index).is_multiple_of(3) {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

#[must_use]
pub fn is_members_only_title(title: &str) -> bool {
    let title = title.to_lowercase();
    MEMBERS_ONLY_MARKERS
        .iter()
        .any(|marker| title.contains(marker))
}

/// Whether an entry's link opens the Shorts player, or `None` when it names neither player.
fn is_short_link(entry: &str) -> Option<bool> {
    let href = xml_attr(entry, "<link", "href")?;
    let path = href.split_once("youtube.com/")?.1;
    if path.starts_with("shorts/") {
        Some(true)
    } else if path.starts_with("watch") {
        Some(false)
    } else {
        None
    }
}

/// A channel's feed: its name and uploads, each upload with its publish time in seconds.
#[derive(Debug, Default)]
pub struct RssFeed {
    pub channel_name: Option<String>,
    pub videos: Vec<(i64, VideoSummary)>,
    /// Uploads whose link names no player, so whether they are Shorts is unknown.
    pub unclassified: HashSet<String>,
}

#[must_use]
pub fn parse_rss_feed(channel_id: &str, xml: &str) -> RssFeed {
    parse_rss_feed_at(channel_id, xml, chrono::Utc::now())
}

fn parse_rss_feed_at(channel_id: &str, xml: &str, now: chrono::DateTime<chrono::Utc>) -> RssFeed {
    let channel_name = xml_text(xml, "name");
    let mut unclassified = HashSet::new();
    let videos = xml
        .split("<entry>")
        .skip(1)
        .filter_map(|entry| {
            let entry = entry.split("</entry>").next().unwrap_or(entry);
            let video_id = xml_text(entry, "yt:videoId")?;
            let title = xml_text(entry, "title").unwrap_or_else(|| "Untitled video".to_string());
            let published = xml_text(entry, "published")
                .and_then(|value| chrono::DateTime::parse_from_rfc3339(&value).ok())
                .map(|date| date.with_timezone(&chrono::Utc));
            let elapsed = published.map(|date| now.signed_duration_since(date));
            let is_upcoming =
                elapsed.is_some_and(|elapsed| elapsed.num_seconds() < -UPCOMING_MARGIN_SECS);
            let view_count = xml_attr(entry, "<media:statistics", "views")
                .and_then(|value| value.parse::<u64>().ok());
            let snippet = xml_text(entry, "media:description")
                .filter(|text| !text.is_empty())
                .map(|text| text.chars().take(SNIPPET_CHARS).collect());
            let is_short = is_short_link(entry);
            if is_short.is_none() {
                unclassified.insert(video_id.clone());
            }

            Some((
                published.map_or(0, |date| date.timestamp()),
                VideoSummary {
                    thumbnail_url: xml_attr(entry, "<media:thumbnail", "url").or_else(|| {
                        Some(format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"))
                    }),
                    duration_seconds: xml_attr(entry, "<media:content", "duration")
                        .and_then(|value| value.parse::<u64>().ok()),
                    published_text: elapsed.filter(|_| !is_upcoming).map(|elapsed| {
                        format_relative_published(elapsed.max(chrono::TimeDelta::zero()))
                    }),
                    published_at_ms: published
                        .filter(|_| !is_upcoming)
                        .and_then(|date| u64::try_from(date.timestamp_millis()).ok()),
                    // A premiere has no views to speak of, and the feed writes 0.
                    view_count_text: view_count
                        .filter(|_| !is_upcoming)
                        .map(|views| format!("{} views", with_separators(views))),
                    view_count: view_count.filter(|_| !is_upcoming),
                    is_upcoming,
                    upcoming_start_ms: published
                        .filter(|_| is_upcoming)
                        .and_then(|date| u64::try_from(date.timestamp_millis()).ok()),
                    is_members_only: is_members_only_title(&title),
                    is_short: is_short.unwrap_or(false),
                    snippet,
                    channel_name: channel_name
                        .clone()
                        .unwrap_or_else(|| "Subscribed channel".to_string()),
                    channel_id: Some(channel_id.to_string()),
                    id: video_id,
                    title,
                    ..Default::default()
                },
            ))
        })
        .collect();

    RssFeed {
        channel_name,
        videos,
        unclassified,
    }
}

/// How long to wait before the one retry, or `None` when the failure will not
/// pass on its own (a 404, a removed channel).
fn retry_delay(status: Option<StatusCode>, retry_after: Option<&str>) -> Option<Duration> {
    if let Some(status) = status
        && status != StatusCode::TOO_MANY_REQUESTS
        && !status.is_server_error()
    {
        return None;
    }
    Some(
        retry_after
            .and_then(|value| value.trim().parse::<u64>().ok())
            .map_or(DEFAULT_RETRY_DELAY, Duration::from_secs)
            .clamp(DEFAULT_RETRY_DELAY, MAX_RETRY_DELAY),
    )
}

enum Attempt {
    Feed(String),
    Failed {
        reason: String,
        retry_after: Option<Duration>,
        /// The site answered 429 or 5xx: it wants fewer requests.
        refused: bool,
    },
}

async fn attempt(client: &reqwest::Client, url: &str) -> Attempt {
    if block::holds_request() {
        return Attempt::Failed {
            reason: "waiting while Google blocks this network".into(),
            retry_after: None,
            refused: false,
        };
    }
    let response = match client.get(url).send().await {
        Ok(response) => response,
        Err(error) => {
            return Attempt::Failed {
                reason: error.to_string(),
                retry_after: retry_delay(None, None),
                refused: false,
            };
        }
    };
    let status = response.status();
    if !status.is_success() {
        let retry_after = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok())
            .map(ToOwned::to_owned);
        let final_url = response.url().to_string();
        let body = response.text().await.unwrap_or_default();
        if is_unusual_traffic_page(status.as_u16(), &final_url, &body) {
            block::record_block();
            return Attempt::Failed {
                reason: "Google flagged unusual traffic from this network".into(),
                retry_after: None,
                refused: false,
            };
        }
        return Attempt::Failed {
            reason: format!("HTTP {status}"),
            retry_after: retry_delay(Some(status), retry_after.as_deref()),
            refused: status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error(),
        };
    }
    block::record_answer();
    match response.text().await {
        Ok(body) if !body.trim().is_empty() => Attempt::Feed(body),
        Ok(_) => Attempt::Failed {
            reason: "empty body".into(),
            retry_after: None,
            refused: false,
        },
        Err(error) => Attempt::Failed {
            reason: error.to_string(),
            retry_after: retry_delay(None, None),
            refused: false,
        },
    }
}

/// A channel's feed, shared with everyone asking for it at the same time.
pub async fn fetch_rss(client: &reqwest::Client, channel_id: &str) -> Result<String, String> {
    shared(
        &FEEDS,
        channel_id,
        Instant::now(),
        fetch_fresh(client, channel_id),
    )
    .await
}

type Feed = Result<String, String>;
type SharedFeed = Arc<tokio::sync::OnceCell<(Instant, Feed)>>;

/// Feeds being read or just read, by channel.
static FEEDS: LazyLock<Mutex<HashMap<String, SharedFeed>>> = LazyLock::new(Mutex::default);
static PAUSED_UNTIL: Mutex<Option<Instant>> = Mutex::new(None);

/// Callers asking for the same channel at once wait for one request; a feed read less than
/// [`REUSE_FOR`] ago is handed out again. A failure is shared only with those already waiting.
async fn shared(
    feeds: &Mutex<HashMap<String, SharedFeed>>,
    channel_id: &str,
    now: Instant,
    fetch: impl Future<Output = Feed>,
) -> Feed {
    let cell = {
        let mut feeds = feeds.lock().unwrap_or_else(PoisonError::into_inner);
        feeds.retain(|_, cell| {
            cell.get().is_none_or(|(read, feed)| {
                feed.is_ok() && now.saturating_duration_since(*read) < REUSE_FOR
            })
        });
        Arc::clone(feeds.entry(channel_id.to_string()).or_default())
    };
    let (_, feed) = cell
        .get_or_init(|| async { (Instant::now(), fetch.await) })
        .await;
    feed.clone()
}

/// Whether feeds are paused at `now`, ending a pause that is over.
fn paused(until: &mut Option<Instant>, now: Instant) -> bool {
    if until.is_some_and(|end| now >= end) {
        *until = None;
    }
    until.is_some()
}

/// A channel's feed, retried once after a 429, a 5xx or a dropped connection: a
/// sweep over hundreds of channels meets the odd one, and without the retry
/// that channel's uploads vanish until the next refresh. When the site refuses the
/// retry too, the remaining channels wait instead of being refused one by one.
async fn fetch_fresh(client: &reqwest::Client, channel_id: &str) -> Feed {
    if paused(
        &mut PAUSED_UNTIL.lock().unwrap_or_else(PoisonError::into_inner),
        Instant::now(),
    ) {
        return Err("waiting: YouTube refused feeds a moment ago".into());
    }
    let url = format!("https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}");
    let failure = match attempt(client, &url).await {
        Attempt::Feed(body) => return Ok(body),
        Attempt::Failed {
            retry_after: Some(delay),
            ..
        } => {
            tokio::time::sleep(delay).await;
            attempt(client, &url).await
        }
        failed @ Attempt::Failed { .. } => failed,
    };
    match failure {
        Attempt::Feed(body) => Ok(body),
        Attempt::Failed {
            reason, refused, ..
        } => {
            if refused {
                let mut until = PAUSED_UNTIL.lock().unwrap_or_else(PoisonError::into_inner);
                if until.is_none() {
                    tracing::warn!(seconds = PAUSE_AFTER_REFUSAL.as_secs(), %reason, "YouTube refuses feeds; pausing them");
                }
                *until = Some(Instant::now() + PAUSE_AFTER_REFUSAL);
            }
            Err(reason)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn block_on<F: Future>(future: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .unwrap()
            .block_on(future)
    }

    #[test]
    fn callers_at_the_same_time_share_one_request() {
        let feeds = Mutex::default();
        let count = std::sync::atomic::AtomicUsize::new(0);
        let calls = &count;
        let fetch = move || async move {
            calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            tokio::time::sleep(Duration::from_millis(20)).await;
            Ok::<_, String>("feed".to_string())
        };
        let now = Instant::now();
        let (first, second) = block_on(async {
            tokio::join!(
                shared(&feeds, "UC1", now, fetch()),
                shared(&feeds, "UC1", now, fetch())
            )
        });
        assert_eq!((first, second), (Ok("feed".into()), Ok("feed".into())));
        assert_eq!(count.load(std::sync::atomic::Ordering::SeqCst), 1);
    }

    #[test]
    fn a_feed_is_reused_briefly_and_a_failure_not_at_all() {
        let feeds = Mutex::default();
        let now = Instant::now();
        let read = |feed: Feed, at: Instant| block_on(shared(&feeds, "UC1", at, async { feed }));
        assert_eq!(read(Ok("old".into()), now), Ok("old".into()));
        assert_eq!(
            read(Ok("new".into()), now + REUSE_FOR / 2),
            Ok("old".into())
        );
        assert_eq!(
            read(Err("503".into()), now + REUSE_FOR * 2),
            Err("503".into())
        );
        assert_eq!(
            read(Ok("new".into()), now + REUSE_FOR * 2),
            Ok("new".into())
        );
    }

    #[test]
    fn a_pause_ends_on_time() {
        let now = Instant::now();
        let mut until = Some(now + PAUSE_AFTER_REFUSAL);
        assert!(paused(&mut until, now));
        assert!(!paused(&mut until, now + PAUSE_AFTER_REFUSAL));
        assert_eq!(until, None);
        assert!(!paused(&mut None, now));
    }

    const NOW: &str = "2026-10-20T12:00:00+00:00";

    fn entry(id: &str, title: &str, published: &str, views: u64) -> String {
        format!(
            "<entry><yt:videoId>{id}</yt:videoId><title>{title}</title>\
             <link rel=\"alternate\" href=\"https://www.youtube.com/watch?v={id}\"/><published>{published}</published>\
             <media:group><media:description>About {id}</media:description>\
             <media:community><media:statistics views=\"{views}\"/></media:community></media:group></entry>"
        )
    }

    fn parse_feed(entries: &[String]) -> RssFeed {
        let xml = format!(
            "<feed><author><name>Chan</name></author>{}</feed>",
            entries.join("")
        );
        let now = chrono::DateTime::parse_from_rfc3339(NOW)
            .unwrap()
            .with_timezone(&chrono::Utc);
        parse_rss_feed_at("UCx", &xml, now)
    }

    fn parse(entries: &[String]) -> Vec<VideoSummary> {
        parse_feed(entries)
            .videos
            .into_iter()
            .map(|(_, video)| video)
            .collect()
    }

    #[test]
    fn the_link_tells_a_short_from_a_video() {
        let short =
            entry("s", "Clip", "2026-10-19T12:00:00+00:00", 5).replace("watch?v=s", "shorts/s");
        let unlinked = entry("u", "Odd", "2026-10-19T12:00:00+00:00", 5)
            .replace("https://www.youtube.com/watch?v=u", "https://example.com/u");
        let video = entry("v", "Talk", "2026-10-19T12:00:00+00:00", 5);
        let feed = parse_feed(&[short, unlinked, video]);
        let kinds: Vec<bool> = feed.videos.iter().map(|(_, v)| v.is_short).collect();
        assert_eq!(kinds, [true, false, false]);
        assert_eq!(feed.unclassified, HashSet::from(["u".to_string()]));
    }

    #[test]
    fn an_upload_reads_its_views_description_and_age() {
        let videos = parse(&[entry("a", "Hello", "2026-10-18T12:00:00+00:00", 1_234_567)]);
        assert_eq!(
            videos[0].view_count_text.as_deref(),
            Some("1,234,567 views")
        );
        assert_eq!(videos[0].view_count, Some(1_234_567));
        assert_eq!(videos[0].snippet.as_deref(), Some("About a"));
        assert_eq!(videos[0].published_text.as_deref(), Some("2 days ago"));
        assert!(!videos[0].is_upcoming);
    }

    #[test]
    fn a_future_date_is_upcoming_not_just_now() {
        let videos = parse(&[entry("b", "Premiere", "2026-10-21T18:00:00+00:00", 0)]);
        assert!(videos[0].is_upcoming);
        assert_eq!(videos[0].published_text, None);
        assert_eq!(videos[0].view_count_text, None);
        assert_eq!(videos[0].upcoming_start_ms, Some(1_792_605_600_000));
    }

    #[test]
    fn members_only_is_read_from_the_title_only() {
        let videos = parse(&[
            entry(
                "c",
                "Bonus stream (Members Only)",
                "2026-10-19T12:00:00+00:00",
                5,
            ),
            entry(
                "d",
                "Join this channel to get perks",
                "2026-10-19T12:00:00+00:00",
                5,
            ),
        ]);
        assert!(videos[0].is_members_only);
        assert!(!videos[1].is_members_only);
    }

    #[test]
    fn a_real_feed_has_its_views_and_descriptions() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/innertube/rss_ltt.xml");
        let Ok(xml) = std::fs::read_to_string(&path) else {
            eprintln!("skipped: {} is missing", path.display());
            return;
        };
        let RssFeed {
            channel_name: name,
            videos,
            unclassified,
        } = parse_rss_feed("UCXuqSBlHAE6Xw-yeJA0Tunw", &xml);
        assert_eq!(name.as_deref(), Some("Linus Tech Tips"));
        assert!(unclassified.is_empty());
        assert_eq!(videos.len(), 15);
        assert!(
            videos
                .iter()
                .all(|(seconds, video)| *seconds > 0 && video.view_count.is_some())
        );
        assert!(
            videos
                .iter()
                .filter(|(_, video)| video.snippet.is_some())
                .count()
                >= 10
        );
    }

    #[test]
    fn only_rate_limits_server_errors_and_dropped_connections_are_retried() {
        assert_eq!(retry_delay(Some(StatusCode::NOT_FOUND), None), None);
        assert_eq!(
            retry_delay(Some(StatusCode::TOO_MANY_REQUESTS), Some("4")),
            Some(Duration::from_secs(4))
        );
        assert_eq!(
            retry_delay(Some(StatusCode::BAD_GATEWAY), Some("120")),
            Some(MAX_RETRY_DELAY)
        );
        assert_eq!(retry_delay(None, None), Some(DEFAULT_RETRY_DELAY));
    }
}
