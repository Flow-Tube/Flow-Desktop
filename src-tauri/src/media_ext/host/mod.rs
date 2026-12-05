//! The Rust functions behind the `flow` global. `prelude.js` wraps them into the typed API;
//! this object never reaches extension code directly. Every function here is panic-free:
//! release builds abort on panic, which would take `YouTube` playback down too (host-changes Y17).

pub mod crypto;
pub mod html;
pub mod m3u8;
pub mod unpack;
pub mod url;

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::mpsc::Sender;
use std::time::{Duration, Instant};

use rquickjs::function::IntoJsFunc;
use rquickjs::{Ctx, Exception, Function, Object, Promise};
use serde::Deserialize;

use super::encoding::{self, Enc};
use super::io::{BrowserOpts, Cancel, CookieJar, Done, HttpRequest, IoError};
use super::sandbox::{CallEnv, Entry, Script};

const DEFAULT_FETCH_TIMEOUT: Duration = Duration::from_secs(15);
const EVAL_MEMORY: usize = 16 * 1024 * 1024;
const LOG_CHARS: usize = 300;
const LOG_LINES_PER_CALL: u32 = 50;

/// One finished I/O operation, sent back to the call's event loop.
pub struct Completion {
    pub id: u64,
    pub outcome: Result<Delivered, IoError>,
}

pub struct Delivered {
    /// What the promise resolves with, as JSON text (the prelude parses it).
    pub json: String,
    /// Set-Cookie values per host for the call's jar.
    pub jar_updates: Vec<(String, Vec<String>)>,
}

struct PendingOp<'js> {
    resolve: Function<'js>,
    reject: Function<'js>,
    store_cookies: bool,
}

#[derive(Default)]
struct State<'js> {
    pending: HashMap<u64, PendingOp<'js>>,
    next_id: u64,
    cancels: Vec<Box<dyn Cancel>>,
    jar: CookieJar,
    docs: html::Docs,
    ec: crypto::EcKeys,
    log_lines: u32,
}

/// Everything one call's host functions share.
pub struct Call<'js> {
    script: std::sync::Arc<Script>,
    env: CallEnv,
    entry: Entry,
    deadline: Instant,
    tx: Sender<Completion>,
    state: RefCell<State<'js>>,
}

impl<'js> Call<'js> {
    pub fn new(
        script: std::sync::Arc<Script>,
        env: CallEnv,
        entry: Entry,
        deadline: Instant,
        tx: Sender<Completion>,
    ) -> Rc<Self> {
        Rc::new(Self {
            script,
            env,
            entry,
            deadline,
            tx,
            state: RefCell::new(State::default()),
        })
    }

    pub fn fixed(&self) -> Option<super::sandbox::Fixed> {
        self.env.fixed
    }

    pub fn profile(&self) -> Option<&super::profile::Recorder> {
        self.env.profile.as_ref()
    }

    pub fn source(&self) -> &str {
        &self.script.source
    }

    pub fn has_pending(&self) -> bool {
        !self.state.borrow().pending.is_empty()
    }

    /// Settles the promise a finished operation belongs to.
    pub fn deliver(&self, ctx: &Ctx<'js>, completion: Completion) -> rquickjs::Result<()> {
        let Some(op) = self.state.borrow_mut().pending.remove(&completion.id) else {
            return Ok(());
        };
        match completion.outcome {
            Ok(delivered) => {
                if op.store_cookies {
                    let mut state = self.state.borrow_mut();
                    for (host, set_cookies) in &delivered.jar_updates {
                        state.jar.store(host, set_cookies);
                    }
                }
                op.resolve.call::<_, ()>((delivered.json,))
            }
            Err(error) => {
                let reason = Object::new(ctx.clone())?;
                match error {
                    IoError::Flow(kind, why) => {
                        reason.set("kind", kind.as_str())?;
                        reason.set("why", why)?;
                    }
                    IoError::Plain(message) => reason.set("message", message)?,
                }
                op.reject.call::<_, ()>((reason,))
            }
        }
    }

    /// Stops in-flight I/O and drops the promise functions; called before the context goes.
    pub fn finish(&self) {
        let mut state = self.state.borrow_mut();
        for cancel in state.cancels.drain(..) {
            cancel.cancel();
        }
        state.pending.clear();
        state.docs = html::Docs::default();
    }

