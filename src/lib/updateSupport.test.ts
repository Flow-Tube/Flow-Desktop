import { describe, expect, it } from "vitest";

import { parseUpdateSupport, updateBlockedStringKey } from "./updateSupport";

describe("parseUpdateSupport", () => {
  it("keeps a blocked install with a known reason", () => {
    expect(parseUpdateSupport({ supported: false, reason: "package-manager" })).toEqual({
      supported: false,
      reason: "package-manager",
    });
  });

  it("keeps a Mac app that runs from its disk image", () => {
    expect(parseUpdateSupport({ supported: false, reason: "read-only-location" })).toEqual({
      supported: false,
      reason: "read-only-location",
    });
  });

  it("keeps a portable copy", () => {
    expect(parseUpdateSupport({ supported: false, reason: "portable" })).toEqual({ supported: false, reason: "portable" });
  });

  it("keeps an RPM install that updates from Flow's dnf repository", () => {
    expect(parseUpdateSupport({ supported: false, reason: "dnf-repository" })).toEqual({ supported: false, reason: "dnf-repository" });
  });

  it("treats a supported install as supported", () => {
    expect(parseUpdateSupport({ supported: true, reason: null })).toEqual({
      supported: true,
      reason: null,
    });
  });

  it("falls back to supported on malformed payloads", () => {
    for (const payload of [null, "flatpak", 3, {}, { supported: false }, { supported: false, reason: "snap" }]) {
      expect(parseUpdateSupport(payload)).toEqual({ supported: true, reason: null });
    }
  });
});

describe("updateBlockedStringKey", () => {
  it("names who manages updates", () => {
    expect(updateBlockedStringKey("flatpak")).toBe("settings_updates_managed_flatpak");
    expect(updateBlockedStringKey("package-manager")).toBe("settings_updates_managed_package_manager");
    expect(updateBlockedStringKey("unbundled")).toBe("settings_updates_unbundled");
    expect(updateBlockedStringKey("read-only-location")).toBe("settings_updates_move_to_applications");
    expect(updateBlockedStringKey("portable")).toBe("settings_updates_portable");
    expect(updateBlockedStringKey("dnf-repository")).toBe("settings_updates_dnf_repository");
  });
});
