import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Bell, Compass, Search, Settings, UserCircle } from "lucide-react";

import { getOnboardingStatus } from "../../lib/api/recommendation";
import { getString, type StringKey } from "../../lib/i18n/index";
import {
  computeTutorialTarget,
  hasSeenTutorial,
  shouldAutoStartTutorial,
  TUTORIAL_STEPS,
  useTutorialStore,
  type TutorialStepId,
  type TutorialTargetPoint,
} from "../../lib/iosTutorial";
import { useMusicPlayerStore } from "../../store/useMusicPlayerStore";
import { usePlayerStore } from "../../store/usePlayerStore";

const STEP_COPY: Record<TutorialStepId, { title: StringKey; body: StringKey; icon: typeof Compass }> = {
  tabs: { title: "ios_tutorial_tabs_title", body: "ios_tutorial_tabs_body", icon: Compass },
  search: { title: "ios_tutorial_search_title", body: "ios_tutorial_search_body", icon: Search },
  notifications: { title: "ios_tutorial_notifications_title", body: "ios_tutorial_notifications_body", icon: Bell },
  settings: { title: "ios_tutorial_settings_title", body: "ios_tutorial_settings_body", icon: Settings },
  profile: { title: "ios_tutorial_profile_title", body: "ios_tutorial_profile_body", icon: UserCircle },
};

const DOM_SELECTORS: Record<TutorialStepId, string> = {
  tabs: "nav[aria-label], [data-flow-bottom-nav]",
  search: 'button[aria-label*="Search" i], button[aria-label*="Suche" i]',
  notifications: 'button[aria-label*="Notification" i], button[aria-label*="Benachrichtig" i]',
  settings: 'a[href="/settings"], button[aria-label*="Settings" i], button[aria-label*="Einstellung" i]',
  profile: 'button[aria-label*="Profile" i], button[aria-label*="Profil" i]',
};

const CARD_MARGIN = 16;
const CARD_MAX_WIDTH = 340;
const ARROW_HEIGHT = 44;

const readCssPx = (name: string): number => {
  if (typeof document === "undefined") return 0;
  const parsed = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(parsed) ? parsed : 0;
};

function measureTarget(step: TutorialStepId): TutorialTargetPoint {
  const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 390;
  const viewportHeight = typeof window !== "undefined" ? window.innerHeight : 844;
  const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  const topBarHeight = readCssPx("--ios-topbar-height");
  const tabBarHeight = Math.max(readCssPx("--ios-tabbar-height"), readCssPx("--ios-mini-player-height"));
  const domRect =
    typeof document !== "undefined" && topBarHeight === 0 && tabBarHeight === 0
      ? document.querySelector<HTMLElement>(DOM_SELECTORS[step])?.getBoundingClientRect() ?? null
      : null;
  return computeTutorialTarget(step, { viewportWidth, viewportHeight, topBarHeight, tabBarHeight, isRtl, domRect });
}

function TutorialArrow({ target, cardCenterX }: { target: TutorialTargetPoint; cardCenterX: number }) {
  const isUp = target.direction === "up";
  const top = isUp ? target.y + 4 : target.y - ARROW_HEIGHT - 4;
  const minX = Math.min(cardCenterX, target.x) - 20;
  const width = Math.max(40, Math.max(cardCenterX, target.x) + 20 - minX);
  const sx = cardCenterX - minX;
  const ex = target.x - minX;
  const sy = isUp ? ARROW_HEIGHT - 2 : 2;
  const ey = isUp ? 8 : ARROW_HEIGHT - 8;
  const headY = isUp ? ey + 8 : ey - 8;

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none fixed z-[122] overflow-visible text-primary drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]"
      style={{ insetInlineStart: minX, top, width, height: ARROW_HEIGHT }}
      viewBox={`0 0 ${width} ${ARROW_HEIGHT}`}
      fill="none"
    >
      <circle cx={ex} cy={ey} r={4.5} fill="currentColor" opacity={0.35} />
      <path d={`M ${sx} ${sy} C ${sx} ${ARROW_HEIGHT / 2}, ${ex} ${ARROW_HEIGHT / 2}, ${ex} ${ey}`} stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
      <path d={`M ${ex - 7} ${headY} L ${ex} ${ey} L ${ex + 7} ${headY}`} stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * First-start guided tour with arrows pointing at Flow's main controls. Intentionally omits
 * `aria-modal="true"` so native Liquid Glass bars stay visible above the dimmed backdrop.
 */
