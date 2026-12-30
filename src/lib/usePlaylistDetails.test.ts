import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settings = new Map<string, string>();
vi.mock("./api/db", () => ({
  getSetting: async (key: string) => settings.get(key) ?? null,
  setSetting: async (key: string, value: string) => void settings.set(key, value),
}));
const getPlaylistDetails = vi.fn();
vi.mock("./api/youtube", () => ({
  getPlaylistDetails: (id: string, token?: string | null) => getPlaylistDetails(id, token),
  getVideoMetadata: vi.fn(),
}));
vi.mock("./playlistMetadataChecks", () => ({
  recentlyCheckedIds: async () => new Set<string>(),
  rememberChecks: async () => undefined,
}));

import { addVideoToWatchLater, removeVideoFromWatchLater, updateStoredPlaylistTracks } from "./playlistLibrary";
import { usePlaylistDetails } from "./usePlaylistDetails";
import { useDownloadCollectionsLibraryStore } from "../store/useDownloadCollectionsLibraryStore";
import { useDownloadsLibraryStore } from "../store/useDownloadsLibraryStore";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const video = (id: string) => ({ id, title: id, channelName: "chan", thumbnailUrl: "t", publishedText: "1 day ago", viewCountText: "1 view", durationSeconds: 10 });

type Details = ReturnType<typeof usePlaylistDetails>;
let latest: Details;
function Probe({ id }: { id: string }) {
  latest = usePlaylistDetails(id);
  return null;
}

