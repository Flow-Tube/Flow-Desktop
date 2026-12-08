// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { useRememberedState } from "./useRememberedState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(key: string) {
  const seen: { value: string; set: (value: string) => void } = { value: "", set: () => {} };
  function Page() {
    const [value, setValue] = useRememberedState(key, "all");
    seen.value = value;
    seen.set = setValue;
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Page)));
  return { seen, unmount: () => act(() => root.unmount()) };
}

describe("useRememberedState", () => {
  it("starts from the initial value the first time", () => {
    const page = mount("first-visit");
    expect(page.seen.value).toBe("all");
    page.unmount();
  });

  it("finds the value as it was left when the page comes back", () => {
    const first = mount("subs-channel");
    act(() => first.seen.set("UC123"));
    first.unmount();

    const again = mount("subs-channel");
    expect(again.seen.value).toBe("UC123");
    again.unmount();
  });
});
