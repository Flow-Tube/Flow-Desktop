import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_FILTER, type TagFilter } from "../../lib/subscriptionTagFilter";
import { TagFilterDialog } from "./TagFilterDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const tags = [
  { name: "Physics", channelIds: ["a", "b"] },
  { name: "Research", channelIds: ["a"] },
];
const groups = [{ name: "Science", channelIds: ["b"], sortOrder: 0 }];

function render(onApply: (filter: TagFilter) => void, withGroups: boolean) {
  act(() =>
    root.render(
      createElement(TagFilterDialog, {
        filter: EMPTY_FILTER,
        tags,
        groups: withGroups ? groups : [],
        scopeIds: ["a", "b", "c"],
        feeds: [],
        onApply,
        onSaveFeed: () => {},
        onClose: () => {},
      }),
    ),
  );
}

const choose = (name: string, label: string) => {
  const group = document.querySelector(`[role="radiogroup"][aria-label="${name}"]`)!;
  const option = [...group.querySelectorAll("button")].find((button) => button.textContent === label)!;
  act(() => option.click());
};

const buttonText = (label: string) => [...document.querySelectorAll("button")].find((button) => button.textContent === label)!;

describe("TagFilterDialog", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("offers groups only when they show", () => {
    render(() => {}, false);
    expect(document.querySelector('[aria-label="Science"]')).toBeNull();
    render(() => {}, true);
    expect(document.querySelector('[aria-label="Science"]')).not.toBeNull();
  });

  it("counts what the draft keeps and applies it", () => {
    const onApply = vi.fn();
    render(onApply, true);
    expect(document.body.textContent).toContain("3 channels");
    choose("Physics", "Any");
    choose("Research", "Not");
    expect(document.body.textContent).toContain("1 channels");
    act(() => buttonText("Apply").click());
    expect(onApply).toHaveBeenCalledWith({
      any: [{ kind: "tag", name: "Physics" }],
      all: [],
      none: [{ kind: "tag", name: "Research" }],
    });
  });
});
