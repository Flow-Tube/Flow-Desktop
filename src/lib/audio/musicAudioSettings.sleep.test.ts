import { beforeEach, describe, expect, it, vi } from "vitest";

const { engine, player } = vi.hoisted(() => {
  const song = (id: string) => ({ id, videoId: id, title: id, artists: [], album: null });
  return {
    engine: {
      isFadingThrough: vi.fn(() => false),
      getSpeed: vi.fn(() => 1),
      canPlayPreloaded: vi.fn(() => true),
      armCrossfade: vi.fn(),
      fadeThrough: vi.fn(),
      getCurrentTime: vi.fn(() => 0),
    },
    player: {
      queue: [song("a"), song("b"), song("c")],
      currentIndex: 0,
      currentTrack: song("a"),
      repeatMode: "off",
      isPlaying: true,
      loadingStreamId: null,
      duration: 200,
      _loadIndex: vi.fn(async () => {}),
    },
  };
});

vi.mock("./musicAudioEngine", () => ({ musicAudioEngine: engine }));
vi.mock("../../store/useMusicPlayerStore", () => ({
  useMusicPlayerStore: { getState: () => player, subscribe: vi.fn() },
}));
vi.mock("./crossfadeSettings", () => ({
  crossfadeSettings: () => ({ seconds: 5, keepAlbums: false, onAutoAdvance: true, onManualSkip: false }),
}));
vi.mock("../api/db", () => ({ getSetting: vi.fn(), setSetting: vi.fn() }));

import { useSleepTimerStore } from "../../store/useSleepTimerStore";
import { crossfadeTick } from "./musicAudioSettings";

const timer = () => useSleepTimerStore.getState();

beforeEach(() => {
  timer().cancel();
  vi.clearAllMocks();
});

describe("crossfade and a song-count sleep timer", () => {
  it("counts a song that crossfades into the next, since its end is never heard", () => {
    timer().startSongs(3, false);
    crossfadeTick(197);
    expect(engine.armCrossfade).toHaveBeenCalledWith(3);
    expect(player._loadIndex).toHaveBeenCalledWith(1, { resumeAt: 0 });
    expect(timer().remainingSongs).toBe(2);

    crossfadeTick(197);
    expect(timer().remainingSongs).toBe(1);
  });

  it("doesn't crossfade out of the last song, so it plays to its end and stops there", () => {
    timer().startSongs(1, false);
    crossfadeTick(197);
    expect(engine.armCrossfade).not.toHaveBeenCalled();
    expect(player._loadIndex).not.toHaveBeenCalled();
    expect(timer().remainingSongs).toBe(1);
  });

  it("leaves the count to the song's own end when it fades out alone", () => {
    engine.canPlayPreloaded.mockReturnValueOnce(false);
    timer().startSongs(3, false);
    crossfadeTick(197);
    expect(engine.fadeThrough).toHaveBeenCalled();
    expect(timer().remainingSongs).toBe(3);
  });
});
