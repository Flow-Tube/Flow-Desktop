#!/usr/bin/env python3
"""Give the floating mini player Flow for Android's short list of controls.

Run from the repository root after `ios-mini-player.py` (and the other layout scripts).

On iPhone and iPad only (desktop keeps its mini player): play and pause, close, previous,
background play and next. Tapping the video brings the player back, so there is no expand button.
The new controls are in src/components/player/AdaptiveMiniControls.tsx.

If Player.tsx or GlobalVideoPlayer.tsx has changed so an edit no longer matches, that file's group
is skipped with a warning and the build carries on (the old controls simply stay).
"""

PLAYER = "src/components/player/Player.tsx"
PLAYER_EDITS = [
    (
        'import { MiniPlayerControls } from "./MiniPlayerControls";\n',
        'import { MiniPlayerControls } from "./MiniPlayerControls";\n'
        'import { AdaptiveMiniControls } from "./AdaptiveMiniControls";\n'
        'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n',
    ),
    (
        "      {isPipMode ? (\n        <MiniPlayerControls\n",
        "      {isPipMode ? (\n"
        "        IS_ADAPTIVE_LAYOUT ? (\n"
        "          <AdaptiveMiniControls\n"
        "            containerRef={containerRef}\n"
        "            isPlaying={isPlaying}\n"
        "            isLive={isLive}\n"
        "            togglePlay={togglePlay}\n"
        "          />\n"
        "        ) : (\n"
        "        <MiniPlayerControls\n",
    ),
    (
        "          showNextPrevControls={miniPlayerShowNextPrevControls}\n        />\n      ) : (\n",
        "          showNextPrevControls={miniPlayerShowNextPrevControls}\n        />\n        )\n      ) : (\n",
    ),
]

FLOATING = "src/components/watch/GlobalVideoPlayer.tsx"
FLOATING_IMPORT = (
    'import { GripHorizontal, Maximize2, X } from "lucide-react";\n',
    'import { GripHorizontal, Maximize2, X } from "lucide-react";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n',
)
FLOATING_EDITS = [
    (
        "        {isFloating && (\n          <>\n            <div\n"
        "              className={`pointer-events-none absolute left-2 top-2",
        "        {isFloating && !IS_ADAPTIVE_LAYOUT && (\n          <>\n            <div\n"
        "              className={`pointer-events-none absolute left-2 top-2",
    ),
]


def apply(rel, edits, what, optional_import=None):
    try:
        with open(rel, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        print(f"ios-mini-controls: SKIPPED {what}: {rel} not found")
        return
    plan = list(edits)
    if optional_import is not None and "IS_ADAPTIVE_LAYOUT" not in text:
        plan.insert(0, optional_import)
    for old, _ in plan:
        if text.count(old) != 1:
            print(f"ios-mini-controls: SKIPPED {what}: snippet not found once in {rel}:\n{old[:130]}")
            return
    for old, new in plan:
        text = text.replace(old, new)
    with open(rel, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print(f"patched {rel} ({what})")


apply(PLAYER, PLAYER_EDITS, "mini player controls")
apply(FLOATING, FLOATING_EDITS, "drag handle and expand button", optional_import=FLOATING_IMPORT)
print("ios-mini-controls: done")
