import type { ExtensionSummary } from "../api/mediaExt";

/** Each language providers list, with how many list it, most first. */
export function providerLanguages(providers: ExtensionSummary[]): Array<{ code: string; count: number }> {
  const counts = new Map<string, number>();
  for (const provider of providers) {
    for (const code of new Set(provider.languages.map((l) => l.toLowerCase()))) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/** Providers that list `code` among their languages; all of them for an empty code. */
export function providersIn(providers: ExtensionSummary[], code: string): ExtensionSummary[] {
  return code ? providers.filter((p) => p.languages.some((l) => l.toLowerCase() === code)) : providers;
}

/** The whole order after the shown subset was reordered: the subset fills its old places, in its new order. */
export function mergeOrder(full: string[], subset: string[]): string[] {
  const moved = new Set(subset);
  let next = 0;
  return full.map((id) => (moved.has(id) ? (subset[next++] ?? id) : id));
}
