import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LyricsResult } from "../lib/lyrics/types";

let answer: (onAnswer?: (result: LyricsResult) => void) => Promise<LyricsResult | null> = async () => null;
const browsed: unknown[] = [];

vi.mock("../lib/lyrics/lyricsHelper", () => ({
  getLyrics: (_request: unknown, _signal: unknown, onAnswer?: (result: LyricsResult) => void) => answer(onAnswer),
  forceRefresh: () => {},
  getAllLyrics: async (request: unknown) => {
    browsed.push(request);
  },
  applyManualLyrics: () => {},
}));

const own = vi.hoisted(() => ({ texts: new Map<string, string>(), failWrites: false }));
vi.mock("../lib/api/lyrics", () => ({
  getOwnLyrics: async (id: string) => own.texts.get(id) ?? null,
  putOwnLyrics: async (id: string, lrc: string) => {
    if (own.failWrites) throw new Error("disk full");
    own.texts.set(id, lrc);
  },
  deleteOwnLyrics: async (id: string) => {
    own.texts.delete(id);
  },
}));

const { useLyricsStore } = await import("./useLyricsStore");
const { forgetOwnLyrics } = await import("../lib/lyrics/ownLyrics");
const { getLyricsSourceChoice } = await import("../lib/lyrics/sourceChoice");
const { useUiStore } = await import("./useUiStore");
const { LOCAL_FILE_LYRICS_PROVIDER, lyricsSourceLabel, seedOfflineLyrics } = await import("../lib/lyrics/offline");

let id = 0;
const request = () => ({ videoId: `song-${++id}`, title: "Song", artist: "Band", durationSec: 200 });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const timed = Array.from({ length: 6 }, (_, i) => `[00:${String(10 + i * 5).padStart(2, "0")}.00]Line ${i}`).join("\n");

beforeEach(() => {
  answer = async () => null;
  own.texts.clear();
  own.failWrites = false;
  forgetOwnLyrics();
  useLyricsStore.getState().clear();
});

describe("lyrics store", () => {
  it("shows an answer as soon as the run has one, before the run ends", async () => {
    const first = { entries: [{ time: 1000, text: "Line" }, { time: 5000, text: "Next" }], provider: "Lines" };
    let end: (result: LyricsResult) => void = () => {};
    answer = (onAnswer) => {
      onAnswer?.(first);
      return new Promise((resolve) => (end = resolve));
    };
    useLyricsStore.getState().load(request());
    expect(useLyricsStore.getState()).toMatchObject({ providerName: "Lines", loading: false });
    end(first);
    await flush();
    expect(useLyricsStore.getState().entries).toBe(first.entries);
  });

  it("reports the lookup's end, unless another song took its place", async () => {
    const settled: string[] = [];
    let end: (result: null) => void = () => {};
    answer = () => new Promise((resolve) => (end = resolve));
    useLyricsStore.getState().load(request(), () => settled.push("left"));
    const stale = end;
    useLyricsStore.getState().load(request(), () => settled.push("current"));
    stale(null);
    end(null);
    await flush();
    expect(settled).toEqual(["current"]);
  });

  it("shows saved lyrics at once, without a spinner", () => {
    const req = request();
    seedOfflineLyrics(req.videoId, timed);
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    const state = useLyricsStore.getState();
    expect(state.loading).toBe(false);
    expect(state.isSynced).toBe(true);
    expect(state.providerName).toBe("Downloaded");
  });

  it("shows saved lyrics that arrive after the lookup started", () => {
    const req = request();
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    expect(useLyricsStore.getState().loading).toBe(true);
    seedOfflineLyrics(req.videoId, "Plain words");
    expect(useLyricsStore.getState().loading).toBe(false);
    expect(useLyricsStore.getState().plain).toBe("Plain words");
  });

  it("keeps saved synced lyrics over a plain provider result", async () => {
    const req = request();
    seedOfflineLyrics(req.videoId, timed);
    answer = async () => ({ entries: [{ time: 0, text: "Plain" }], provider: "YouTube" });
    useLyricsStore.getState().load(req);
    await flush();
    expect(useLyricsStore.getState().providerName).toBe("Downloaded");
  });

  it("ignores the answer for a song that is no longer current", async () => {
    let finish: (result: LyricsResult | null) => void = () => {};
    answer = () => new Promise((resolve) => (finish = resolve));
    useLyricsStore.getState().load(request());
    answer = () => new Promise(() => {});
    const second = request();
    useLyricsStore.getState().load(second);
    finish({ entries: [{ time: 0, text: "Old" }], provider: "Old" });
    await flush();
    expect(useLyricsStore.getState().videoId).toBe(second.videoId);
    expect(useLyricsStore.getState().providerName).toBe("");
  });
});

