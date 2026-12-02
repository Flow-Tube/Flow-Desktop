import { getString } from "./i18n/index";
import { useSubscriptionStore } from "../store/useSubscriptionStore";
import { useUiStore } from "../store/useUiStore";

interface UnsubscribeOptions {
  /** Tells the recommendation engine, as an unsubscribe from the channel's own button does. */
  learn?: boolean;
  /** Runs as Undo puts the channel back, before the store has it again. */
  onUndo?: () => void;
}

/**
 * Unsubscribes at once and offers Undo in a toast, the same from the Subscribe button, the
 * Subscriptions page and the side rail.
 */
export async function unsubscribeWithUndo(channelId: string, { learn = false, onUndo }: UnsubscribeOptions = {}): Promise<void> {
  const store = useSubscriptionStore.getState();
  const removed = await store.unsubscribe(channelId, { learn });
  if (!removed) return;
  useUiStore.getState().showToast({
    variant: "info",
    message: getString("subscription_unsubscribed_from", removed.channel.name),
    image: removed.channel.avatarUrl,
    imageShape: "square",
    actions: [
      {
        label: getString("undo"),
        onSelect: () => {
          onUndo?.();
          void useSubscriptionStore.getState().restoreSubscription(removed, { learn });
        },
      },
    ],
  });
}
