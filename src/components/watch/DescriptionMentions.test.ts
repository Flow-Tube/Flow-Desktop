import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DescriptionMentions, mentionHost } from "./DescriptionMentions";
import type { DescriptionMention } from "../../types/video";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function render(mentions: DescriptionMention[]) {
  act(() => {
    root.render(createElement(MemoryRouter, null, createElement(DescriptionMentions, { mentions })));
  });
  return host;
}

describe("DescriptionMentions", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("draws nothing when the video mentions nothing", () => {
    expect(render([]).innerHTML).toBe("");
  });

  it("lists a video with its byline, views and length, and a link with its site", () => {
    const view = render([
      {
        title: "Design and Build a PCB",
        subtitle: "by The Engineering Mindset",
        detail: "672K views · 4 years ago",
        lengthText: "10:44",
        target: { kind: "video", videoId: "hr1gUTix3_M", startSeconds: null },
      },
      { title: "Tom Scott on Nebula", subtitle: "Sign up", target: { kind: "url", url: "https://www.go.nebula.tv/tomscott" } },
    ]);
    const cards = [...view.querySelectorAll("button")].map((button) => button.textContent?.replace(/[\u2068\u2069]/g, ""));
    expect(cards).toEqual([
      "10:44Design and Build a PCBby The Engineering Mindset • 672K views · 4 years ago",
      "Tom Scott on NebulaSign up • go.nebula.tv",
    ]);
  });

  it("names the site of a link, and nothing for an address it can't read", () => {
    expect(mentionHost("https://www.patreon.com/3blue1brown")).toBe("patreon.com");
    expect(mentionHost("not a url")).toBeNull();
  });
});