describe("lyrics session", () => {
  it("clamps the sync offset to half a minute either way and keeps it for that song only", () => {
    answer = () => new Promise(() => {});
    const first = request();
    useLyricsStore.getState().load(first);
    for (let i = 0; i < 80; i++) useLyricsStore.getState().adjustSyncOffset(500);
    expect(useLyricsStore.getState().syncOffsetMs).toBe(30_000);
    useLyricsStore.getState().adjustSyncOffset(-100);
    expect(useLyricsStore.getState().syncOffsetMs).toBe(29_900);
    useLyricsStore.getState().load(request());
    expect(useLyricsStore.getState().syncOffsetMs).toBe(0);
    useLyricsStore.getState().load(first);
    expect(useLyricsStore.getState().syncOffsetMs).toBe(29_900);
    useLyricsStore.getState().resetSyncOffset();
    useLyricsStore.getState().load(request());
    useLyricsStore.getState().load(first);
    expect(useLyricsStore.getState().syncOffsetMs).toBe(0);
  });

  it("keeps the song's timing through a chosen source and an edit", () => {
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(request());
    useLyricsStore.getState().adjustSyncOffset(500);
    useLyricsStore.getState().applyEdited(timed);
    expect(useLyricsStore.getState().syncOffsetMs).toBe(500);
    expect(useLyricsStore.getState().isSynced).toBe(true);
    useLyricsStore.getState().applyCandidate({ providerName: "LrcLib", entries: [{ time: 0, text: "Plain" }], synced: false });
    expect(useLyricsStore.getState().providerName).toBe("LrcLib");
    expect(useLyricsStore.getState().syncOffsetMs).toBe(500);
    expect(useLyricsStore.getState().plain).toBe("Plain");
  });
});

describe("saved lyrics timing", () => {
  it("starts from the offset a downloaded .lrc file asks for, and drops it when providers replace the file", async () => {
    let finish: (result: LyricsResult | null) => void = () => {};
    answer = () => new Promise((resolve) => (finish = resolve));
    const req = request();
    seedOfflineLyrics(req.videoId, `[offset:+350]\n${timed}`);
    useLyricsStore.getState().load(req);
    expect(useLyricsStore.getState().syncOffsetMs).toBe(350);
    const words = Array.from({ length: 6 }, (_, i) => ({
      time: 10000 + i * 5000,
      text: `w${i}`,
      words: [{ text: `w${i}`, startTime: 10000 + i * 5000, endTime: 12000 + i * 5000 }],
    }));
    finish({ entries: words, provider: "BetterLyrics" });
    await flush();
    expect(useLyricsStore.getState().providerName).toBe("BetterLyrics");
    expect(useLyricsStore.getState().syncOffsetMs).toBe(0);
  });

  it("lets a saved nudge win over the file's offset", () => {
    answer = () => new Promise(() => {});
    const req = request();
    useLyricsStore.getState().load(req);
    useLyricsStore.getState().adjustSyncOffset(200);
    useLyricsStore.getState().load(request());
    seedOfflineLyrics(req.videoId, `[offset:+350]\n${timed}`);
    useLyricsStore.getState().load(req);
    expect(useLyricsStore.getState().syncOffsetMs).toBe(200);
  });
});

