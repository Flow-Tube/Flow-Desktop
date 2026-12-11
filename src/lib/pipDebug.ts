/**
 * TEMPORARY: an on-screen log for finding out why a swipe up does not start Picture in Picture on the
 * first try. Do not keep it. To remove it: delete this file and the `import "./pipDebug";` line in
 * nativePip.ts (the `dbg(...)` calls left there do nothing without it).
 *
 * It shows, in time order: touches near the bottom edge (do they reach the page, does the system cancel
 * them), the swipe-armed state, what the swipe code decided, the video's presentation mode shortly after,
 * and the order of the app's lifecycle events. The last lines stay on screen when the app comes back.
 */
const MAX_LINES = 60;
const SHOWN_LINES = 22;
const BOTTOM_ZONE_PX = 140;

const lines: string[] = [];
let box: HTMLPreElement | null = null;
let pill: HTMLButtonElement | null = null;
let hidden = false;
let scheduled = false;

function stamp(): string {
  return (performance.now() / 1000).toFixed(2).padStart(7, " ");
}

function render() {
  scheduled = false;
  if (!box) return;
  box.textContent = lines.slice(-SHOWN_LINES).join("\n");
  box.style.display = hidden ? "none" : "block";
}

export function log(message: string) {
  lines.push(`${stamp()} ${message}`);
  if (lines.length > MAX_LINES) lines.shift();
  if (!scheduled) {
    scheduled = true;
    window.requestAnimationFrame(render);
  }
}

function build() {
  if (box || !document.body) return;
  box = document.createElement("pre");
  Object.assign(box.style, {
    position: "fixed",
    top: "calc(env(safe-area-inset-top, 0px) + 2px)",
    left: "2px",
    right: "2px",
    maxHeight: "44vh",
    overflow: "hidden",
    margin: "0",
    padding: "4px 6px",
    background: "rgba(0,0,0,0.78)",
    color: "#9f9",
    font: "9.5px/1.25 ui-monospace, Menlo, monospace",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
    zIndex: "2147483600",
    pointerEvents: "none",
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(box);
  pill = document.createElement("button");
  pill.type = "button";
  pill.textContent = "LOG";
  Object.assign(pill.style, {
    position: "fixed",
    top: "calc(env(safe-area-inset-top, 0px) + 2px)",
    right: "2px",
    zIndex: "2147483601",
    font: "bold 10px sans-serif",
    padding: "2px 6px",
    color: "#000",
    background: "#9f9",
    border: "0",
    borderRadius: "6px",
    opacity: "0.9",
  } satisfies Partial<CSSStyleDeclaration>);
  pill.addEventListener("click", () => {
    hidden = !hidden;
    render();
  });
  document.body.appendChild(pill);
  render();
}

function mode(): string {
  const video = document.querySelector<HTMLVideoElement>("#flow-player-root video") as
    | (HTMLVideoElement & { webkitPresentationMode?: string })
    | null;
  return video ? String(video.webkitPresentationMode ?? "n/a") : "no-video";
}

let bottomTouch: { y: number; at: number; moves: number } | null = null;

function touchLine(type: string, event: TouchEvent) {
  const touch = event.changedTouches[0] ?? event.touches[0];
  if (!touch) return;
  const height = window.innerHeight;
  if (type === "start") {
    if (touch.clientY < height - BOTTOM_ZONE_PX) return;
    bottomTouch = { y: touch.clientY, at: performance.now(), moves: 0 };
    log(`touch START y=${Math.round(touch.clientY)} of h=${height} (${Math.round(height - touch.clientY)}px from bottom) cancelable=${event.cancelable}`);
    return;
  }
  if (!bottomTouch) return;
  const up = Math.round(bottomTouch.y - touch.clientY);
  const ms = Math.round(performance.now() - bottomTouch.at);
  if (type === "move") {
    bottomTouch.moves += 1;
    if (bottomTouch.moves === 1 || bottomTouch.moves % 8 === 0) log(`touch move up=${up}px ${ms}ms (#${bottomTouch.moves})`);
    return;
  }
  log(`touch ${type.toUpperCase()} up=${up}px ${ms}ms moves=${bottomTouch.moves}`);
  bottomTouch = null;
}

if (typeof window !== "undefined") {
  (window as unknown as { __flowPipDebug?: (message: string) => void }).__flowPipDebug = log;
  window.addEventListener("DOMContentLoaded", build);
  if (document.readyState !== "loading") build();
  log(`start h=${window.innerHeight} vv=${Math.round(window.visualViewport?.height ?? 0)} dpr=${window.devicePixelRatio}`);

  for (const type of ["start", "move", "end", "cancel"]) {
    window.addEventListener(`touch${type}`, (event) => touchLine(type, event as TouchEvent), { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", () => log(`visibility -> ${document.visibilityState} mode=${mode()}`));
  window.addEventListener("pagehide", () => log("pagehide"));
  window.addEventListener("pageshow", () => log("pageshow"));
  window.addEventListener("blur", () => log("window blur"));
  window.addEventListener("focus", () => log("window focus"));
  document.addEventListener("webkitpresentationmodechanged", () => log(`presentation mode -> ${mode()}`), true);
  window.setInterval(build, 2000);
}
