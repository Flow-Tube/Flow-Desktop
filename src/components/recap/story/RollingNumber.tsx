import type { CSSProperties } from "react";

import { rollingRuns } from "../../../lib/recap/rollingDigits";

/** Each digit's column holds 0 to 9 twice, so every digit turns over at least once on its way. */
const COLUMN = Array.from({ length: 20 }, (_, index) => index % 10);
/** How much later each digit to the start settles than the one after it. */
const DIGIT_STEP_MS = 80;

/**
 * A figure whose digits roll into place like an odometer while the words around them stand still,
 * so the figure keeps its shape the whole time. Read out as plain text. The words stay in the text's
 * flow, so they order themselves as plain text would; each number is one left-to-right piece.
 */
export function RollingNumber({ text, delay }: { text: string; delay: number }) {
  return (
    <span className="inline-flex">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="whitespace-pre leading-none">
        {rollingRuns(text).map((run, index) =>
          "text" in run ? (
            run.text
          ) : (
            <span key={index} dir="ltr" className="inline-flex align-top">
              {run.number.map((part, slot) =>
                "text" in part ? (
                  <span key={slot}>{part.text}</span>
                ) : (
                  <span key={slot} className="story-digit">
                    <span
                      className="story-digit-column"
                      style={{ "--story-to": `${-(10 + part.digit)}em`, "--story-delay": `${delay + part.after * DIGIT_STEP_MS}ms` } as CSSProperties}
                    >
                      {COLUMN.map((digit, row) => (
                        <span key={row}>{digit}</span>
                      ))}
                    </span>
                  </span>
                ),
              )}
            </span>
          ),
        )}
      </span>
    </span>
  );
}
