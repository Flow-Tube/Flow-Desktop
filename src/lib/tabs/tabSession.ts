import type { ParkedVideo, TabTitle } from "../../store/useTabsStore";
import { createEntry, type TabHistory } from "./tabHistory";
import { createTabId } from "./tabList";
import { watchVideoIdFromPath } from "../watchRouteSync";
import { createStackId, normalizeStacks, STACK_NAME_MAX_LENGTH, type TabStack } from "./tabStacks";

/** What the main window saves so its tabs come back on the next launch. */
export interface SavedTab {
  entries: Array<{ pathname: string; search: string; hash: string }>;
  index: number;
  title: string | null;
  parked: ParkedVideo | null;
  /** Its place in `stacks`. Added after version 1 shipped; older builds ignore it. */
  stack?: number;
}

export interface SavedStack {
  name: string;
  color: string | null;
  collapsed: boolean;
}

/** Still version 1: older builds read the tabs and skip the stacks, rather than dropping the session. */
export interface SavedTabSession {
  version: 1;
  active: number;
  tabs: SavedTab[];
  stacks?: SavedStack[];
}

export interface TabSessionInput {
  tabs: TabHistory[];
  activeId: string;
  parked: Record<string, ParkedVideo>;
  /** The title each tab shows now, already resolved for its current page. */
  titles: Record<string, string>;
  /** The video in the player, filed under the tab that owns it. */
  playing: { tabId: string; video: ParkedVideo } | null;
  stacks: TabStack[];
  /** Videos played incognito: their pages and queues are left out. */
  isPrivate?: (videoId: string) => boolean;
}

/** A tab that held nothing but private videos is dropped, and the window keeps at least Home. */
function withoutPrivateVideos(input: TabSessionInput, isPrivate: (videoId: string) => boolean): TabSessionInput {
  const shown = (entry: TabHistory["entries"][number]) => {
    const videoId = watchVideoIdFromPath(entry.pathname);
    return !videoId || !isPrivate(videoId);
  };
  const saved = (video: ParkedVideo) => !video.queue.some((item) => isPrivate(item.id));
  const titles = { ...input.titles };
  const tabs = input.tabs.flatMap((tab) => {
    const entries = tab.entries.filter(shown);
    if (entries.length === tab.entries.length) return [tab];
    const current = tab.entries[tab.index];
    if (current && !shown(current)) delete titles[tab.id];
    if (entries.length === 0 && input.tabs.length > 1) return [];
    const index = Math.max(0, tab.entries.slice(0, tab.index + 1).filter(shown).length - 1);
    return [{ ...tab, entries: entries.length > 0 ? entries : [createEntry("/")], index }];
  });
  return {
    ...input,
    titles,
    tabs: tabs.length > 0 ? tabs : [{ id: input.activeId, entries: [createEntry("/")], index: 0 }],
    parked: Object.fromEntries(Object.entries(input.parked).filter(([, video]) => saved(video))),
    playing: input.playing && saved(input.playing.video) ? input.playing : null,
  };
}

/** Route state is left out: it can hold anything, and pages work without it. */
export function serializeTabSession(session: TabSessionInput): SavedTabSession {
  const input = session.isPrivate ? withoutPrivateVideos(session, session.isPrivate) : session;
  const stackIndex = new Map(input.stacks.map((stack, at) => [stack.id, at]));
  return {
    version: 1,
    active: Math.max(0, input.tabs.findIndex((tab) => tab.id === input.activeId)),
    tabs: input.tabs.map((tab) => {
      const stack = tab.stackId === undefined ? undefined : stackIndex.get(tab.stackId);
      return {
        entries: tab.entries.map(({ pathname, search, hash }) => ({ pathname, search, hash })),
        index: tab.index,
        title: input.titles[tab.id] ?? null,
        parked: input.playing?.tabId === tab.id ? input.playing.video : input.parked[tab.id] ?? null,
        ...(stack === undefined ? {} : { stack }),
      };
    }),
    ...(input.stacks.length > 0
      ? { stacks: input.stacks.map(({ name, color, collapsed }) => ({ name, color, collapsed })) }
      : {}),
  };
}

function parseStack(value: unknown): SavedStack | null {
  if (!value || typeof value !== "object") return null;
  const stack = value as Partial<SavedStack>;
  return {
    name: typeof stack.name === "string" ? stack.name.slice(0, STACK_NAME_MAX_LENGTH) : "",
    color: typeof stack.color === "string" ? stack.color : null,
    collapsed: stack.collapsed === true,
  };
}

function isSavedTab(value: unknown): value is SavedTab {
  if (!value || typeof value !== "object") return false;
  const tab = value as SavedTab;
  return (
    Array.isArray(tab.entries) &&
    tab.entries.length > 0 &&
    tab.entries.every((entry) => typeof entry?.pathname === "string" && entry.pathname.startsWith("/")) &&
    Number.isInteger(tab.index) &&
    tab.index >= 0 &&
    tab.index < tab.entries.length
  );
}

function withoutStackIndex(tab: SavedTab): SavedTab {
  if (tab.stack === undefined) return tab;
  const { stack: _removed, ...rest } = tab;
  return rest;
}

/** `null` for anything that is not a usable session, so a damaged value just starts fresh. */
export function parseTabSession(raw: string | null | undefined): SavedTabSession | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as SavedTabSession;
    if (value?.version !== 1 || !Array.isArray(value.tabs)) return null;
    const tabs = value.tabs.filter(isSavedTab);
    if (tabs.length === 0) return null;
    const active = Number.isInteger(value.active) ? Math.min(Math.max(0, value.active), tabs.length - 1) : 0;
    const stacks = Array.isArray(value.stacks) ? value.stacks.map(parseStack) : [];
    if (stacks.length === 0 || stacks.some((stack) => stack === null)) return { version: 1, active, tabs: tabs.map(withoutStackIndex) };
    return { version: 1, active, tabs, stacks: stacks as SavedStack[] };
  } catch {
    return null;
  }
}

export interface RestoredTabs {
  tabs: TabHistory[];
  activeId: string;
  parked: Record<string, ParkedVideo>;
  titles: Record<string, TabTitle>;
  stacks: TabStack[];
}

/** A stack index that points at nothing is dropped, so the tab comes back as a plain one. */
export function restoreTabSession(session: SavedTabSession): RestoredTabs {
  const restored: RestoredTabs = { tabs: [], activeId: "", parked: {}, titles: {}, stacks: [] };
  const stacks = (session.stacks ?? []).map((saved): TabStack => ({ id: createStackId(), ...saved }));
  session.tabs.forEach((saved, position) => {
    const id = createTabId();
    const entries = saved.entries.map((entry) =>
      createEntry({ pathname: entry.pathname, search: entry.search ?? "", hash: entry.hash ?? "" }),
    );
    const stackId = Number.isInteger(saved.stack) ? stacks[saved.stack as number]?.id : undefined;
    restored.tabs.push({ id, entries, index: saved.index, ...(stackId ? { stackId } : {}) });
    if (saved.parked) restored.parked[id] = saved.parked;
    const current = entries[saved.index];
    if (saved.title && current) restored.titles[id] = { key: current.key, text: saved.title };
    if (position === session.active) restored.activeId = id;
  });
  return { ...restored, ...normalizeStacks({ tabs: restored.tabs, stacks }) };
}
