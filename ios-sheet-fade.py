#!/usr/bin/env python3
"""Fade the Watch page while the player is dragged down into the mini player, as on Android.

Run from the repository root after `ios-adaptive.py`. If `playerSheet.ts` or the Watch page has
changed so that an edit no longer matches, that group is skipped with a warning and the build
carries on.
"""


def replace_group(rel, edits, what):
    try:
        with open(rel, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        print(f"ios-sheet-fade: SKIPPED {what}: {rel} not found")
        return
    plan = []
    for old, new in edits:
        candidates = old if isinstance(old, tuple) else (old,)
        hits = [c for c in candidates if text.count(c) == 1]
        if not hits:
            print(f"ios-sheet-fade: SKIPPED {what}: snippet not found once in {rel}:\n{candidates[0][:120]}")
            return
        plan.append((hits[0], new(hits[0]) if callable(new) else new))
    for old, new in plan:
        text = text.replace(old, new)
    with open(rel, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print(f"patched {rel} ({what})")


replace_group(
    "src/components/watch/WatchLayout.tsx",
    [
        (
            # Upstream's page wrapper has dropped `pb-32` and later `min-h-screen`; every spelling is accepted.
            (
                '    <div className="bg-background text-chrome-neutral-100">\n',
                '    <div className="min-h-screen bg-background text-chrome-neutral-100">\n',
                '    <div className="min-h-screen bg-background pb-32 text-chrome-neutral-100">\n',
            ),
            lambda matched: matched.replace("<div ", "<div data-flow-watch-body ", 1),
        ),
    ],
    "watch page fade target",
)
replace_group(
    "src/lib/playerSheet.ts",
    [
        (
            'import type { FrameBox } from "./theaterGlide";\n',
            'import type { FrameBox } from "./theaterGlide";\n'
            'import { animateSheetBodyFade, applySheetBodyFade, clearSheetBodyFade } from "./adaptive/sheetBodyFade";\n',
        ),
        (
            '    frame.removeAttribute(SHEET_ATTR);\n    document.body.removeAttribute(SHEET_SETTLING_ATTR);\n',
            '    frame.removeAttribute(SHEET_ATTR);\n    document.body.removeAttribute(SHEET_SETTLING_ATTR);\n    clearSheetBodyFade();\n',
        ),
        (
            '    const animation = frame.animate(keyframes, { duration: durationMs, easing: "linear" });\n',
            '    const animation = frame.animate(keyframes, { duration: durationMs, easing: "linear" });\n'
            '    if (to.action === "minimize") animateSheetBodyFade(values, durationMs);\n',
        ),
        (
            "        progress = 0;\n        box = origin;\n        radius = originRadius;\n      }\n      write();\n",
            "        progress = 0;\n        box = origin;\n        radius = originRadius;\n      }\n      write();\n"
            '      applySheetBodyFade(target && target === down && target.action === "minimize" ? progress : 0);\n',
        ),
    ],
    "player sheet page fade",
)

print("ios-sheet-fade: done")