    fn remaining(&self) -> Duration {
        self.deadline.saturating_duration_since(Instant::now())
    }

    fn ext_id(&self) -> &str {
        &self.script.manifest.id
    }

    fn begin(&self, ctx: &Ctx<'js>, store_cookies: bool) -> rquickjs::Result<(Promise<'js>, u64)> {
        let (promise, resolve, reject) = ctx.promise()?;
        let mut state = self.state.borrow_mut();
        let id = state.next_id;
        state.next_id += 1;
        state.pending.insert(
            id,
            PendingOp {
                resolve,
                reject,
                store_cookies,
            },
        );
        Ok((promise, id))
    }

    fn fail(&self, id: u64, error: IoError) {
        let _ = self.tx.send(Completion {
            id,
            outcome: Err(error),
        });
    }

    fn keep(&self, pending: super::io::Pending) {
        if let Some(cancel) = pending {
            self.state.borrow_mut().cancels.push(cancel);
        }
    }

    fn no_io_in_playlist(&self, what: &str) -> Result<(), IoError> {
        match self.entry {
            Entry::Playlist => Err(IoError::Plain(format!(
                "{what} is not available in playlist()"
            ))),
            _ => Ok(()),
        }
    }
}

fn done<T: Send + 'static>(
    tx: Sender<Completion>,
    id: u64,
    deliver: impl FnOnce(T) -> Delivered + Send + 'static,
) -> Done<T> {
    Box::new(move |result: Result<T, IoError>| {
        let _ = tx.send(Completion {
            id,
            outcome: result.map(deliver),
        });
    })
}