describe("lyrics source choice for downloaded songs", () => {
  const words = Array.from({ length: 6 }, (_, i) => ({
    time: 10000 + i * 5000,
    text: `w${i}`,
    words: [{ text: `w${i}`, startTime: 10000 + i * 5000, endTime: 12000 + i * 5000 }],
  }));

  it("offers the saved copy first when choosing a source", () => {
    const req = request();
    seedOfflineLyrics(req.videoId, timed);
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    useLyricsStore.getState().browseCandidates();
    const [first] = useLyricsStore.getState().candidates;
    expect(first?.providerName).toBe("Downloaded");
    expect(first?.synced).toBe(true);
  });

  it("keeps the saved copy once it is chosen, even over better online lyrics", async () => {
    const req = request();
    seedOfflineLyrics(req.videoId, timed);
    answer = async () => ({ entries: words, provider: "BetterLyrics" });
    useLyricsStore.getState().load(req);
    await flush();
    expect(useLyricsStore.getState().providerName).toBe("BetterLyrics");
    useLyricsStore.getState().browseCandidates();
    useLyricsStore.getState().applyCandidate(useLyricsStore.getState().candidates[0]!);
    expect(useLyricsStore.getState().providerName).toBe("Downloaded");
    useLyricsStore.getState().load(req);
    await flush();
    expect(useLyricsStore.getState().providerName).toBe("Downloaded");
  });

  it("goes online first once a provider is chosen, falling back to the saved copy", async () => {
    const req = request();
    seedOfflineLyrics(req.videoId, timed);
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    useLyricsStore.getState().applyCandidate({ providerName: "LrcLib", entries: [{ time: 0, text: "Plain" }], synced: false });
    answer = async () => ({ entries: [{ time: 0, text: "Plain" }], provider: "DiskCache" });
    useLyricsStore.getState().load(req);
    expect(useLyricsStore.getState().loading).toBe(true);
    await flush();
    expect(useLyricsStore.getState().providerName).toBe("DiskCache");
    answer = async () => {
      throw new Error("offline");
    };
    useLyricsStore.getState().load(req);
    await flush();
    expect(useLyricsStore.getState().providerName).toBe("Downloaded");
  });

  it("goes back to choosing automatically on refresh", async () => {
    const req = request();
    seedOfflineLyrics(req.videoId, timed);
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    useLyricsStore.getState().browseCandidates();
    useLyricsStore.getState().applyCandidate(useLyricsStore.getState().candidates[0]!);
    answer = async () => ({ entries: words, provider: "BetterLyrics" });
    useLyricsStore.getState().refresh();
    await flush();
    expect(useLyricsStore.getState().providerName).toBe("BetterLyrics");
  });
});

