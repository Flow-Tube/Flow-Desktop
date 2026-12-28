// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const adaptiveState = vi.hoisted(() => ({ active: true }));

vi.mock('../../lib/adaptive/runtime', () => ({
  get IS_ADAPTIVE_LAYOUT() {
    return adaptiveState.active;
  },
}));

vi.mock('../../lib/useProxiedImageUrl', () => ({ useProxiedImageUrl: (url: string) => url }));
vi.mock('../../lib/useDominantColor', () => ({
  extractDominantColorFromImage: () => null,
  useDominantColor: () => null,
}));
vi.mock('../../lib/aiList/useAiList', () => ({ useAiMusicVerdict: () => null }));
vi.mock('./useTrackBlockActions', () => ({ useTrackBlockActions: () => [] }));
vi.mock('./useTrackNavActions', () => ({ useTrackNavActions: () => [] }));
vi.mock('./useTrackDetailsAction', () => ({ useTrackDetailsAction: () => [] }));
vi.mock('./useTrackDownloadAction', () => ({ useTrackDownloadAction: () => [] }));
vi.mock('./useTrackRadioAction', () => ({ useTrackRadioAction: () => [] }));
vi.mock('./MusicCardMenu', () => ({
  MusicCardMenu: () => null,
  useMusicContextMenu: () => ({
    cardRef: { current: null },
    showMenu: false,
    anchor: null,
    openMenuFromDots: vi.fn(),
    openMenuFromContext: vi.fn(),
    closeMenu: vi.fn(),
  }),
}));

import { useLikesStore } from '../../store/useLikesStore';
import type { SongItem } from '../../types/music';
import { AlbumTrackRow } from './AlbumTrackRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const track: SongItem = {
  id: 'song-1',
  videoId: 'song-1',
  title: 'Example Album Song',
  artists: [{ name: 'Sample Band', id: 'art-1' }],
  album: { name: 'Sample Album', id: 'alb-1' },
  duration: 235,
  musicVideoType: null,
  thumbnail: '',
  explicit: false,
  playlistId: null,
  params: null,
};

describe('AlbumTrackRow', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    adaptiveState.active = true;
    useLikesStore.setState({ items: [], loaded: true, load: vi.fn().mockResolvedValue(undefined) });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('places duration, like, and three-dot menu side-by-side without overlap on iOS adaptive layout', () => {
    act(() => {
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(AlbumTrackRow, {
            track,
            index: 1,
            isCurrent: false,
            isPlaying: false,
            onPlay: vi.fn(),
            onAddToQueue: vi.fn(),
          }),
        ),
      );
    });

    const trailing = host.querySelector('[data-album-row-trailing="adaptive"]');
    expect(trailing).not.toBeNull();
    expect(trailing?.textContent).toContain('3:55');
    // None of the trailing elements use absolute positioning that would cover the 3-dot button.
    expect(trailing?.querySelectorAll('[class*="absolute"]').length).toBe(0);
    expect(trailing?.querySelector('button[aria-label]')).not.toBeNull();
    expect(trailing?.querySelectorAll('button').length).toBe(2);

    // Track number renders cleanly without a hover Play overlay hiding it on touch devices.
    expect(host.textContent).toContain('2');
    expect(host.querySelectorAll('[class*="group-hover:opacity-100"]').length).toBe(0);
  });
});
