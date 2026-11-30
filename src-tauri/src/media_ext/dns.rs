//! Name lookups for extension traffic (the `flow.fetch` client and the `/mext/` proxy). The system
//! resolver answers first; when it returns nothing, as when an ISP blocks a CDN by DNS, the name is
//! asked of Cloudflare and then Google over HTTPS. `YouTube`'s clients never use this (Y4).

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock};
use std::time::{Duration, Instant};

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use serde::Deserialize;

pub const SETTING: &str = crate::api::ip_family::ENCRYPTED_DNS_SETTING;

/// Queried by IP address, so asking them needs no lookup of its own.
const RESOLVERS: [&str; 2] = ["https://1.1.1.1/dns-query", "https://8.8.8.8/resolve"];
const QUERY_TIMEOUT: Duration = Duration::from_secs(5);
const MIN_TTL: u64 = 60;
const MAX_TTL: u64 = 3_600;
const MAX_CACHED: usize = 512;

static ENABLED: AtomicBool = AtomicBool::new(true);
/// Addresses by host name, with when they expire.
type Answers = HashMap<String, (Vec<IpAddr>, Instant)>;
static CACHE: LazyLock<Mutex<Answers>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// "Encrypted DNS for media sources": `fallback` (the default) or `off`.
pub fn apply_setting(key: &str, value: Option<&str>) -> bool {
    if key != SETTING {
        return false;
    }
    ENABLED.store(value != Some("off"), Ordering::Relaxed);
    true
}

#[derive(Deserialize)]
struct Answer {
    #[serde(rename = "type")]
    kind: u16,
    data: String,
    #[serde(rename = "TTL", default)]
    ttl: u64,
}

#[derive(Deserialize)]
struct Reply {
    #[serde(rename = "Status", default)]
    status: u32,
    #[serde(rename = "Answer", default)]
    answer: Vec<Answer>,
}

fn client() -> Option<&'static reqwest::Client> {
    static CLIENT: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            crate::api::app_proxy::with_app_network(reqwest::Client::builder())
                .tls_backend_rustls()
                .timeout(QUERY_TIMEOUT)
                .build()
                .ok()
        })
        .as_ref()
}

/// The addresses and shortest TTL in a DNS JSON reply; CNAMEs in between are skipped.
fn addresses(reply: &Reply) -> Option<(Vec<IpAddr>, u64)> {
    if reply.status != 0 {
        return None;
    }
    let found: Vec<(IpAddr, u64)> = reply
        .answer
        .iter()
        .filter(|a| matches!(a.kind, 1 | 28))
        .filter_map(|a| a.data.parse().ok().map(|ip| (ip, a.ttl)))
        .collect();
    let ttl = found.iter().map(|(_, ttl)| *ttl).min()?;
    Some((found.into_iter().map(|(ip, _)| ip).collect(), ttl))
}

async fn ask(resolver: &str, host: &str) -> Option<(Vec<IpAddr>, u64)> {
    let client = client()?;
    let query = |kind: &'static str| async move {
        let url =
            reqwest::Url::parse_with_params(resolver, [("name", host), ("type", kind)]).ok()?;
        let reply = client
            .get(url)
            .header(reqwest::header::ACCEPT, "application/dns-json")
            .send()
            .await
            .ok()?
            .json::<Reply>()
            .await
            .ok()?;
        addresses(&reply)
    };
    let (v4, v6) = futures_util::join!(query("A"), query("AAAA"));
    let mut ips = Vec::new();
    let mut ttl = MAX_TTL;
    for (found, found_ttl) in [v4, v6].into_iter().flatten() {
        ips.extend(found);
        ttl = ttl.min(found_ttl);
    }
    (!ips.is_empty()).then_some((ips, ttl))
}

async fn over_https(host: &str) -> Option<Vec<IpAddr>> {
    if let Some((ips, until)) = CACHE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get(host)
        && Instant::now() < *until
    {
        return Some(ips.clone());
    }
    for resolver in RESOLVERS {
        if let Some((ips, ttl)) = ask(resolver, host).await {
            tracing::info!(target: "flow_desktop::media_ext", %host, "resolved over encrypted DNS");
            let mut cache = CACHE
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            if cache.len() >= MAX_CACHED {
                cache.clear();
            }
            cache.insert(
                host.to_string(),
                (
                    ips.clone(),
                    Instant::now() + Duration::from_secs(ttl.clamp(MIN_TTL, MAX_TTL)),
                ),
            );
            return Some(ips);
        }
    }
    None
}

/// The system resolver, then encrypted DNS when it found nothing; Prefer IPv4 applies to both.
pub struct MediaResolver;

impl Resolve for MediaResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_owned();
        Box::pin(async move {
            let system = tokio::net::lookup_host((host.as_str(), 0)).await;
            let error = match system {
                Ok(found) => {
                    let addrs: Vec<SocketAddr> = found.collect();
                    if !addrs.is_empty() {
                        return Ok(
                            Box::new(crate::api::ip_family::narrow(addrs).into_iter()) as Addrs
                        );
                    }
                    None
                }
                Err(error) => Some(error),
            };
            if ENABLED.load(Ordering::Relaxed)
                && let Some(ips) = over_https(&host).await
            {
                let addrs = ips.into_iter().map(|ip| SocketAddr::new(ip, 0)).collect();
                return Ok(Box::new(crate::api::ip_family::narrow(addrs).into_iter()) as Addrs);
            }
            Err(error.map_or_else(|| format!("no address for {host}").into(), Into::into))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replies_give_addresses_and_the_shortest_ttl() {
        let reply: Reply = serde_json::from_value(serde_json::json!({
            "Status": 0,
            "Answer": [
                {"name": "a.example.", "type": 5, "TTL": 30, "data": "cdn.example."},
                {"name": "cdn.example.", "type": 1, "TTL": 300, "data": "192.0.2.1"},
                {"name": "cdn.example.", "type": 1, "TTL": 120, "data": "192.0.2.2"}
            ]
        }))
        .unwrap();
        let (ips, ttl) = addresses(&reply).unwrap();
        assert_eq!(
            ips,
            [
                "192.0.2.1".parse::<IpAddr>().unwrap(),
                "192.0.2.2".parse().unwrap()
            ]
        );
        assert_eq!(ttl, 120);
        let nxdomain: Reply = serde_json::from_value(serde_json::json!({"Status": 3})).unwrap();
        assert!(addresses(&nxdomain).is_none());
    }

    #[test]
    fn the_setting_turns_the_fallback_off() {
        assert!(apply_setting(SETTING, Some("off")));
        assert!(!ENABLED.load(Ordering::Relaxed));
        assert!(apply_setting(SETTING, None));
        assert!(ENABLED.load(Ordering::Relaxed));
        assert!(!apply_setting("other", Some("off")));
    }
}
