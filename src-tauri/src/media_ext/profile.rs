//! Where an extension call's time goes, for `flow-ext run --profile`: the network (each request,
//! and the time any was in flight), the host functions it called, and its own JavaScript.
//! Addresses are kept without their query, which can carry tokens.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use super::io::{BrowserOpts, BrowserResult, Done, HostIo, HttpRequest, HttpResponse, Pending};

#[derive(Debug, Clone)]
pub struct Request {
    pub kind: &'static str,
    /// Host and path, without query or fragment.
    pub target: String,
    pub status: Option<u16>,
    /// From the start of the call.
    pub started: Duration,
    pub took: Duration,
    pub bytes: usize,
}

#[derive(Debug, Default)]
pub struct Profile {
    /// Time the call sat waiting for I/O to finish.
    pub waited: Duration,
    /// Per host function: calls and time spent in it.
    pub host: BTreeMap<String, (u32, Duration)>,
    pub requests: Vec<Request>,
}

pub type Recorder = Arc<Mutex<Profile>>;

fn lock(recorder: &Recorder) -> std::sync::MutexGuard<'_, Profile> {
    recorder
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

pub fn add_wait(recorder: &Recorder, waited: Duration) {
    lock(recorder).waited += waited;
}

pub fn add_host(recorder: &Recorder, name: &str, took: Duration) {
    let mut profile = lock(recorder);
    let entry = profile.host.entry(name.to_string()).or_default();
    entry.0 += 1;
    entry.1 += took;
}

/// An address without what follows the path.
pub fn without_query(url: &str) -> String {
    match url::Url::parse(url) {
        Ok(parsed) => format!("{}{}", parsed.host_str().unwrap_or_default(), parsed.path()),
        Err(_) => url.split(['?', '#']).next().unwrap_or_default().to_string(),
    }
}

/// Records every request the call makes through `inner`.
pub struct ProfilingIo {
    pub inner: Arc<dyn HostIo>,
    pub recorder: Recorder,
    pub origin: Instant,
}

impl ProfilingIo {
    fn record<T: Send + 'static>(
        &self,
        kind: &'static str,
        target: String,
        done: Done<T>,
        status: fn(&T) -> (Option<u16>, usize),
    ) -> Done<T> {
        let (recorder, origin) = (self.recorder.clone(), self.origin);
        let started = origin.elapsed();
        Box::new(move |result| {
            let (status, bytes) = result.as_ref().map_or((None, 0), status);
            lock(&recorder).requests.push(Request {
                kind,
                target,
                status,
                started,
                took: origin.elapsed().saturating_sub(started),
                bytes,
            });
            done(result);
        })
    }
}

impl HostIo for ProfilingIo {
    fn fetch(&self, ext: &str, request: HttpRequest, done: Done<HttpResponse>) -> Pending {
        let target = without_query(&request.url);
        let done = self.record("fetch", target, done, |r| (Some(r.status), r.text.len()));
        self.inner.fetch(ext, request, done)
    }

    fn sleep(&self, duration: Duration, done: Done<()>) -> Pending {
        self.inner.sleep(duration, done)
    }

    fn browser(
        &self,
        ext: &str,
        url: String,
        opts: BrowserOpts,
        done: Done<BrowserResult>,
    ) -> Pending {
        let target = without_query(&url);
        let done = self.record("browser", target, done, |_| (None, 0));
        self.inner.browser(ext, url, opts, done)
    }
}

/// Time at least one request was in flight; overlapping requests count once.
pub fn network_time(requests: &[Request]) -> Duration {
    let mut spans: Vec<(Duration, Duration)> = requests
        .iter()
        .map(|r| (r.started, r.started + r.took))
        .collect();
    spans.sort();
    let mut total = Duration::ZERO;
    let mut current: Option<(Duration, Duration)> = None;
    for (start, end) in spans {
        match current {
            Some((from, to)) if start <= to => current = Some((from, to.max(end))),
            Some((from, to)) => {
                total += to.saturating_sub(from);
                current = Some((start, end));
            }
            None => current = Some((start, end)),
        }
    }
    if let Some((from, to)) = current {
        total += to.saturating_sub(from);
    }
    total
}

fn ms(duration: Duration) -> String {
    format!("{:.0} ms", duration.as_secs_f64() * 1000.0)
}

/// The report `flow-ext run --profile` prints.
pub fn report(profile: &Profile, total: Duration) -> String {
    let host: Duration = profile.host.values().map(|(_, took)| *took).sum();
    let js = total.saturating_sub(profile.waited).saturating_sub(host);
    let mut out = String::new();
    let _ = writeln!(out, "total {}", ms(total));
    let _ = writeln!(
        out,
        "  waiting on I/O {}  (network busy {} over {} requests)",
        ms(profile.waited),
        ms(network_time(&profile.requests)),
        profile.requests.len()
    );
    let _ = writeln!(out, "  host functions {}", ms(host));
    let _ = writeln!(out, "  JavaScript     {}", ms(js));
    let mut busiest: Vec<_> = profile.host.iter().collect();
    busiest.sort_by_key(|(_, (_, took))| std::cmp::Reverse(*took));
    for (name, (calls, took)) in busiest.into_iter().take(8) {
        let _ = writeln!(out, "    {name:<18} {calls:>4}x  {}", ms(*took));
    }
    // The live host runs at most a few of an extension's requests at once; the rest queue.
    let _ = writeln!(
        out,
        "requests (start, time including any wait for a free request slot, status, size):"
    );
    for r in &profile.requests {
        let _ = writeln!(
            out,
            "  +{:>6}  {:>7}  {:>4}  {:>8} B  {} {}",
            ms(r.started),
            ms(r.took),
            r.status.map_or_else(|| "-".to_string(), |s| s.to_string()),
            r.bytes,
            r.kind,
            r.target
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(start_ms: u64, took_ms: u64) -> Request {
        Request {
            kind: "fetch",
            target: String::new(),
            status: Some(200),
            started: Duration::from_millis(start_ms),
            took: Duration::from_millis(took_ms),
            bytes: 0,
        }
    }

    #[test]
    fn overlapping_requests_count_once() {
        let requests = [request(0, 100), request(50, 100), request(300, 50)];
        assert_eq!(network_time(&requests), Duration::from_millis(200));
        assert_eq!(network_time(&[]), Duration::ZERO);
    }

    #[test]
    fn addresses_lose_their_query() {
        assert_eq!(
            without_query("https://cdn.tld/v/x.m3u8?token=secret#t"),
            "cdn.tld/v/x.m3u8"
        );
        assert_eq!(without_query("not a url?token=1"), "not a url");
    }

    #[test]
    fn javascript_is_what_the_rest_leaves() {
        let mut profile = Profile {
            waited: Duration::from_millis(600),
            ..Profile::default()
        };
        profile
            .host
            .insert("htmlParse".into(), (3, Duration::from_millis(150)));
        let text = report(&profile, Duration::from_millis(1000));
        assert!(text.contains("JavaScript     250 ms"), "{text}");
        assert!(text.contains("htmlParse"));
    }
}
