/** A label the viewer puts on channels. Unlike groups, a channel can carry any number of them, and they never nest. */
export interface ChannelTag {
  name: string;
  channelIds: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The stored tags, in their order. Anything unreadable is dropped; of two tags with one name the first stays. */
export function parseTags(raw: string | undefined): ChannelTag[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  return parsed.flatMap((entry): ChannelTag[] => {
    if (!isRecord(entry) || typeof entry.name !== "string") return [];
    const name = entry.name.trim();
    if (!name || seen.has(name)) return [];
    seen.add(name);
    const ids = Array.isArray(entry.channelIds) ? entry.channelIds.filter((id): id is string => typeof id === "string" && id !== "") : [];
    return [{ name, channelIds: [...new Set(ids)] }];
  });
}

export const tagsToStorage = (tags: readonly ChannelTag[]): string => (tags.length > 0 ? JSON.stringify(tags) : "");

/** The tags with `oldName` renamed to `name` and given `channelIds`, in place; a new tag goes last when `oldName` is null or gone. */
export function saveTag(tags: readonly ChannelTag[], oldName: string | null, name: string, channelIds: readonly string[]): ChannelTag[] {
  const trimmed = name.trim();
  if (!trimmed) return [...tags];
  const saved = { name: trimmed, channelIds: [...new Set(channelIds)] };
  const others = tags.filter((tag) => tag.name === oldName || tag.name !== trimmed);
  const at = oldName === null ? -1 : others.findIndex((tag) => tag.name === oldName);
  return at < 0 ? [...others, saved] : others.map((tag, index) => (index === at ? saved : tag));
}

export const deleteTag = (tags: readonly ChannelTag[], name: string): ChannelTag[] => tags.filter((tag) => tag.name !== name);

/** The tags with the one at `from` moved to `to`. */
export function moveTag(tags: readonly ChannelTag[], from: number, to: number): ChannelTag[] {
  const next = [...tags];
  const [moved] = next.splice(from, 1);
  if (!moved) return [...tags];
  next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}

/** The tags with `channelId` put on or taken off `name`. */
export function tagChannel(tags: readonly ChannelTag[], name: string, channelId: string, on: boolean): ChannelTag[] {
  return tags.map((tag) => {
    if (tag.name !== name || tag.channelIds.includes(channelId) === on) return tag;
    return { ...tag, channelIds: on ? [...tag.channelIds, channelId] : tag.channelIds.filter((id) => id !== channelId) };
  });
}

/** How many of a tag's channels are still followed. */
export function followedCount(tag: ChannelTag, followed: ReadonlySet<string>): number {
  return tag.channelIds.filter((id) => followed.has(id)).length;
}
