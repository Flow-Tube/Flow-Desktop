//! End-to-end sandbox tests with small inline extensions (the real extensions and their
//! recorded fixtures live in the extension repo and run through `flow-ext test`).

use std::sync::Arc;
use std::time::Duration;

use super::cache::MemoryCache;
use super::error::{ErrorKind, ExtError};
use super::fixture::{Case, ReplayIo, run_case};
use super::manifest::Manifest;
use super::sandbox::{CallEnv, Entry, Fixed, Sandbox, Script};

fn manifest(extra: &serde_json::Value) -> Manifest {
    let mut base = serde_json::json!({
        "id": "dev.test.extractor.t", "name": "T", "version": "1.0.0", "api": "0.2", "kind": "extractor",
        "permissions": {"hosts": ["site.tld", "*.cdn.tld"], "eval": false, "browser": false},
        "config": {"lang": "it"}, "handles": ["site.tld"]
    });
    if let (Some(base), Some(extra)) = (base.as_object_mut(), extra.as_object()) {
        base.extend(extra.clone());
    }
    serde_json::from_value(base).unwrap()
}

fn case(json: serde_json::Value) -> Case {
    serde_json::from_value(json).unwrap()
}

fn call(
    source: &str,
    manifest: Manifest,
    case: &Case,
    entry: Entry,
    timeout: Duration,
) -> Result<serde_json::Value, ExtError> {
    let sandbox = Sandbox::new().unwrap();
    let script = Arc::new(Script::new(manifest, source.to_string(), &case.config));
    let env = CallEnv {
        io: Arc::new(ReplayIo::new(case)),
        cache: Arc::new(MemoryCache::default()),
        fixed: Some(Fixed {
            now: case.now,
            seed: case.seed,
        }),
        timeout,
        accept_language: String::new(),
        profile: None,
    };
    sandbox
        .call(script, entry, case.input.get(), env)
        .map(|text| serde_json::from_str(&text).unwrap())
}

fn eval(body: &str) -> serde_json::Value {
    let source = format!("export default {{ async extract(src) {{ {body} }} }};");
    let c = case(
        serde_json::json!({"format": 1, "kind": "extractor", "now": 1_764_288_000_000_i64, "seed": 1, "input": {"url": "https://site.tld/e/1", "label": "T"}, "expect": null}),
    );
    call(
        &source,
        manifest(&serde_json::json!({})),
        &c,
        Entry::Extract,
        Duration::from_secs(5),
    )
    .unwrap()
}

#[test]
fn fetch_cookies_html_and_routing_run_like_the_shim() {
    let source = r#"
        export default {
          async extract(src) {
            const page = await flow.fetch(src.url);
            const iframe = flow.html.select(page.text, "iframe", { attr: "src" })[0];
            const api = await flow.fetch(new URL(iframe, page.url).href, { method: "POST", body: { id: "1 2" } });
            const data = JSON.parse(api.text);
            return [{ url: data.file, kind: "hls", label: src.label, headers: { Referer: "https://site.tld/" } }, { url: data.mirror, label: "Mirror" }];
          },
        };
    "#;
    let c = case(serde_json::json!({
        "format": 1, "kind": "extractor", "now": 0, "seed": 1,
        "input": {"url": "https://site.tld/e/1", "label": "Site"},
        "requests": [
            {"method": "GET", "url": "https://site.tld/e/1", "status": 200, "headers": {}, "setCookies": ["sid=abc; Path=/"], "text": "<iframe src='//www.cdn.tld/api'></iframe>"},
            {"method": "POST", "url": "https://www.cdn.tld/api", "body": "id=1+2", "status": 200, "headers": {}, "text": "{\"file\":\"https://www.cdn.tld/m.m3u8\",\"mirror\":\"https://other.tld/e/9\"}"}
        ],
        "expect": [
            {"url": "https://www.cdn.tld/m.m3u8", "kind": "hls", "label": "Site", "headers": {"Referer": "https://site.tld/"}},
            {"url": "https://other.tld/e/9", "label": "Mirror"}
        ]
    }));
    let sandbox = Sandbox::new().unwrap();
    run_case(
        &sandbox,
        &manifest(&serde_json::json!({})),
        source,
        &c,
        Duration::from_secs(5),
    )
    .unwrap();
}

