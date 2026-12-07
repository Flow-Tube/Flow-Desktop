//! One `QuickJS` runtime and a fresh context per call (extension repo design §4). The runtime has
//! no std/os modules, so `flow` is the only way out. Calls are bounded by memory, stack and a
//! deadline enforced both inside JS (interrupt handler) and while waiting on I/O.

use std::cell::Cell;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use rquickjs::promise::PromiseState;
use rquickjs::{Context, Ctx, Function, Module, Object, Promise, Runtime, Value};
use serde::Deserialize;

use super::cache::ExtCache;
use super::error::{ErrorKind, ExtError};
use super::host::{self, Call, Completion};
use super::io::HostIo;
use super::manifest::Manifest;
use super::permissions::Allowlist;

const PRELUDE: &str = include_str!("prelude.js");
const MEMORY_LIMIT: usize = 64 * 1024 * 1024;
const STACK_LIMIT: usize = 1024 * 1024;
const GC_THRESHOLD: usize = 4 * 1024 * 1024;
/// Jobs run after a call ends, with the interrupt armed, so nothing carries into the next call.
const CLEANUP_JOBS: usize = 100_000;

/// A verified extension ready to run.
pub struct Script {
    pub manifest: Manifest,
    pub source: String,
    pub allow: Allowlist,
    pub config: std::collections::BTreeMap<String, String>,
}

