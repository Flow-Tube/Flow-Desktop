import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ResolveUpdate } from "../../../lib/api/mediaExt";
import { getString } from "../../../lib/i18n/index";
import { SourcePicker } from "./SourcePicker";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const calls: string[] = [];
vi.mock("react-router-dom", () => ({
  useNavigate: () => (to: string, options?: { state?: unknown }) =>
    calls.push(`navigate ${to}${options?.state ? ` ${JSON.stringify(options.state)}` : ""}`),
}));
vi.mock("../../../lib/titles/useExternalPlayers", () => ({ useExternalPlayers: () => [] }));

const emptySearch: ResolveUpdate = {
  resolveId: "r1",
  streams: [],
  done: true,
  failures: [],
  errorKind: "noSourcesFound",
  preferredAudio: null,
  preferredSubtitles: null,
  external: [],
};

describe("SourcePicker", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    calls.length = 0;
  });

  it("closes before Open Extensions takes the viewer to the Extensions page's sources", () => {
    act(() => {
      root.render(
        createElement(SourcePicker, {
          title: "Avengers: Doomsday",
          detail: "2026",
          update: emptySearch,
          error: null,
          opening: null,
          autoplayPending: false,
          onPick: () => {},
          onRetry: () => {},
          onClose: () => calls.push("close"),
        }),
      );
    });
    const open = Array.from(host.querySelectorAll("button")).find((button) => button.textContent === getString("titles_open_extensions"));
    act(() => open?.click());
    expect(calls).toEqual(["close", 'navigate /sponsorblock {"settingGroup":"media-sources"}']);
  });
});