#[test]
fn flow_errors_keep_their_kind_and_network_failures_are_network() {
    let source = r#"export default { async extract(src) {
        try { await flow.fetch(src.url); } catch (e) { if (e.kind !== "network") throw e; }
        throw flow.error.blocked("challenge");
    } };"#;
    let c = case(serde_json::json!({
        "format": 1, "kind": "extractor", "now": 0, "seed": 1, "input": {"url": "https://site.tld/x", "label": "T"},
        "requests": [{"method": "GET", "url": "https://site.tld/x", "status": 0, "headers": {}, "text": "", "error": "timeout"}],
        "expect": null
    }));
    match call(
        source,
        manifest(&serde_json::json!({})),
        &c,
        Entry::Extract,
        Duration::from_secs(5),
    ) {
        Err(ExtError::Flow {
            kind: ErrorKind::Blocked,
            message,
        }) => assert_eq!(message, "blocked: challenge"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn unlisted_hosts_are_refused() {
    let got = eval(
        "try { await flow.fetch('https://evil.tld/'); return 'fetched'; } catch (e) { return [e.kind ?? null, e.message]; }",
    );
    assert_eq!(
        got,
        serde_json::json!([null, "fetch: host not in permissions.hosts: evil.tld"])
    );
}

#[test]
fn runaway_scripts_hit_the_deadline_and_the_runtime_survives() {
    let sandbox = Sandbox::new().unwrap();
    let c = case(
        serde_json::json!({"format": 1, "kind": "extractor", "now": 0, "seed": 1, "input": {"url": "https://site.tld/", "label": "T"}, "expect": null}),
    );
    let env = |c: &Case| CallEnv {
        io: Arc::new(ReplayIo::new(c)),
        cache: Arc::new(MemoryCache::default()),
        fixed: None,
        timeout: Duration::from_millis(200),
        accept_language: String::new(),
        profile: None,
    };
    let spin = Arc::new(Script::new(
        manifest(&serde_json::json!({})),
        "export default { extract() { for (;;) {} } };".into(),
        &c.config,
    ));
    assert_eq!(
        sandbox.call(spin, Entry::Extract, c.input.get(), env(&c)),
        Err(ExtError::Timeout)
    );
    let hog = Arc::new(Script::new(
        manifest(&serde_json::json!({})),
        "export default { extract() { const a = []; for (;;) a.push('x'.repeat(1e6)); } };".into(),
        &c.config,
    ));
    assert!(matches!(
        sandbox.call(hog, Entry::Extract, c.input.get(), env(&c)),
        Err(ExtError::Script(_) | ExtError::Timeout)
    ));
    let fine = Arc::new(Script::new(
        manifest(&serde_json::json!({})),
        "export default { extract: (s) => [s.label] };".into(),
        &c.config,
    ));
    assert_eq!(
        sandbox
            .call(fine, Entry::Extract, c.input.get(), env(&c))
            .unwrap(),
        r#"["T"]"#
    );
}

#[test]
fn only_flow_url_and_ecmascript_globals_exist() {
    let names = [
        "setTimeout",
        "atob",
        "btoa",
        "TextEncoder",
        "require",
        "process",
        "std",
        "os",
        "__host",
        "fetch",
        "performance",
        "queueMicrotask",
        "DOMException",
        "console",
    ];
    let got = eval(&format!(
        "return {}.map((n) => typeof globalThis[n]);",
        serde_json::to_string(&names).unwrap()
    ));
    assert_eq!(got, serde_json::json!(vec!["undefined"; names.len()]));
    let got = eval(
        "return [flow.cache.get('none'), flow.config('none'), (flow.cache.set('k', 'v', 60), flow.cache.get('k'))];",
    );
    assert_eq!(got, serde_json::json!([null, null, "v"]));
    let got = eval(
        "let threw = false; try { flow.html.select = 1; } catch { threw = true; } return [threw, Object.isFrozen(flow), Object.isFrozen(flow.crypto), typeof flow.html.select];",
    );
    assert_eq!(got, serde_json::json!([true, true, true, "function"]));
}

#[test]
fn url_and_search_params_match_node() {
    let got = eval(
        r#"const u = new URL("../b?x=1&y=2#h", "https://a.tld/p/q/r"); u.searchParams.append("z", "a b");
        const first = [u.href, u.search, u.origin];
        u.searchParams.delete("x"); u.searchParams.delete("y"); u.searchParams.delete("z");
        const p = new URLSearchParams("?a=1&b=2&a=3"); p.set("a", "9");
        return [...first, u.href, URL.canParse("//x"), URL.canParse("//x", "https://b.tld"), new URLSearchParams({ a: "1", b: "é" }).toString(), p.toString(), [...p.keys()].join(","), p.size];"#,
    );
    assert_eq!(
        got,
        serde_json::json!([
            "https://a.tld/p/b?x=1&y=2&z=a+b#h",
            "?x=1&y=2&z=a+b",
            "https://a.tld",
            "https://a.tld/p/b#h",
            false,
            true,
            "a=1&b=%C3%A9",
            "a=9&b=2",
            "a,b",
            2
        ])
    );
}

#[test]
fn fixed_clock_and_seeded_random_for_fixtures() {
    let got = eval(
        "return [Date.now(), new Date().getTime(), new Date(5).getTime(), Math.random(), Math.random()];",
    );
    assert_eq!(
        got,
        serde_json::json!([
            1_764_288_000_000_i64,
            1_764_288_000_000_i64,
            5,
            0.627_073_940_588_161_3,
            0.002_735_721_180_215_478
        ])
    );
}

#[test]
fn crypto_encodings_and_config_are_wired() {
    let got = eval(
        r#"return [flow.crypto.md5("abc"), flow.base64.encode("ab"), flow.base64.encode("ab", { urlSafe: true }), flow.base64.decode("-_8", { outputEncoding: "hex" }),
            flow.crypto.pow({ algo: "sha256", prefix: "x", target: { equalsHex: flow.crypto.sha256("x7") }, max: 10 }), flow.crypto.pow({ algo: "sha256", prefix: "x", target: { equalsHex: "00" }, max: 3 }),
            flow.config("lang"), flow.config("nope"), flow.unpack("nothing"), flow.userAgent.includes("Chrome")];"#,
    );
    assert_eq!(
        got,
        serde_json::json!([
            "900150983cd24fb0d6963f7d28e17f72",
            "YWI=",
            "YWI",
            "fbff",
            7,
            null,
            "it",
            null,
            "",
            true
        ])
    );
}

#[test]
fn ecdsa_handles_and_html_documents_live_for_one_call() {
    let got = eval(
        r#"const k = flow.crypto.ecdsaP256.generate(); const sig = flow.crypto.ecdsaP256.sign(k.privateKey, "n");
        const doc = flow.html.parse("<p a='1'>x</p><p>y</p>");
        return [k.jwk.kty, k.jwk.crv, flow.base64.decode(k.jwk.x, { outputEncoding: "hex" }).length, flow.base64.decode(sig, { outputEncoding: "hex" }).length, doc.select("p"), doc.selectAll("p")[0].attrs];"#,
    );
    assert_eq!(
        got,
        serde_json::json!(["EC", "P-256", 64, 128, ["x", "y"], {"a": "1"}])
    );
}

#[test]
fn playlist_hooks_cannot_fetch() {
    let source = r#"export default { extract: async () => [], playlist(text, ctx) {
        let fetched = "no";
        flow.fetch(ctx.url).then(() => {}, (e) => { fetched = e.message; });
        return text.replace("seg", ctx.hook.prefix + "seg");
    } };"#;
    let c = case(
        serde_json::json!({"format": 1, "kind": "playlist", "now": 0, "seed": 1, "input": {"url": "https://site.tld/v.m3u8", "text": "#EXTM3U\nseg1.ts", "hook": {"prefix": "https://cdn.tld/"}}, "expect": null}),
    );
    let got = call(
        source,
        manifest(&serde_json::json!({})),
        &c,
        Entry::Playlist,
        Entry::Playlist.default_timeout(),
    )
    .unwrap();
    assert_eq!(got, "#EXTM3U\nhttps://cdn.tld/seg1.ts");
}

