import { describe, expect, it } from "vitest";

import { availableSettings } from "./settingsIndex";

describe("settings search", () => {
  it("keeps rows that can't appear on this computer out", () => {
    const titles = availableSettings({ portable: false }).map((entry) => entry.title);
    expect(titles).not.toContain("settings_portable_folder");
    expect(availableSettings({ portable: true }).map((entry) => entry.title)).toContain("settings_portable_folder");
  });
});
