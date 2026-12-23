/** A space, plain or non-breaking, or a point between groups of three digits. */
const GROUPED = /^(\d{1,3})((?:[.   ]\d{3})+)(?!\d)/;

/**
 * A count as YouTube words it in the app's language, written the way it does in English:
 * "1,9 Mio. Aufrufe" is "1.9 Mio. Aufrufe", and "620.211 Aufrufe" is "620211 Aufrufe".
 */
export function plainCount(text: string): string {
  return text
    .trim()
    .replace(/^(\d+),(\d{1,2})(?!\d)/, "$1.$2")
    .replace(GROUPED, (_, first: string, rest: string) => first + rest.replace(/\D/g, ""))
    .replace(/^([\d.]+)\s*Tsd\b/i, "$1K")
    .replace(/^([\d.]+)\s*Mrd\b/i, "$1B");
}
