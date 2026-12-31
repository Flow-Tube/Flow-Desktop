import { beforeEach, describe, expect, it, vi } from "vitest";

// Hoisted: modules already call the backend while they load.
const invokeMock = vi.hoisted(() => vi.fn((_command: string, _args?: unknown): Promise<unknown> => Promise.resolve(undefined)));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: unknown) => invokeMock(command, args),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}));

vi.mock("@tauri-apps/plugin-os", () => ({
  platform: () => "ios",
}));

vi.mock("./api/music", () => ({
  getDailyMixes: vi.fn(),
  getHeavyRotation: vi.fn(),
  getMusicQueue: vi.fn(),
}));

vi.mock("./iosListenSources", () => ({
  isListenable: () => true,
  loadSubscriptionVideos: vi.fn(),
  loadUnfinishedVideos: vi.fn(),
  loadVideoPicks: vi.fn(),
  loadWatchLaterVideos: vi.fn(),
  widgetThumbnailUrl: vi.fn(() => null),
}));

vi.mock("./api/youtube", async (original) => ({
  ...(await original<typeof import("./api/youtube")>()),
  getRelatedVideos: vi.fn(() => Promise.resolve({ items: [] })),
  getVideoDetails: vi.fn(() => Promise.reject(new Error("offline"))),
}));

vi.mock("./api/foss", async (original) => ({
  ...(await original<typeof import("./api/foss")>()),
  getSponsorBlockSegments: vi.fn(() => Promise.resolve([])),
}));

import { getSponsorBlockSegments } from "./api/foss";
import { getRelatedVideos } from "./api/youtube";
import { audioOnlyQueueFor } from "./iosAudioOnlyQueue";
import { opensAsSound, setCarPlayConnected } from "./iosCarPlayListening";
import { loadSubscriptionVideos, loadWatchLaterVideos } from "./iosListenSources";
import { getDailyMixes, getHeavyRotation, getMusicQueue } from "./api/music";
import { clearCachedDailyMix, localDayKey, writeCachedDailyMix } from "./musicMixes";
import { musicAudioEngine } from "./audio/musicAudioEngine";
import {
  buildWidgetSnapshot,
  downloadRecordToSongItem,
  executeCarPlayCommand,
  handleAudioInterruptionForMusic,
  listenInCar,
  needsNewSnapshot,
  noteLastPlayed,
  resetMusicInterruptionState,
} from "./iosCarPlayBridge";
import { setReturnToWatchHandler, useAudioOnlyVideoStore } from "../store/useAudioOnlyVideoStore";
import { useDownloadsLibraryStore } from "../store/useDownloadsLibraryStore";
import { useLikesStore } from "../store/useLikesStore";
import { useMusicPlayerStore } from "../store/useMusicPlayerStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { DEFAULT_SB_ACTIONS, useSettingsStore } from "../store/useSettingsStore";
import { useSubscriptionStore } from "../store/useSubscriptionStore";
import type { DownloadRecord } from "./api/downloads";
import type { SongItem } from "../types/music";

const sampleSong: SongItem = {
  id: "song-1",
  videoId: "song-1",
  title: "Midnight City",
  artists: [{ name: "M83", id: "art-1" }],
  album: { name: "Hurry Up, We're Dreaming", id: "alb-1" },
  duration: 243,
  musicVideoType: null,
  thumbnail: "https://example.com/art.jpg",
  explicit: false,
  playlistId: null,
  params: null,
};

