import { expect, it } from "vitest";

import { queueNumbers } from "./queueNumbers";

it("numbers every row of a plain queue", () => {
  expect(queueNumbers(["a", "b", "c"], 1, () => true)).toEqual({ numbers: [1, 2, 3], position: 2, total: 3 });
});

it("skips rows added by hand, so the rest match the playlist's counter", () => {
  const added = new Set(["x", "y"]);
  expect(queueNumbers(["a", "x", "b", "y", "c"], 2, (id) => !added.has(id))).toEqual({
    numbers: [1, null, 2, null, 3],
    position: 2,
    total: 3,
  });
});

it("keeps the last playlist position while a video added by hand plays", () => {
  expect(queueNumbers(["a", "x", "b"], 1, (id) => id !== "x").position).toBe(1);
});

it("has no position in an empty queue", () => {
  expect(queueNumbers([], -1, () => true)).toEqual({ numbers: [], position: 0, total: 0 });
});
