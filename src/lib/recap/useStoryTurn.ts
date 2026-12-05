import { useEffect, useRef, useState } from "react";

/** The gate closes fast and opens slower, so the new page is the part that lingers. */
export const GATE_CLOSE_MS = 160;
export const GATE_OPEN_MS = 320;

export type GatePhase = "idle" | "closing" | "opening";

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Which page to draw while the story turns from one to the next. A turn shuts the gate, swaps the
 * page behind it and opens again. A step that comes while the gate is still shutting lands on the
 * newest page in the same turn, and one that comes while it opens swaps at once, so a held arrow key
 * runs through the pages instead of queueing gates. With reduced motion the page swaps at once.
 */
export function useStoryTurn(page: number): { shown: number; phase: GatePhase } {
  const [shown, setShown] = useState(page);
  const [phase, setPhase] = useState<GatePhase>("idle");
  const latest = useRef(page);
  latest.current = page;
  const reduced = useRef(prefersReducedMotion());

  useEffect(() => {
    if (page === shown) return;
    if (reduced.current || phase === "opening") setShown(page);
    else if (phase === "idle") setPhase("closing");
  }, [page, shown, phase]);

  useEffect(() => {
    if (phase === "idle") return;
    const timer = window.setTimeout(
      () => {
        if (phase === "closing") {
          setShown(latest.current);
          setPhase("opening");
        } else setPhase("idle");
      },
      phase === "closing" ? GATE_CLOSE_MS : GATE_OPEN_MS,
    );
    return () => window.clearTimeout(timer);
  }, [phase]);

  return { shown, phase };
}
