//! Real network I/O for extension calls, on a client of its own (host-changes Y1–Y4): it never
//! touches `api::http::shared_client`, the innertube client or their defaults.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use reqwest::header::{HeaderName, HeaderValue};
use reqwest::{Client, Method, Url};
use tokio::runtime::Handle;
use tokio::sync::Semaphore;

use super::error::ErrorKind;
use super::io::{
    BrowserOpts, BrowserResult, Done, HostIo, HttpRequest, HttpResponse, Pending, cookie_header,
};

/// The one desktop-browser UA extensions, their hidden browser and their player proxy send (G7).
pub const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

const MAX_BODY_BYTES: usize = 8 * 1024 * 1024;
const MAX_REDIRECTS: usize = 20;
const IN_FLIGHT_PER_EXTENSION: usize = 6;

pub(crate) fn client() -> Result<&'static Client, String> {
    static CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            crate::api::app_proxy::with_app_network(Client::builder())
                .dns_resolver(super::dns::MediaResolver)
                .tls_backend_rustls()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(10))
                .pool_idle_timeout(Duration::from_secs(60))
                .build()
                .map_err(|error| format!("could not build the extension HTTP client: {error}"))
        })
        .as_ref()
        .map_err(Clone::clone)
}

pub struct LiveIo {
    handle: Handle,
    in_flight: Mutex<HashMap<String, Arc<Semaphore>>>,
}

impl LiveIo {
    pub fn new(handle: Handle) -> Self {
        Self {
            handle,
            in_flight: Mutex::new(HashMap::new()),
        }
    }

    fn limit_for(&self, ext: &str) -> Arc<Semaphore> {
        let mut map = self
            .in_flight
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        map.entry(ext.to_string())
            .or_insert_with(|| Arc::new(Semaphore::new(IN_FLIGHT_PER_EXTENSION)))
            .clone()
    }
}

impl HostIo for LiveIo {
    fn fetch(&self, ext: &str, request: HttpRequest, done: Done<HttpResponse>) -> Pending {
        let limit = self.limit_for(ext);
        let task = self.handle.spawn(async move {
            let Ok(_permit) = limit.acquire_owned().await else {
                return done(Err(network(
                    "fetch: the extension host is shutting down".into(),
                )));
            };
            done(fetch(request).await);
        });
        Some(Box::new(task.abort_handle()))
    }

    fn sleep(&self, duration: Duration, done: Done<()>) -> Pending {
        let task = self.handle.spawn(async move {
            tokio::time::sleep(duration).await;
            done(Ok(()));
        });
        Some(Box::new(task.abort_handle()))
    }

    fn browser(
        &self,
        _ext: &str,
        _url: String,
        _opts: BrowserOpts,
        done: Done<BrowserResult>,
    ) -> Pending {
        done(Err(super::io::IoError::Flow(
            ErrorKind::Blocked,
            "the hidden browser is not available yet".into(),
        )));
        None
    }
}

fn network(message: String) -> super::io::IoError {
    super::io::IoError::Flow(ErrorKind::Network, message)
}

fn plain(message: String) -> super::io::IoError {
    super::io::IoError::Plain(message)
}

async fn fetch(request: HttpRequest) -> Result<HttpResponse, super::io::IoError> {
    let HttpRequest {
        mut method,
        url,
        headers,
        mut body,
        follow_redirects,
        timeout,
        allow,
        mut jar,
    } = request;
    let explicit_cookie = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("cookie"))
        .map(|(_, value)| value.clone());
    let mut url = Url::parse(&url).map_err(|_| plain(format!("fetch: invalid URL {url}")))?;
    let mut jar_updates = Vec::new();
    for _ in 0..=MAX_REDIRECTS {
        let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
        if !matches!(url.scheme(), "http" | "https") || !allow.allows(&host) {
            return Err(plain(format!(
                "fetch: host not in permissions.hosts: {host}"
            )));
        }
        let verb = Method::from_bytes(method.as_bytes())
            .map_err(|_| plain(format!("fetch: bad method {method}")))?;
        let mut builder = client()
            .map_err(network)?
            .request(verb, url.clone())
            .timeout(timeout);
        for (name, value) in headers
            .iter()
            .filter(|(name, _)| !name.eq_ignore_ascii_case("cookie"))
        {
            let (Ok(name), Ok(value)) = (
                HeaderName::from_bytes(name.as_bytes()),
                HeaderValue::from_str(value),
            ) else {
                return Err(plain(format!("fetch: invalid header {name}")));
            };
            builder = builder.header(name, value);
        }
        if let Some(cookie) = cookie_header(explicit_cookie.as_deref(), jar.as_ref(), &host) {
            builder = builder.header(reqwest::header::COOKIE, cookie);
        }
        if let Some(body) = &body {
            builder = builder.body(body.clone());
        }
        let mut response = builder
            .send()
            .await
            .map_err(|error| network(error.without_url().to_string()))?;
        let status = response.status();
        let set_cookies: Vec<String> = response
            .headers()
            .get_all(reqwest::header::SET_COOKIE)
            .iter()
            .map(|value| latin1(value.as_bytes()))
            .collect();
        if let Some(jar) = jar.as_mut() {
            jar.store(&host, &set_cookies);
        }
        jar_updates.push((host, set_cookies.clone()));
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)
            .map(|value| latin1(value.as_bytes()));
        if follow_redirects
            && status.is_redirection()
            && let Some(next) = location.and_then(|location| url.join(&location).ok())
        {
            // Fetch spec: 303, and 301/302 after a POST, continue as a bodiless GET.
            if (status.as_u16() == 303 && method != "HEAD")
                || (matches!(status.as_u16(), 301 | 302) && method == "POST")
            {
                method = "GET".into();
                body = None;
            }
            url = next;
            continue;
        }
        let response_headers = joined_headers(response.headers());
        let text = if method == "HEAD" {
            String::new()
        } else {
            read_text(&mut response).await?
        };
        return Ok(HttpResponse {
            status: status.as_u16(),
            url: url.to_string(),
            headers: response_headers,
            set_cookies,
            text,
            jar_updates,
        });
    }
    Err(network("fetch: too many redirects".into()))
}

