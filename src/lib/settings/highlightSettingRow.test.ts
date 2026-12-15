import { afterEach, describe, expect, it, vi } from "vitest";

import { scrollToSettingGroup } from "./highlightSettingRow";

describe("scrollToSettingGroup", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("brings the marked group to the top of the view", () => {
    document.body.innerHTML = `<div data-setting-group="integrations"></div><div data-setting-group="media-sources"></div>`;
    const scrolled: string[] = [];
    for (const group of document.querySelectorAll<HTMLElement>("[data-setting-group]")) {
      group.scrollIntoView = vi.fn((options?: boolean | ScrollIntoViewOptions) => {
        scrolled.push(`${group.dataset.settingGroup} ${JSON.stringify(options)}`);
      });
    }

    scrollToSettingGroup(document.body, "media-sources");

    expect(scrolled).toEqual(['media-sources {"block":"start"}']);
  });

  it("leaves the page where it is when the group isn't shown", () => {
    document.body.innerHTML = `<div data-setting-group="integrations"></div>`;
    const group = document.querySelector<HTMLElement>("[data-setting-group]")!;
    group.scrollIntoView = vi.fn();

    scrollToSettingGroup(document.body, "media-sources");

    expect(group.scrollIntoView).not.toHaveBeenCalled();
  });
});
