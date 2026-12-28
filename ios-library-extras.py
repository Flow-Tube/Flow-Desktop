#!/usr/bin/env python3
"""Library features Flow for Android has and Flow Desktop does not: unfinished videos in History, comments
kept on the device, playlists merged into one or with a cover of their own, and members-only videos hidden.

Run from the repository root AFTER ios-settings.py and ios-liquid-glass.py. Every edit is an exact-text
replacement and the script stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-library-extras: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


def after(path, marker, added):
    replace(path, marker, marker + added)


# 1. History: every video stopped partway through.
FILTER = "src/lib/historyFilter.ts"
replace(
    FILTER,
    'export type HistoryFilter = "all" | "videos" | "shorts" | "music";\n',
    'export type HistoryFilter = "all" | "unfinished" | "videos" | "shorts" | "music";\n'
    "\n"
    "/** From here on a video counts as seen, as on Home's Continue watching. */\n"
    "const FINISHED_FRACTION = 0.9;\n"
    "\n"
    "const watchedFraction = (record: WatchHistoryRecord) =>\n"
    "  record.totalDurationSeconds ? record.watchDurationSeconds / record.totalDurationSeconds : 0;\n",
)
replace(
    FILTER,
    '    case "videos":\n',
    '    case "unfinished":\n'
    "      return !record.isMusic && !record.isShort && watchedFraction(record) > 0 && watchedFraction(record) < FINISHED_FRACTION;\n"
    '    case "videos":\n',
)
after(
    "src/pages/History.tsx",
    '      { key: "all" as const, label: getString("history_filter_all") },\n',
    '      { key: "unfinished" as const, label: getString("ios_history_unfinished") },\n',
)

# 2. Comments: the thumb keeps one on this device, a chip lists the ones kept here, a page all of them.
ITEM = "src/components/watch/CommentItem.tsx"
replace(ITEM, 'import { Heart, Pin, ThumbsUp } from "lucide-react";\n', 'import { Heart, Pin } from "lucide-react";\n')
after(
    ITEM,
    'import { CommentTranslation } from "../iosSettings/TranslateControls";\n',
    'import { CommentSaveButton } from "./SavedComments";\n',
)
replace(
    ITEM,
    "        {(likes || comment.isHearted) && (\n",
    "        {(\n",
)
replace(
    ITEM,
    "            {likes && (\n"
    '              <span className="flex items-center gap-1">\n'
    "                <ThumbsUp size={reply ? 10 : 12} /> {likes}\n"
    "              </span>\n"
    "            )}\n",
    "            <CommentSaveButton comment={comment} likes={likes} small={reply} />\n",
)
SECTION = "src/components/watch/CommentsSection.tsx"
after(
    SECTION,
    'import { CommentSearchTerms } from "./commentSearchTerms";\n',
    'import { CommentTargetContext, SavedCommentsHere, useCommentTarget } from "./SavedComments";\n',
)
after(
    SECTION,
    "  const thread = useVideoComments(videoId, { short, postId, postCommentParams });\n",
    "  const target = useCommentTarget(videoId, short, postId);\n",
)
replace(
    SECTION,
    '    <div className={fill ? "flex h-full flex-col gap-4" : "space-y-6 pt-4"}>\n',
    "    <CommentTargetContext.Provider value={target}>\n"
    '    <div className={fill ? "flex h-full flex-col gap-4" : "space-y-6 pt-4"}>\n',
)
replace(
    SECTION,
    "      {oldestNote && ",
    "      <SavedCommentsHere />\n\n      {oldestNote && ",
)
replace(
    SECTION,
    "    </div>\n  );\n}\n\nexport default CommentsSection;\n",
    "    </div>\n    </CommentTargetContext.Provider>\n  );\n}\n\nexport default CommentsSection;\n",
)

APP = "src/App.tsx"
after(APP, 'const Notes = lazy(() => import("./pages/Notes"));\n', 'const SavedComments = lazy(() => import("./pages/SavedComments"));\n')
replace(
    APP,
    '          <Route path="notes" element={\n',
    '          <Route path="saved-comments" element={<SavedComments />} />\n'
    '          <Route path="notes" element={\n',
)
LIBRARY = "src/pages/LibraryPage.tsx"
replace(LIBRARY, "Sparkles, StickyNote, ThumbsUp }", "MessageSquareText, Sparkles, StickyNote, ThumbsUp }")
after(
    LIBRARY,
    '    { to: "/notes", icon: StickyNote, label: getString("notes_title") },\n',
    '    { to: "/saved-comments", icon: MessageSquareText, label: getString("ios_saved_comments") },\n',
)

# 3. Playlists: several merged into one, and a cover of their own that adding videos leaves alone.
STORED = "src/lib/playlistLibrary.ts"
after(STORED, "  thumbnailUrl?: string | null;\n  videoCountText?: string | null;\n  videoCount?: number | null;\n", "  /** The cover was picked by hand, so it no longer follows the first video. */\n  customCover?: boolean;\n")
replace(
    STORED,
    "    thumbnailUrl: nextTracks[0]?.thumbnailUrl ?? current.thumbnailUrl ?? null,\n",
    "    thumbnailUrl: current.customCover ? current.thumbnailUrl : nextTracks[0]?.thumbnailUrl ?? current.thumbnailUrl ?? null,\n",
)
PLAYLISTS = "src/pages/Playlists.tsx"
after(
    PLAYLISTS,
    'import { OpenPlaylistFileButton } from "../components/playlist/OpenPlaylistFileButton";\n',
    'import { MergePlaylistsButton } from "../components/playlist/MergePlaylistsButton";\n',
)
after(PLAYLISTS, "              <OpenPlaylistFileButton />\n", "              <MergePlaylistsButton playlists={playlists} />\n")
DETAILS = "src/pages/PlaylistDetailsPage.tsx"
after(
    DETAILS,
    'import { PlaylistFormDialog } from "../components/playlist/PlaylistFormDialog";\n',
    'import { PlaylistCoverDialog } from "../components/playlist/PlaylistCoverDialog";\n',
)
replace(
    DETAILS,
    "  const heroThumbnailUrl = leadVideo?.thumbnailUrl ?? meta?.thumbnailUrl ?? null;\n",
    "  const [recoveredCover, setRecoveredCover] = useState<typeof storedPlaylist>(null);\n"
    "  const [pickingCover, setPickingCover] = useState(false);\n"
    "  const covered = recoveredCover?.id === storedPlaylist?.id ? recoveredCover : storedPlaylist;\n"
    "  const ownCover = covered?.customCover ? covered.thumbnailUrl ?? null : null;\n"
    "  const heroThumbnailUrl = ownCover ?? leadVideo?.thumbnailUrl ?? meta?.thumbnailUrl ?? null;\n",
)
replace(DETAILS, "            heroVideoId={leadVideo?.id}\n", "            heroVideoId={ownCover ? null : leadVideo?.id}\n            onPickCover={covered && isOwned ? () => setPickingCover(true) : undefined}\n")
replace(
    DETAILS,
    "      {editing && (\n        <PlaylistFormDialog\n",
    "      {pickingCover && covered && (\n"
    "        <PlaylistCoverDialog playlist={{ ...covered, tracks: videos }} onChanged={setRecoveredCover} onClose={() => setPickingCover(false)} />\n"
    "      )}\n"
    "      {editing && (\n        <PlaylistFormDialog\n",
)
HEADER = "src/components/playlist/PlaylistAmbientHeader.tsx"
replace(HEADER, "  Download,\n  Link2,\n", "  Download,\n  Image as ImageIcon,\n  Link2,\n")
replace(HEADER, "  onEdit?: () => void;\n", "  onEdit?: () => void;\n  onPickCover?: () => void;\n")
replace(HEADER, "  onEdit,\n  onAddAll,\n", "  onEdit,\n  onPickCover,\n  onAddAll,\n")
replace(
    HEADER,
    '      className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-sm transition-colors ${\n',
    '      className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-start text-sm transition-colors ${\n',
)
replace(
    HEADER,
    "              {canAddToQueue && (\n",
    "              {onPickCover && (\n"
    "                <PlaylistMenuItem\n"
    "                  icon={<ImageIcon size={16} />}\n"
    '                  label={getString("ios_playlist_cover")}\n'
    "                  onClick={() => runAction(onPickCover)}\n"
    "                />\n"
    "              )}\n"
    "              {canAddToQueue && (\n",
)

# 4. Members-only videos leave the feeds, search and suggestions.
FEED = "src/store/useFeedActionsStore.ts"
replace(
    FEED,
    "  const activeSuppressed = useMemo(() => activeSuppressedChannels(suppressed), [suppressed]);\n  return useCallback(\n",
    '  const hideMembersOnly = useAppSettingsStore((state) => state.values[SETTINGS.HIDE_MEMBERS_ONLY] === "true");\n'
    "  const activeSuppressed = useMemo(() => activeSuppressedChannels(suppressed), [suppressed]);\n  return useCallback(\n",
)
replace(
    FEED,
    "      if (hideBlocked && matchBlockedKeyword(video, keywords)) return true;\n",
    "      if (hideMembersOnly && video.isMembersOnly) return true;\n"
    "      if (hideBlocked && matchBlockedKeyword(video, keywords)) return true;\n",
)
replace(
    FEED,
    "    [dismissed, blocked, activeSuppressed, watched, hideWatched, hideBlocked, keywords, aiMatcher],\n",
    "    [dismissed, blocked, activeSuppressed, watched, hideWatched, hideMembersOnly, hideBlocked, keywords, aiMatcher],\n",
)

print("ios-library-extras: done")
