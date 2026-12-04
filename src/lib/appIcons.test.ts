import { describe, expect, it } from "vitest";
import { APP_ICONS, appIconPreview, readAppIcon } from "./appIcons";
import { isNightlyIdentifier } from "./useIsNightlyBuild";

describe("app icons", () => {
  it("has a stable and a nightly picture for every icon", () => {
    for (const { id } of APP_ICONS) {
      expect(appIconPreview(id, false), id).toBeTruthy();
      expect(appIconPreview(id, true), id).toBeTruthy();
      expect(appIconPreview(id, true)).not.toBe(appIconPreview(id, false));
    }
  });

  it("keeps the app's own icon for a missing or unknown choice", () => {
    expect(readAppIcon(undefined)).toBe("default");
    expect(readAppIcon("not_an_icon")).toBe("default");
    expect(readAppIcon("ghost")).toBe("ghost");
  });

  it("tells a nightly build by its identifier", () => {
    expect(isNightlyIdentifier("io.github.aedev.flow.desktop.nightly")).toBe(true);
    expect(isNightlyIdentifier("io.github.aedev.flow.desktop")).toBe(false);
  });
});