static URL_QUERY: std::sync::LazyLock<Option<regex::Regex>> =
    std::sync::LazyLock::new(|| regex::Regex::new(r#"(https?://[^\s?#"'<>]+)\?[^\s#"'<>]*"#).ok());

/// An extension log message, shortened and with URL query strings removed: they often carry
/// tokens, and some sites put the client's IP in them.
fn log_line(message: &str) -> String {
    let short: String = message.chars().take(LOG_CHARS).collect();
    URL_QUERY.as_ref().map_or(short.clone(), |re| {
        re.replace_all(&short, "$1?…").into_owned()
    })
}

/// Milliseconds from JS as a duration: NaN and non-positive values are zero, huge ones saturate.
fn millis(ms: f64) -> Duration {
    if ms > 0.0 {
        Duration::try_from_secs_f64(ms / 1000.0).unwrap_or(Duration::MAX)
    } else {
        Duration::ZERO
    }
}

fn host_of(url: &str) -> String {
    ::url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .unwrap_or_default()
}

fn throw<T>(ctx: &Ctx<'_>, result: Result<T, String>) -> rquickjs::Result<T> {
    result.map_err(|message| Exception::throw_message(ctx, &message))
}

fn options<T: for<'de> Deserialize<'de>>(ctx: &Ctx<'_>, json: &str) -> rquickjs::Result<T> {
    throw(
        ctx,
        serde_json::from_str(json).map_err(|error| format!("invalid options: {error}")),
    )
}

fn to_json<T: serde::Serialize>(ctx: &Ctx<'_>, value: &T) -> rquickjs::Result<String> {
    throw(
        ctx,
        serde_json::to_string(value).map_err(|error| error.to_string()),
    )
}

fn add<'js, P, F: IntoJsFunc<'js, P> + 'js>(
    host: &Object<'js>,
    name: &str,
    f: F,
) -> rquickjs::Result<()> {
    host.set(name, Function::new(host.ctx().clone(), f)?.with_name(name)?)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FetchInit {
    method: String,
    #[serde(default)]
    headers: serde_json::Map<String, serde_json::Value>,
    body: Option<String>,
    timeout_ms: Option<f64>,
    redirect: String,
    cookies: bool,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct EncOpts {
    input_encoding: Option<Enc>,
    output_encoding: Option<Enc>,
    url_safe: Option<bool>,
    pad: Option<bool>,
}

impl Call<'_> {
    fn request(&self, url: String, init: FetchInit) -> Result<HttpRequest, IoError> {
        self.no_io_in_playlist("fetch")?;
        let parsed = ::url::Url::parse(&url)
            .map_err(|_| IoError::Plain(format!("fetch: invalid URL {url}")))?;
        let host = parsed.host_str().unwrap_or_default();
        if !self.script.allow.allows(host) {
            return Err(IoError::Plain(format!(
                "fetch: host not in permissions.hosts: {host}"
            )));
        }
        let mut headers: Vec<(String, String)> = init
            .headers
            .into_iter()
            .map(|(name, value)| {
                let value = value
                    .as_str()
                    .map_or_else(|| value.to_string(), str::to_string);
                (name, value)
            })
            .collect();
        let has = |headers: &[(String, String)], wanted: &str| {
            headers
                .iter()
                .any(|(name, _)| name.eq_ignore_ascii_case(wanted))
        };
        if !has(&headers, "user-agent") {
            headers.push(("User-Agent".into(), super::live::USER_AGENT.into()));
        }
        if !has(&headers, "accept-language") && !self.env.accept_language.is_empty() {
            headers.push(("Accept-Language".into(), self.env.accept_language.clone()));
        }
        let asked = init
            .timeout_ms
            .filter(|ms| *ms > 0.0)
            .map_or(DEFAULT_FETCH_TIMEOUT, millis);
        Ok(HttpRequest {
            method: init.method.to_ascii_uppercase(),
            url,
            headers,
            body: init.body,
            follow_redirects: init.redirect != "manual",
            timeout: asked.min(self.remaining()),
            allow: self.script.allow.clone(),
            jar: init.cookies.then(|| self.state.borrow().jar.clone()),
        })
    }
}

/// Builds the `host` object `prelude.js` receives.
pub fn install<'js>(ctx: &Ctx<'js>, call: &Rc<Call<'js>>) -> rquickjs::Result<Object<'js>> {
    let host = Object::new(ctx.clone())?;
    install_io(&host, call)?;
    install_wait_eval(&host, call)?;
    install_html(&host, call)?;
    install_crypto(&host)?;
    install_keys_and_pow(&host, call)?;
    install_text(&host, call)?;
    if call.profile().is_some() {
        install_profile(&host, call)?;
    }
    Ok(host)
}

/// `flow-ext run --profile` only: a clock and a recorder the prelude times host functions with.
fn install_profile<'js>(host: &Object<'js>, call: &Rc<Call<'js>>) -> rquickjs::Result<()> {
    let origin = Instant::now();
    add(host, "profileClock", move || {
        origin.elapsed().as_secs_f64() * 1000.0
    })?;
    let recorder = call.profile().cloned();
    add(host, "profileAdd", move |name: String, ms: f64| {
        if let Some(recorder) = &recorder {
            super::profile::add_host(
                recorder,
                &name,
                std::time::Duration::from_secs_f64(ms.max(0.0) / 1000.0),
            );
        }
    })
}

/// `flow.fetch` and `flow.browser.load`.
fn install_io<'js>(host: &Object<'js>, call: &Rc<Call<'js>>) -> rquickjs::Result<()> {
    let c = call.clone();
    add(
        host,
        "fetch",
        move |ctx: Ctx<'js>, url: String, init: String| -> rquickjs::Result<Promise<'js>> {
            let init: FetchInit = options(&ctx, &init)?;
            let (promise, id) = c.begin(&ctx, init.cookies)?;
            match c.request(url, init) {
                Ok(request) => {
                    let deliver = done(c.tx.clone(), id, |response: super::io::HttpResponse| {
                        Delivered {
                            json: serde_json::to_string(&response)
                                .unwrap_or_else(|_| "null".into()),
                            jar_updates: response.jar_updates,
                        }
                    });
                    let pending = c.env.io.fetch(c.ext_id(), request, deliver);
                    c.keep(pending);
                }
                Err(error) => c.fail(id, error),
            }
            Ok(promise)
        },
    )?;

    let c = call.clone();
    add(
        host,
        "browserLoad",
        move |ctx: Ctx<'js>, url: String, opts: String| -> rquickjs::Result<Promise<'js>> {
            let opts: BrowserOpts = options(&ctx, &opts)?;
            let (promise, id) = c.begin(&ctx, true)?;
            let target = host_of(&url);
            let check = c.no_io_in_playlist("browser.load").and_then(|()| {
                if !c.script.manifest.permissions.browser {
                    Err(IoError::Plain(
                        "flow.browser used without permissions.browser".into(),
                    ))
                } else if !c.script.allow.allows(&target) {
                    Err(IoError::Plain(format!(
                        "browser.load: host not in permissions.hosts: {target}"
                    )))
                } else {
                    Ok(())
                }
            });
            match check {
                Ok(()) => {
                    let deliver = done(c.tx.clone(), id, |result: super::io::BrowserResult| {
                        Delivered {
                            json: serde_json::to_string(&result).unwrap_or_else(|_| "null".into()),
                            jar_updates: vec![(host_of(&result.url), result.cookies)],
                        }
                    });
                    let pending = c.env.io.browser(c.ext_id(), url, opts, deliver);
                    c.keep(pending);
                }
                Err(error) => c.fail(id, error),
            }
            Ok(promise)
        },
    )?;

    Ok(())
}

