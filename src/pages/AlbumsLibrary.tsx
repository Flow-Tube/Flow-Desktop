import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Disc3, LayoutGrid, List, Plus } from "lucide-react";
import { getString, type StringKey } from "../lib/i18n/index";
import { Button } from "../components/ui/Button";
import { Select } from "../components/ui/Select";
import { SearchInput } from "../components/ui/SearchInput";
import { CategoryChips } from "../components/layout/CategoryChips";
import { MusicItemCard } from "../components/music/MusicItemCard";
import { MusicArtwork } from "../components/music/MusicArtwork";
import { OpenPlaylistFileButton } from "../components/playlist/OpenPlaylistFileButton";
import { loadPlaylistViewMode, savePlaylistViewMode, type PlaylistViewMode } from "../lib/playlistCardLook";
import { useGridStyle } from "../lib/useGridColumns";
import { PLAYLIST_NAME_MAX_LENGTH } from "../lib/playlistNameLimit";
import { useSingleFlight } from "../lib/useSingleFlight";
import {
  albumDetailPath,
  storedAlbumToItem,
  useAlbumLibraryStore,
  type StoredAlbum,
} from "../store/useAlbumLibraryStore";

type AlbumFilter = "All" | "Owned" | "Saved";
type AlbumSort = "Recently Added" | "Oldest" | "A-Z";

const FILTERS: AlbumFilter[] = ["All", "Owned", "Saved"];
const FILTER_LABELS: Record<AlbumFilter, StringKey> = { All: "home_chip_all", Owned: "ios_filter_owned", Saved: "watch_saved" };
const SORTS: AlbumSort[] = ["Recently Added", "Oldest", "A-Z"];
const SORT_LABELS: Record<AlbumSort, StringKey> = { "Recently Added": "playlists_sort_newest", Oldest: "playlists_sort_oldest", "A-Z": "playlists_sort_name" };

const albumTimestamp = (album: StoredAlbum): number => {
  if (album.createdAt) {
    const ts = Date.parse(album.createdAt);
    if (!Number.isNaN(ts)) return ts;
  }
  const idTs = album.id.match(/\d+$/)?.[0];
  return idTs ? Number(idTs) : 0;
};

