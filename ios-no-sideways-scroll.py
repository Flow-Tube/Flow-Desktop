#!/usr/bin/env python3
"""Stop the app's pages from panning sideways on iPhone and iPad.

Run from the repository root after the other layout scripts.

Cause: the routed pages scroll inside <main class="overflow-y-auto">. CSS turns a scroll container's
other axis from `visible` into `auto` as soon as one axis scrolls, so anything that pokes a few
pixels past the edge makes the whole page pan sideways as well as up and down. On Home it was the
"next" arrow on the Continue Watching and Shorts shelves, which hangs 16 px past the right edge.

Fix, in two parts, both only where the adaptive layouts run:
  1. the page scroller never scrolls sideways (the shelves still scroll inside themselves);
  2. the shelves' mouse arrows are hidden on touch screens, where you swipe instead, as on Android.

If PageWrapper.tsx has changed so the line no longer matches, that part is skipped with a warning.
"""

PAGE = "src/components/layout/PageWrapper.tsx"
# Upstream's scroller class is "flex-1 overflow-y-auto", plus "pb-app-chrome" since it started
# clearing the bars docked at the bottom. Whichever is there is kept.
SPELLINGS = ("flex-1 overflow-y-auto pb-app-chrome", "flex-1 overflow-y-auto")


def line(classes):
    return f'              : "{classes}"\n'


def patched(classes):
    return (
        "              : IS_ADAPTIVE_LAYOUT\n"
        f'                ? "{classes} overflow-x-hidden"\n'
        f'                : "{classes}"\n'
    )


try:
    with open(PAGE, encoding="utf-8") as f:
        text = f.read()
    found = [c for c in SPELLINGS if text.count(line(c)) == 1]
    if not found or "IS_ADAPTIVE_LAYOUT" not in text:
        print(f"ios-no-sideways-scroll: SKIPPED page scroller: snippet not found once in {PAGE}")
    else:
        with open(PAGE, "w", encoding="utf-8", newline="\n") as f:
            f.write(text.replace(line(found[0]), patched(found[0])))
        print(f"patched {PAGE}")
except OSError:
    print(f"ios-no-sideways-scroll: SKIPPED page scroller: {PAGE} not found")

CHIP_ROW = "src/components/ui/ChipRow.tsx"
try:
    with open(CHIP_ROW, encoding="utf-8") as f:
        chip_text = f.read()
    chip_old = '    <div className="relative min-w-0 flex-1">\n'
    chip_new = '    <div data-chip-row="" className="relative min-w-0 flex-1">\n'
    if chip_text.count(chip_old) == 1:
        with open(CHIP_ROW, "w", encoding="utf-8", newline="\n") as f:
            f.write(chip_text.replace(chip_old, chip_new))
        print(f"patched {CHIP_ROW}")
    else:
        print(f"ios-no-sideways-scroll: SKIPPED chip row: snippet not found once in {CHIP_ROW}")
except OSError:
    print(f"ios-no-sideways-scroll: SKIPPED chip row: {CHIP_ROW} not found")

with open("src/App.css", "a", encoding="utf-8", newline="\n") as css:
    css.write(
        "\n/* Touch screens swipe their shelves and chip rows; the mouse arrows hang over or past the edge. */\n"
        "@media (hover: none) {\n"
        '  [class~="group/shelfnav"] > button,\n'
        "  [data-chip-row] > button {\n"
        "    display: none !important;\n"
        "  }\n"
        "  [data-chip-row] > div {\n"
        "    mask-image: none !important;\n"
        "    -webkit-mask-image: none !important;\n"
        "  }\n"
        "}\n"
    )
print("patched src/App.css")
print("ios-no-sideways-scroll: done")
