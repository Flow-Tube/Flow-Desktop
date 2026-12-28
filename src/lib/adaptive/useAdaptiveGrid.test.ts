import { describe, expect, it } from "vitest";
import { adaptiveGridVarsFor } from "./useAdaptiveGrid";

describe("adaptiveGridVarsFor", () => {
  it("always keeps portrait phones at one video column regardless of stored grid_columns", () => {
    for (const stored of [0, 2, 3, 4, 6, 8]) {
      expect(adaptiveGridVarsFor(390, stored, "video")).toEqual({
        columns: 1,
        cardMin: "1px",
        gap: "0px",
        padding: "0px",
      });
      expect(adaptiveGridVarsFor(390, stored, "dense").columns).toBe(3);
    }
  });

  it("caps landscape phones at two video columns instead of squeezing three", () => {
    expect(adaptiveGridVarsFor(760, 0, "video").columns).toBe(2);
    expect(adaptiveGridVarsFor(760, 3, "video").columns).toBe(2);
    expect(adaptiveGridVarsFor(760, 6, "video").columns).toBe(2);
    expect(adaptiveGridVarsFor(760, 3, "dense").columns).toBe(4);
  });

  it("honors higher ceilings on wide tablet windows when cards stay above min width", () => {
    expect(adaptiveGridVarsFor(1024, 0, "video").columns).toBe(3);
    expect(adaptiveGridVarsFor(1366, 0, "video").columns).toBe(3);
    expect(adaptiveGridVarsFor(1366, 4, "video").columns).toBe(4);
    expect(adaptiveGridVarsFor(1366, 6, "video").columns).toBe(4);
  });
});
