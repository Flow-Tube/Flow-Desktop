import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const copyText = vi.fn(async (_text: string) => true);
vi.mock("../../lib/clipboard", () => ({ copyText }));
vi.mock("../../lib/useDominantColor", () => ({ useDominantColor: () => null }));

const { DescriptionCard } = await import("./DescriptionCard");
const { getString } = await import("../../lib/i18n/index");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

describe("DescriptionCard shortened links", () => {
  beforeEach(() => {
    copyText.mockClear();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows and copies the full link YouTube shortened in the formatted description", async () => {
    const short = "https://calendly.com/marcosander/coac...";
    const full = "https://calendly.com/marcosander/coaching-session";
    const rich = {
      text: `Book ${short}`,
      spans: [{ start: 5, length: short.length, target: { kind: "url" as const, url: full } }],
      emojis: [],
    };

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(DescriptionCard, {
            currentVideo: { id: "video000001", title: "Title", channelName: "Channel" } as never,
            videoData: { description: `Book ${short}`, descriptionRich: rich, hashtags: [] } as never,
            collapsible: false,
          }),
        ),
      );
    });

    expect(host.textContent).toContain(`Book ${full}`);
    expect(host.textContent).not.toContain(short);

    const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${getString("watch_copy_description")}"]`);
    expect(button).not.toBeNull();
    await act(async () => button!.click());
    expect(copyText).toHaveBeenCalledWith(`Book ${full}`);
  });
});