/// Like WHATWG `Headers` iterated into an object: lower-case names, repeats joined by ", ",
/// and only the last `set-cookie` kept.
fn joined_headers(headers: &reqwest::header::HeaderMap) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for (name, value) in headers {
        let value = latin1(value.as_bytes());
        match out.iter_mut().find(|(seen, _)| seen == name.as_str()) {
            Some((_, existing)) if name == reqwest::header::SET_COOKIE => *existing = value,
            Some((_, existing)) => {
                existing.push_str(", ");
                existing.push_str(&value);
            }
            None => out.push((name.as_str().to_string(), value)),
        }
    }
    out
}

fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|&byte| char::from(byte)).collect()
}

/// The body as UTF-8 text like `Response.text()` (BOM stripped); a drop mid-body is `network`.
async fn read_text(response: &mut reqwest::Response) -> Result<String, super::io::IoError> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| network(error.without_url().to_string()))?
    {
        if bytes.len() + chunk.len() > MAX_BODY_BYTES {
            return Err(network(format!(
                "fetch: body larger than {} MB",
                MAX_BODY_BYTES / (1024 * 1024)
            )));
        }
        bytes.extend_from_slice(&chunk);
    }
    let text = String::from_utf8_lossy(&bytes);
    Ok(text.strip_prefix('\u{feff}').unwrap_or(&text).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media_ext::io::CookieJar;
    use crate::media_ext::permissions::Allowlist;
    use wiremock::matchers::{header, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    fn request(url: String) -> HttpRequest {
        HttpRequest {
            method: "GET".into(),
            url,
            headers: vec![("User-Agent".into(), USER_AGENT.into())],
            body: None,
            follow_redirects: true,
            timeout: Duration::from_secs(5),
            allow: Allowlist::new(["site.test".to_string()]),
            jar: Some(CookieJar::default()),
        }
    }

    #[test]
    fn loopback_targets_are_refused_even_when_listed() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let mut req = request("http://127.0.0.1:9/".into());
        req.allow = Allowlist::new(["127.0.0.1".to_string()]);
        let err = rt.block_on(fetch(req)).unwrap_err();
        assert!(
            matches!(err, super::super::io::IoError::Plain(ref m) if m.contains("permissions.hosts")),
            "{err:?}"
        );
    }

    #[tokio::test]
    async fn redirects_off_the_allowlist_are_refused() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/a"))
            .respond_with(
                ResponseTemplate::new(302).insert_header("location", "https://evil.tld/x"),
            )
            .mount(&server)
            .await;
        let mut req = request(format!("{}/a", server.uri()));
        req.allow = Allowlist::new_unchecked_for_tests(["127.0.0.1".to_string()]);
        let err = fetch(req).await.unwrap_err();
        assert!(
            matches!(err, super::super::io::IoError::Plain(ref m) if m.ends_with("evil.tld")),
            "{err:?}"
        );
    }

    #[tokio::test]
    async fn redirect_hops_keep_cookies_and_are_rechecked() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/a"))
            .respond_with(
                ResponseTemplate::new(302)
                    .insert_header("location", "/b")
                    .insert_header("set-cookie", "sid=1; Path=/"),
            )
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/b"))
            .and(header("cookie", "sid=1"))
            .respond_with(ResponseTemplate::new(200).set_body_string("\u{feff}done"))
            .mount(&server)
            .await;
        // The mock server listens on loopback, which the allowlist refuses, so the real
        // redirect logic is checked by allowing it through a test-only list.
        let base = server.uri();
        let mut req = request(format!("{base}/a"));
        req.allow = Allowlist::new_unchecked_for_tests(["127.0.0.1".to_string()]);
        let res = fetch(req).await.unwrap();
        assert_eq!(res.status, 200);
        assert_eq!(res.text, "done");
        assert!(res.url.ends_with("/b"));
        assert_eq!(res.jar_updates.len(), 2);
    }
}