/// `flow.sleep` and `flow.evalSandboxed`.
fn install_wait_eval<'js>(host: &Object<'js>, call: &Rc<Call<'js>>) -> rquickjs::Result<()> {
    let c = call.clone();
    add(
        host,
        "sleep",
        move |ctx: Ctx<'js>, ms: f64| -> rquickjs::Result<Promise<'js>> {
            let (promise, id) = c.begin(&ctx, false)?;
            match c.no_io_in_playlist("sleep") {
                Ok(()) => {
                    let wanted = millis(ms);
                    let deliver = done(c.tx.clone(), id, |()| Delivered {
                        json: "null".into(),
                        jar_updates: Vec::new(),
                    });
                    let pending = c.env.io.sleep(wanted.min(c.remaining()), deliver);
                    c.keep(pending);
                }
                Err(error) => c.fail(id, error),
            }
            Ok(promise)
        },
    )?;

    let c = call.clone();
    add(
        host,
        "evalSandboxed",
        move |ctx: Ctx<'js>, code: String, timeout_ms: f64| -> rquickjs::Result<String> {
            if !c.script.manifest.permissions.eval {
                return throw(
                    &ctx,
                    Err("flow.evalSandboxed used without permissions.eval".into()),
                );
            }
            let cap = millis(timeout_ms);
            throw(
                &ctx,
                eval_sandboxed(&code, cap.min(Duration::from_secs(2)).min(c.remaining())),
            )
        },
    )?;
    Ok(())
}

/// HTML parsing and selection.
fn install_html<'js>(host: &Object<'js>, call: &Rc<Call<'js>>) -> rquickjs::Result<()> {
    add(
        host,
        "htmlSelect",
        |ctx: Ctx<'js>, page: String, css: String, opts: String| -> rquickjs::Result<String> {
            let opts: html::SelectOpts = options(&ctx, &opts)?;
            let found = throw(
                &ctx,
                html::select(&scraper::Html::parse_document(&page), &css, &opts),
            )?;
            to_json(&ctx, &found)
        },
    )?;
    add(
        host,
        "htmlSelectAll",
        |ctx: Ctx<'js>, page: String, css: String| -> rquickjs::Result<String> {
            let found = throw(
                &ctx,
                html::select_all(&scraper::Html::parse_document(&page), &css),
            )?;
            to_json(&ctx, &found)
        },
    )?;
    let c = call.clone();
    add(
        host,
        "htmlParse",
        move |ctx: Ctx<'js>, page: String| -> rquickjs::Result<u32> {
            throw(&ctx, c.state.borrow_mut().docs.parse(&page))
        },
    )?;
    let c = call.clone();
    add(
        host,
        "docSelect",
        move |ctx: Ctx<'js>, id: u32, css: String, opts: String| -> rquickjs::Result<String> {
            let opts: html::SelectOpts = options(&ctx, &opts)?;
            let state = c.state.borrow();
            let found = throw(
                &ctx,
                state
                    .docs
                    .get(id)
                    .and_then(|doc| html::select(doc, &css, &opts)),
            )?;
            to_json(&ctx, &found)
        },
    )?;
    let c = call.clone();
    add(
        host,
        "docSelectAll",
        move |ctx: Ctx<'js>, id: u32, css: String| -> rquickjs::Result<String> {
            let state = c.state.borrow();
            let found = throw(
                &ctx,
                state
                    .docs
                    .get(id)
                    .and_then(|doc| html::select_all(doc, &css)),
            )?;
            to_json(&ctx, &found)
        },
    )?;
    Ok(())
}

