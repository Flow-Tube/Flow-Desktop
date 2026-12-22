import { describe, expect, it, vi } from "vitest";

import { describeListSheet } from "./nativeListSheet";

describe("describeListSheet", () => {
  it("sends the rows without their handlers, and finds each tap and swipe by row", () => {
    const onPress = vi.fn();
    const onSwipe = vi.fn();
    const onSubmit = vi.fn();
    const { spec, handlers } = describeListSheet({
      title: "Save to",
      height: 440,
      footer: { id: "create", label: "New", symbol: "plus", placeholder: "Name", confirm: "Create", onSubmit },
      sections: [
        {
          id: "all",
          rows: [
            {
              id: "7",
              title: "Trips",
              symbol: "list.bullet",
              shape: "square",
              onPress,
              swipe: [{ id: "dismiss", label: "Dismiss", symbol: "trash", onPress: onSwipe }],
            },
          ],
        },
      ],
    });

    expect(spec.sections).toEqual([
      {
        id: "all",
        rows: [
          { id: "7", title: "Trips", symbol: "list.bullet", shape: "square", swipe: [{ id: "dismiss", label: "Dismiss", symbol: "trash" }] },
        ],
      },
    ]);
    handlers.get("row:7")?.(undefined);
    handlers.get("dismiss:7")?.(undefined);
    handlers.get("create")?.("Road trips");
    expect(onPress).toHaveBeenCalledOnce();
    expect(onSwipe).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledWith("Road trips");
  });
});
