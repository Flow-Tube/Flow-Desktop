// Runs in every extension context before the module loads. It builds the frozen `flow`
// global plus WHATWG URL/URLSearchParams over the Rust `host` object, which only this
// closure keeps; nothing else of it reaches the global scope.
(function (host, opts) {
  "use strict";
  const g = globalThis;
  // `flow-ext run --profile`: time every host function as the extension calls it.
  if (opts.profile) {
    const clock = host.profileClock;
    const add = host.profileAdd;
    for (const name of Object.keys(host)) {
      const f = host[name];
      if (typeof f !== "function" || name === "profileClock" || name === "profileAdd") continue;
      host[name] = function (...args) {
        const started = clock();
        try {
          return f.apply(this, args);
        } finally {
          add(name, clock() - started);
        }
      };
    }
  }
  // Not ECMAScript and not in flow-ext.d.ts, so extensions must not come to rely on them.
  for (const name of ["atob", "btoa", "performance", "queueMicrotask", "DOMException"]) delete g[name];
  const parse = JSON.parse;
  const json = JSON.stringify;

  class FlowError extends Error {
    constructor(kind, why) {
      super(why ? `${kind}: ${why}` : kind);
      Object.defineProperty(this, "kind", { value: kind, enumerable: true });
    }
  }

  const rejected = (e) => {
    throw e && e.kind ? new FlowError(e.kind, e.why) : new Error(e && e.message ? e.message : String(e));
  };
  const settle = (promise) => promise.then(parse, rejected);

  // URLSearchParams state lives here so URL can keep its query in step with it.
  const paramsState = new WeakMap();
  const list = (p) => paramsState.get(p).list;
  const changed = (p) => {
    const s = paramsState.get(p);
    if (s.update) s.update(host.formSerialize(json(s.list)));
  };

  class URLSearchParams {
    constructor(init = "") {
      const s = { list: [], update: null };
      paramsState.set(this, s);
      if (init instanceof URLSearchParams) {
        s.list = list(init).map(([k, v]) => [k, v]);
      } else if (typeof init === "object" && init !== null) {
        if (typeof init[Symbol.iterator] === "function") {
          for (const pair of init) {
            const p = [...pair];
            if (p.length !== 2) throw new TypeError("URLSearchParams: each pair needs exactly two items");
            s.list.push([String(p[0]), String(p[1])]);
          }
        } else {
          for (const k of Object.keys(init)) s.list.push([k, String(init[k])]);
        }
      } else {
        const text = String(init);
        s.list = parse(host.formParse(text.startsWith("?") ? text.slice(1) : text));
      }
    }
    append(name, value) {
      list(this).push([String(name), String(value)]);
      changed(this);
    }
    delete(name, value) {
      const s = paramsState.get(this);
      const n = String(name);
      s.list = s.list.filter(([k, v]) => !(k === n && (value === undefined || v === String(value))));
      changed(this);
    }
    get(name) {
      const n = String(name);
      const hit = list(this).find(([k]) => k === n);
      return hit ? hit[1] : null;
    }
    getAll(name) {
      const n = String(name);
      return list(this).filter(([k]) => k === n).map(([, v]) => v);
    }
    has(name, value) {
      const n = String(name);
      return list(this).some(([k, v]) => k === n && (value === undefined || v === String(value)));
    }
    set(name, value) {
      const s = paramsState.get(this);
      const n = String(name);
      const v = String(value);
      const i = s.list.findIndex(([k]) => k === n);
      if (i < 0) s.list.push([n, v]);
      else s.list = s.list.filter(([k], j) => j <= i || k !== n).map((e, j) => (j === i ? [n, v] : e));
      changed(this);
    }
    sort() {
      const s = paramsState.get(this);
      s.list = s.list.slice().sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      changed(this);
    }
    forEach(callback, thisArg) {
      for (const [k, v] of list(this)) callback.call(thisArg, v, k, this);
    }
    keys() {
      return list(this).map(([k]) => k)[Symbol.iterator]();
    }
    values() {
      return list(this).map(([, v]) => v)[Symbol.iterator]();
    }
    entries() {
      return list(this).map(([k, v]) => [k, v])[Symbol.iterator]();
    }
    [Symbol.iterator]() {
      return this.entries();
    }
    get size() {
      return list(this).length;
    }
    toString() {
      return host.formSerialize(json(list(this)));
    }
  }

  const urlState = new WeakMap();
  // Rust's None arrives as undefined; these helpers normalise it to null.
  const urlParts = (input, base) => host.urlParse(String(input), base === undefined ? null : String(base)) ?? null;
  const reparse = (s) => {
    paramsState.get(s.params).list = parse(host.formParse(s.parts.search.replace(/^\?/, "")));
  };

  class URL {
    constructor(input, base) {
      const parts = urlParts(input, base);
      if (parts === null) throw new TypeError(`Invalid URL: ${input}`);
      const s = { parts: parse(parts), params: null };
      urlState.set(this, s);
      s.params = new URLSearchParams(s.parts.search);
      paramsState.get(s.params).update = (query) => {
        const next = host.urlSet(s.parts.href, "search", query);
        if (next != null) s.parts = parse(next);
      };
    }
    static canParse(input, base) {
      return urlParts(input, base) !== null;
    }
    static parse(input, base) {
      return urlParts(input, base) === null ? null : new URL(input, base);
    }
    get searchParams() {
      return urlState.get(this).params;
    }
    toString() {
      return this.href;
    }
    toJSON() {
      return this.href;
    }
  }
  for (const field of ["href", "origin", "protocol", "username", "password", "host", "hostname", "port", "pathname", "search", "hash"]) {
    Object.defineProperty(URL.prototype, field, {
      enumerable: true,
      configurable: true,
      get() {
        return urlState.get(this).parts[field];
      },
      set:
        field === "origin"
          ? undefined
          : function (value) {
              const s = urlState.get(this);
              const next = host.urlSet(s.parts.href, field, String(value)) ?? null;
              if (next === null) {
                if (field === "href") throw new TypeError(`Invalid URL: ${value}`);
                return;
              }
              s.parts = parse(next);
              if (field === "href" || field === "search") reparse(s);
            },
    });
  }
  Object.defineProperty(g, "URL", { value: URL, writable: true, configurable: true });
  Object.defineProperty(g, "URLSearchParams", { value: URLSearchParams, writable: true, configurable: true });

  // `flow-ext test` determinism: Date.now()/new Date() are fixed and Math.random is mulberry32(seed).
  if (typeof opts.now === "number") {
    const RealDate = Date;
    const now = opts.now;
    g.Date = class Date extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(now);
        else super(...args);
      }
      static now() {
        return now;
      }
    };
  }
  if (typeof opts.seed === "number") {
    let a = opts.seed;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const o = (x) => json(x ?? {});
  const fetch = async (url, init) => {
    init = init ?? {};
    const headers = { ...(init.headers ?? {}) };
    let body = init.body;
    if (body && typeof body === "object") {
      body = new URLSearchParams(body).toString();
      headers["Content-Type"] ??= "application/x-www-form-urlencoded";
    }
    const request = {
      method: init.method ?? "GET",
      headers,
      body: body === undefined || body === null ? undefined : String(body),
      timeoutMs: init.timeoutMs,
      redirect: init.redirect ?? "follow",
      cookies: init.cookies !== false,
    };
    return settle(host.fetch(String(url), json(request)));
  };
  const doc = (id) =>
    Object.freeze({
      select: (css, so) => parse(host.docSelect(id, String(css), o(so))),
      selectAll: (css) => parse(host.docSelectAll(id, String(css))),
    });
  const deepFreeze = (x) => {
    for (const v of Object.values(x)) if (v && typeof v === "object") deepFreeze(v);
    return Object.freeze(x);
  };

  const flow = deepFreeze({
    fetch,
    fetchAll: (reqs) => Promise.all(reqs.map(([url, init]) => fetch(url, init).catch((e) => ({ error: e.message })))),
    html: {
      select: (html, css, so) => parse(host.htmlSelect(String(html), String(css), o(so))),
      selectAll: (html, css) => parse(host.htmlSelectAll(String(html), String(css))),
      parse: (html) => doc(host.htmlParse(String(html))),
    },
    crypto: {
      aesDecrypt: (x) => host.aesDecrypt(o(x)),
      aesEncrypt: (x) => host.aesEncrypt(o(x)),
      md5: (s, x) => host.md5(String(s), o(x)),
      sha256: (s, x) => host.sha256(String(s), o(x)),
      hmacSha256: (key, s, x) => host.hmacSha256(String(key), String(s), o(x)),
      rc4: (x) => host.rc4(o(x)),
      secretbox: (x) => host.secretbox(o(x)),
      ecdsaP256: {
        generate: () => parse(host.ecGenerate()),
        sign: (key, data, x) => host.ecSign(String(key), String(data), o(x)),
      },
      byse: (data, x) => host.byse(String(data), o(x)),
      pow: (x) => parse(host.pow(o(x))),
    },
    base64: {
      encode: (s, x) => host.base64Encode(String(s), o(x)),
      decode: (s, x) => host.base64Decode(String(s), o(x)),
    },
    unpack: (text) => host.unpack(String(text)),
    evalSandboxed: async (code, timeoutMs) => host.evalSandboxed(String(code), Number(timeoutMs ?? 2000)),
    m3u8: { variants: (text, baseUrl) => parse(host.variants(String(text), String(baseUrl))) },
    browser: { load: (url, x) => settle(host.browserLoad(String(url), o(x))) },
    sleep: (ms) => settle(host.sleep(Number(ms) || 0)).then(() => undefined),
    userAgent: opts.userAgent,
    cache: {
      get: (key) => host.cacheGet(String(key)) ?? null,
      set: (key, value, ttlSecs) => void host.cacheSet(String(key), String(value), Number(ttlSecs) || 0),
    },
    config: (key) => host.config(String(key)) ?? null,
    log: {
      debug: (m) => void host.log("debug", String(m)),
      info: (m) => void host.log("info", String(m)),
      warn: (m) => void host.log("warn", String(m)),
      error: (m) => void host.log("error", String(m)),
    },
    error: {
      notFound: () => new FlowError("notFound"),
      blocked: (why) => new FlowError("blocked", why),
      network: (why) => new FlowError("network", why),
      parse: (why) => new FlowError("parse", why),
    },
  });
  Object.defineProperty(g, "flow", { value: flow, enumerable: false, writable: false, configurable: false });

  const invoke = (ext, entry, input) => {
    if (entry === "playlist") return ext.playlist(input.text, { url: input.url, hook: input.hook });
    // Browse rows are optional (G27): a provider without them simply has none.
    if (entry === "sections") return typeof ext.sections === "function" ? ext.sections() : [];
    return entry === "resolve" ? ext.resolve(input) : ext.extract(input);
  };
  return Object.freeze({
    // Settles with a JSON string: {"ok": result} | {"flow": kind, "message"} | {"thrown": text}.
    run: (ext, entry, inputJson) =>
      Promise.resolve()
        .then(() => invoke(ext, entry, parse(inputJson)))
        .then(
          (result) => json({ ok: result === undefined ? null : result }),
          (e) =>
            e instanceof FlowError
              ? json({ flow: e.kind, message: e.message })
              : json({ thrown: e && e.stack ? `${e}\n${e.stack}` : String(e) }),
        ),
  });
});