/// AES, hashes, RC4 and secretbox.
fn install_crypto<'js>(host: &Object<'js>) -> rquickjs::Result<()> {
    add(
        host,
        "aesDecrypt",
        |ctx: Ctx<'js>, opts: String| -> rquickjs::Result<String> {
            throw(&ctx, crypto::aes_decrypt(&options(&ctx, &opts)?))
        },
    )?;
    add(
        host,
        "aesEncrypt",
        |ctx: Ctx<'js>, opts: String| -> rquickjs::Result<String> {
            throw(&ctx, crypto::aes_encrypt(&options(&ctx, &opts)?))
        },
    )?;
    add(
        host,
        "md5",
        |ctx: Ctx<'js>, input: String, opts: String| -> rquickjs::Result<String> {
            Ok(crypto::md5(&input, &options(&ctx, &opts)?))
        },
    )?;
    add(
        host,
        "sha256",
        |ctx: Ctx<'js>, input: String, opts: String| -> rquickjs::Result<String> {
            Ok(crypto::sha256(&input, &options(&ctx, &opts)?))
        },
    )?;
    add(
        host,
        "hmacSha256",
        |ctx: Ctx<'js>, key: String, input: String, opts: String| -> rquickjs::Result<String> {
            throw(
                &ctx,
                crypto::hmac_sha256(&key, &input, &options(&ctx, &opts)?),
            )
        },
    )?;
    add(
        host,
        "rc4",
        |ctx: Ctx<'js>, opts: String| -> rquickjs::Result<String> {
            throw(&ctx, crypto::rc4(&options(&ctx, &opts)?))
        },
    )?;
    add(
        host,
        "secretbox",
        |ctx: Ctx<'js>, opts: String| -> rquickjs::Result<String> {
            throw(&ctx, crypto::secretbox(&options(&ctx, &opts)?))
        },
    )?;
    Ok(())
}

/// ECDSA keys, the byse hash and proof of work.
fn install_keys_and_pow<'js>(host: &Object<'js>, call: &Rc<Call<'js>>) -> rquickjs::Result<()> {
    let c = call.clone();
    add(
        host,
        "ecGenerate",
        move |ctx: Ctx<'js>| -> rquickjs::Result<String> {
            let made = throw(&ctx, c.state.borrow_mut().ec.generate())?;
            to_json(
                &ctx,
                &serde_json::json!({"privateKey": made.handle, "jwk": {"kty": "EC", "crv": "P-256", "x": made.x, "y": made.y}}),
            )
        },
    )?;
    let c = call.clone();
    add(
        host,
        "ecSign",
        move |ctx: Ctx<'js>,
              handle: String,
              data: String,
              opts: String|
              -> rquickjs::Result<String> {
            let opts: EncOpts = options(&ctx, &opts)?;
            throw(
                &ctx,
                c.state
                    .borrow()
                    .ec
                    .sign(&handle, &data, opts.input_encoding),
            )
        },
    )?;
    add(
        host,
        "byse",
        |ctx: Ctx<'js>, data: String, opts: String| -> rquickjs::Result<String> {
            let opts: EncOpts = options(&ctx, &opts)?;
            Ok(crypto::byse_hex(
                &data,
                opts.input_encoding,
                opts.output_encoding,
            ))
        },
    )?;
    let c = call.clone();
    add(
        host,
        "pow",
        move |ctx: Ctx<'js>, opts: String| -> rquickjs::Result<String> {
            let found = throw(&ctx, crypto::pow(&options(&ctx, &opts)?, Some(c.deadline)))?;
            to_json(&ctx, &found)
        },
    )?;
    Ok(())
}

