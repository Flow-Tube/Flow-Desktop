import { create } from "zustand";

interface SpoilerState {
  /** Episodes shown on purpose this session, despite spoiler protection. */
  revealed: ReadonlySet<string>;
  reveal: (id: string) => void;
}

export const useSpoilerStore = create<SpoilerState>((set) => ({
  revealed: new Set(),
  reveal: (id) => set((state) => ({ revealed: new Set(state.revealed).add(id) })),
}));
