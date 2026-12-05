/** A piece of a number: a digit that rolls into place, or a separator that stands still between digits. */
export type NumberPart = { digit: number; after: number } | { text: string };

/** A piece of a figure: a whole number, which reads left to right in any language, or text. */
export type RollingRun = { number: NumberPart[] } | { text: string };

const isDigit = (char: string) => char >= "0" && char <= "9";
/** Grouping and decimal marks, as locales write them between the digits of one number. */
const SEPARATORS = new Set([",", ".", "'", "’", " ", " ", "٫", "٬"]);

/**
 * `text` cut into numbers and the text between them. Each number keeps its separators, so it can be
 * laid out as one piece: digits drawn as separate boxes would otherwise be ordered one by one, and
 * read backwards on a right-to-left page. `after` counts the digits that follow each one, so the last
 * digit can settle first, the way an odometer reads. Only ASCII digits roll; other numerals, such
 * as Arabic-Indic, stand still with the text.
 */
export function rollingRuns(text: string): RollingRun[] {
  const chars = [...text];
  const total = chars.filter(isDigit).length;
  const runs: RollingRun[] = [];
  let seen = 0;
  chars.forEach((char, index) => {
    const last = runs[runs.length - 1];
    const inNumber = last && "number" in last;
    if (isDigit(char)) {
      seen += 1;
      const digit = { digit: Number(char), after: total - seen };
      if (inNumber) last.number.push(digit);
      else runs.push({ number: [digit] });
    } else if (inNumber && SEPARATORS.has(char) && isDigit(chars[index + 1] ?? "")) {
      last.number.push({ text: char });
    } else if (last && "text" in last) {
      last.text += char;
    } else {
      runs.push({ text: char });
    }
  });
  return runs;
}
