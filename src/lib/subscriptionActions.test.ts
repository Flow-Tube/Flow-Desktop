import { afterEach, describe, expect, it, vi } from "vitest";
import { unsubscribeWithUndo } from "./subscriptionActions";
import { useSubscriptionStore, type UnsubscribedChannel } from "../store/useSubscriptionStore";
import { useUiStore } from "../store/useUiStore";

const removed: UnsubscribedChannel = {
  channel: { id: "UC1", name: "Channel One", avatarUrl: "https://yt3.ggpht.com/a" } as UnsubscribedChannel["channel"],
  groupNames: ["Tech"],
};

describe("unsubscribeWithUndo", () => {
  const initial = useSubscriptionStore.getState();
  afterEach(() => {
    useSubscriptionStore.setState(initial, true);
    useUiStore.setState({ toast: null });
    vi.restoreAllMocks();
  });

  it("shows the channel in a toast whose Undo puts it back", async () => {
    const unsubscribe = vi.fn().mockResolvedValue(removed);
    const restoreSubscription = vi.fn().mockResolvedValue(undefined);
    useSubscriptionStore.setState({ unsubscribe, restoreSubscription });
    const onUndo = vi.fn();

    await unsubscribeWithUndo("UC1", { learn: true, onUndo });

    expect(unsubscribe).toHaveBeenCalledWith("UC1", { learn: true });
    const toast = useUiStore.getState().toast;
    expect(toast?.image).toBe(removed.channel.avatarUrl);
    expect(toast?.message).toContain("Channel One");
    toast?.actions[0]?.onSelect?.();
    expect(onUndo).toHaveBeenCalledOnce();
    expect(restoreSubscription).toHaveBeenCalledWith(removed, { learn: true });
  });

  it("shows nothing when the channel was not followed", async () => {
    useSubscriptionStore.setState({ unsubscribe: vi.fn().mockResolvedValue(null) });
    const before = useUiStore.getState().toast;
    await unsubscribeWithUndo("UC2");
    expect(useUiStore.getState().toast).toBe(before);
  });
});
