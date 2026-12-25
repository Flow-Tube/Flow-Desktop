#!/usr/bin/env python3
"""What Flow for Android shows differently: its art icons, videos that play in Home's feed, and buttons
under a video that can be chosen and ordered.

Run from the repository root LAST, after ios-carplay.py. Every edit is an exact-text replacement and the
script stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-look-extras: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


def after(path, marker, added):
    replace(path, marker, marker + added)


# 1. The art icons join the picker's list.
ICONS = "src/lib/appIcons.ts"
after(ICONS, 'import type { StringKey } from "./i18n/index";\n', 'import { ART_ICONS } from "./iosArtIcons";\n')
after(ICONS, '  { id: "expressive_pill", name: "icon_name_expressive_pill" },\n', "  ...ART_ICONS,\n")

# 2. Home plays the video one stops on.
HOME = "src/pages/Home.tsx"
after(HOME, 'import { useScrollContainer, useScrollPageToTop } from "../lib/useScrollContainer";\n', 'import { useFeedAutoplay } from "../lib/feedAutoplay";\n')
after(HOME, "  const scrollContainer = useScrollContainer();\n", "  useFeedAutoplay(scrollContainer);\n")
CARD = "src/components/video/VideoCard.tsx"
after(CARD, "import { VideoHoverPreview } from './VideoHoverPreview';\n", "import { FeedAutoplayVideo } from './FeedAutoplayVideo';\n")
replace(CARD, "  const hoverPreview = isHovered && ", "  const canPreview = !isChannel && !isLiveVideo && !video.isUpcoming && !isLocalFile;\n  const hoverPreview = isHovered && ")
replace(
    CARD,
    "      clearTopEnd={variant === 'history' && Boolean(onRemoveFromHistory)}\n    />\n  ) : null;\n",
    "      clearTopEnd={variant === 'history' && Boolean(onRemoveFromHistory)}\n    />\n"
    "  ) : canPreview && IS_ADAPTIVE_LAYOUT ? <FeedAutoplayVideo videoId={video.id} /> : null;\n",
)

# 3. The buttons under a video.
META = "src/components/watch/WatchMetadata.tsx"
after(META, 'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n', 'import { ListenButton, MarkWatchedButton, WatchButtonRow } from "./WatchButtonRow";\n')
replace(
    META,
    '          <div className="flex h-10 items-center divide-x divide-outline-soft overflow-hidden rounded-full bg-surface-container-low">\n',
    "          <WatchButtonRow\n"
    "            buttons={{\n"
    "              like: (\n"
    '          <div className="flex h-10 items-center divide-x divide-outline-soft overflow-hidden rounded-full bg-surface-container-low">\n',
)
replace(
    META,
    "              <span>{dislikeLabel}</span>\n"
    "            </button>\n"
    "          </div>\n"
    "\n"
    "          <WatchNoteButton video={currentVideo} videoData={videoData} />\n"
    '          <Button variant="tonal" onClick={() => void shareVideo()}>\n',
    "              <span>{dislikeLabel}</span>\n"
    "            </button>\n"
    "          </div>\n"
    "              ),\n"
    "              listen: <ListenButton video={saveTarget} isLive={Boolean(currentVideo.isLive || videoData?.isLive)} />,\n"
    "              watched: <MarkWatchedButton video={saveTarget} />,\n"
    "              note: <WatchNoteButton video={currentVideo} videoData={videoData} />,\n"
    "              share: (\n"
    '          <Button variant="tonal" onClick={() => void shareVideo()}>\n',
)
replace(
    META,
    '            {getString("share")}\n          </Button>\n',
    '            {getString("share")}\n          </Button>\n              ),\n              save: (\n',
)
replace(
    META,
    '            {getString(isSaved ? "watch_saved" : "save")}\n          </Button>\n',
    '            {getString(isSaved ? "watch_saved" : "save")}\n          </Button>\n              ),\n              download: (\n',
)
replace(
    META,
    '            {getString(isDownloaded ? "downloaded" : "download")}\n          </Button>\n',
    '            {getString(isDownloaded ? "downloaded" : "download")}\n          </Button>\n              ),\n            }}\n          />\n',
)

# 4. The page's own bars go down with the tab bar while someone scrolls (src/lib/adaptive/dockedBars.ts).
BOTTOM = "bottom-[max(1.5rem,calc(max(var(--ios-tabbar-height,0px),var(--ios-mini-player-height,0px))+0.75rem))]"
for path, opening in (
    ("src/components/player/ContinueWatchingMini.tsx", '<div className="fixed '),
    ("src/components/playon/PlayingElsewhereBar.tsx", '<div ref={barRef} className="fixed '),
    ("src/components/playon/RemoteDock.tsx", '<div ref={barRef} className="fixed '),
):
    replace(path, opening + BOTTOM, opening.replace("className=", "data-docked-bar className=") + BOTTOM)
with open("src/App.css", "a", encoding="utf-8", newline="\n") as f:
    f.write(
        """
/* `transform` for the bars, whose `translate` centres them; `translate` for the video's frame, whose
   `transform` places it. The native tab bar takes as long (ios_glass/tab_bar.rs). */
[data-docked-bar] {
  --bars-drop: max(0px, calc(var(--ios-tabbar-height, 0px) - env(safe-area-inset-bottom, 0px)));
  transition: transform 320ms cubic-bezier(0.2, 0.9, 0.3, 1);
}
[data-flow-player-frame][data-docked-bar] {
  transition: translate 320ms cubic-bezier(0.2, 0.9, 0.3, 1);
}
html[data-bars-down] [data-docked-bar]:not([data-flow-player-frame]) {
  transform: translateY(var(--bars-drop));
}
html[data-bars-down] [data-flow-player-frame][data-docked-bar] {
  translate: 0 var(--bars-drop);
}
@media (prefers-reduced-motion: reduce) {
  [data-docked-bar] {
    transition: none !important;
  }
}
"""
    )
print("appended to src/App.css")

print("ios-look-extras: done")
