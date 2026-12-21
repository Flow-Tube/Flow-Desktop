import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { IS_MACOS_RUNTIME } from "../../lib/platform";
import { SETTINGS } from "../../lib/settings/schema";
import { parseTagFilter } from "../../lib/subscriptionTagFilter";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { TagChips } from "./TagChips";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const filter = () => parseTagFilter(useAppSettingsStore.getState().values[SETTINGS.SUBS_TAG_FILTER]);
const anyNames = () => filter().any.map((term) => term.name);
const chip = (label: string) => [...host.querySelectorAll("button")].find((button) => button.textContent === label)!;

describe("TagChips", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    useAppSettingsStore.setState({
      values: {
        ...useAppSettingsStore.getState().values,
        [SETTINGS.SUBS_TAGS]: JSON.stringify([{ name: "Physics", channelIds: ["a"] }, { name: "History", channelIds: ["b"] }]),
        [SETTINGS.SUBS_TAG_FILTER]: "",
      },
    });
    act(() => root.render(createElement(TagChips, { channels: [], besideGroups: false, groups: [], scopeIds: [], leading: null, onChange: () => {} })));
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("picks one tag on a click and clears it on a second", () => {
    act(() => chip("Physics").click());
    expect(anyNames()).toEqual(["Physics"]);
    expect(chip("Physics").getAttribute("aria-pressed")).toBe("true");
    act(() => chip("History").click());
    expect(anyNames()).toEqual(["History"]);
    act(() => chip("History").click());
    expect(anyNames()).toEqual([]);
  });

  it("adds tags with a modifier click, and All clears them", () => {
    const modifier = IS_MACOS_RUNTIME ? { metaKey: true } : { ctrlKey: true };
    act(() => chip("Physics").click());
    act(() => {
      chip("History").dispatchEvent(new MouseEvent("click", { bubbles: true, ...modifier }));
    });
    expect(anyNames()).toEqual(["Physics", "History"]);
    act(() => chip("All").click());
    expect(anyNames()).toEqual([]);
    expect(chip("All").className).toContain("bg-chrome-zinc-100");
  });
});