describe("usePlaylistDetails", () => {
  let root: Root;

  beforeEach(() => {
    settings.clear();
    getPlaylistDetails.mockReset();
    useDownloadCollectionsLibraryStore.setState({ records: [], loaded: true, loading: false });
    useDownloadsLibraryStore.setState({ records: [], downloadedIds: new Set(), loaded: true, loading: false });
    root = createRoot(document.createElement("div"));
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  const mount = async (id: string) => {
    await act(async () => root.render(createElement(Probe, { id })));
  };

  it("notes hidden videos once every page is in and the count is still higher", async () => {
    getPlaylistDetails.mockResolvedValueOnce({ title: "PL", channelName: "c", videos: [video("a")], videoCount: 3, nextPageToken: "T2" });
    await mount("PLone");
    expect(latest.hidesUnavailable).toBe(false);

    getPlaylistDetails.mockResolvedValueOnce({ videos: [video("b")], nextPageToken: null });
    await act(async () => void (await latest.loadMore()));
    expect(latest.videos).toHaveLength(2);
    expect(latest.hidesUnavailable).toBe(true);
  });

  it("does not note hidden videos when the count matches", async () => {
    getPlaylistDetails.mockResolvedValueOnce({ title: "PL", channelName: "c", videos: [video("a")], videoCount: 1, nextPageToken: null });
    await mount("PLtwo");
    expect(latest.hidesUnavailable).toBe(false);
  });

  it("never notes hidden videos for a playlist kept in the library", async () => {
    settings.set("user_playlists", JSON.stringify([{ id: "PLsaved", name: "Saved", source: "Saved", tracks: [video("a")], videoCount: 9 }]));
    getPlaylistDetails.mockResolvedValueOnce({ title: "PL", channelName: "c", videos: [video("a")], videoCount: 9, nextPageToken: null });
    await mount("PLsaved");
    expect(latest.hidesUnavailable).toBe(false);
  });

  const remotePlaylist = async () => {
    getPlaylistDetails.mockResolvedValueOnce({
      id: "PLremote", title: "List", channelName: "Owner", videos: [video("a")], videoCount: 3, nextPageToken: "T2",
    });
    await mount("PLremote");
  };

  it("waits for a page already being read before reading the rest", async () => {
    await remotePlaylist();
    let finishPage!: (page: unknown) => void;
    getPlaylistDetails.mockImplementationOnce(() => new Promise((resolve) => { finishPage = resolve; }));
    getPlaylistDetails.mockResolvedValueOnce({ videos: [video("c")], nextPageToken: null });

    let all: { id: string }[] = [];
    await act(async () => {
      void latest.loadMore();
      const walking = latest.loadAllVideos();
      finishPage({ videos: [video("b")], nextPageToken: "T3" });
      all = await walking;
    });

    expect(all.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(latest.videos.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(getPlaylistDetails.mock.calls.map((call) => call[1])).toEqual([undefined, "T2", "T3"]);
  });

  it("shares one walk between callers", async () => {
    await remotePlaylist();
    getPlaylistDetails.mockClear();
    getPlaylistDetails.mockResolvedValueOnce({ videos: [video("b")], nextPageToken: null });
    await act(async () => {
      const [one, two] = await Promise.all([latest.loadAllVideos(), latest.loadAllVideos()]);
      expect(two).toBe(one);
    });
    expect(getPlaylistDetails).toHaveBeenCalledTimes(1);
  });

  it("rejects when a page can't be read, keeping what was loaded", async () => {
    await remotePlaylist();
    getPlaylistDetails.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await expect(latest.loadAllVideos()).rejects.toThrow("offline");
    });
    expect(latest.videos.map((item) => item.id)).toEqual(["a"]);
    expect(latest.hasMore).toBe(true);
  });

  it("shows a rename without reading the playlist again", async () => {
    settings.set("user_playlists", JSON.stringify([{ id: "playlist-1", name: "Old", source: "Owned", tracks: [video("a")] }]));
    getPlaylistDetails.mockRejectedValue(new Error("not on YouTube"));
    await mount("playlist-1");
    const calls = getPlaylistDetails.mock.calls.length;

    act(() => latest.applyDetails({ id: "playlist-1", name: "New", description: "Notes", tracks: [video("a")] }));
    expect(latest.meta?.title).toBe("New");
    expect(latest.meta?.description).toBe("Notes");
    expect(getPlaylistDetails.mock.calls.length).toBe(calls);
  });

  const watchLater = async (ids: string[]) => {
    settings.set("user_playlists", JSON.stringify([{ id: "watch-later", name: "Watch Later", tracks: ids.map(video) }]));
    await mount("watch-later");
  };
  const ids = () => latest.videos.map((item) => item.id);

  it("drops a video taken out of Watch Later elsewhere, and its count", async () => {
    await watchLater(["a", "b", "c"]);
    await act(async () => void (await removeVideoFromWatchLater("b")));
    await act(async () => undefined);
    expect(ids()).toEqual(["a", "c"]);
    expect(latest.meta?.videoCount).toBe(2);
  });

  it("shows a video saved to Watch Later elsewhere", async () => {
    await watchLater(["a"]);
    await act(async () => void (await addVideoToWatchLater(video("z"))));
    await act(async () => undefined);
    expect(ids()).toEqual(["z", "a"]);
  });

  it("keeps the order shown when only the stored order differs", async () => {
    await watchLater(["a", "b"]);
    act(() => latest.setVideos([video("b"), video("a")]));
    await act(async () => void (await updateStoredPlaylistTracks("watch-later", (tracks) => tracks)));
    await act(async () => undefined);
    expect(ids()).toEqual(["b", "a"]);
  });

  it("opens a downloaded playlist offline with its downloaded videos when network fails", async () => {
    useDownloadCollectionsLibraryStore.setState({
      loaded: true,
      loading: false,
      records: [
        {
          id: 42,
          kind: "playlist",
          collectionId: "PLoffline",
          title: "Roadtrip Mix",
          author: "Creator",
          thumbnailUrl: "https://example.test/pl.jpg",
          folderPath: "/downloads/roadtrip",
          coverUrl: "/local/pl.jpg",
          totalCount: 2,
          downloadedCount: 2,
          createdAt: "2026-12-30T00:00:00Z",
        },
      ],
    });
    useDownloadsLibraryStore.setState({
      loaded: true,
      loading: false,
      downloadedIds: new Set(["vid1", "vid2"]),
      records: [
        {
          id: 1,
          videoId: "vid1",
          title: "First Offline Video",
          author: "Creator",
          mediaKind: "video",
          filePath: "/downloads/vid1.mp4",
          thumbnailUrl: null,
          coverUrl: "/local/vid1.jpg",
          durationSeconds: 95,
          qualityLabel: "1080p",
          fileSizeBytes: 1000,
          collectionDbId: 42,
          createdAt: "2026-12-30T00:00:00Z",
          artistsJson: null,
          album: null,
          albumId: null,
          releaseDate: null,
          description: null,
          channelId: "UC1",
          container: "mp4",
          videoCodec: "h264",
          chaptersJson: null,
          sponsorblockJson: null,
        },
        {
          id: 2,
          videoId: "vid2",
          title: "Second Offline Video",
          author: "Creator",
          mediaKind: "video",
          filePath: "/downloads/vid2.mp4",
          thumbnailUrl: null,
          coverUrl: "/local/vid2.jpg",
          durationSeconds: 180,
          qualityLabel: "1080p",
          fileSizeBytes: 2000,
          collectionDbId: 42,
          createdAt: "2026-12-30T00:00:01Z",
          artistsJson: null,
          album: null,
          albumId: null,
          releaseDate: null,
          description: null,
          channelId: "UC1",
          container: "mp4",
          videoCodec: "h264",
          chaptersJson: null,
          sponsorblockJson: null,
        },
      ],
    });

    getPlaylistDetails.mockRejectedValueOnce(new Error("offline"));
    await mount("PLoffline");
    expect(latest.error).toBeNull();
    expect(latest.meta?.title).toBe("Roadtrip Mix");
    expect(latest.meta?.channelName).toBe("Creator");
    expect(latest.meta?.thumbnailUrl).toBe("/local/pl.jpg");
    expect(latest.videos.map((v) => v.id)).toEqual(["vid1", "vid2"]);
    expect(latest.hidesUnavailable).toBe(false);
  });

  it("skips the network call for a downloaded playlist when navigator.onLine is false", async () => {
    const onLineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      useDownloadCollectionsLibraryStore.setState({
        loaded: true,
        loading: false,
        records: [
          {
            id: 7,
            kind: "playlist",
            collectionId: "PLair",
            title: "Flight Videos",
            author: "Host",
            thumbnailUrl: null,
            folderPath: "/downloads/flight",
            coverUrl: null,
            totalCount: 1,
            downloadedCount: 1,
            createdAt: "2026-12-30T00:00:00Z",
          },
        ],
      });
      useDownloadsLibraryStore.setState({
        loaded: true,
        loading: false,
        downloadedIds: new Set(["fly1"]),
        records: [
          {
            id: 9,
            videoId: "fly1",
            title: "Flight Video 1",
            author: "Host",
            mediaKind: "video",
            filePath: "/downloads/fly1.mp4",
            thumbnailUrl: null,
            coverUrl: null,
            durationSeconds: 60,
            qualityLabel: "720p",
            fileSizeBytes: 500,
            collectionDbId: 7,
            createdAt: "2026-12-30T00:00:00Z",
            artistsJson: null,
            album: null,
            albumId: null,
            releaseDate: null,
            description: null,
            channelId: null,
            container: "mp4",
            videoCodec: "h264",
            chaptersJson: null,
            sponsorblockJson: null,
          },
        ],
      });
      await mount("PLair");
      expect(getPlaylistDetails).not.toHaveBeenCalled();
      expect(latest.error).toBeNull();
      expect(latest.videos.map((v) => v.id)).toEqual(["fly1"]);
    } finally {
      onLineSpy.mockRestore();
    }
  });
});
