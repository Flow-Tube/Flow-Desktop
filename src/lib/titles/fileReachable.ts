import { useEffect, useState } from "react";

import { reachableLocalFiles } from "../api/titleLocalMatches";

/** How long an answer is trusted; the window regaining focus asks again sooner. */
const FRESH_MS = 30_000;

const known = new Map<string, { reachable: boolean; at: number }>();
const listeners = new Set<() => void>();
let pending = new Set<string>();
let flushing = false;

function notify() {
  for (const listener of listeners) listener();
}

/** Asks for every file the page wants in one call. */
function flush() {
  flushing = false;
  const ids = [...pending];
  pending = new Set();
  if (ids.length === 0) return;
  void reachableLocalFiles(ids)
    .then((reachable) => {
      const yes = new Set(reachable);
      const now = Date.now();
      for (const id of ids) known.set(id, { reachable: yes.has(id), at: now });
    })
    // An answer that failed counts as reachable: playing then says what went wrong.
    .catch(() => {
      for (const id of ids) known.set(id, { reachable: true, at: Date.now() });
    })
    .finally(notify);
}

function ask(id: string) {
  pending.add(id);
  if (!flushing) {
    flushing = true;
    queueMicrotask(flush);
  }
}

if (typeof window !== "undefined") {
  // A drive plugged back in shows up when the viewer returns to Flow.
  window.addEventListener("focus", () => {
    for (const id of known.keys()) ask(id);
  });
}

/** Whether a library file can be opened now; `undefined` until the first answer. */
export function useFileReachable(fileId: string | null): boolean | undefined {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (fileId === null) return;
    const listener = () => setTick((n) => n + 1);
    listeners.add(listener);
    const entry = known.get(fileId);
    if (!entry || Date.now() - entry.at > FRESH_MS) ask(fileId);
    return () => {
      listeners.delete(listener);
    };
  }, [fileId]);
  return fileId === null ? undefined : known.get(fileId)?.reachable;
}

/** Test hook: forgets every answer. */
export function resetFileReachable() {
  known.clear();
  pending.clear();
}
