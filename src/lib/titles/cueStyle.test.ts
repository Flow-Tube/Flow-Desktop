import { describe, expect, it } from "vitest";

import { cueCss } from "./cueStyle";

describe("cueCss", () => {
  it("turns the caption style into a ::cue rule", () => {
    const css = cueCss(".title-video", {
      fontScale: 150, textColor: "#ffff00", backgroundColor: "#000000", backgroundOpacity: 0.5, isBold: true,
      bottomOffset: 0, fullscreenBottomOffset: 0, windowColor: "#000000", windowOpacity: 0, edgeType: "outline", edgeColor: "#000000",
    });
    expect(css).toContain(".title-video::cue {");
    expect(css).toContain("color: #ffff00");
    expect(css).toContain("rgba(0, 0, 0, 0.5)");
    expect(css).toContain("font-weight: 700");
    expect(css).toContain("* 1.5)");
    expect(css).toContain("text-shadow:");
  });

  it("never lets a stored value break out of the rule", () => {
    const css = cueCss(".v", {
      fontScale: 100, textColor: "red} body{display:none", backgroundColor: "#000", backgroundOpacity: 2, isBold: false,
      bottomOffset: 0, fullscreenBottomOffset: 0, windowColor: "#000", windowOpacity: 0, edgeType: "none", edgeColor: "#000",
    });
    expect(css).not.toContain("body");
    expect(css).toContain("color: #ffffff");
    expect(css).toContain("rgba(0, 0, 0, 1)");
  });
});
