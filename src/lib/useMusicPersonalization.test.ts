// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { getHeavyRotation, getDailyMixes, getMusicTasteProfile } from './api/music';
import { useMusicPersonalization } from './useMusicPersonalization';

vi.mock('./api/db', () => ({ getMusicHistory: vi.fn(async () => []) }));
vi.mock('./api/music', () => {
  const empty = () => vi.fn(async () => null);
  return {
    getDailyMixes: vi.fn(async () => []),
    getHeavyRotation: vi.fn(async () => []),
    getMusicPlaylistPage: empty(),
    getMusicRelatedTyped: empty(),
    getMusicTasteProfile: vi.fn(async () => Promise.reject(new Error('no profile'))),
    searchMusicTyped: vi.fn(async () => ({ sections: [] })),
  };
});
vi.mock('./musicQuickPicksBuilder', () => ({ buildQuickPicks: vi.fn(async () => []) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Probe = () => {
  useMusicPersonalization();
  return null;
};
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

it('stops building the shelves when the page is left', async () => {
  let answer: (songs: never[]) => void = () => {};
  vi.mocked(getHeavyRotation).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Probe)));
  await settle();
  expect(getHeavyRotation).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
  answer([]);
  await settle();
  expect(getDailyMixes).not.toHaveBeenCalled();
});

it('builds nothing when the page is left before the taste profile arrives', async () => {
  vi.mocked(getHeavyRotation).mockClear();
  let fail: (reason: Error) => void = () => {};
  vi.mocked(getMusicTasteProfile).mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Probe)));
  await act(async () => root.unmount());
  fail(new Error('no profile'));
  await settle();
  expect(getHeavyRotation).not.toHaveBeenCalled();
});