export function IosTutorialOverlay() {
  const { pathname } = useLocation();
  const { active, stepIndex, start, next, back, skip } = useTutorialStore();
  const fullMusicOpen = useMusicPlayerStore((s) => s.currentTrack !== null && s.viewState !== "dock");
  const videoFullscreen = usePlayerStore((s) => s.isVideoFullscreen);
  const reduceMotion = useReducedMotion();

  const stepId: TutorialStepId = TUTORIAL_STEPS[stepIndex] ?? "tabs";
  const [target, setTarget] = useState<TutorialTargetPoint>(() => measureTarget(stepId));

  useEffect(() => {
    if (active || pathname !== "/" || hasSeenTutorial()) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    void getOnboardingStatus()
      .then((completed) => {
        if (cancelled) return;
        const ok = shouldAutoStartTutorial({
          pathname,
          onboardingCompleted: completed,
          tutorialSeen: hasSeenTutorial(),
          fullMusicOpen,
          videoFullscreen,
          searchActive: document.documentElement.hasAttribute("data-ios-searching"),
        });
        if (ok) timer = setTimeout(() => !cancelled && !useTutorialStore.getState().active && start(), 450);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, pathname, fullMusicOpen, videoFullscreen, start]);

  useEffect(() => {
    if (!active) return;
    const update = () => setTarget(measureTarget(stepId));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [active, stepId]);

  const wasOnHomeRef = useRef(false);
  useEffect(() => {
    if (active && pathname === "/") wasOnHomeRef.current = true;
    else if (active && wasOnHomeRef.current && pathname !== "/") {
      wasOnHomeRef.current = false;
      skip();
    } else if (!active) wasOnHomeRef.current = false;
  }, [active, pathname, skip]);

  const visible = active && pathname === "/";
  const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 390;
  const viewportHeight = typeof window !== "undefined" ? window.innerHeight : 844;
  const cardWidth = Math.min(CARD_MAX_WIDTH, Math.max(240, viewportWidth - CARD_MARGIN * 2));
  const cardStart = Math.max(CARD_MARGIN, Math.min(viewportWidth - cardWidth - CARD_MARGIN, target.x - cardWidth / 2));
  const copy = STEP_COPY[stepId];
  const Icon = copy.icon;
  const isLast = stepIndex === TUTORIAL_STEPS.length - 1;
  const cardStyle =
    target.direction === "up"
      ? { insetInlineStart: cardStart, top: target.y + ARROW_HEIGHT + 8, width: cardWidth }
      : { insetInlineStart: cardStart, bottom: Math.max(16, viewportHeight - target.y + ARROW_HEIGHT + 8), width: cardWidth };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="ios-tutorial"
          data-flow-tutorial="true"
          role="dialog"
          aria-label={getString(copy.title)}
          className="fixed inset-0 z-[120]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: reduceMotion ? 0 : 0.18 } }}
          exit={{ opacity: 0, transition: { duration: reduceMotion ? 0 : 0.15 } }}
        >
          <div className="absolute inset-0 bg-chrome-black/60 backdrop-blur-[2px]" onClick={skip} />
          <TutorialArrow target={target} cardCenterX={cardStart + cardWidth / 2} />
          <motion.div
            key={stepId}
            className="fixed z-[123] rounded-2xl border border-chrome-white/15 bg-surface-container-high/95 p-4 text-start shadow-2xl backdrop-blur-xl"
            style={cardStyle}
            initial={reduceMotion ? false : { opacity: 0, y: target.direction === "up" ? -8 : 8 }}
            animate={{ opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.2 } }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-primary">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="text-xs font-semibold tracking-wide">{stepIndex + 1} / {TUTORIAL_STEPS.length}</span>
              </div>
              <button type="button" onClick={skip} className="rounded-full px-2.5 py-1 text-xs font-medium text-chrome-neutral-400 active:bg-chrome-white/10">
                {getString("ios_tutorial_skip")}
              </button>
            </div>
            <h2 className="mt-2 text-base font-bold text-chrome-neutral-100">{getString(copy.title)}</h2>
            <p className="mt-1 text-sm leading-relaxed text-chrome-neutral-300">{getString(copy.body)}</p>
            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                {TUTORIAL_STEPS.map((id, idx) => (
                  <span key={id} className={`h-1.5 rounded-full transition-all ${idx === stepIndex ? "w-5 bg-primary" : "w-1.5 bg-chrome-white/25"}`} />
                ))}
              </div>
              <div className="flex items-center gap-2">
                {stepIndex > 0 && (
                  <button type="button" onClick={back} className="rounded-full border border-chrome-white/15 px-3.5 py-1.5 text-xs font-semibold text-chrome-neutral-200 active:scale-95">
                    {getString("ios_tutorial_back")}
                  </button>
                )}
                <button type="button" onClick={next} className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-chrome-white active:scale-95">
                  {getString(isLast ? "ios_tutorial_done" : "ios_tutorial_next")}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
