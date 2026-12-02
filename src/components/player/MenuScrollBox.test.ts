import { describe, expect, it } from "vitest";
import { edgeFadeMask } from "./MenuScrollBox";

describe("edgeFadeMask", () => {
  it("fades only the edges that hide rows", () => {
    expect(edgeFadeMask({ above: false, below: false })).toBeUndefined();
    expect(edgeFadeMask({ above: false, below: true })).toBe(
      "linear-gradient(to bottom, #000 0, #000 calc(100% - 32px), transparent 100%)",
    );
    expect(edgeFadeMask({ above: true, below: false })).toBe(
      "linear-gradient(to bottom, transparent 0, #000 20px, #000 100%)",
    );
    expect(edgeFadeMask({ above: true, below: true })).toBe(
      "linear-gradient(to bottom, transparent 0, #000 20px, #000 calc(100% - 32px), transparent 100%)",
    );
  });
});