#[test]
fn eval_and_browser_need_their_permissions() {
    let got = eval(
        "const out = []; for (const f of [() => flow.evalSandboxed('1+1'), () => flow.browser.load('https://site.tld/')]) { try { await f(); out.push('ran'); } catch (e) { out.push(e.message); } } return out;",
    );
    assert_eq!(
        got,
        serde_json::json!([
            "flow.evalSandboxed used without permissions.eval",
            "flow.browser used without permissions.browser"
        ])
    );
    let source = "export default { async extract() { return [await flow.evalSandboxed('[1, 2].map((x) => x * 2).join()'), typeof (await flow.evalSandboxed('typeof flow'))] } };";
    let c = case(
        serde_json::json!({"format": 1, "kind": "extractor", "now": 0, "seed": 1, "input": {"url": "https://site.tld/", "label": "T"}, "expect": null}),
    );
    let with_eval = manifest(
        &serde_json::json!({"permissions": {"hosts": ["site.tld"], "eval": true, "browser": false}}),
    );
    assert_eq!(
        call(
            source,
            with_eval,
            &c,
            Entry::Extract,
            Duration::from_secs(5)
        )
        .unwrap(),
        serde_json::json!(["2,4", "string"])
    );
}

#[test]
fn every_name_in_the_shipped_types_is_installed() {
    let dts = include_str!("../../ext-api/flow-ext.d.ts");
    let paths = flow_type_paths(dts);
    assert!(paths.len() > 30, "{paths:?}");
    let list = serde_json::to_string(&paths).unwrap();
    let got = eval(&format!(
        "return {list}.filter((p) => p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), flow) === undefined);"
    ));
    assert_eq!(
        got,
        serde_json::json!([]),
        "names in flow-ext.d.ts missing on the global"
    );
}

