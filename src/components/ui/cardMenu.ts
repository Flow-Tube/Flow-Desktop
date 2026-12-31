import { getString } from "../../lib/i18n/index";
import type { GlassMenuItem, GlassMenuSection } from "../../lib/nativePlayerGlass";
import type { MediaMenuAction, MediaMenuGroup } from "./MediaMenu";

const GROUP_ORDER: MediaMenuGroup[] = ["library", "go", "feed"];
/** What fits side by side with names in a system menu. */
const MAX_TILES = 3;
/** Rarely used, so they share a submenu once there is more than one thing for it. */
const SELDOM = new Set(["details", "mark-watched", "mark-unwatched", "report-ai"]);
const ARTIST_PREFIX = "view-artist-";
/** Only changes what is suggested; red is kept for what removes or blocks. */
const HARMLESS = new Set(["not-interested"]);

/** SF Symbols by action id; the page's own icons can't be drawn in a system menu. */
const SYMBOLS: Record<string, string> = {
  "add-to-album": "plus",
  "add-to-list": "text.badge.plus",
  "add-to-queue": "text.append",
  "block-artist": "nosign",
  "block-channel": "eye.slash",
  cancel: "xmark",
  channel: "person",
  copy: "doc.on.doc",
  delete: "trash",
  details: "info.circle",
  download: "arrow.down.circle",
  edit: "pencil",
  "hide-folder": "eye.slash",
  library: "bookmark",
  link: "link",
  listen: "headphones",
  "log-watch": "calendar.badge.plus",
  "mark-unwatched": "eye.slash",
  "mark-watched": "eye",
  "more-like-this": "hand.thumbsup",
  "not-interested": "hand.thumbsdown",
  notifications: "bell",
  open: "arrow.right.circle",
  pause: "pause",
  pin: "pin",
  play: "play.fill",
  "play-incognito": "eyeglasses",
  "play-next": "text.insert",
  playlist: "text.badge.plus",
  queue: "text.append",
  rate: "star",
  remove: "trash",
  "remind-me": "bell",
  "report-ai": "flag",
  resume: "play",
  reveal: "folder",
  save: "bookmark",
  "seen-show": "checkmark.circle",
  share: "square.and.arrow.up",
  "start-radio": "dot.radiowaves.left.and.right",
  tags: "tag",
  trailer: "film",
  trash: "trash",
  unsubscribe: "person.badge.minus",
  untrack: "minus.circle",
  "up-to-here": "checkmark.circle",
  "view-album": "square.stack",
  "view-artist": "music.mic",
  "view-full": "list.bullet",
  "watch-later": "clock",
  "watch-video": "play.rectangle",
  watched: "checkmark.circle",
};
const ACTIVE_SYMBOLS: Record<string, string> = { "watch-later": "clock.fill", library: "bookmark.fill", save: "bookmark.fill", "remind-me": "bell.fill" };

/** Some ids name their target too, such as `view-artist-UC…` for each of a song's artists. */
function symbolOf(action: MediaMenuAction): string | undefined {
  const known = SYMBOLS[action.id] ?? Object.entries(SYMBOLS).find(([id]) => action.id.startsWith(`${id}-`))?.[1];
  if (action.active && ACTIVE_SYMBOLS[action.id]) return ACTIVE_SYMBOLS[action.id];
  return known ?? (action.id.startsWith("remove-") ? "trash" : undefined);
}

const toItem = (action: MediaMenuAction): GlassMenuItem => ({
  id: `card-${action.id}`,
  label: action.label,
  symbol: symbolOf(action),
  checked: action.active,
  danger: action.danger && !HARMLESS.has(action.id),
  onSelect: () => void action.onSelect(),
});

/** Several artists of one song share a submenu: the system cuts off a menu that grows too long. */
function withArtistsTogether(items: GlassMenuItem[]): GlassMenuItem[] {
  const isArtist = (item: GlassMenuItem) => item.id.startsWith(`card-${ARTIST_PREFIX}`);
  const artists = items.filter(isArtist);
  if (artists.length < 2) return items;
  const first = items.indexOf(artists[0]!);
  const rest = items.filter((item) => !isArtist(item));
  rest.splice(first, 0, {
    id: "card-view-artist",
    label: getString("music_view_artist"),
    symbol: SYMBOLS["view-artist"],
    sections: [{ items: artists }],
  });
  return rest;
}

/** A card's actions as a system menu: up to three tiles, then the groups, then what is seldom used. */
export function cardMenuSections(
  actions: readonly MediaMenuAction[],
  groupLabels?: Partial<Record<MediaMenuGroup, string>>,
  note?: { title: string; body: string } | null,
): GlassMenuSection[] {
  const quick = actions.filter((action) => action.group === "quick");
  // Queueing belongs beside "Play next", so it makes room first.
  const spare = quick.length > MAX_TILES ? (quick.find((action) => action.id === "queue") ?? quick[MAX_TILES]) : undefined;
  const tiles = quick.filter((action) => action !== spare).slice(0, MAX_TILES);
  const placed = new Set<MediaMenuAction>(tiles);
  const seldom = actions.filter((action) => SELDOM.has(action.id));
  const about: GlassMenuItem[] = note
    ? [{ id: "card-note", label: note.title, detail: note.body, symbol: "questionmark.circle", disabled: true }]
    : [];
  const tucked = seldom.length + about.length > 1;
  if (tucked) for (const action of seldom) placed.add(action);

  const sections: GlassMenuSection[] = [
    { tiles: true, items: tiles.map((action) => ({ ...toItem(action), label: action.tileLabel ?? action.label, checked: false })) },
  ];
  for (const group of GROUP_ORDER) {
    const rows = actions.filter((action) => !placed.has(action) && (action.group ?? "library") === group);
    if (group === "library") {
      const left = quick.filter((action) => !tiles.includes(action));
      rows.splice(rows[0]?.id === "play-next" ? 1 : 0, 0, ...left);
    }
    sections.push({ title: groupLabels?.[group], items: withArtistsTogether(rows.map(toItem)) });
  }
  const more: GlassMenuItem = {
    id: "card-more",
    label: getString("player_menu_more"),
    symbol: "ellipsis",
    sections: [{ items: seldom.map(toItem) }, { items: about }],
  };
  sections[sections.length - 1]?.items.push(...(tucked ? [more] : about));
  return sections.filter((section) => section.items.length > 0);
}