export const AlbumsLibrary: React.FC = () => {
  const gridStyle = useGridStyle({ density: "dense", gapRem: 1.5 });
  const navigate = useNavigate();
  const albums = useAlbumLibraryStore((s) => s.albums);
  const loaded = useAlbumLibraryStore((s) => s.loaded);
  const load = useAlbumLibraryStore((s) => s.load);
  const createAlbum = useAlbumLibraryStore((s) => s.createAlbum);

  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<AlbumFilter>("All");
  const [sort, setSort] = useState<AlbumSort>("Recently Added");
  const [viewMode, setViewMode] = useState<PlaylistViewMode>(() => loadPlaylistViewMode("music"));
  const [showCreateModal, setShowCreateModal] = useState(false);

  const handleViewChange = (next: PlaylistViewMode) => {
    setViewMode(next);
    savePlaylistViewMode("music", next);
  };
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [isCreating, createOnce] = useSingleFlight();

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  const visibleAlbums = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return albums
      .filter((album) => {
        const matchesFilter = filter === "All" || album.source === filter;
        const matchesSearch =
          !query ||
          [album.title, ...(album.artists?.map((artist) => artist.name) ?? [])].some(
            (value) => value?.toLowerCase().includes(query),
          );
        return matchesFilter && matchesSearch;
      })
      .sort((a, b) => {
        if (sort === "A-Z") return a.title.localeCompare(b.title);
        const at = albumTimestamp(a);
        const bt = albumTimestamp(b);
        return sort === "Oldest" ? at - bt : bt - at;
      });
  }, [albums, filter, searchQuery, sort]);

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    if (!newName.trim()) return;
    void createOnce(async () => {
      const album = await createAlbum(newName, newDesc);
      setNewName("");
      setNewDesc("");
      setShowCreateModal(false);
      navigate(albumDetailPath(album));
    });
  };

  return (
    <div className="flex-1 overflow-y-auto px-8 py-6">
      <div className="space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">
              {getString("albums_title")}
            </h1>
            <p className="mt-1 text-sm text-chrome-neutral-400">
              {getString("albums_library_subtitle")}
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <SearchInput
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={getString("albums_library_search")}
              containerClassName="w-full sm:w-72"
            />
            <OpenPlaylistFileButton />
            <Button onClick={() => setShowCreateModal(true)} className="shrink-0">
              <Plus size={16} />
              {getString("albums_create")}
            </Button>
          </div>
        </div>

        <div className="mt-6 mb-6 flex flex-col gap-4 md:flex-row md:items-center">
          <Select
            value={sort}
            onChange={(value) => setSort(value as AlbumSort)}
            options={SORTS.map((s) => ({ value: s, label: getString(SORT_LABELS[s]) }))}
            className="w-full md:w-52"
          />

          <CategoryChips
            categories={FILTERS}
            labelOf={(category) => getString(FILTER_LABELS[category as AlbumFilter])}
            activeCategory={filter}
            onCategoryChange={(category) => {
              if (FILTERS.includes(category as AlbumFilter)) {
                setFilter(category as AlbumFilter);
              }
            }}
            sticky={false}
            className="py-0"
          />

          <div className="ms-auto inline-flex shrink-0 items-center rounded-xl bg-surface-container-low p-1" role="group" aria-label={getString("ios_playlist_view_toggle")}>
            <button
              type="button"
              aria-pressed={viewMode === "grid"}
              aria-label={getString("ios_view_grid")}
              onClick={() => handleViewChange("grid")}
              className={`rounded-lg p-1.5 transition-colors ${viewMode === "grid" ? "bg-primary text-on-primary" : "text-chrome-neutral-400 hover:text-chrome-neutral-100"}`}
            >
              <LayoutGrid size={16} />
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              aria-label={getString("ios_view_list")}
              onClick={() => handleViewChange("list")}
              className={`rounded-lg p-1.5 transition-colors ${viewMode === "list" ? "bg-primary text-on-primary" : "text-chrome-neutral-400 hover:text-chrome-neutral-100"}`}
            >
              <List size={16} />
            </button>
          </div>
        </div>

        {albums.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-chrome-neutral-800 bg-surface-container-low p-8 py-24 text-center">
            <Disc3 className="mb-4 text-chrome-neutral-600" size={48} />
            <h3 className="font-medium text-chrome-neutral-200">
              {getString("albums_library_empty_title")}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-chrome-neutral-500">
              {getString("albums_library_empty_body")}
            </p>
          </div>
        ) : visibleAlbums.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-chrome-neutral-800 bg-surface-container-low p-8 py-20 text-center">
            <Disc3 className="mb-4 text-chrome-neutral-600" size={44} />
            <h3 className="font-medium text-chrome-neutral-200">
              {getString("albums_no_match_title")}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-chrome-neutral-500">
              {getString("albums_no_match_body")}
            </p>
          </div>
        ) : viewMode === "list" ? (
          <div className="flex flex-col gap-2.5">
            {visibleAlbums.map((album) => {
              const item = storedAlbumToItem(album);
              return (
                <button
                  key={album.id}
                  type="button"
                  onClick={() => navigate(albumDetailPath(album))}
                  className="flex w-full items-center gap-3.5 rounded-xl bg-surface-container-low p-2.5 text-start transition-colors hover:bg-surface-container"
                >
                  <MusicArtwork src={item.thumbnail} alt={item.title} className="h-14 w-14 shrink-0 rounded-lg" />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-sm font-semibold text-chrome-neutral-100">
                      {item.title}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-chrome-neutral-400">
                      {album.artists?.map((a) => a.name).join(", ") || `${album.tracks?.length ?? 0}`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flow-grid gap-y-6" style={gridStyle}>
            {visibleAlbums.map((album) => (
              <MusicItemCard
                key={album.id}
                variant="album"
                item={storedAlbumToItem(album)}
                fill
                onOpen={() => navigate(albumDetailPath(album))}
                onPlay={() => navigate(albumDetailPath(album))}
              />
            ))}
          </div>
        )}
      </div>

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-chrome-neutral-950/80 p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-sm space-y-4 rounded-2xl border border-outline-soft bg-surface-container p-6"
          >
            <h3 className="text-lg font-medium text-chrome-neutral-100">
              {getString("albums_create_title")}
            </h3>

            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
                {getString("albums_name_label")}
              </label>
              <input
                type="text"
                required
                maxLength={PLAYLIST_NAME_MAX_LENGTH}
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder={getString("albums_name_placeholder")}
                className="w-full rounded-lg border border-chrome-neutral-800 bg-surface-container-low px-4 py-2.5 text-sm font-medium text-chrome-neutral-100 outline-none transition-colors placeholder:text-chrome-neutral-500 focus:border-chrome-neutral-700"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
                {getString("albums_desc_label")}
              </label>
              <textarea
                value={newDesc}
                onChange={(event) => setNewDesc(event.target.value)}
                placeholder={getString("albums_desc_placeholder")}
                rows={3}
                className="w-full resize-none rounded-lg border border-chrome-neutral-800 bg-surface-container-low px-4 py-2.5 text-sm font-medium text-chrome-neutral-100 outline-none transition-colors placeholder:text-chrome-neutral-500 focus:border-chrome-neutral-700"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowCreateModal(false)}>
                {getString("cancel")}
              </Button>
              <Button type="submit" disabled={isCreating}>{getString("albums_create")}</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default AlbumsLibrary;