/// Member paths of `export type Flow = { … }` in the .d.ts, e.g. `crypto.ecdsaP256.sign`.
fn flow_type_paths(dts: &str) -> Vec<String> {
    let head = "export type Flow = {";
    let start = dts.find(head).unwrap() + head.len();
    let mut paths = Vec::new();
    let mut stack: Vec<String> = Vec::new();
    let mut parens = 0usize;
    for line in dts[start..].lines() {
        let t = line.trim();
        if t.is_empty() || t.starts_with("//") {
            continue;
        }
        if parens == 0 {
            if t == "};" {
                if stack.pop().is_none() {
                    break;
                }
                continue;
            }
            let name: String = t
                .trim_start_matches("readonly ")
                .chars()
                .take_while(char::is_ascii_alphanumeric)
                .collect();
            if !name.is_empty() {
                if t == format!("{name}: {{") {
                    stack.push(name);
                    continue;
                }
                paths.push(
                    stack
                        .iter()
                        .chain([&name])
                        .cloned()
                        .collect::<Vec<_>>()
                        .join("."),
                );
            }
        }
        parens = (parens + t.matches('(').count()).saturating_sub(t.matches(')').count());
    }
    paths
}

#[test]
fn worker_pool_runs_calls_off_thread() {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let workers = super::workers::Workers::start(2).unwrap();
    let c = case(
        serde_json::json!({"format": 1, "kind": "extractor", "now": 0, "seed": 1, "input": {"url": "https://site.tld/", "label": "T"}, "expect": null}),
    );
    let script = Arc::new(Script::new(
        manifest(&serde_json::json!({})),
        "export default { extract: async (s) => [s.label, flow.config('lang')] };".into(),
        &c.config,
    ));
    let env = CallEnv {
        io: Arc::new(super::live::LiveIo::new(rt.handle().clone())),
        cache: Arc::new(MemoryCache::default()),
        fixed: None,
        timeout: Duration::from_secs(5),
        accept_language: "en-US,en;q=0.9".into(),
        profile: None,
    };
    let got = rt
        .block_on(workers.call(script, Entry::Extract, c.input.get().to_string(), env))
        .unwrap();
    assert_eq!(got, r#"["T","it"]"#);
}
