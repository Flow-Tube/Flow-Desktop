import { afterEach, describe, expect, it } from "vitest";
import { dropZone } from "./tabDrop";
import { rowSpan } from "./useTabDrag";

const rect = { top: 10, left: 100, right: 300, width: 200, height: 40 };

describe("rowSpan", () => {
  afterEach(() => document.documentElement.removeAttribute("dir"));

  it("runs down the rail and along the bar", () => {
    expect(rowSpan(rect, "vertical")).toEqual({ start: 10, size: 40 });
    expect(rowSpan(rect, "horizontal")).toEqual({ start: 100, size: 200 });
  });

  it("puts a drop on the right side of a tab before it when the interface reads right to left", () => {
    const zoneAt = (x: number) => {
      const { start, size } = rowSpan(rect, "horizontal");
      const pointer = rowSpan({ ...rect, left: x, right: x, width: 0 }, "horizontal").start;
      return dropZone(pointer, start, size, true);
    };
    expect([zoneAt(110), zoneAt(200), zoneAt(290)]).toEqual(["before", "into", "after"]);
    document.documentElement.dir = "rtl";
    expect([zoneAt(110), zoneAt(200), zoneAt(290)]).toEqual(["after", "into", "before"]);
  });
});
