import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useNavigate, useSearchParams, type NavigateFunction } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { getMusicSearchSummary } from "./api/music";
import { searchVideos } from "./api/youtube";
import { DEFAULT_SEARCH_FILTER_STATE, withFilters } from "./searchFilterState";
import { SETTINGS } from "./settings/schema";
import { useCombinedSearch } from "./useCombinedSearch";
import { useInitialSearchFilters, useSearchFilterMemory } from "./useSearchFilterMemory";

vi.mock("./api/youtube", () => ({ searchVideos: vi.fn(async () => ({ items: [] })) }));
vi.mock("./api/music", () => ({ getMusicSearchSummary: vi.fn(async () => ({ summaries: [] })) }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("default search tab", () => {
  let host: HTMLDivElement;
  let root: Root;
  let navigate: NavigateFunction;

  function Results() {
    navigate = useNavigate();
    const [params] = useSearchParams();
    const query = params.get("q")!;
    const initialState = useInitialSearchFilters();
    const search = useCombinedSearch({ query, initialState, learn: false });
    useSearchFilterMemory(search, query);
    return search.filterType;
  }

  const open = (query: string, state?: unknown) => act(async () => {
    const initialEntries = [{ pathname: "/search", search: "?q=" + query, state }];
    root.render(createElement(MemoryRouter, { initialEntries }, createElement(Results)));
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    useAppSettingsStore.setState({ values: {} });
    host = document.createElement("div");
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it("starts on All without a preference", async () => {
    await open("birds");
    expect(host.textContent).toBe("all");
    expect(getMusicSearchSummary).toHaveBeenCalledWith("birds");
  });

  it("opens Videos without first requesting the All results", async () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.DEFAULT_SEARCH_TAB]: "videos" } });
    await open("trees");
    expect(host.textContent).toBe("videos");
    expect(searchVideos).toHaveBeenCalledTimes(1);
    expect(getMusicSearchSummary).not.toHaveBeenCalled();
  });

  it("respects saved filters and Back, but starts the next fresh query on the preferred tab", async () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.DEFAULT_SEARCH_TAB]: "videos" } });
    await open("rivers", withFilters(null, { ...DEFAULT_SEARCH_FILTER_STATE, category: "channels" }));
    expect(host.textContent).toBe("channels");
    await act(async () => { await navigate("/search?q=oceans"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(host.textContent).toBe("videos");
    expect(vi.mocked(searchVideos).mock.calls.map(([request]) => request.query)).toEqual(["rivers", "oceans"]);
    await act(async () => { await navigate(-1); });
    expect(host.textContent).toBe("channels");
  });

  it("falls back to All when the preferred tab is hidden", async () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.DEFAULT_SEARCH_TAB]: "shorts", [SETTINGS.SHORTS_CONTENT_ENABLED]: "false" } });
    await open("stars");
    expect(host.textContent).toBe("all");
  });
});
