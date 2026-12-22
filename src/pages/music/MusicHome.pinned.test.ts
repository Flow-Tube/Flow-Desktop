// @vitest-environment jsdom
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollContainerContext } from '../../lib/useScrollContainer';

vi.mock('../../lib/useMusicHome', () => {
  const data = {
    chips: [
      { title: 'Podcasts', browseId: 'FEmusic_podcasts', params: null, orderBy: 0 },
      { title: 'Relax', browseId: 'FEmusic_moods', params: 'relax', orderBy: 1 },
    ],
    sections: [],
  };
  return {
    useMusicHome: () => ({
      data,
      loading: false,
      error: null,
      reload: vi.fn(),
      loadMore: vi.fn(),
      hasMore: false,
      loadingMore: false,
      loadMoreError: null,
    }),
    useMusicChipFilter: () => ({
      items: [],
      sections: [],
      loading: false,
      error: null,
      reload: vi.fn(),
      loadMore: vi.fn(),
      hasMore: false,
      loadingMore: false,
    }),
  };
});

const { default: MusicHome } = await import('./MusicHome');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLElement;
const scroller = createRef<HTMLElement>();

beforeEach(async () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          'main',
          { ref: scroller },
          createElement(ScrollContainerContext.Provider, { value: scroller }, createElement(MusicHome)),
        ),
      ),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const chip = (label: string) =>
  [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === label);

describe('Music category bar', () => {
  it('pins to the page\'s scroller, with nothing that scrolls in between (#1074)', () => {
    const bar = chip('Relax')?.closest('.sticky');
    expect(bar).toBeTruthy();
    expect(bar?.contains(chip('Podcasts') ?? null)).toBe(true);
    expect(bar?.parentElement?.parentElement).toBe(scroller.current);
    expect(container.querySelector('.overflow-y-auto')).toBeNull();
  });

  it('opens another category at the top of the page, and stays put on the chosen one', async () => {
    const page = scroller.current!;
    page.scrollTop = 900;
    await act(async () => chip('All')?.click());
    expect(page.scrollTop).toBe(900);
    await act(async () => chip('Relax')?.click());
    expect(page.scrollTop).toBe(0);
  });
});
