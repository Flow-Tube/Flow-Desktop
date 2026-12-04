import { describe, expect, it } from "vitest";

import { rollingRuns } from "./rollingDigits";

describe("rollingRuns", () => {
  it("keeps each number whole, with every digit's place and the text between them", () => {
    expect(rollingRuns("63 h 8 min")).toEqual([
      { number: [{ digit: 6, after: 2 }, { digit: 3, after: 1 }] },
      { text: " h " },
      { number: [{ digit: 8, after: 0 }] },
      { text: " min" },
    ]);
  });

  it("keeps grouping and decimal marks inside their number", () => {
    expect(rollingRuns("1,204")).toEqual([
      { number: [{ digit: 1, after: 3 }, { text: "," }, { digit: 2, after: 2 }, { digit: 0, after: 1 }, { digit: 4, after: 0 }] },
    ]);
    expect(rollingRuns("1 204")).toHaveLength(1);
  });

  it("leaves a mark after a number, or a space between two, with the text", () => {
    expect(rollingRuns("12. 3")).toEqual([
      { number: [{ digit: 1, after: 2 }, { digit: 2, after: 1 }] },
      { text: ". " },
      { number: [{ digit: 3, after: 0 }] },
    ]);
  });

  it("rolls only ASCII digits", () => {
    expect(rollingRuns("٦٣ س")).toEqual([{ text: "٦٣ س" }]);
    expect(rollingRuns("×12")).toEqual([{ text: "×" }, { number: [{ digit: 1, after: 1 }, { digit: 2, after: 0 }] }]);
  });
});
