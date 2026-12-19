#!/usr/bin/env python3
"""Make the mini player land in its corner when it is minimized from the Watch page.

Run from the repository root after `ios-mini-player.py`.

Cause: `useMiniPlayerDrag` works out the mini player's resting place from the frame's size at that
moment. Minimizing from the Watch page the frame is still the size of the video (or part of the way
down to the mini size) when the place is worked out, so a bottom-right corner calculated for a
616 px wide frame leaves the 420 px mini player 196 px short of the right edge: it ends up
somewhere that is not a corner.

Fix: on the adaptive layouts the mini player's size is its own (the same width setting the sheet
animation aims for), never whatever size the frame happens to be at the time.

If useMiniPlayerDrag.ts has changed so the line no longer matches, this is skipped with a warning.
"""

REL = "src/lib/useMiniPlayerDrag.ts"
IMPORT_OLD = "  adaptiveMiniBounds,\n"
IMPORT_NEW = "  adaptiveMiniBounds,\n  adaptiveMiniWidthPx,\n"
OLD = "  const getPlayerDimensions = () => {\n    const frame = frameRef.current;\n"
NEW = (
    "  const getPlayerDimensions = () => {\n"
    "    if (IS_ADAPTIVE_LAYOUT) {\n"
    "      // The mini player's own size, never the frame's size at the time: while the frame is still\n"
    "      // growing or shrinking into place a corner worked out from it is not the corner.\n"
    "      const width = adaptiveMiniWidthPx(miniPlayerSize, window.innerWidth, window.innerHeight);\n"
    "      return { width, height: (width * 9) / 16 };\n"
    "    }\n"
    "    const frame = frameRef.current;\n"
)

try:
    with open(REL, encoding="utf-8") as f:
        text = f.read()
except OSError:
    print(f"ios-mini-player-size: SKIPPED: {REL} not found")
else:
    if "IS_ADAPTIVE_LAYOUT" not in text:
        print(f"ios-mini-player-size: SKIPPED: {REL} does not use IS_ADAPTIVE_LAYOUT (ios-mini-player.py did not run?)")
    elif text.count(OLD) != 1 or text.count(IMPORT_OLD) != 1:
        print(f"ios-mini-player-size: SKIPPED: snippet not found once in {REL}")
    else:
        text = text.replace(IMPORT_OLD, IMPORT_NEW).replace(OLD, NEW)
        with open(REL, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        print(f"patched {REL}")

# Also size the floating frame itself with `adaptiveMiniWidthPx` on phones/tablets, updating on
# rotation so the mini player is compact (~212 px on iPhone portrait instead of 92% of the screen).
GVP = "src/components/watch/GlobalVideoPlayer.tsx"
GVP_EDITS = [
    (
        'import { miniPlayerWidthPx } from "../../lib/miniPlayerSize";\n',
        'import { miniPlayerWidthPx } from "../../lib/miniPlayerSize";\n'
        'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n'
        'import { adaptiveMiniWidthPx } from "../../lib/adaptive/miniPlayerCorner";\n'
        'import { useWindowSize } from "../../lib/adaptive/useWindowSizeClass";\n',
    ),
    (
        "  const miniPlayerSize = useAppSettingsStore((state) => state.values[SETTINGS.MINI_PLAYER_SIZE]);\n",
        "  const miniPlayerSize = useAppSettingsStore((state) => state.values[SETTINGS.MINI_PLAYER_SIZE]);\n"
        "  const { width: viewportW, height: viewportH } = useWindowSize();\n",
    ),
    (
        '        width: `min(${miniPlayerWidthPx(miniPlayerSize)}px, calc(100vw - 32px))`,\n',
        '        width: IS_ADAPTIVE_LAYOUT\n'
        '          ? `${adaptiveMiniWidthPx(miniPlayerSize, viewportW, viewportH)}px`\n'
        '          : `min(${miniPlayerWidthPx(miniPlayerSize)}px, calc(100vw - 32px))`,\n',
    ),
    (
        "  }, [isFloating, isVideoFullscreen, miniPlayerSize, slotBounds]);\n",
        "  }, [isFloating, isVideoFullscreen, miniPlayerSize, slotBounds, viewportW, viewportH]);\n",
    ),
]
try:
    with open(GVP, encoding="utf-8") as f:
        gvp_text = f.read()
except OSError:
    print(f"ios-mini-player-size: SKIPPED: {GVP} not found")
else:
    if all(gvp_text.count(old) == 1 for old, _ in GVP_EDITS):
        for old, new in GVP_EDITS:
            gvp_text = gvp_text.replace(old, new)
        with open(GVP, "w", encoding="utf-8", newline="\n") as f:
            f.write(gvp_text)
        print(f"patched {GVP}")
    else:
        print(f"ios-mini-player-size: SKIPPED: snippet not found once in {GVP}")

print("ios-mini-player-size: done")
