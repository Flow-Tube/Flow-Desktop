import { create } from "zustand";

/** Upward travel during a seek bar drag past which it is watched as a pull up. */
const PULL_START_PX = 16;
/** Upward travel that opens the strip. */
const PULL_COMMIT_PX = 45;

/** Tells a clearly vertical pull up from a drag along the seek bar, however far that drifts up. */
export class FineScrubPull {
  private down: { x: number; y: number } | null = null;
  private from: { x: number; y: number } | null = null;

  begin(x: number, y: number): void {
    this.down = { x, y };
    this.from = null;
  }

  /** True once the finger is far enough up. */
  move(x: number, y: number): boolean {
    if (!this.down) return false;
    const rise = this.down.y - y;
    if (!this.from && rise > PULL_START_PX) this.from = { x, y };
    if (!this.from) return false;
    if (Math.abs(x - this.from.x) * 2 > Math.max(0, this.from.y - y) + PULL_START_PX) {
      this.from = null;
      return false;
    }
    if (this.from.y - y < PULL_COMMIT_PX - PULL_START_PX) return false;
    this.down = null;
    return true;
  }
}

interface FineScrubState {
  /** Where the strip was opened, and whether the video goes on once it closes. */
  session: { startSeconds: number; wasPlaying: boolean } | null;
  open: (startSeconds: number, wasPlaying: boolean) => void;
  close: () => void;
}

export const useFineScrubStore = create<FineScrubState>((set) => ({
  session: null,
  open: (startSeconds, wasPlaying) => set({ session: { startSeconds, wasPlaying } }),
  close: () => set({ session: null }),
}));
