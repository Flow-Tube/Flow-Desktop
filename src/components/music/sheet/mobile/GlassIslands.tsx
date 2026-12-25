import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { useMotionValueEvent } from "framer-motion";

import { sheetProgress } from "../../../../lib/musicSheet";
import { isNativeGlassEnabled } from "../../../../lib/nativeGlass";
import {
  describeIslands,
  setPlayerIslands,
  usePlayerGlassEvents,
  type GlassButton,
  type GlassHandlers,
  type GlassIslandSpec,
} from "../../../../lib/nativePlayerGlass";

/** The sheet's spring overshoots a little, so coming to rest and leaving have their own thresholds. */
const RESTING = 0.999;
const LEAVING = 0.995;
const HIDDEN = { visible: false, animated: false, dark: true, islands: [] };
const HIDDEN_KEY = JSON.stringify(HIDDEN);

interface Registered {
  element: HTMLElement;
  spec: GlassIslandSpec;
}

type Register = (id: string, entry: Registered | null) => void;

const RegisterContext = createContext<Register>(() => {});

interface GlassIslandsProps {
  /** False while the player is closed or something covers it: native views can't sit below that. */
  active: boolean;
  dark: boolean;
  /** An ancestor of the controls with the class `group/glass`; it is marked while UIKit draws them. */
  hostRef: RefObject<HTMLElement | null>;
  /** Changes when siblings shift the controls without resizing them, so UIKit re-measures. */
  layoutKey?: string | number | boolean;
  children: ReactNode;
}

/**
 * Hosts the player's floating glass controls. The page lays them out and draws a stand-in for each;
 * once the player rests, UIKit draws the real Liquid Glass at the same places. Which of the two shows
 * is a mark on the page and not React state, so the start of a drag never waits for a render.
 */
export function GlassIslands({ active, dark, hostRef, layoutKey, children }: GlassIslandsProps) {
  const enabled = isNativeGlassEnabled();
  const entries = useRef(new Map<string, Registered>());
  const handlers = useRef<GlassHandlers>(new Map());
  const frame = useRef(0);
  const sent = useRef("");
  const resting = useRef(sheetProgress.get() >= RESTING);
  const shown = useRef({ active, dark });
  shown.current = { active, dark };
  usePlayerGlassEvents(handlers);

  const markNative = useCallback((native: boolean) => hostRef.current?.toggleAttribute("data-native", native), [hostRef]);

  const push = useCallback(() => {
    if (!enabled) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const visible = shown.current.active && resting.current;
      if (!visible) {
        markNative(false);
        if (sent.current === HIDDEN_KEY) return;
        sent.current = HIDDEN_KEY;
        void setPlayerIslands(HIDDEN).catch(() => {});
        return;
      }
      const measured = [...entries.current.values()].map(({ element, spec }) => {
        const rect = element.getBoundingClientRect();
        return { spec, frame: { x: rect.left, y: rect.top, w: rect.width, h: rect.height } };
      });
      const { islands, handlers: next } = describeIslands(measured);
      handlers.current = next;
      const spec = { visible, animated: true, dark: shown.current.dark, islands };
      const key = JSON.stringify(spec);
      if (key === sent.current) return;
      sent.current = key;
      void setPlayerIslands(spec).then(
        () => markNative(sent.current !== HIDDEN_KEY && shown.current.active && resting.current),
        () => {
          // Not shown, so the page's copies stay and the next change tries again.
          if (sent.current === key) sent.current = "";
          markNative(false);
        },
      );
    });
  }, [enabled, markNative]);

  // Native controls can't follow the finger, the page's copies can. They swap only once the copies are
  // painted: the page behind the player comes back in that same frame, which can take a moment.
  useMotionValueEvent(sheetProgress, "change", (progress) => {
    const rests = progress >= (resting.current ? LEAVING : RESTING);
    if (rests === resting.current) return;
    resting.current = rests;
    if (rests) {
      push();
      return;
    }
    markNative(false);
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => push());
  });

  const observer = useMemo(
    () => (enabled && typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => push()) : null),
    [enabled, push],
  );

  const register = useCallback<Register>(
    (id, entry) => {
      const before = entries.current.get(id);
      if (before && before.element !== entry?.element) observer?.unobserve(before.element);
      if (!entry) entries.current.delete(id);
      else {
        entries.current.set(id, entry);
        if (before?.element !== entry.element) {
          observer?.observe(entry.element);
          // A neighbour that grows moves the control without resizing it.
          if (entry.element.parentElement) observer?.observe(entry.element.parentElement);
        }
      }
      push();
    },
    [observer, push],
  );

  useEffect(() => push(), [active, dark, layoutKey, push]);

  useEffect(() => {
    window.addEventListener("resize", push);
    return () => {
      window.removeEventListener("resize", push);
      cancelAnimationFrame(frame.current);
      observer?.disconnect();
      if (enabled) void setPlayerIslands(HIDDEN).catch(() => {});
    };
  }, [enabled, observer, push]);

  return <RegisterContext.Provider value={register}>{children}</RegisterContext.Provider>;
}

interface GlassIslandProps {
  id: string;
  className: string;
  vertical?: boolean;
  items: Array<GlassButton & { icon?: ReactNode }>;
}

/** The stand-in moves with the player, so it is a plain tint: a real blur would cost every frame. */
const GLASS = "border border-chrome-white/20 bg-chrome-white/16 shadow-lg shadow-chrome-black/15";
/** Hidden while UIKit draws the control, but only once that one has faded in. */
const STAND_IN = "group-data-[native]/glass:invisible group-data-[native]/glass:transition-[visibility] group-data-[native]/glass:duration-150";

/** One glass control, or several sharing a capsule. `className` sizes and places it. */
export function GlassIsland({ id, className, vertical = false, items }: GlassIslandProps) {
  const register = useContext(RegisterContext);
  const ref = useRef<HTMLDivElement>(null);
  const spec = useMemo<GlassIslandSpec>(
    () => ({ id, vertical, items: items.map(({ icon: _icon, ...item }) => item) }),
    [id, vertical, items],
  );

  useLayoutEffect(() => {
    if (ref.current) register(id, { element: ref.current, spec });
  }, [id, spec, register]);
  useLayoutEffect(() => () => register(id, null), [id, register]);

  const single = items.length === 1;
  return (
    <div
      ref={ref}
      data-sheet-drag-ignore
      className={`shrink-0 rounded-full text-[var(--player-ink)] ${GLASS} ${STAND_IN} ${
        single ? "" : `flex p-[5px] ${vertical ? "flex-col" : ""}`
      } ${className}`}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-label={item.label}
          aria-pressed={item.selected}
          onClick={item.onPress}
          className={`grid min-h-0 min-w-0 place-items-center rounded-full text-[15px] font-semibold ${
            single ? "h-full w-full" : "flex-1"
          } ${item.selected ? (single ? "bg-chrome-white/90 text-chrome-black" : "bg-chrome-white/20") : ""}`}
        >
          {item.icon ?? item.text}
        </button>
      ))}
    </div>
  );
}
