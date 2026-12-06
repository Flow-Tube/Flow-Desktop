//! `flow.cache`: small per-extension values with a TTL, kept in memory.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub trait ExtCache: Send + Sync {
    fn get(&self, ext: &str, key: &str) -> Option<String>;
    fn set(&self, ext: &str, key: &str, value: String, ttl: Duration);
}

const MAX_ENTRIES: usize = 4096;
const MAX_VALUE_BYTES: usize = 256 * 1024;

#[derive(Default)]
pub struct MemoryCache(Mutex<HashMap<(String, String), (String, Instant)>>);

impl ExtCache for MemoryCache {
    fn get(&self, ext: &str, key: &str) -> Option<String> {
        let map = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        map.get(&(ext.to_string(), key.to_string()))
            .filter(|(_, expires)| Instant::now() < *expires)
            .map(|(value, _)| value.clone())
    }

    fn set(&self, ext: &str, key: &str, value: String, ttl: Duration) {
        if value.len() > MAX_VALUE_BYTES || ttl.is_zero() {
            return;
        }
        let mut map = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let now = Instant::now();
        if map.len() >= MAX_ENTRIES {
            map.retain(|_, (_, expires)| now < *expires);
        }
        if map.len() < MAX_ENTRIES {
            map.insert((ext.to_string(), key.to_string()), (value, now + ttl));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_expire_and_stay_per_extension() {
        let cache = MemoryCache::default();
        cache.set("a", "k", "v".into(), Duration::from_secs(60));
        cache.set("a", "gone", "v".into(), Duration::ZERO);
        assert_eq!(cache.get("a", "k").as_deref(), Some("v"));
        assert_eq!(cache.get("b", "k"), None);
        assert_eq!(cache.get("a", "gone"), None);
    }
}
