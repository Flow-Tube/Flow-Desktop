import { useEffect, type RefObject } from "react";
import { create } from "zustand";

import { isOnMobileData } from "./nativeNetwork";
import { SETTINGS } from "./settings/schema";
import { useBoolPref } from "./usePreference";
import { useAudioOnlyVideoStore } from "../store/useAudioOnlyVideoStore";
import { useMusicPlayerStore } from "../store/useMusicPlayerStore";
import { usePlayerStore } from "../store/usePlayerStore";

/** On each thumbnail that can play, with its video's id. */
export const FEED_AUTOPLAY_ATTR = "data-feed-autoplay";
const LOOK_EVERY_MS = 400;
/** A feed that has stood still this long is being looked at. */
const REST_MS = 600;
/** A thumbnail has to show this much of itself. */
const MIN_VISIBLE = 0.8;
/** Where on the screen the eye rests, from its top. */
const FOCUS = 0.4;

interface FeedAutoplayState {
  /** The video playing in the feed. */
  videoId: string | null;
  /** Kept from one card to the next. */
  muted: boolean;
}

export const useFeedAutoplayStore = create<FeedAutoplayState>(() => ({ videoId: null, muted: true }));

export interface CardBox {
  videoId: string;
  top: number;
  bottom: number;
}

/** The card nearest to where one looks among those (almost) wholly in view. */
export function cardInFocus(cards: CardBox[], viewTop: number, viewBottom: number): string | null {
  const focus = viewTop + (viewBottom - viewTop) * FOCUS;
  let best: { videoId: string; distance: number } | null = null;
  for (const { videoId, top, bottom } of cards) {
    const height = bottom - top;
    const visible = Math.min(bottom, viewBottom) - Math.max(top, viewTop);
    if (height <= 0 || visible / height < MIN_VISIBLE) continue;
    const distance = Math.abs((top + bottom) / 2 - focus);
    if (!best || distance < best.distance) best = { videoId, distance };
  }
  return best?.videoId ?? null;
}

const somethingPlays = () =>
  usePlayerStore.getState().currentVideo !== null
  || useMusicPlayerStore.getState().isPlaying
  || useAudioOnlyVideoStore.getState().video !== null;

const cssPx = (name: string) => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;

/** Plays the video one stops on, silently and in its place. Never beside something that plays, nor on mobile data. */
export function useFeedAutoplay(scroller: RefObject<HTMLElement | null> | null | undefined): void {
  const [enabled] = useBoolPref(SETTINGS.HOME_AUTOPLAY);
  useEffect(() => {
    const element = scroller?.current;
    if (!enabled || !element) return;
    let movedAt = Date.now();
    const play = (videoId: string | null) => {
      if (useFeedAutoplayStore.getState().videoId !== videoId) useFeedAutoplayStore.setState({ videoId });
    };
    const look = () => {
      if (document.hidden || isOnMobileData() || somethingPlays()) return play(null);
      const view = element.getBoundingClientRect();
      const top = view.top + cssPx("--ios-topbar-height");
      const cards = Array.from(element.querySelectorAll<HTMLElement>(`[${FEED_AUTOPLAY_ATTR}]`), (card) => {
        const box = card.getBoundingClientRect();
        return { videoId: card.getAttribute(FEED_AUTOPLAY_ATTR)!, top: box.top, bottom: box.bottom };
      });
      const focused = cardInFocus(cards, top, view.bottom - cssPx("--app-bottom-inset"));
      // While the feed moves, the one playing goes on until it leaves; the next starts once it rests.
      if (Date.now() - movedAt >= REST_MS) play(focused);
      else if (focused !== useFeedAutoplayStore.getState().videoId) play(null);
    };
    const onScroll = () => {
      movedAt = Date.now();
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    const timer = window.setInterval(look, LOOK_EVERY_MS);
    return () => {
      element.removeEventListener("scroll", onScroll);
      window.clearInterval(timer);
      play(null);
    };
  }, [enabled, scroller]);
}
