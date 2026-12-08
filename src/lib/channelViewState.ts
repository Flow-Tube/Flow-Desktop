import type { ChannelFeedRequest } from "./useChannelFeed";

/** The tab a channel page shows, and what to load for it; Home's `request` is null. */
export interface ChannelView {
  kind: string;
  request: ChannelFeedRequest | null;
}

export const CHANNEL_HOME: ChannelView = { kind: "home", request: null };

/** A channel page's tab and search, kept in its history entry so Back finds them (#912). */
export interface KeptChannelView {
  view: ChannelView;
  search: string;
}

const NOTHING_KEPT: KeptChannelView = { view: CHANNEL_HOME, search: "" };

function isRequest(value: unknown): value is ChannelFeedRequest {
  return typeof value === "object" && value !== null && typeof (value as { key?: unknown }).key === "string";
}

/** The tab and search kept in `state`, or Home with no search. */
export function channelViewInState(state: unknown): KeptChannelView {
  const kept = typeof state === "object" && state !== null ? (state as { channelView?: unknown }).channelView : undefined;
  if (typeof kept !== "object" || kept === null) return NOTHING_KEPT;
  const { view, search } = kept as { view?: { kind?: unknown; request?: unknown }; search?: unknown };
  if (typeof view?.kind !== "string" || (view.request !== null && !isRequest(view.request))) return NOTHING_KEPT;
  return { view: { kind: view.kind, request: view.request }, search: typeof search === "string" ? search : "" };
}

export function withChannelView(state: unknown, kept: KeptChannelView): Record<string, unknown> {
  const rest = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
  return { ...rest, channelView: kept };
}

export function sameChannelView(a: KeptChannelView, b: KeptChannelView): boolean {
  return a.search === b.search && a.view.kind === b.view.kind && (a.view.request?.key ?? null) === (b.view.request?.key ?? null);
}
