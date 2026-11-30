//! The I/O an extension call can start (fetch, sleep, browser), behind one trait so the same
//! sandbox runs live or against recorded fixtures.

use std::time::Duration;

use serde::{Deserialize, Serialize, Serializer};

use super::error::ErrorKind;
use super::permissions::Allowlist;

#[derive(Debug, Clone)]
pub enum IoError {
    /// Becomes a `FlowError` with this kind in the extension.
    Flow(ErrorKind, String),
    /// Becomes a plain `Error` (a bug in the extension, such as an unlisted host).
    Plain(String),
}

pub type Done<T> = Box<dyn FnOnce(Result<T, IoError>) + Send>;

/// Something in flight that must stop when its call ends.
pub trait Cancel {
    fn cancel(&self);
}

impl Cancel for tokio::task::AbortHandle {
    fn cancel(&self) {
        self.abort();
    }
}

pub type Pending = Option<Box<dyn Cancel>>;

pub trait HostIo: Send + Sync {
    fn fetch(&self, ext: &str, request: HttpRequest, done: Done<HttpResponse>) -> Pending;
    fn sleep(&self, duration: Duration, done: Done<()>) -> Pending;
    fn browser(
        &self,
        ext: &str,
        url: String,
        opts: BrowserOpts,
        done: Done<BrowserResult>,
    ) -> Pending;
}

#[derive(Debug, Clone)]
pub struct HttpRequest {
    pub method: String,
    pub url: String,
    /// The extension's headers plus the host defaults, without cookies.
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    pub follow_redirects: bool,
    pub timeout: Duration,
    pub allow: Allowlist,
    /// The call's jar, or `None` when the extension opted out (`cookies: false`).
    pub jar: Option<CookieJar>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponse {
    pub status: u16,
    pub url: String,
    #[serde(serialize_with = "pairs_as_map")]
    pub headers: Vec<(String, String)>,
    pub set_cookies: Vec<String>,
    pub text: String,
    /// Set-Cookie values per host, in the order the hops answered, for the call's jar.
    #[serde(skip)]
    pub jar_updates: Vec<(String, Vec<String>)>,
}

pub fn pairs_as_map<S: Serializer>(
    pairs: &[(String, String)],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.collect_map(pairs.iter().map(|(name, value)| (name, value)))
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserOpts {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wait_for_selector: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wait_for_cookie: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capture_requests: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fetch: Option<BrowserFetch>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timeout_ms: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct BrowserFetch {
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub headers: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct BrowserResult {
    pub url: String,
    pub html: String,
    pub cookies: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requests: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fetched: Option<BrowserFetched>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct BrowserFetched {
    pub status: u16,
    pub text: String,
}

#[derive(Debug, Clone)]
struct Cookie {
    domain: String,
    name: String,
    value: String,
}

/// One call's in-memory cookies (G5). Never shared with any other client (host-changes Y3).
#[derive(Debug, Clone, Default)]
pub struct CookieJar(Vec<Cookie>);

impl CookieJar {
    pub fn store(&mut self, host: &str, set_cookies: &[String]) {
        for line in set_cookies {
            let mut parts = line.split(';');
            let pair = parts.next().unwrap_or_default();
            let Some(eq) = pair.find('=').filter(|&eq| eq >= 1) else {
                continue;
            };
            let domain = parts
                .map(str::trim)
                .find(|attr| {
                    attr.get(..7)
                        .is_some_and(|key| key.eq_ignore_ascii_case("domain="))
                })
                .map_or_else(
                    || host.to_string(),
                    |attr| attr[7..].trim_start_matches('.').to_ascii_lowercase(),
                );
            let name = pair[..eq].trim().to_string();
            self.0.retain(|c| !(c.domain == domain && c.name == name));
            self.0.push(Cookie {
                domain,
                name,
                value: pair[eq + 1..].trim().to_string(),
            });
        }
    }

    pub fn header_for(&self, host: &str) -> String {
        self.0
            .iter()
            .filter(|c| {
                host == c.domain
                    || host
                        .strip_suffix(c.domain.as_str())
                        .is_some_and(|rest| rest.ends_with('.'))
            })
            .map(|c| format!("{}={}", c.name, c.value))
            .collect::<Vec<_>>()
            .join("; ")
    }
}

/// The Cookie header for one hop: the extension's own `Cookie` first, then the jar's.
pub fn cookie_header(
    explicit: Option<&str>,
    jar: Option<&CookieJar>,
    host: &str,
) -> Option<String> {
    let from_jar = jar
        .map(|jar| jar.header_for(host))
        .filter(|c| !c.is_empty());
    match (explicit.filter(|c| !c.is_empty()), from_jar) {
        (Some(own), Some(jar)) => Some(format!("{own}; {jar}")),
        (Some(own), None) => Some(own.to_string()),
        (None, jar) => jar,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jar_keeps_the_newest_value_and_matches_subdomains() {
        let mut jar = CookieJar::default();
        jar.store(
            "www.site.tld",
            &[
                "a=1; Path=/".into(),
                "b=2; Domain=.site.tld".into(),
                "=bad".into(),
            ],
        );
        jar.store("www.site.tld", &["a=3".into()]);
        assert_eq!(jar.header_for("www.site.tld"), "b=2; a=3");
        assert_eq!(jar.header_for("cdn.site.tld"), "b=2");
        assert_eq!(jar.header_for("othersite.tld"), "");
        assert_eq!(
            cookie_header(Some("x=9"), Some(&jar), "cdn.site.tld").as_deref(),
            Some("x=9; b=2")
        );
        assert_eq!(cookie_header(None, None, "cdn.site.tld"), None);
    }
}