describe("a library song's lyrics", () => {
  const LOCAL_ID = "local_0123456789abcdef";
  const request = { videoId: LOCAL_ID, title: "A", artist: "B", durationSeconds: 10 } as never;

  it("shows no lyrics rather than sending the file's name to a provider", () => {
    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);
    useLyricsStore.getState().load(request);
    expect(useLyricsStore.getState().loading).toBe(false);
    expect(useLyricsStore.getState().entries).toEqual([]);
    expect(fetchStub).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("takes the file's own lyrics when they arrive after the song started, under its source", () => {
    useLyricsStore.getState().load(request);
    seedOfflineLyrics(LOCAL_ID, "[00:01.00]Hello", LOCAL_FILE_LYRICS_PROVIDER);
    const state = useLyricsStore.getState();
    expect(state.entries.map((entry) => entry.text)).toEqual(["Hello"]);
    expect(state.providerName).toBe(LOCAL_FILE_LYRICS_PROVIDER);
    expect(lyricsSourceLabel(state.providerName)).toBe("Lyrics file");
  });
});

describe("choosing lyrics by hand", () => {
  it("searches every source with the title and artist the user typed, keeping the song's length", () => {
    const req = { ...request(), album: "Album" };
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    browsed.length = 0;
    useLyricsStore.getState().browseCandidates("  Real Title ", " Real Artist ");
    expect(browsed).toEqual([{ ...req, title: "Real Title", artist: "Real Artist", album: null }]);
  });

  it("searches with the song's own names when nothing is typed", () => {
    const req = request();
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    browsed.length = 0;
    useLyricsStore.getState().browseCandidates("   ", "Someone");
    expect(browsed).toEqual([req]);
  });

  it("opens Choose lyrics source and closes it for the next song", () => {
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(request());
    useLyricsStore.getState().openSources();
    expect(useLyricsStore.getState().sourcesOpen).toBe(true);
    expect(useLyricsStore.getState().isBrowsing).toBe(true);
    useLyricsStore.getState().load(request());
    expect(useLyricsStore.getState().sourcesOpen).toBe(false);
  });

  it("never opens the search for a library file", () => {
    useLyricsStore.getState().load({ ...request(), videoId: "local_0123456789abcdef" });
    useLyricsStore.getState().openSources();
    expect(useLyricsStore.getState().sourcesOpen).toBe(false);
  });
});

describe("the user's own lyrics", () => {
  it("saves an edit as the song's own lyrics", async () => {
    const req = request();
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    useLyricsStore.getState().applyEdited(timed);
    expect(useLyricsStore.getState().providerName).toBe("Own");
    expect(lyricsSourceLabel("Own")).toBe("Your lyrics");
    await flush();
    expect(own.texts.get(req.videoId)).toBe(timed);
  });

  it("puts the lyrics back and says so when saving fails", async () => {
    const req = request();
    answer = async () => ({ entries: [{ time: 0, text: "Theirs" }], provider: "LrcLib" });
    useLyricsStore.getState().load(req);
    await flush();
    own.failWrites = true;
    useLyricsStore.getState().applyEdited("Mine");
    expect(useLyricsStore.getState().providerName).toBe("Own");
    await flush();
    expect(useLyricsStore.getState().providerName).toBe("LrcLib");
    expect(useLyricsStore.getState().plain).toBe("Theirs");
    expect(useUiStore.getState().toast?.variant).toBe("error");
  });

  it("lists them first, and keeps them when another source is picked", async () => {
    const req = request();
    own.texts.set(req.videoId, "Mine");
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    useLyricsStore.getState().browseCandidates();
    await flush();
    expect(useLyricsStore.getState().candidates[0]?.providerName).toBe("Own");
    useLyricsStore.getState().applyCandidate({ providerName: "LrcLib", entries: [{ time: 0, text: "Theirs" }], synced: false });
    expect(getLyricsSourceChoice(req.videoId)).toBe("online");
    expect(own.texts.get(req.videoId)).toBe("Mine");
    useLyricsStore.getState().applyCandidate(useLyricsStore.getState().candidates[0]!);
    expect(useLyricsStore.getState().providerName).toBe("Own");
    expect(getLyricsSourceChoice(req.videoId)).toBeNull();
  });

  it("deletes them and asks the sources again", async () => {
    const req = request();
    own.texts.set(req.videoId, "Mine");
    answer = () => new Promise(() => {});
    useLyricsStore.getState().load(req);
    useLyricsStore.getState().applyEdited("Mine");
    useLyricsStore.getState().browseCandidates();
    await flush();
    answer = async () => ({ entries: [{ time: 0, text: "Theirs" }], provider: "LrcLib" });
    useLyricsStore.getState().deleteOwn();
    await flush();
    await flush();
    expect(own.texts.has(req.videoId)).toBe(false);
    expect(useLyricsStore.getState().candidates.some((c) => c.providerName === "Own")).toBe(false);
    expect(useLyricsStore.getState().providerName).toBe("LrcLib");
  });
});
