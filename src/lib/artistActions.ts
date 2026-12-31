import { shareLink } from './clipboard';
import { getString } from './i18n/index';
import { youtubeMusicArtistUrl } from './youtubeUrl';
import { useSubscriptionStore } from '../store/useSubscriptionStore';
import { useUiStore } from '../store/useUiStore';

interface ArtistRef {
  id: string;
  title: string;
  thumbnail?: string | null;
}

/** Whether the artist is followed, and the button that changes it. */
export function useArtistFollow({ id, title, thumbnail }: ArtistRef) {
  const following = useSubscriptionStore((state) => state.subscriptions.some((channel) => channel.id === id));
  const toggle = () => {
    if (!id) return;
    const { subscribe, unsubscribe } = useSubscriptionStore.getState();
    if (following) void unsubscribe(id);
    else void subscribe(id, title, thumbnail ?? undefined, { isMusic: true });
  };
  return { following, toggle };
}

export async function shareArtist({ id, title }: ArtistRef): Promise<void> {
  const result = await shareLink(title, youtubeMusicArtistUrl(id));
  const { showToast } = useUiStore.getState();
  if (result === 'copied') showToast({ variant: 'success', message: getString('share_link_copied') });
  if (result === 'failed') showToast({ variant: 'error', message: getString('share_link_copy_failed') });
}