impl Script {
    /// `override_config` is the signed index's `config_overrides[id]`, hosts included (G23).
    pub fn new(
        manifest: Manifest,
        source: String,
        override_config: &std::collections::BTreeMap<String, serde_json::Value>,
    ) -> Self {
        let extra_hosts: Vec<String> = override_config
            .get("hosts")
            .and_then(serde_json::Value::as_array)
            .map(|hosts| {
                hosts
                    .iter()
                    .filter_map(|h| h.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        Self {
            allow: manifest.allowlist(&extra_hosts),
            config: manifest.config_with(override_config),
            manifest,
            source,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Entry {
    Resolve,
    Extract,
    Playlist,
    Sections,
}

impl Entry {
    fn name(self) -> &'static str {
        match self {
            Self::Resolve => "resolve",
            Self::Extract => "extract",
            Self::Playlist => "playlist",
            Self::Sections => "sections",
        }
    }

    pub fn default_timeout(self) -> Duration {
        match self {
            Self::Resolve | Self::Sections => Duration::from_secs(10),
            Self::Extract => Duration::from_secs(8),
            Self::Playlist => Duration::from_millis(500),
        }
    }
}

/// `flow-ext test`: `Date.now()` and `Math.random()` made reproducible.
#[derive(Debug, Clone, Copy)]
pub struct Fixed {
    pub now: f64,
    pub seed: f64,
}

#[derive(Clone)]
pub struct CallEnv {
    pub io: Arc<dyn HostIo>,
    pub cache: Arc<dyn ExtCache>,
    pub fixed: Option<Fixed>,
    pub timeout: Duration,
    pub accept_language: String,
    /// Set by `flow-ext run --profile`: where the call's time goes.
    pub profile: Option<super::profile::Recorder>,
}

pub struct Sandbox {
    rt: Runtime,
    deadline: Rc<Cell<Option<Instant>>>,
}

/// What `prelude.js`'s `run` settles with; exactly one of the three is set (`ok` may be null).
#[derive(Deserialize)]
struct Outcome {
    ok: Option<Box<serde_json::value::RawValue>>,
    flow: Option<String>,
    message: Option<String>,
    thrown: Option<String>,
}

impl Sandbox {
    pub fn new() -> Result<Self, ExtError> {
        let rt = Runtime::new()?;
        rt.set_memory_limit(MEMORY_LIMIT);
        rt.set_max_stack_size(STACK_LIMIT);
        rt.set_gc_threshold(GC_THRESHOLD);
        let deadline: Rc<Cell<Option<Instant>>> = Rc::new(Cell::new(None));
        let armed = deadline.clone();
        rt.set_interrupt_handler(Some(Box::new(move || {
            armed.get().is_some_and(|at| Instant::now() >= at)
        })));
        Ok(Self { rt, deadline })
    }

    /// Runs one entry point; returns the result as JSON text in the extension's own key order.
    pub fn call(
        &self,
        script: Arc<Script>,
        entry: Entry,
        input_json: &str,
        env: CallEnv,
    ) -> Result<String, ExtError> {
        let deadline = Instant::now() + env.timeout;
        self.deadline.set(Some(deadline));
        let result = Context::full(&self.rt)
            .map_err(ExtError::from)
            .and_then(|context| {
                context.with(|ctx| {
                    let (tx, rx) = mpsc::channel();
                    let call = Call::new(script, env, entry, deadline, tx);
                    let result = run(&ctx, &call, entry, input_json, &rx, deadline);
                    call.finish();
                    self.deadline.set(Some(Instant::now()));
                    for _ in 0..CLEANUP_JOBS {
                        if ctx.drain_jobs().is_ok() {
                            break;
                        }
                    }
                    result
                })
            });
        self.deadline.set(None);
        self.rt.run_gc();
        result
    }
}

fn run<'js>(
    ctx: &Ctx<'js>,
    call: &Rc<Call<'js>>,
    entry: Entry,
    input_json: &str,
    rx: &mpsc::Receiver<Completion>,
    deadline: Instant,
) -> Result<String, ExtError> {
    let host = host::install(ctx, call).map_err(|error| ExtError::Host(error.to_string()))?;
    let opts = Object::new(ctx.clone())?;
    opts.set("userAgent", super::live::USER_AGENT)?;
    if let Some(fixed) = call.fixed() {
        opts.set("now", fixed.now)?;
        opts.set("seed", fixed.seed)?;
    }
    opts.set("profile", call.profile().is_some())?;
    let prelude: Function = ctx.eval(PRELUDE).map_err(|e| host_error(ctx, e))?;
    let helpers: Object = prelude.call((host, opts)).map_err(|e| host_error(ctx, e))?;

    let declared = Module::declare(ctx.clone(), "extension.js", call.source())
        .map_err(|e| load_error(ctx, e, deadline))?;
    let (module, evaluated) = declared.eval().map_err(|e| load_error(ctx, e, deadline))?;
    drive(ctx, call, &evaluated, rx, deadline).map_err(|error| match error {
        ExtError::Script(message) => ExtError::Load(message),
        other => other,
    })?;
    let default: Value = module
        .get("default")
        .map_err(|e| load_error(ctx, e, deadline))?;
    if !default.is_object() {
        return Err(ExtError::Load(
            "the module has no default export object".into(),
        ));
    }

    let runner: Function = helpers.get("run")?;
    let promise: Promise = runner
        .call((default, entry.name(), input_json))
        .map_err(|e| script_error(ctx, e, deadline))?;
    let settled = drive(ctx, call, &promise, rx, deadline)?;
    let text: String = settled
        .get()
        .map_err(|_| ExtError::Host("the call did not settle with text".into()))?;
    let outcome: Outcome =
        serde_json::from_str(&text).map_err(|error| ExtError::Host(error.to_string()))?;
    let message = outcome.message.unwrap_or_default();
    match (outcome.flow, outcome.thrown) {
        (Some(flow), _) => match ErrorKind::parse(&flow) {
            Some(kind) => Err(ExtError::Flow { kind, message }),
            None => Err(ExtError::Script(message)),
        },
        (None, Some(thrown)) => Err(ExtError::Script(thrown)),
        (None, None) => Ok(outcome
            .ok
            .map_or_else(|| "null".to_string(), |ok| ok.get().to_string())),
    }
}

/// Runs jobs and delivers finished I/O until `promise` settles or the deadline passes.
fn drive<'js>(
    ctx: &Ctx<'js>,
    call: &Rc<Call<'js>>,
    promise: &Promise<'js>,
    rx: &mpsc::Receiver<Completion>,
    deadline: Instant,
) -> Result<Value<'js>, ExtError> {
    loop {
        if let Err(error) = ctx.drain_jobs() {
            if Instant::now() >= deadline {
                return Err(ExtError::Timeout);
            }
            let thrown = error
                .into_value(ctx)
                .map_or_else(|e| e.to_string(), |value| describe(&value));
            return Err(ExtError::Script(thrown));
        }
        match promise.state() {
            PromiseState::Resolved => {
                return promise
                    .result::<Value>()
                    .unwrap_or(Ok(Value::new_undefined(ctx.clone())))
                    .map_err(|e| script_error(ctx, e, deadline));
            }
            PromiseState::Rejected => {
                let error = promise
                    .result::<Value>()
                    .and_then(Result::err)
                    .unwrap_or(rquickjs::Error::Exception);
                return Err(script_error(ctx, error, deadline));
            }
            PromiseState::Pending => {}
        }
        if !call.has_pending() {
            return Err(ExtError::Script(
                "the call is waiting on a promise nothing will settle".into(),
            ));
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        let waiting = Instant::now();
        let received = rx.recv_timeout(remaining);
        if let Some(recorder) = call.profile() {
            super::profile::add_wait(recorder, waiting.elapsed());
        }
        match received {
            Ok(completion) => call
                .deliver(ctx, completion)
                .map_err(|e| script_error(ctx, e, deadline))?,
            Err(RecvTimeoutError::Timeout) => return Err(ExtError::Timeout),
            Err(RecvTimeoutError::Disconnected) => {
                return Err(ExtError::Host("the I/O channel closed".into()));
            }
        }
    }
}

fn describe(value: &Value<'_>) -> String {
    if let Some(exception) = value.as_exception() {
        let message = exception.message().unwrap_or_default();
        return match exception.stack() {
            Some(stack) if !stack.is_empty() => format!("{message}\n{stack}"),
            _ => message,
        };
    }
    value
        .get::<rquickjs::Coerced<String>>()
        .map_or_else(|_| "a non-string value was thrown".into(), |text| text.0)
}

fn thrown_text(ctx: &Ctx<'_>, error: rquickjs::Error) -> String {
    match error {
        rquickjs::Error::Exception => describe(&ctx.catch()),
        other => other.to_string(),
    }
}

fn script_error(ctx: &Ctx<'_>, error: rquickjs::Error, deadline: Instant) -> ExtError {
    let text = thrown_text(ctx, error);
    if Instant::now() >= deadline {
        ExtError::Timeout
    } else {
        ExtError::Script(text)
    }
}

fn load_error(ctx: &Ctx<'_>, error: rquickjs::Error, deadline: Instant) -> ExtError {
    let text = thrown_text(ctx, error);
    if Instant::now() >= deadline {
        ExtError::Timeout
    } else {
        ExtError::Load(text)
    }
}

fn host_error(ctx: &Ctx<'_>, error: rquickjs::Error) -> ExtError {
    ExtError::Host(thrown_text(ctx, error))
}
