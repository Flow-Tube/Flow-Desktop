import { beforeEach, describe, expect, it } from "vitest";
import { clearSearchHistoryAfterAsking } from "./clearSearchHistory";
import { useConfirmStore } from "../store/useConfirmStore";
import { useSearchHistoryStore, useTitleSearchHistoryStore } from "../store/useSearchHistoryStore";

async function answer(confirmed: boolean, which?: "youtube" | "titles" | "all") {
  const cleared = clearSearchHistoryAfterAsking(which);
  expect(useConfirmStore.getState().pending?.destructive).toBe(true);
  useConfirmStore.getState().answer(confirmed);
  return cleared;
}

describe("clearSearchHistoryAfterAsking", () => {
  beforeEach(() => {
    useSearchHistoryStore.setState({ entries: [{ query: "lofi", at: 1 }] });
    useTitleSearchHistoryStore.setState({ entries: [{ query: "dune", at: 1 }] });
  });

  it("keeps the history when the user cancels", async () => {
    expect(await answer(false)).toBe(false);
    expect(useSearchHistoryStore.getState().entries).toHaveLength(1);
  });

  it("clears it once the user confirms", async () => {
    expect(await answer(true)).toBe(true);
    expect(useSearchHistoryStore.getState().entries).toEqual([]);
  });

  it("clears only the list beside which Clear sits, and both from Settings", async () => {
    await answer(true, "titles");
    expect(useTitleSearchHistoryStore.getState().entries).toEqual([]);
    expect(useSearchHistoryStore.getState().entries).toHaveLength(1);
    useTitleSearchHistoryStore.setState({ entries: [{ query: "dune", at: 1 }] });
    await answer(true, "youtube");
    expect(useTitleSearchHistoryStore.getState().entries).toHaveLength(1);
    expect(useSearchHistoryStore.getState().entries).toEqual([]);
    useSearchHistoryStore.setState({ entries: [{ query: "lofi", at: 1 }] });
    await answer(true);
    expect(useTitleSearchHistoryStore.getState().entries).toEqual([]);
    expect(useSearchHistoryStore.getState().entries).toEqual([]);
  });
});