describe("iosCarPlayBridge", () => {
  beforeEach(() => {
    clearCachedDailyMix();
    invokeMock.mockReset();
    invokeMock.mockResolvedValue(undefined);
    vi.mocked(getRelatedVideos).mockResolvedValue({ items: [] });
    vi.mocked(getSponsorBlockSegments).mockResolvedValue([]);
    setCarPlayConnected(false);
    useAudioOnlyVideoStore.setState({
      video: null,
      queue: [],
      queueIndex: -1,
      upNext: null,
      isPlaying: false,
      isLoading: false,
      time: 0,
      duration: 0,
      rate: 1,
      error: null,
    });
    useMusicPlayerStore.setState({
      currentTrack: null,
      queue: [],
      currentIndex: -1,
      isPlaying: false,
      progress: 0,
      duration: 0,
      isShuffle: false,
    });
    usePlayerStore.setState({
      currentVideo: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      playbackRate: 1,
      queue: [],
      currentIndex: -1,
    });
    useLikesStore.setState({ items: [], loaded: true });
    useSubscriptionStore.setState({
      subscriptions: [
        { id: "UCsBjURrdU234nU351gVEfTA", name: "Fireship" },
        { id: "UC_music", name: "M83", isMusic: true },
      ],
    });
  });

  it("builds an audio-only video snapshot with video subscriptions exported for Siri", () => {
    useAudioOnlyVideoStore.setState({
      video: {
        videoId: "vid123",
        title: "Rust in 100 Seconds",
        channelName: "Fireship",
        channelId: "UCsBjURrdU234nU351gVEfTA",
        thumbnailUrl: "https://img.example/rust.jpg",
        durationSeconds: 156,
      },
      isPlaying: true,
      time: 42,
      duration: 156,
    });

    const snap = buildWidgetSnapshot(1_766_500_000_000);
    expect(snap.kind).toBe("audioVideo");
    expect(snap.itemId).toBe("vid123");
    expect(snap.title).toBe("Rust in 100 Seconds");
    expect(snap.subtitle).toBe("Fireship");
    expect(snap.audioOnly).toBe(true);
    expect(snap.isPlaying).toBe(true);
    expect(snap.elapsedSeconds).toBe(42);
    expect(snap.subscribedChannels).toEqual([{ id: "UCsBjURrdU234nU351gVEfTA", name: "Fireship", handle: null }]);
    expect(snap.quickPicks).toHaveLength(4);
  });

  it("executes playLatestChannelVideo in audio-only mode via backend resolution", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "ios_carplay_resolve_channel_latest") {
        return Promise.resolve({
          videoId: "latestFire1",
          title: "New Fireship Drop",
          channelName: "Fireship",
          channelId: "UCsBjURrdU234nU351gVEfTA",
          thumbnailUrl: "https://img.example/new.jpg",
          durationSeconds: 210,
        });
      }
      if (cmd === "ios_carplay_audio_only_open") {
        return Promise.resolve({
          videoId: "latestFire1",
          streamUrl: "http://127.0.0.1:9999/stream/abc",
          mimeType: "audio/mp4",
          durationSeconds: 210,
        });
      }
      return Promise.resolve(null);
    });

    await executeCarPlayCommand({
      id: "cmd-1",
      type: "playLatestChannelVideo",
      channelQuery: "Fireship",
      audioOnly: true,
    });

    expect(invokeMock).toHaveBeenCalledWith("ios_carplay_resolve_channel_latest", {
      channelQuery: "Fireship",
      channelId: null,
    });
    expect(invokeMock).toHaveBeenCalledWith(
      "ios_carplay_audio_only_open",
      expect.objectContaining({
        videoId: "latestFire1",
        title: "New Fireship Drop",
        artist: "Fireship",
      }),
    );
    expect(useAudioOnlyVideoStore.getState().video?.videoId).toBe("latestFire1");
    expect(useAudioOnlyVideoStore.getState().isPlaying).toBe(true);
  });

  it("switches the currently playing video seamlessly into audio-only mode", async () => {
    usePlayerStore.setState({
      currentVideo: {
        id: "vid99",
        title: "Long Podcast",
        channelName: "Tech Talk",
        thumbnailUrl: "https://img.example/pod.jpg",
        durationSeconds: 3600,
      },
      isPlaying: true,
      currentTime: 512,
      playbackRate: 1.25,
    });
    invokeMock.mockResolvedValue({
      videoId: "vid99",
      streamUrl: "http://127.0.0.1:9999/stream/pod",
      mimeType: "audio/mp4",
      durationSeconds: 3600,
    });

    await executeCarPlayCommand({ id: "cmd-2", type: "switchCurrentToAudioOnly" });

    expect(usePlayerStore.getState().isPlaying).toBe(false);
    expect(invokeMock).toHaveBeenCalledWith(
      "ios_carplay_audio_only_open",
      expect.objectContaining({
        videoId: "vid99",
        startSeconds: 512,
        rate: 1.25,
      }),
    );
  });

  it("starts Daily Mix via MusicBrain seeds and falls back cleanly", async () => {
    const playQueueSpy = vi.fn().mockResolvedValue(undefined);
    useMusicPlayerStore.setState({ playQueue: playQueueSpy });
    vi.mocked(getDailyMixes).mockResolvedValue([{ label: "Synthwave Mix", seedTrackIds: ["song-1"] }]);
    vi.mocked(getMusicQueue).mockResolvedValue({
      items: [sampleSong],
      currentIndex: 0,
      continuation: null,
      lyricsBrowseId: null,
      lyricsParams: null,
      relatedBrowseId: null,
      radioPlaylistId: null,
    });

    await executeCarPlayCommand({ id: "cmd-3", type: "playDailyMix" });

    expect(playQueueSpy).toHaveBeenCalledWith([sampleSong], 0, "Synthwave Mix");
    expect(getHeavyRotation).not.toHaveBeenCalled();
  });

  it("uses today's cached Daily Mix immediately on cold start without network round-trips", async () => {
    const playQueueSpy = vi.fn().mockResolvedValue(undefined);
    useMusicPlayerStore.setState({ playQueue: playQueueSpy });
    vi.mocked(getDailyMixes).mockClear();
    vi.mocked(getMusicQueue).mockClear();
    writeCachedDailyMix("Cached Mix", [sampleSong], localDayKey());

    await executeCarPlayCommand({ id: "cmd-cached", type: "playDailyMix" });

    expect(playQueueSpy).toHaveBeenCalledWith([sampleSong], 0, "Cached Mix");
    expect(getDailyMixes).not.toHaveBeenCalled();
    expect(getMusicQueue).not.toHaveBeenCalled();
  });

  it("falls back to native audio-only playback when WebKit rejects autoplay on cold start", async () => {
    const origPlayQueueAudioOnly = useAudioOnlyVideoStore.getState().playQueueAudioOnly;
    const playQueueAudioOnlySpy = vi.fn().mockResolvedValue(undefined);
    const playQueueSpy = vi.fn().mockResolvedValue(undefined);
    useAudioOnlyVideoStore.setState({ playQueueAudioOnly: playQueueAudioOnlySpy });
    useMusicPlayerStore.setState({ playQueue: playQueueSpy });
    writeCachedDailyMix("Cold Mix", [sampleSong], localDayKey());

    const blockedSpy = vi.spyOn(musicAudioEngine, "wasLastPlayBlocked").mockReturnValue(true);
    try {
      await executeCarPlayCommand({ id: "cmd-cold-fallback", type: "playDailyMix" });
    } finally {
      blockedSpy.mockRestore();
      useAudioOnlyVideoStore.setState({ playQueueAudioOnly: origPlayQueueAudioOnly });
    }

    expect(playQueueSpy).toHaveBeenCalledWith([sampleSong], 0, "Cold Mix");
    expect(playQueueAudioOnlySpy).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          videoId: "song-1",
          title: "Midnight City",
          channelName: "M83",
        }),
      ],
      0,
    );
  });

  it("starts Daily Mix straight in the native player on a cold background launch (#249)", async () => {
    const origPlayQueueAudioOnly = useAudioOnlyVideoStore.getState().playQueueAudioOnly;
    const playQueueAudioOnlySpy = vi.fn().mockResolvedValue(undefined);
    const playQueueSpy = vi.fn().mockResolvedValue(undefined);
    useAudioOnlyVideoStore.setState({ playQueueAudioOnly: playQueueAudioOnlySpy });
    useMusicPlayerStore.setState({ playQueue: playQueueSpy });
    writeCachedDailyMix("Cold Background Mix", [sampleSong], localDayKey());
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "ios_carplay_is_cold_background" ? Promise.resolve(true) : Promise.resolve(undefined),
    );

    try {
      await executeCarPlayCommand({ id: "cmd-cold-bg", type: "playDailyMix" });
    } finally {
      useAudioOnlyVideoStore.setState({ playQueueAudioOnly: origPlayQueueAudioOnly });
    }

    expect(playQueueSpy).not.toHaveBeenCalled();
    expect(playQueueAudioOnlySpy).toHaveBeenCalledWith(
      [expect.objectContaining({ videoId: "song-1", title: "Midnight City" })],
      0,
    );
  });

  it("falls back to the native player when WebKit play() hangs without sound (#249)", async () => {
    vi.useFakeTimers();
    const origPlayQueueAudioOnly = useAudioOnlyVideoStore.getState().playQueueAudioOnly;
    const origDismiss = useMusicPlayerStore.getState().dismiss;
    const playQueueAudioOnlySpy = vi.fn().mockResolvedValue(undefined);
    const dismissSpy = vi.fn();
    // Simulate playQueue hanging on an unsettled HTMLAudioElement.play() after stream resolve.
    const playQueueSpy = vi.fn(() => {
      useMusicPlayerStore.setState({
        currentTrack: sampleSong,
        isPlaying: true,
        loadingStreamId: null,
      });
      return new Promise<void>(() => {});
    });
    const fakeAudio = document.createElement("audio");
    const activeElSpy = vi.spyOn(musicAudioEngine, "getActiveElement").mockReturnValue(fakeAudio);
    useAudioOnlyVideoStore.setState({ playQueueAudioOnly: playQueueAudioOnlySpy });
    useMusicPlayerStore.setState({ playQueue: playQueueSpy, dismiss: dismissSpy });
    writeCachedDailyMix("Hung Mix", [sampleSong], localDayKey());

    try {
      const run = executeCarPlayCommand({ id: "cmd-hung-play", type: "playDailyMix" });
      await vi.advanceTimersByTimeAsync(2_600);
      await run;
    } finally {
      vi.useRealTimers();
      activeElSpy.mockRestore();
      useAudioOnlyVideoStore.setState({ playQueueAudioOnly: origPlayQueueAudioOnly });
      useMusicPlayerStore.setState({ dismiss: origDismiss });
    }

    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(playQueueAudioOnlySpy).toHaveBeenCalledWith(
      [expect.objectContaining({ videoId: "song-1", title: "Midnight City" })],
      0,
    );
  });

  it("converts downloaded audio records to SongItem and plays offline queue", async () => {
    const record: DownloadRecord = {
      id: 1,
      videoId: "dl-1",
      title: "Offline Track",
      author: "Offline Artist",
      mediaKind: "music",
      filePath: "/tmp/offline.m4a",
      thumbnailUrl: null,
      durationSeconds: 180,
      qualityLabel: "High",
      fileSizeBytes: 1024,
      collectionDbId: null,
      createdAt: "2026-12-23T00:00:00Z",
      coverUrl: "http://127.0.0.1:9999/cover/1",
      artistsJson: JSON.stringify(["Artist One", "Artist Two"]),
      album: "Offline Album",
      albumId: "alb-off",
      releaseDate: null,
      description: null,
      channelId: null,
      container: "m4a",
      videoCodec: null,
      chaptersJson: null,
      sponsorblockJson: null,
    };

    const song = downloadRecordToSongItem(record);
    expect(song?.artists.map((a) => a.name)).toEqual(["Artist One", "Artist Two"]);
    expect(song?.album?.name).toBe("Offline Album");

    const playQueueSpy = vi.fn().mockResolvedValue(undefined);
    useMusicPlayerStore.setState({ playQueue: playQueueSpy });
    useDownloadsLibraryStore.setState({
      records: [record],
      loaded: true,
      ensureLoaded: vi.fn().mockResolvedValue(undefined),
    });

    await executeCarPlayCommand({ id: "cmd-4", type: "playDownloads" });
    expect(playQueueSpy).toHaveBeenCalledWith(
      [expect.objectContaining({ id: "dl-1", title: "Offline Track" })],
      0,
      "Downloads",
    );
  });

  const listenTo = (...ids: string[]) =>
    ids.map((id) => ({ id, title: `Video ${id}`, channelName: "Channel", durationSeconds: 600 }));
  const openedIds = () =>
    invokeMock.mock.calls
      .filter(([command]) => command === "ios_carplay_audio_only_open")
      .map(([, args]) => (args as { videoId: string }).videoId);

  it("plays the subscriptions one after another and stops after the last", async () => {
    vi.mocked(loadSubscriptionVideos).mockResolvedValue(listenTo("a", "b"));
    invokeMock.mockResolvedValue({ durationSeconds: 600 });

    await executeCarPlayCommand({ id: "1", type: "playSubscriptions" });
    expect(buildWidgetSnapshot()).toMatchObject({ kind: "audioVideo", itemId: "a", canGoNext: true, canGoPrevious: false });

    useAudioOnlyVideoStore.getState()._onEndedFromNative();
    await vi.waitFor(() => expect(useAudioOnlyVideoStore.getState().isPlaying).toBe(true));
    expect(useAudioOnlyVideoStore.getState().video?.videoId).toBe("b");

    useAudioOnlyVideoStore.getState()._onEndedFromNative();
    expect(openedIds()).toEqual(["a", "b"]);
    expect(useAudioOnlyVideoStore.getState().isPlaying).toBe(false);
  });

  it("goes past a video that cannot be opened", async () => {
    vi.mocked(loadWatchLaterVideos).mockResolvedValue(listenTo("broken", "fine"));
    invokeMock.mockImplementation((command, args) =>
      command === "ios_carplay_audio_only_open" && (args as { videoId: string }).videoId === "broken"
        ? Promise.reject(new Error("private"))
        : Promise.resolve({ durationSeconds: 600 }),
    );

    await executeCarPlayCommand({ id: "1", type: "playWatchLater" });
    expect(useAudioOnlyVideoStore.getState()).toMatchObject({ isPlaying: true, error: null, video: { videoId: "fine" } });
  });

  it("rejects when a quick-start list is empty, so the widget can say so", async () => {
    vi.mocked(loadWatchLaterVideos).mockResolvedValue([]);
    await expect(executeCarPlayCommand({ id: "1", type: "playWatchLater" })).rejects.toThrow();
    expect(openedIds()).toEqual([]);
  });

  it("lets a video go on when the liked songs are empty", async () => {
    invokeMock.mockResolvedValue({ durationSeconds: 600 });
    await executeCarPlayCommand({ id: "1", type: "listenToVideo", videoId: "abc", title: "T", channelQuery: "C" });
    await expect(executeCarPlayCommand({ id: "2", type: "playLikedSongs" })).rejects.toThrow();
    expect(useAudioOnlyVideoStore.getState()).toMatchObject({ isPlaying: true, video: { videoId: "abc" } });
  });

  it("skips back within the video but not before its start", async () => {
    invokeMock.mockResolvedValue({ durationSeconds: 600 });
    await executeCarPlayCommand({ id: "1", type: "listenToVideo", videoId: "abc", title: "T", channelQuery: "C" });
    // The page was suspended at 100 s while the sound went on to 300 s.
    const playerAt = (time: number) =>
      invokeMock.mockResolvedValue({ active: true, playing: true, waiting: false, ready: true, time, duration: 600, rate: 1, ended: false, error: null });
    useAudioOnlyVideoStore.setState({ time: 100 });
    playerAt(300);
    await executeCarPlayCommand({ id: "2", type: "skipBy", seconds: 30 });
    expect(invokeMock).toHaveBeenCalledWith("ios_carplay_audio_only_seek", { seconds: 330 });
    playerAt(5);
    await executeCarPlayCommand({ id: "3", type: "skipBy", seconds: -15 });
    expect(invokeMock).toHaveBeenCalledWith("ios_carplay_audio_only_seek", { seconds: 0 });
  });

  it("closes the floating video when it goes on as audio, and opens the normal watch view when returning to video", async () => {
    invokeMock.mockResolvedValue({ durationSeconds: 600 });
    const nav = vi.fn();
    setReturnToWatchHandler(nav);
    try {
      const [first, second] = listenTo("a", "b");
      usePlayerStore.setState({
        currentVideo: second, queue: [first!, second!], currentIndex: 1, currentTime: 42, isPlaying: true, videoPlayerMode: "pip",
      });
      await executeCarPlayCommand({ id: "1", type: "switchCurrentToAudioOnly" });
      expect(usePlayerStore.getState().currentVideo).toBeNull();
      expect(useAudioOnlyVideoStore.getState()).toMatchObject({ queueIndex: 1, time: 42 });

      useAudioOnlyVideoStore.setState({ time: 77, rate: 1.5 });
      useAudioOnlyVideoStore.getState().returnToVideo();
      expect(useAudioOnlyVideoStore.getState().video).toBeNull();
      expect(usePlayerStore.getState()).toMatchObject({
        currentIndex: 1, videoPlayerMode: "watch", pipHandoff: { videoId: "b", positionSeconds: 77, playing: true },
        carriedPlaybackRate: { videoId: "b", rate: 1.5 },
      });
      expect(nav).toHaveBeenCalledWith("b");
    } finally {
      setReturnToWatchHandler(null);
    }
  });

  it("keeps a pause when the player's older answer arrives after it", async () => {
    invokeMock.mockResolvedValue({ durationSeconds: 600 });
    await executeCarPlayCommand({ id: "1", type: "listenToVideo", videoId: "abc", title: "T", channelQuery: "C" });
    const older = { active: true, playing: true, waiting: false, ready: true, time: 9, duration: 600, rate: 1, ended: false, error: null };
    useAudioOnlyVideoStore.getState().pause();
    useAudioOnlyVideoStore.getState()._syncFromNative(older);
    expect(useAudioOnlyVideoStore.getState()).toMatchObject({ isPlaying: false, time: 9 });
  });

  it("leaves a paused video in the widget, and Play belongs to what was heard last", () => {
    useMusicPlayerStore.setState({ currentTrack: sampleSong });
    const [video] = listenTo("v");
    usePlayerStore.setState({ currentVideo: video, isPlaying: true, playbackStartedVideoId: "v" });
    noteLastPlayed("video");
    expect(buildWidgetSnapshot()).toMatchObject({ kind: "video", isPlaying: true });
    usePlayerStore.setState({ isPlaying: false });
    expect(buildWidgetSnapshot()).toMatchObject({ kind: "video", isPlaying: false });
    noteLastPlayed("music");
    expect(buildWidgetSnapshot().kind).toBe("music");
  });

  it("does not show a premiere as playing", () => {
    const [video] = listenTo("premiere");
    usePlayerStore.setState({ currentVideo: video, isPlaying: true, playbackStartedVideoId: null });
    expect(buildWidgetSnapshot()).toMatchObject({ kind: "video", isPlaying: false });
  });

  it("writes a new snapshot for a jump, not for time passing", () => {
    useAudioOnlyVideoStore.setState({
      video: { videoId: "a", title: "T", channelName: "C", channelId: null, thumbnailUrl: null, durationSeconds: 600 },
      isPlaying: true, time: 10, duration: 600,
    });
    const last = buildWidgetSnapshot(1_000);
    useAudioOnlyVideoStore.setState({ time: 30 });
    expect(needsNewSnapshot(last, buildWidgetSnapshot(21_000))).toBe(false);
    useAudioOnlyVideoStore.setState({ time: 60 });
    expect(needsNewSnapshot(last, buildWidgetSnapshot(21_000))).toBe(true);
  });

  // Ids as YouTube's are, which the player's queue tells from local files by.
  const [FIRST, SECOND, THIRD] = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"] as const;
  const listenToFirst = () => executeCarPlayCommand({ id: "1", type: "listenToVideo", videoId: FIRST, title: "T", channelQuery: "C" });

  it("plays what was added with Play next while listening, then what was queued", async () => {
    invokeMock.mockResolvedValue({ durationSeconds: 600 });
    await listenToFirst();
    const [second, third] = listenTo(SECOND, THIRD);
    expect(audioOnlyQueueFor(SECOND)?.add(second!, false)).toBe("added");
    expect(audioOnlyQueueFor(THIRD)?.add(third!, true)).toBe("added");
    expect(audioOnlyQueueFor(SECOND)?.add(second!, false)).toBe("duplicate");
    expect(useAudioOnlyVideoStore.getState().queue.map((item) => item.videoId)).toEqual([FIRST, THIRD, SECOND]);
    expect(invokeMock).toHaveBeenCalledWith("ios_carplay_audio_only_set_navigation", { canNext: true, canPrev: false });

    useAudioOnlyVideoStore.getState()._onEndedFromNative();
    await vi.waitFor(() => expect(openedIds()).toEqual([FIRST, THIRD]));
    await vi.waitFor(() => expect(useAudioOnlyVideoStore.getState().isPlaying).toBe(true));
    await useAudioOnlyVideoStore.getState().next();
    expect(openedIds()).toEqual([FIRST, THIRD, SECOND]);
  });

  it("starts a video added after the last one has ended", async () => {
    invokeMock.mockResolvedValue({ durationSeconds: 600 });
    await listenToFirst();
    useAudioOnlyVideoStore.getState()._onEndedFromNative();
    await vi.waitFor(() => expect(invokeMock).toHaveBeenCalledWith("ios_carplay_command_handled", { id: "", playing: false }));
    audioOnlyQueueFor(SECOND)?.add(listenTo(SECOND)[0]!, true);
    await vi.waitFor(() => expect(openedIds()).toEqual([FIRST, SECOND]));
  });

  it("leaves videos to the player's own queue when nothing is listened to", () => {
    expect(audioOnlyQueueFor(SECOND)).toBeNull();
  });

  it("goes on with a related video when the queue is over", async () => {
    invokeMock.mockResolvedValue({ durationSeconds: 600 });
    vi.mocked(getRelatedVideos).mockResolvedValue({
      items: [FIRST, SECOND].map((id) => ({ id, videoId: id, itemType: "video", title: id, channelName: "C" })),
    } as Awaited<ReturnType<typeof getRelatedVideos>>);
    await listenToFirst();
    expect(buildWidgetSnapshot().canGoNext).toBe(true);
    useAudioOnlyVideoStore.getState()._onEndedFromNative();
    await vi.waitFor(() => expect(openedIds()).toEqual([FIRST, SECOND]));
  });

  it("hands the native player the segments to skip and mute, and no others", async () => {
    invokeMock.mockResolvedValue({ durationSeconds: 600 });
    const segment = (UUID: string, category: string, actionType = "skip") =>
      ({ UUID, category, actionType, segment: [10, 20] as [number, number] });
    vi.mocked(getSponsorBlockSegments).mockResolvedValue([
      segment("sponsor", "sponsor"),
      segment("swear", "sponsor", "mute"),
      segment("filler", "filler"),
    ]);
    useSettingsStore.setState({
      loadSettings: () => Promise.resolve(),
      sponsorBlockEnabled: true,
      sponsorBlockActions: { ...DEFAULT_SB_ACTIONS, sponsor: "skip", filler: "ignore" },
    });
    await listenToFirst();
    expect(invokeMock).toHaveBeenCalledWith("ios_carplay_audio_only_set_segments", {
      segments: [
        { uuid: "sponsor", start: 10, end: 20, action: "skip" },
        { uuid: "swear", start: 10, end: 20, action: "mute" },
      ],
    });
  });

  it("opens a stream that stopped once more where it was, then goes on to the next", async () => {
    const state = { active: true, playing: false, waiting: false, ready: false, time: 250, duration: 600, rate: 1, ended: false, error: "403" };
    invokeMock.mockImplementation((command) =>
      Promise.resolve(command === "ios_carplay_audio_only_state" ? state : { durationSeconds: 600 }),
    );
    vi.mocked(loadSubscriptionVideos).mockResolvedValue(listenTo(FIRST, SECOND));
    await executeCarPlayCommand({ id: "1", type: "playSubscriptions" });
    useAudioOnlyVideoStore.getState()._onFailedFromNative("403");
    await vi.waitFor(() => expect(openedIds()).toEqual([FIRST, FIRST]));
    expect(invokeMock).toHaveBeenCalledWith("ios_carplay_audio_only_open", expect.objectContaining({ startSeconds: 250 }));
    await vi.waitFor(() => expect(useAudioOnlyVideoStore.getState().isPlaying).toBe(true));
    useAudioOnlyVideoStore.getState()._onFailedFromNative("403");
    await vi.waitFor(() => expect(openedIds()).toEqual([FIRST, FIRST, SECOND]));
  });

  it("turns a video opened in the car into sound, and shows its picture when asked to", async () => {
    invokeMock.mockResolvedValue({ durationSeconds: 600 });
    expect(opensAsSound(FIRST)).toBe(false);
    setCarPlayConnected(true);
    expect(opensAsSound(FIRST)).toBe(true);
    usePlayerStore.setState({ currentVideo: listenTo(FIRST)[0], startPausedVideoId: FIRST, videoPlayerMode: "watch" });
    await listenInCar(FIRST);
    expect(openedIds()).toEqual([FIRST]);
    useAudioOnlyVideoStore.getState().returnToVideo();
    expect(usePlayerStore.getState().isPlaying).toBe(true);
    expect(opensAsSound(FIRST)).toBe(false);
    expect(opensAsSound(SECOND)).toBe(true);
  });

  it("plays a video in the car with its picture when it has no sound track of its own", async () => {
    invokeMock.mockImplementation((command) =>
      command === "ios_carplay_audio_only_open" ? Promise.reject(new Error("live")) : Promise.resolve(undefined),
    );
    setCarPlayConnected(true);
    usePlayerStore.setState({ currentVideo: listenTo(FIRST)[0], startPausedVideoId: FIRST, videoPlayerMode: "watch" });
    await listenInCar(FIRST);
    expect(useAudioOnlyVideoStore.getState().video).toBeNull();
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });

  it("resumes WebKit music after an AVAudioSession interruption ends with shouldResume", () => {
    resetMusicInterruptionState();
    const playSpy = vi.fn();
    useMusicPlayerStore.setState({
      currentTrack: {
        id: "song-1",
        videoId: "song-1",
        title: "Track One",
        artists: [{ name: "Artist", id: null }],
        album: null,
        duration: 180,
        musicVideoType: null,
        thumbnail: "",
        explicit: false,
        playlistId: null,
        params: null,
      },
      isPlaying: true,
      play: playSpy,
    });

    handleAudioInterruptionForMusic(true, false);
    useMusicPlayerStore.setState({ isPlaying: false });
    handleAudioInterruptionForMusic(false, true);
    expect(playSpy).toHaveBeenCalledTimes(1);

    // Does not resume if the interruption ended without shouldResume.
    playSpy.mockClear();
    useMusicPlayerStore.setState({ isPlaying: true });
    handleAudioInterruptionForMusic(true, false);
    useMusicPlayerStore.setState({ isPlaying: false });
    handleAudioInterruptionForMusic(false, false);
    expect(playSpy).not.toHaveBeenCalled();

    // Does not resume if music was already paused when the interruption began.
    handleAudioInterruptionForMusic(true, false);
    handleAudioInterruptionForMusic(false, true);
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("deduplicates subscribedChannels by id in widget snapshots", () => {
    useSubscriptionStore.setState({
      subscriptions: [
        { id: "UC1", name: "Channel One", isMusic: false },
        { id: "UC1", name: "Channel One Duplicate", isMusic: false },
        { id: "UC2", name: "Music Artist", isMusic: true },
        { id: "UC3", name: "Channel Three", isMusic: false },
      ] as never,
    });
    const snapshot = buildWidgetSnapshot(12345);
    expect(snapshot.subscribedChannels).toEqual([
      { id: "UC1", name: "Channel One", handle: null },
      { id: "UC3", name: "Channel Three", handle: null },
    ]);
  });
});
