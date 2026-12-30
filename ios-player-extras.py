#!/usr/bin/env python3
"""Player features Flow for Android has and Flow Desktop does not: SponsorBlock that starts with skipping
off, DeArrow for titles only, and fine scrubbing.

Run from the repository root AFTER ios-settings.py, which adds their settings. Every edit is an exact-text
replacement and the script stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-player-extras: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


def after(path, marker, added):
    replace(path, marker, marker + added)


# 1. SponsorBlock: the player asks for this video, not for the setting alone.
PLAYER = "src/components/player/Player.tsx"
after(
    PLAYER,
    'import { SponsorBlockTracker, skipReachesEnd } from "../../lib/sponsorBlockPolicy";\n',
    'import { useSponsorBlockActive } from "../../lib/sponsorBlockPerVideo";\n',
)
replace(
    PLAYER,
    "  const { sponsorBlockEnabled, sponsorBlockActions, incrementStats, loadSettings } = useSettingsStore(\n"
    "    useShallow((state) => ({\n"
    "      sponsorBlockEnabled: state.sponsorBlockEnabled,\n",
    "  const sponsorBlockEnabled = useSponsorBlockActive();\n"
    "  const { sponsorBlockActions, incrementStats, loadSettings } = useSettingsStore(\n"
    "    useShallow((state) => ({\n",
)
CONTROLS = "src/components/player/FlowPlayerControls.tsx"
after(
    CONTROLS,
    'import { SponsorBlockIcon } from "../ui/SponsorBlockIcon";\n',
    'import { setSponsorBlockActive, useSponsorBlockActive } from "../../lib/sponsorBlockPerVideo";\n'
    'import { FineScrubPull, useFineScrubStore } from "../../lib/fineScrub";\n'
    'import { FineScrubStrip } from "./FineScrubStrip";\n',
)
replace(
    CONTROLS,
    "  const { sponsorBlockColors, sponsorBlockActions, sponsorBlockEnabled, sbSubmitEnabled } = useSettingsStore(\n",
    "  const sponsorBlockEnabled = useSponsorBlockActive();\n"
    "  const { sponsorBlockColors, sponsorBlockActions, sbSubmitEnabled } = useSettingsStore(\n",
)
replace(CONTROLS, "      sponsorBlockEnabled: state.sponsorBlockEnabled,\n", "")
replace(
    CONTROLS,
    "              onClick={() => void useSettingsStore.getState().setSponsorBlockEnabled(!sponsorBlockEnabled)}\n",
    "              onClick={() => setSponsorBlockActive(!sponsorBlockEnabled)}\n",
)
SHEET = "src/components/player/MobilePlayerSettingsSheet.tsx"
replace(
    SHEET,
    'import { useSettingsStore } from "../../store/useSettingsStore";\n',
    'import { setSponsorBlockActive, useSponsorBlockActive } from "../../lib/sponsorBlockPerVideo";\n',
)
replace(
    SHEET,
    "  const sponsorBlockEnabled = useSettingsStore((s) => s.sponsorBlockEnabled);\n"
    "  const setSponsorBlockEnabled = useSettingsStore((s) => s.setSponsorBlockEnabled);\n",
    "  const sponsorBlockEnabled = useSponsorBlockActive();\n",
)
replace(
    SHEET,
    "              onChange={(next) => void setSponsorBlockEnabled(next)}\n",
    "              onChange={(next) => setSponsorBlockActive(next)}\n",
)

# 2. DeArrow for titles only: the card keeps the uploader's picture and never waits for another.
ART = "src/components/video/useCardArt.ts"
replace(
    ART,
    "  const thumbnailsOnly = dearrowEnabled && thumbnailsOnlySetting;\n",
    '  const titlesOnly = useAppSettingsStore((state) => state.values[SETTINGS.DEARROW_TITLES_ONLY] === "true");\n'
    "  const thumbnailsOnly = dearrowEnabled && thumbnailsOnlySetting && !titlesOnly;\n",
)
replace(
    ART,
    "    deArrowThumbnail(video.id, override, {\n",
    "    deArrowThumbnail(video.id, titlesOnly ? null : override, {\n",
)

# 3. Fine scrubbing.
replace(
    CONTROLS,
    "  const filmstripRef = useRef<SeekFilmstripHandle>(null);\n",
    "  const filmstripRef = useRef<SeekFilmstripHandle>(null);\n"
    "  const [fineScrubPull] = useState(() => new FineScrubPull());\n"
    "  const fineLevel = isLive ? null : pickStoryboardLevel(storyboard, FILMSTRIP_NOMINAL_FRAME_WIDTH * (window.devicePixelRatio || 1));\n",
)
replace(
    CONTROLS,
    "      updateHoverPreview(e.clientX, track);\n"
    "      if (isLive) {\n",
    "      if (fineLevel && duration > 0 && fineScrubPull.move(e.clientX, e.clientY)) {\n"
    "        hideHoverPreview();\n"
    "        setIsScrubbing(false);\n"
    "        const wasPlaying = usePlayerStore.getState().isPlaying;\n"
    "        usePlayerStore.getState().setIsPlaying(false);\n"
    "        useFineScrubStore.getState().open(ratio * duration, wasPlaying);\n"
    "        return;\n"
    "      }\n"
    "      updateHoverPreview(e.clientX, track);\n"
    "      if (isLive) {\n",
)
after(
    CONTROLS,
    "              event.currentTarget.setPointerCapture(event.pointerId);\n",
    "              fineScrubPull.begin(event.clientX, event.clientY);\n",
)
replace(
    CONTROLS,
    "      <PlayerSettingsMenu\n",
    "      <FineScrubStrip player={containerRef} level={fineLevel} duration={duration} seekTo={seekTo} />\n\n"
    "      <PlayerSettingsMenu\n",
)

# 4. Dropdown menus open above mobile sheets (AudioOnlyCard is z-[135], dialogs z-[140]).
replace(
    "src/components/ui/Select.tsx",
    '          className="z-[130] max-h-60 min-w-[12rem] overflow-y-auto rounded-xl border border-outline-soft bg-surface-container-high py-1.5"\n',
    '          className="z-[150] max-h-60 min-w-[12rem] overflow-y-auto rounded-xl border border-outline-soft bg-surface-container-high py-1.5"\n',
)
replace(
    "src/components/ui/FilterSelect.tsx",
    '          className="z-[130] max-h-72 min-w-[12rem] overflow-y-auto rounded-xl border border-outline-soft bg-surface-container-high py-1.5"\n',
    '          className="z-[150] max-h-72 min-w-[12rem] overflow-y-auto rounded-xl border border-outline-soft bg-surface-container-high py-1.5"\n',
)

print("ios-player-extras: done")
