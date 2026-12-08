import { describe, expect, it } from "vitest";
import { NavigationType, type Location } from "react-router-dom";
import { useTabsStore } from "../../store/useTabsStore";
import { createEntry } from "./tabHistory";
import { RAIL_RETURN } from "./railReturn";
import { placeKey } from "./usePageScrollMemory";

function at(entry: ReturnType<typeof createEntry>): Location {
  return { ...entry } as Location;
}

describe("placeKey", () => {
  const home = createEntry("/");
  const video = createEntry("/watch/a");
  const homeAgain = createEntry("/", RAIL_RETURN);
  useTabsStore.setState({ tabs: [{ id: "t1", entries: [home, video, homeAgain], index: 2 }], activeId: "t1" });

  it("is the entry's own place on Back, Forward and tab switches", () => {
    expect(placeKey("page", at(home), NavigationType.Pop)).toBe(`page:${home.key}`);
  });

  it("is the tab's last visit to the page for a side rail link", () => {
    expect(placeKey("list", at(homeAgain), NavigationType.Push)).toBe(`list:${home.key}`);
  });

  it("is nothing for a page opened anew", () => {
    expect(placeKey("page", at(createEntry("/")), NavigationType.Push)).toBeNull();
    expect(placeKey("page", at(createEntry("/library", RAIL_RETURN)), NavigationType.Push)).toBeNull();
  });
});
