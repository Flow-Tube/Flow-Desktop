// Host API v0.2 (+G1–G24), hand-written until the host ships @flow-ext/types.

export type Enc = "utf8" | "hex" | "base64" | "base64url" | "latin1";

export type FetchInit = {
  method?: "GET" | "POST" | "HEAD";
  headers?: Record<string, string>;
  body?: string | Record<string, string>;
  timeoutMs?: number;
  redirect?: "follow" | "manual";
  cookies?: false;
};

export type FetchResponse = {
  status: number;
  url: string;
  headers: Record<string, string>;
  setCookies: string[];
  text: string;
};

// Defaults: key/iv utf8; decrypt input base64 → utf8; encrypt utf8 → base64. GCM data and output are ct‖tag16.
export type AesOpts = {
  mode: "cbc" | "ctr" | "gcm" | "ecb";
  key: string;
  iv?: string;
  data: string;
  aad?: string;
  tag?: string;
  keyEncoding?: Enc;
  ivEncoding?: Enc;
  inputEncoding?: Enc;
  outputEncoding?: Enc;
};

export type HtmlNode = { text: string; html: string; attrs: Record<string, string> };
export type SelectOpts = { attr?: string; text?: boolean; html?: boolean };

export interface HtmlDoc {
  select(css: string, opts?: SelectOpts): string[];
  selectAll(css: string): HtmlNode[];
}

export type Variant = {
  url: string;
  height?: number;
  bandwidth?: number;
  codecs?: string;
  audioLangs: string[];
  estimatedBytes?: number;
};

export type BrowserOpts = {
  waitForSelector?: string;
  waitForCookie?: string;
  captureRequests?: string;
  fetch?: { url: string; headers?: Record<string, string> };
  timeoutMs?: number;
};

export type BrowserResult = {
  url: string;
  html: string;
  cookies: string[];
  requests?: string[];
  fetched?: { status: number; text: string };
};

export type Media = {
  kind: "movie" | "episode";
  tmdb?: number;
  imdb?: string;
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  titles?: Array<{ lang: string; title: string }>;
  absoluteEpisode?: number;
  anilist?: number;
  anilistEpisode?: number;
};

export type Source = {
  url: string;
  label: string;
  headers?: Record<string, string>;
  audioLangs?: string[];
  subLangs?: string[];
};

export type Subtitle = {
  url: string;
  format: "vtt" | "srt" | "ass";
  lang?: string;
  label?: string;
  default?: boolean;
  forced?: boolean;
};

export type Playback = {
  hook?: unknown;
  stripPrefix?: { bytes: number; hosts: string[] };
  fallbacks?: Array<{ match: string; replace: string }>;
};

// A skippable part of the video, as the player site marks it.
export type Skip = { kind: "intro" | "outro" | "recap"; startMs: number; endMs: number };

// A separate full-length audio file (or audio playlist) the player plays in sync with the video.
export type AudioTrack = { url: string; lang?: string };

export type Stream = {
  url: string;
  kind: "hls" | "dash" | "mp4";
  label: string;
  height?: number;
  sizeBytes?: number;
  audioLangs?: string[];
  // Extra audio beyond the muxed track(s) that `audioLangs` describes; fetched with the same `headers`.
  audioTracks?: AudioTrack[];
  headers?: Record<string, string>;
  subtitles?: Subtitle[];
  expiresAtMs?: number;
  playback?: Playback;
  skips?: Skip[];
};

// A browse row from the site ("Latest dubbed episodes"). The host matches items to its own catalog by id, else by title + year.
export type CatalogItem = {
  title: string;
  kind: "movie" | "show";
  altTitles?: string[];
  year?: number;
  tmdb?: number;
  imdb?: string;
  anilist?: number;
  mal?: number;
  poster?: string;
  episode?: number;
  audioLangs?: string[];
  subLangs?: string[];
};

export type Section = { id: string; title: string; items: CatalogItem[] };

export interface Provider {
  resolve(media: Media): Promise<Array<Source | Stream>>;
  sections?(): Promise<Section[]>;
}

export interface Extractor {
  extract(src: Source): Promise<Array<Stream | Source>>;
  playlist?(text: string, ctx: { url: string; hook: unknown }): string;
}

export type ErrorKind = "notFound" | "blocked" | "network" | "parse";
export type FlowError = Error & { readonly kind: ErrorKind };

export type Flow = {
  fetch(url: string, init?: FetchInit): Promise<FetchResponse>;
  fetchAll(reqs: Array<[string, FetchInit?]>): Promise<Array<FetchResponse | { error: string }>>;
  html: {
    select(html: string, css: string, opts?: SelectOpts): string[];
    selectAll(html: string, css: string): HtmlNode[];
    parse(html: string): HtmlDoc;
  };
  crypto: {
    aesDecrypt(o: AesOpts & { kdf?: { evpMd5: { pass: string; salt?: string } } }): string;
    aesEncrypt(o: AesOpts): string;
    // Hashes: input utf8, output hex by default.
    md5(s: string, o?: { inputEncoding?: Enc; outputEncoding?: Enc }): string;
    sha256(s: string, o?: { inputEncoding?: Enc; outputEncoding?: Enc }): string;
    hmacSha256(key: string, s: string, o?: { keyEncoding?: Enc; inputEncoding?: Enc; outputEncoding?: Enc }): string;
    // rc4/secretbox: key, nonce and data utf8, output base64 by default. byse: input latin1, output hex.
    rc4(o: { key: string; data: string; keyEncoding?: Enc; inputEncoding?: Enc; outputEncoding?: Enc }): string;
    secretbox(o: {
      key: string;
      nonce: string;
      data: string;
      keyEncoding?: Enc;
      nonceEncoding?: Enc;
      inputEncoding?: Enc;
      outputEncoding?: Enc;
    }): string;
    ecdsaP256: {
      generate(): { privateKey: string; jwk: { kty: "EC"; crv: "P-256"; x: string; y: string } };
      sign(privateKey: string, data: string, o?: { inputEncoding?: Enc }): string;
    };
    byse(data: string, o?: { inputEncoding?: Enc; outputEncoding?: Enc }): string;
    pow(o: {
      algo: "sha256" | "byse";
      prefix: string;
      target: { leadingZeroBits: number } | { equalsHex: string };
      max: number;
    }): number | null;
  };
  base64: {
    encode(s: string, o?: { inputEncoding?: Enc; urlSafe?: boolean; pad?: boolean }): string;
    decode(s: string, o?: { outputEncoding?: "utf8" | "latin1" | "hex" }): string;
  };
  unpack(text: string): string;
  evalSandboxed(code: string, timeoutMs?: number): Promise<string>;
  m3u8: { variants(text: string, baseUrl: string): Variant[] };
  browser: { load(url: string, o?: BrowserOpts): Promise<BrowserResult> };
  sleep(ms: number): Promise<void>;
  readonly userAgent: string;
  cache: { get(key: string): string | null; set(key: string, value: string, ttlSecs: number): void };
  config(key: string): string | null;
  log: { debug(m: string): void; info(m: string): void; warn(m: string): void; error(m: string): void };
  // Thrown errors carry their kind, so an extension can react to e.g. a challenge page.
  error: {
    notFound(): FlowError;
    blocked(why: string): FlowError;
    network(why: string): FlowError;
    parse(why: string): FlowError;
  };
};

declare global {
  const flow: Flow;
}
