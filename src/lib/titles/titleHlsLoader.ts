import Hls from "hls.js";

import { hlsProxyPrefix, throughProxy, upstreamOf } from "../hlsProxyLoader";

interface LoaderContext {
  url?: string;
}

type Callback = (...args: unknown[]) => void;

interface HlsLoader {
  load(context: LoaderContext, config: unknown, callbacks: Record<string, unknown>): void;
}

/**
 * An hls.js loader for Movies & TV that sends every playlist, key and segment through the stream's
 * `/mext/` session. hls.js gets back its own context object with its own address: it finds a
 * finished key request by `context.url`, so handing back the proxied address loses every AES key.
 * Answers are reported from the upstream address so relative files resolve against it.
 */
export function titleHlsLoader(proxiedUrl: string): unknown {
  const prefix = hlsProxyPrefix(proxiedUrl);
  const DefaultLoader = Hls.DefaultConfig.loader as unknown as new (config: unknown) => HlsLoader;
  return class TitleLoader extends DefaultLoader {
    override load(context: LoaderContext, config: unknown, callbacks: Record<string, unknown>) {
      const proxied = context.url ? { ...context, url: throughProxy(context.url, prefix) } : context;
      const withOriginal = (name: string) => {
        const callback = callbacks[name] as Callback | undefined;
        return callback
          ? (...args: unknown[]) => callback(...args.map((arg) => (arg === proxied ? context : arg)))
          : undefined;
      };
      const onSuccess = callbacks.onSuccess as Callback;
      super.load(proxied, config, {
        ...callbacks,
        onSuccess: (response: { url?: string }, stats: unknown, _context: unknown, ...rest: unknown[]) =>
          onSuccess({ ...response, url: upstreamOf(response.url ?? proxied.url ?? "", prefix) }, stats, context, ...rest),
        onError: withOriginal("onError"),
        onTimeout: withOriginal("onTimeout"),
        onAbort: withOriginal("onAbort"),
        onProgress: withOriginal("onProgress"),
      });
    }
  };
}
