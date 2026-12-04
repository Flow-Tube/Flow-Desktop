/** What the tab search looks at for one tab. */
export interface SearchableTab {
  id: string;
  label: string;
  /** The channel of the tab's video, when it is known. */
  channel?: string | null;
  /** The name of the stack the tab is in. */
  stack?: string | null;
}

/** Case and accents don't matter: "cafe" finds "Café". */
export function foldForSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{M}+/gu, "").toLocaleLowerCase();
}

function startsWord(text: string, word: string): boolean {
  return text.startsWith(word) || text.includes(` ${word}`);
}

/** Lower is better; null when a word of the query is found nowhere. */
function rank(words: string[], item: SearchableTab): number | null {
  const label = foldForSearch(item.label);
  const others = [item.channel, item.stack].filter((value): value is string => !!value).map(foldForSearch);
  let score = 0;
  for (const word of words) {
    if (startsWord(label, word)) continue;
    if (label.includes(word)) score += 1;
    else if (others.some((text) => text.includes(word))) score += 2;
    else return null;
  }
  return score;
}

/**
 * The tabs that match every word of `query`, best first: words at the start of a
 * word in the tab's name, then anywhere in its name, then in its channel or stack.
 * Ties keep the tab order. An empty query lists every tab.
 */
export function searchTabs(query: string, items: readonly SearchableTab[]): string[] {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return items.map((item) => item.id);
  return items
    .map((item, order) => ({ id: item.id, order, score: rank(words, item) }))
    .filter((entry): entry is { id: string; order: number; score: number } => entry.score !== null)
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .map((entry) => entry.id);
}