/// Encodings, unpacking, playlists, URLs, cache, config and logging.
fn install_text<'js>(host: &Object<'js>, call: &Rc<Call<'js>>) -> rquickjs::Result<()> {
    add(
        host,
        "base64Encode",
        |ctx: Ctx<'js>, input: String, opts: String| -> rquickjs::Result<String> {
            let o: EncOpts = options(&ctx, &opts)?;
            let bytes = encoding::decode(&input, o.input_encoding.unwrap_or(Enc::Utf8));
            let url_safe = o.url_safe.unwrap_or(false);
            // Node's base64url drops padding unless asked for it; plain base64 keeps it unless told not to.
            let pad = o.pad.unwrap_or(!url_safe);
            Ok(encoding::base64_encode(&bytes, url_safe, pad))
        },
    )?;
    add(
        host,
        "base64Decode",
        |ctx: Ctx<'js>, input: String, opts: String| -> rquickjs::Result<String> {
            let o: EncOpts = options(&ctx, &opts)?;
            let output = o.output_encoding.unwrap_or(Enc::Utf8);
            if !matches!(output, Enc::Utf8 | Enc::Latin1 | Enc::Hex) {
                return throw(
                    &ctx,
                    Err("base64.decode: outputEncoding must be utf8, latin1 or hex".into()),
                );
            }
            Ok(encoding::encode(&encoding::base64_decode(&input), output))
        },
    )?;
    add(host, "unpack", |text: String| unpack::unpack(&text))?;
    add(
        host,
        "variants",
        |ctx: Ctx<'js>, text: String, base: String| -> rquickjs::Result<String> {
            let found = throw(&ctx, m3u8::variants(&text, &base))?;
            to_json(&ctx, &found)
        },
    )?;

    let c = call.clone();
    add(host, "cacheGet", move |key: String| {
        c.env.cache.get(c.ext_id(), &key)
    })?;
    let c = call.clone();
    add(
        host,
        "cacheSet",
        move |key: String, value: String, ttl_secs: f64| {
            let ttl = if ttl_secs.is_finite() && ttl_secs > 0.0 {
                Duration::from_secs_f64(ttl_secs.min(30.0 * 86_400.0))
            } else {
                Duration::ZERO
            };
            c.env.cache.set(c.ext_id(), &key, value, ttl);
        },
    )?;
    let c = call.clone();
    add(host, "config", move |key: String| {
        c.script.config.get(&key).cloned()
    })?;
    let c = call.clone();
    add(host, "log", move |level: String, message: String| {
        let line = {
            let mut state = c.state.borrow_mut();
            state.log_lines = state.log_lines.saturating_add(1);
            match state.log_lines {
                n if n < LOG_LINES_PER_CALL => Some(log_line(&message)),
                LOG_LINES_PER_CALL => Some("further log lines in this call are dropped".into()),
                _ => None,
            }
        };
        if let Some(line) = line {
            tracing::debug!(target: "flow_desktop::media_ext::script", ext = %c.ext_id(), level = %level, "{line}");
        }
    })?;

    add(host, "urlParse", |input: String, base: Option<String>| {
        url::parse(&input, base.as_deref())
    })?;
    add(
        host,
        "urlSet",
        |href: String, field: String, value: String| url::set(&href, &field, &value),
    )?;
    add(host, "formParse", |query: String| url::form_parse(&query))?;
    add(
        host,
        "formSerialize",
        |ctx: Ctx<'js>, pairs: String| -> rquickjs::Result<String> {
            let pairs: Vec<(String, String)> = options(&ctx, &pairs)?;
            Ok(url::form_serialize(&pairs))
        },
    )?;
    Ok(())
}

/// `flow.evalSandboxed`: a separate, empty runtime with no `flow` global and its own limits.
fn eval_sandboxed(code: &str, cap: Duration) -> Result<String, String> {
    let rt = rquickjs::Runtime::new().map_err(|error| error.to_string())?;
    rt.set_memory_limit(EVAL_MEMORY);
    rt.set_max_stack_size(256 * 1024);
    let deadline = Instant::now() + cap;
    rt.set_interrupt_handler(Some(Box::new(move || Instant::now() >= deadline)));
    let context = rquickjs::Context::full(&rt).map_err(|error| error.to_string())?;
    context.with(|ctx| match ctx.eval::<rquickjs::Coerced<String>, _>(code) {
        Ok(value) => Ok(value.0),
        Err(rquickjs::Error::Exception) => {
            let thrown = ctx.catch();
            let text = thrown
                .as_exception()
                .and_then(Exception::message)
                .unwrap_or_else(|| "evalSandboxed: the code threw".into());
            Err(if Instant::now() >= deadline {
                "evalSandboxed: timed out".into()
            } else {
                text
            })
        }
        Err(error) => Err(error.to_string()),
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn log_lines_drop_query_strings() {
        assert_eq!(
            super::log_line("got https://cdn.tld/v.m3u8?token=abc&ip=1.2.3.4#t and http://x.tld/a"),
            "got https://cdn.tld/v.m3u8?…#t and http://x.tld/a"
        );
    }
}
