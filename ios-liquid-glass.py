#!/usr/bin/env python3
"""Wire the native iOS 26+ Liquid Glass chrome (`src-tauri/src/ios_glass/`) into the iOS build
and apply edge-to-edge layout & iOS UI polish fixes across upstream pages.

Run from the repository root LAST, after all other `ios-*.py` scripts. Required edits fail loudly
on mismatch while cosmetic UI tweaks skip cleanly with a warning.
"""
import sys


def replace(rel, old, new, count=1):
    with open(rel, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-liquid-glass: {rel}: expected {count} match(es), found {found} for:\n{old}")
    with open(rel, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {rel}")


def replace_optional(rel, old, new, what, count=1):
    try:
        with open(rel, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        print(f"ios-liquid-glass: SKIPPED {what}: {rel} not found")
        return
    if text.count(old) != count:
        print(f"ios-liquid-glass: SKIPPED {what}: snippet not found {count} time(s) in {rel}")
        return
    with open(rel, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {rel} ({what})")


def append(rel, block):
    with open(rel, "a", encoding="utf-8", newline="\n") as f:
        f.write(block)
    print(f"appended to {rel}")


# 1. Register `ios_glass` module and all Liquid Glass Tauri commands in Rust (`lib.rs`).
replace(
    "src-tauri/src/lib.rs",
    '#[cfg(target_os = "ios")]\nmod ios_camera;\n',
    '#[cfg(target_os = "ios")]\nmod ios_camera;\n'
    '#[cfg(target_os = "ios")]\nmod ios_glass;\n',
)
replace(
    "src-tauri/src/lib.rs",
    "            ios_camera::ios_scan_qr_code,\n",
    "            ios_camera::ios_scan_qr_code,\n"
    "            ios_glass::tab_bar::ios_glass_configure_tab_bar,\n"
    "            ios_glass::tab_bar::ios_glass_set_tab_bar_visible,\n"
    "            ios_glass::tab_bar::ios_glass_set_tab_bar_appearance,\n"
    "            ios_glass::tab_bar::ios_glass_set_selected_tab,\n"
    "            ios_glass::tab_bar::ios_glass_tab_bar_metrics,\n"
    "            ios_glass::top_bar::ios_glass_configure_top_bar,\n"
    "            ios_glass::top_bar::ios_glass_set_top_bar_visible,\n"
    "            ios_glass::top_bar::ios_glass_set_top_bar_appearance,\n"
    "            ios_glass::top_bar::ios_glass_set_search_mode,\n"
    "            ios_glass::top_bar::ios_glass_dismiss_keyboard,\n"
    "            ios_glass::top_bar::ios_glass_top_bar_metrics,\n"
    "            ios_glass::mini_player::ios_glass_update_music_mini_player,\n"
    "            ios_glass::menu::ios_glass_show_action_sheet,\n"
    "            ios_glass::menu::ios_glass_copy_text,\n"
    "            ios_glass::menus::ios_glass_show_menu,\n"
    "            ios_glass::menus::ios_glass_set_list_sheet,\n"
    "            ios_glass::player::ios_glass_set_player_islands,\n"
    "            ios_glass::player::ios_glass_set_player_sheet,\n",
)

# 1b. The glass controls, menus and sheets are Objective-C (`src-tauri/ios/`):
#     UIKit's menus, sheets and button configurations take a fraction of the code they need through
#     `msg_send!`. `cc` is already in Cargo.lock as a dependency of other crates.
replace(
    "src-tauri/Cargo.toml",
    'tauri-build = { version = "2", features = [] }\n',
    'tauri-build = { version = "2", features = [] }\n'
    'cc = "1"\n',
)
replace(
    "src-tauri/build.rs",
    "    tauri_build::build()\n}\n",
    '    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios") {\n'
    '        println!("cargo:rerun-if-changed=ios");\n'
    '        cc::Build::new()\n'
    '            .file("ios/FlowPlayerGlass.m")\n'
    '            .file("ios/FlowMenusGlass.m")\n'
    '            .flag("-fobjc-arc")\n'
    '            .compile("flow_player_glass");\n'
    "    }\n"
    "    tauri_build::build()\n}\n",
)

# 2. `block2 = "0.6"` is already in Cargo.lock for macOS; enable it on iOS for UIView spring
#    animations and UIAlertAction handlers.
replace(
    "src-tauri/Cargo.toml",
    "# The home indicator preference (src/ios_chrome.rs). Already in the tree through tauri.\n"
    'objc2 = "0.6"\n',
    "# The home indicator preference (src/ios_chrome.rs). Already in the tree through tauri.\n"
    'objc2 = "0.6"\n'
    'block2 = "0.6"\n',
)

# 3. Edge-to-edge top scrolling under the floating Liquid Glass Top Bar:
#    - On normal pages, pad `<main>` by `--ios-topbar-height` so the first item starts clear of the
#      floating pills while scrolled content flows smoothly behind them.
#    - On `/watch/`, the top bar is completely hidden (matching Flow Android and the official
#      YouTube app), so `<main>` starts directly below the iOS status bar safe area.
#    - On `/search`, offset `<main>` with `mt-[var(--ios-topbar-height,0px)]` so the sticky filter
#      tabs sit flush below the Back/Search pill with zero blank band.
#    - On `/shorts`, stay 100% full-bleed edge-to-edge (zero top padding) for the mobile Shorts player.
replace_optional(
    "src/components/layout/PageWrapper.tsx",
    "  const isWatchPage = location.pathname.startsWith('/watch/');\n",
    "  const isWatchPage = location.pathname.startsWith('/watch/');\n"
    "  const isSearchPage = location.pathname === '/search';\n"
    "  const isChannelPage = location.pathname.startsWith('/channel/');\n"
    "  const isShortsPage = location.pathname.startsWith('/shorts');\n",
    "detect Shorts, Search and Channel routes in PageWrapper",
)
replace_optional(
    "src/components/layout/PageWrapper.tsx",
    '              ? "flex min-h-0 flex-1 flex-col overflow-hidden"\n'
    '              : IS_ADAPTIVE_LAYOUT\n'
    '                ? "flex-1 overflow-y-auto pb-app-chrome overflow-x-hidden"\n'
    '                : "flex-1 overflow-y-auto pb-app-chrome"\n',
    '              ? "flex min-h-0 flex-1 flex-col overflow-hidden pt-[var(--ios-topbar-height,0px)]"\n'
    '              : IS_ADAPTIVE_LAYOUT\n'
    '                ? isShortsPage\n'
    '                  ? "flex min-h-0 flex-1 flex-col overflow-hidden"\n'
    '                  : isWatchPage\n'
    '                    ? "flex-1 overflow-y-auto pb-app-chrome pt-[env(safe-area-inset-top,0px)] overflow-x-hidden"\n'
    '                    : isSearchPage || isChannelPage\n'
    '                      ? "flex-1 overflow-y-auto pb-app-chrome mt-[var(--ios-topbar-height,0px)] overflow-x-hidden"\n'
    '                      : "flex-1 overflow-y-auto pb-app-chrome pt-[var(--ios-topbar-height,0px)] scroll-pt-[var(--ios-topbar-height,0px)] overflow-x-hidden"\n'
    '                : "flex-1 overflow-y-auto pb-app-chrome"\n',
    "edge-to-edge main top padding under floating glass top bar",
)

# 4. Hide the duplicate HTML Music mini-dock when the native Liquid Glass Music Mini-Player bar
#    is active on iOS, while keeping FullLayer 100% functional when expanded.
replace_optional(
    "src/components/music/sheet/MusicPlayerSheet.tsx",
    'import { useReserveBottomSpace } from "../../../lib/bottomChrome";\n',
    'import { useReserveBottomSpace } from "../../../lib/bottomChrome";\n'
    'import { isNativeGlassEnabled } from "../../../lib/nativeGlass";\n',
    "import isNativeGlassEnabled in MusicPlayerSheet",
)
replace_optional(
    "src/components/music/sheet/MusicPlayerSheet.tsx",
    "  const mini = useMiniPlayer();\n"
    "  const full = useFullPlayerShown();\n"
    "  const visible = mini.visible || full.shown;\n",
    "  const rawMini = useMiniPlayer();\n"
    "  const full = useFullPlayerShown();\n"
    "  const mini = isNativeGlassEnabled() ? { ...rawMini, visible: false } : rawMini;\n"
    "  const visible = mini.visible || full.shown;\n",
    "hide duplicate HTML music mini dock on iOS native glass",
)

# 5. Full Music Player Sheet (`FullLayer.tsx`):
#    - On mobile/compact iOS windows (`IS_ADAPTIVE_LAYOUT && !wide`), render `MobileFullLayer`
#      a phone player in the style of Apple Music whose buttons, menus and sheets are native glass.
#    - On desktop/wide iPad, keep safe-area clearances on the original `FullLayer`.
replace_optional(
    "src/components/music/sheet/FullLayer.tsx",
    'import { useMacTrafficLightsRoom } from "../../../lib/windowButtons";\n',
    'import { useMacTrafficLightsRoom } from "../../../lib/windowButtons";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../../lib/adaptive/runtime";\n'
    'import { MobileFullLayer } from "./MobileFullLayer";\n',
    "import MobileFullLayer in FullLayer",
)
replace_optional(
    "src/components/music/sheet/FullLayer.tsx",
    '        {/* TOP BAR */}\n',
    '        {phone ? (\n'
    '          <MobileFullLayer\n'
    '            currentTrack={currentTrack}\n'
    '            coverSrc={accentSrc}\n'
    '            queueSource={queueSource}\n'
    '            open={open}\n'
    '            isQueue={isQueue}\n'
    '            isLyrics={isLyrics}\n'
    '            eqOpen={eqOpen}\n'
    '            setEqOpen={setEqOpen}\n'
    '            eqEnabled={eqEnabled}\n'
    '            playerColors={playerColors}\n'
    '            lyricsBackground={lyricsBackground}\n'
    '            lyricsCover={lyricsCover}\n'
    '            musicError={musicError}\n'
    '            onCloseOverlay={closeOverlay}\n'
    '            onToggleQueue={onQueueButton}\n'
    '            onToggleLyrics={onLyricsButton}\n'
    '            onBackToPlayer={() => setViewState("full")}\n'
    '          />\n'
    '        ) : (\n'
    '          <>\n'
    '        {/* TOP BAR */}\n',
    "render MobileFullLayer on compact adaptive layouts in FullLayer",
)
replace_optional(
    "src/components/music/sheet/FullLayer.tsx",
    "          </motion.div>\n"
    "        )}\n"
    "      </motion.div>\n"
    "    </motion.div>\n"
    "  );\n"
    "}\n",
    "          </motion.div>\n"
    "        )}\n"
    "          </>\n"
    "        )}\n"
    "      </motion.div>\n"
    "    </motion.div>\n"
    "  );\n"
    "}\n",
    "close MobileFullLayer ternary in FullLayer",
)
replace_optional(
    "src/components/music/sheet/FullLayer.tsx",
    'className="absolute top-0 z-40 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-4 p-6"',
    'className="absolute top-0 z-40 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 pb-4 pt-[max(1.5rem,env(safe-area-inset-top,0px))]"',
    "FullLayer top bar safe-area clearance",
)
replace_optional(
    "src/components/music/sheet/FullLayer.tsx",
    '        style={{ opacity: innerOpacity, y: innerRise }}\n'
    '        className="relative flex min-h-0 flex-1 flex-col"\n',
    '        style={phone ? undefined : { opacity: innerOpacity, y: innerRise }}\n'
    '        className={`relative flex min-h-0 flex-1 flex-col ${phone ? "" : "pb-[env(safe-area-inset-bottom,0px)]"}`}\n',
    "FullLayer bottom safe-area clearance beside the phone player, which fills the screen itself",
)
# On a phone the whole player follows the finger down, as in Apple Music, instead of standing still
# and fading while the card around it shrinks.
replace_optional(
    "src/components/music/sheet/FullLayer.tsx",
    "      style={{ ...playerColors.rootStyle, left: 0, x: offsetX, y: offsetY, opacity: groundOpacity }}\n",
    "      style={{ ...playerColors.rootStyle, left: 0, x: offsetX, y: phone ? 0 : offsetY, opacity: phone ? 1 : groundOpacity }}\n",
    "phone player moves with its sheet",
)
replace_optional(
    "src/components/music/sheet/FullLayer.tsx",
    "  const wide = useMediaQuery(WIDE_QUERY);\n",
    "  const wide = useMediaQuery(WIDE_QUERY);\n"
    "  const phone = IS_ADAPTIVE_LAYOUT && !wide;\n",
    "name the phone player's condition",
)
replace_optional(
    "src/components/music/sheet/MusicPlayerSheet.tsx",
    "  const borderRadius = useTransform(sheetProgress, (p) => restRadius * (1 - Math.min(1, Math.max(0, p))));\n",
    "  // Under way, the sheet has corners like the screen's own.\n"
    "  const borderRadius = useTransform(sheetProgress, (p) =>\n"
    "    isNativeGlassEnabled() ? (p < 1 ? 44 : 0) : restRadius * (1 - Math.min(1, Math.max(0, p))),\n"
    "  );\n",
    "rounded sheet corners while the phone player moves",
)
replace_optional(
    "src/components/music/EqPanel.tsx",
    '          className="w-80 rounded-2xl border border-outline-soft bg-surface-container p-4"\n',
    '          className="w-full sm:w-80 rounded-2xl border border-transparent sm:border-outline-soft bg-surface-container p-4"\n',
    "EqPanel full width inside mobile bottom sheet",
)

# A short drag on the phone player springs back, as sheets do on the iPhone; Android's rule closes it
# from 5 px on.
replace_optional(
    "src/lib/useSheetDrag.ts",
    'import { useMusicSheetStore } from "../store/useMusicSheetStore";\n',
    'import { useMusicSheetStore } from "../store/useMusicSheetStore";\n'
    'import { isNativeGlassEnabled } from "./nativeGlass";\n'
    'import { phoneDragTarget } from "./phonePlayerDrag";\n',
    "import the phone player's drag rule",
)
replace_optional(
    "src/lib/useSheetDrag.ts",
    "  if (openDragTarget(progress, d.down, velocityOf(d.samples)) === 0) {\n",
    "  const velocity = velocityOf(d.samples);\n"
    "  const target = isNativeGlassEnabled() ? phoneDragTarget(progress, velocity) : openDragTarget(progress, d.down, velocity);\n"
    "  if (target === 0) {\n",
    "phone player springs back from a short drag",
)

# 5b. Lyrics start on the left, as in Apple Music; a saved choice still wins.
replace_optional(
    "src/lib/settings/schema.ts",
    'str(SETTINGS.LYRICS_TEXT_ALIGN, "player", "center", "wired"',
    'str(SETTINGS.LYRICS_TEXT_ALIGN, "player", "left", "wired"',
    "left-aligned lyrics by default",
)

# 5c. The album pickers say they are modal, so native glass steps aside while one is open.
for modal, panel in (
    ("AddToAlbumModal", "w-full max-w-sm rounded-2xl border border-outline-soft bg-surface-container p-5"),
    ("AddTracksToAlbumModal", "flex max-h-[80vh] w-full max-w-lg flex-col rounded-2xl border border-outline-soft bg-surface-container p-5"),
):
    replace_optional(
        f"src/components/music/{modal}.tsx",
        f'      <div\n        className="{panel}"\n',
        f'      <div\n        role="dialog"\n        aria-modal="true"\n        className="{panel}"\n',
        f"{modal} as a modal dialog",
    )

# 6. Redesigned native YouTube-style mobile Shorts viewer (`MobileShortPlayer.tsx`):
#    - Full-bleed edge-to-edge 9:16 vertical player on phones & compact iPad windows.
#    - Hide desktop up/down chevron buttons on touch devices.
#    - Position ShortVideoSurface settings/captions buttons & edge red scrubber cleanly in safe areas.
replace_optional(
    "src/components/shorts/ShortPlayer.tsx",
    'import { ShortSidePanel } from "./ShortSidePanel";\n',
    'import { ShortSidePanel } from "./ShortSidePanel";\n'
    'import { MobileShortPlayer } from "./MobileShortPlayer";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n',
    "import MobileShortPlayer in ShortPlayer",
)
replace_optional(
    "src/components/shorts/ShortPlayer.tsx",
    "  return (\n"
    "    <div\n"
    "      ref={stageRef}\n"
    '      className="short-stage relative h-full w-full overflow-hidden flex items-end justify-center py-6"\n',
    "  if (IS_ADAPTIVE_LAYOUT && !wide) {\n"
    "    return (\n"
    "      <MobileShortPlayer\n"
    "        short={short}\n"
    "        active={active}\n"
    "        thumbnail={thumbnail}\n"
    "        details={details}\n"
    "        rydData={rydData}\n"
    "        commentCountText={commentCountText}\n"
    "        dashUrl={dashUrl}\n"
    "        videoUrl={videoUrl}\n"
    "        audioUrl={audioUrl}\n"
    "        audioTracks={audioTracks}\n"
    "        selectedAudioTrackId={selectedAudioTrackId}\n"
    "        onSelectAudioTrack={selectAudioTrack}\n"
    "        variants={variants}\n"
    "        captions={captions}\n"
    "        selectedQualityId={selectedQualityId}\n"
    "        onSelectQuality={selectQuality}\n"
    "        loading={loading}\n"
    "        unavailable={unavailable}\n"
    "        muted={muted}\n"
    "        volume={volume}\n"
    "        playbackMode={playbackMode}\n"
    "        autoScrollSeconds={autoScrollSeconds}\n"
    "        panelState={panelState}\n"
    "        onRequestPanel={onRequestPanel}\n"
    "        onToggleMute={onToggleMute}\n"
    "        onRequestAdvance={onRequestAdvance}\n"
    "        onMoreLikeThis={onMoreLikeThis}\n"
    "        onUnavailable={onUnavailable}\n"
    "      />\n"
    "    );\n"
    "  }\n"
    "\n"
    "  return (\n"
    "    <div\n"
    "      ref={stageRef}\n"
    '      className="short-stage relative h-full w-full overflow-hidden flex items-end justify-center py-6"\n',
    "render MobileShortPlayer on mobile adaptive layouts",
)
replace_optional(
    "src/components/shorts/ShortsFeed.tsx",
    'import { ShortPlayer } from "./ShortPlayer";\n',
    'import { ShortPlayer } from "./ShortPlayer";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n',
    "import IS_ADAPTIVE_LAYOUT in ShortsFeed",
)
replace_optional(
    "src/components/shorts/ShortsFeed.tsx",
    '      <div className="absolute end-4 top-1/2 z-30 flex -translate-y-1/2 flex-col gap-3">\n',
    '      {!IS_ADAPTIVE_LAYOUT && (\n'
    '      <div className="absolute end-4 top-1/2 z-30 flex -translate-y-1/2 flex-col gap-3">\n',
    "hide desktop Shorts prev/next arrows on mobile (open)",
)
replace_optional(
    "src/components/shorts/ShortsFeed.tsx",
    '          <ChevronDown className="h-5 w-5" />\n'
    '        </NavButton>\n'
    '      </div>\n'
    '    </div>\n',
    '          <ChevronDown className="h-5 w-5" />\n'
    '        </NavButton>\n'
    '      </div>\n'
    '      )}\n'
    '    </div>\n',
    "hide desktop Shorts prev/next arrows on mobile (close)",
)
replace_optional(
    "src/components/shorts/ShortVideoSurface.tsx",
    'import { qualityTier, variantHeight } from "../../lib/qualityTier";\n',
    'import { qualityTier, variantHeight } from "../../lib/qualityTier";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n',
    "import IS_ADAPTIVE_LAYOUT in ShortVideoSurface",
)
replace_optional(
    "src/components/shorts/ShortVideoSurface.tsx",
    '      {active && (\n'
    '        <div className="absolute start-4 top-4 z-30 flex gap-2">\n'
    '          <button\n'
    '            type="button"\n'
    "            aria-label={getString('shorts_short_settings')}\n"
    '            onClick={(event) => {\n'
    '              event.stopPropagation();\n'
    '              setSettingsOpen((value) => !value);\n'
    '              setContextMenu(null);\n'
    '            }}\n'
    '            className={cx(\n'
    '              "grid h-10 w-10 place-items-center rounded-full bg-chrome-black/55 text-chrome-white transition-colors hover:bg-chrome-black/75",\n'
    '              settingsOpen && "text-primary",\n'
    '            )}\n'
    '          >\n'
    '            <Settings className={cx("h-5 w-5 transition-transform", settingsOpen && "rotate-90")} />\n'
    '          </button>\n'
    '          {captions.length > 0 && (\n'
    '            <button\n'
    '              type="button"\n'
    "              aria-label={getString('shorts_short_captions')}\n"
    '              onClick={(event) => {\n'
    '                event.stopPropagation();\n'
    '                setSettingsOpen(true);\n'
    '                setSettingsPane("captions");\n'
    '              }}\n'
    '              className={cx(\n'
    '                "grid h-10 w-10 place-items-center rounded-full bg-chrome-black/55 text-chrome-white transition-colors hover:bg-chrome-black/75",\n'
    '                selectedCaptionId !== "off" && "text-primary",\n'
    '              )}\n'
    '            >\n'
    '              <Captions className="h-5 w-5" />\n'
    '            </button>\n'
    '          )}\n'
    '        </div>\n'
    '      )}\n'
    '      {settingsOpen && (\n'
    '        <div\n'
    '          className="absolute start-4 top-16 z-40 w-[min(82vw,320px)] overflow-hidden rounded-xl border border-chrome-white/10 bg-chrome-popover p-2 text-chrome-white"\n',
    '      {active && (\n'
    '        <div className={IS_ADAPTIVE_LAYOUT ? "absolute end-3 top-[max(0.75rem,calc(env(safe-area-inset-top,0px)+6px))] z-30 flex flex-row-reverse gap-1.5" : "absolute start-4 top-4 z-30 flex gap-2"}>\n'
    '          <button\n'
    '            type="button"\n'
    "            aria-label={getString('shorts_short_settings')}\n"
    '            onClick={(event) => {\n'
    '              event.stopPropagation();\n'
    '              setSettingsOpen((value) => !value);\n'
    '              setContextMenu(null);\n'
    '            }}\n'
    '            className={cx(\n'
    '              IS_ADAPTIVE_LAYOUT\n'
    '                ? "grid h-9 w-9 place-items-center rounded-full bg-chrome-black/35 text-chrome-white backdrop-blur-md transition-transform active:scale-90"\n'
    '                : "grid h-10 w-10 place-items-center rounded-full bg-chrome-black/55 text-chrome-white transition-colors hover:bg-chrome-black/75",\n'
    '              settingsOpen && "text-primary",\n'
    '            )}\n'
    '          >\n'
    '            <Settings className={cx("h-[18px] w-[18px] transition-transform", settingsOpen && "rotate-90")} />\n'
    '          </button>\n'
    '          {captions.length > 0 && (\n'
    '            <button\n'
    '              type="button"\n'
    "              aria-label={getString('shorts_short_captions')}\n"
    '              onClick={(event) => {\n'
    '                event.stopPropagation();\n'
    '                setSettingsOpen(true);\n'
    '                setSettingsPane("captions");\n'
    '              }}\n'
    '              className={cx(\n'
    '                IS_ADAPTIVE_LAYOUT\n'
    '                  ? "grid h-9 w-9 place-items-center rounded-full bg-chrome-black/35 text-chrome-white backdrop-blur-md transition-transform active:scale-90"\n'
    '                  : "grid h-10 w-10 place-items-center rounded-full bg-chrome-black/55 text-chrome-white transition-colors hover:bg-chrome-black/75",\n'
    '                selectedCaptionId !== "off" && "text-primary",\n'
    '              )}\n'
    '            >\n'
    '              <Captions className="h-[18px] w-[18px]" />\n'
    '            </button>\n'
    '          )}\n'
    '        </div>\n'
    '      )}\n'
    '      {settingsOpen && (\n'
    '        <div\n'
    '          className={IS_ADAPTIVE_LAYOUT ? "absolute end-3 top-[max(4rem,calc(env(safe-area-inset-top,0px)+54px))] z-40 w-[min(82vw,320px)] overflow-hidden rounded-2xl border border-chrome-white/15 bg-chrome-popover/95 p-2 text-chrome-white shadow-2xl backdrop-blur-xl" : "absolute start-4 top-16 z-40 w-[min(82vw,320px)] overflow-hidden rounded-xl border border-chrome-white/10 bg-chrome-popover p-2 text-chrome-white"}\n',
    "ShortVideoSurface mobile top-right controls and safe-area settings menu",
)
replace_optional(
    "src/components/shorts/ShortVideoSurface.tsx",
    '        <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-chrome-black/55 to-transparent px-3 pb-2 pt-6">\n',
    '        <div className={IS_ADAPTIVE_LAYOUT ? "absolute inset-x-0 bottom-0 z-30 px-0 pb-[max(2px,env(safe-area-inset-bottom,0px))] pt-3" : "absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-chrome-black/55 to-transparent px-3 pb-2 pt-6"}>\n',
    "ShortVideoSurface full-bleed YouTube red edge scrubber on mobile",
)

# 7. Page-by-page responsive padding fixes for narrow iPhones (avoid 64px lost to desktop px-8).
replace_optional(
    "src/pages/Search.tsx",
    'className="mx-auto flex w-full max-w-400 flex-col gap-6 px-8 pb-20"',
    'className="mx-auto flex w-full max-w-400 flex-col gap-6 px-3 pb-20 sm:px-6 lg:px-8"',
    "Search page responsive horizontal padding",
)
replace_optional(
    "src/pages/Search.tsx",
    'className="mx-auto w-full max-w-400 px-8"',
    'className="mx-auto w-full max-w-400 px-3 sm:px-6 lg:px-8"',
    "Search header responsive horizontal padding",
)
replace_optional(
    "src/components/search/SearchControlBar.tsx",
    '    <div className="sticky top-0 z-20 -mx-8 mb-6 flex flex-col bg-background px-8">\n'
    "      {tabsEnd ? (\n"
    '        <div className="-mx-8 flex items-center gap-3 border-b border-outline-soft px-8">\n'
    '          <div className="min-w-0 flex-1">\n'
    "            <UnderlineTabs label={getString('search_tabs_label')} groups={groups} active={filterType} onChange={onFilterChange} />\n"
    "          </div>\n"
    "          {tabsEnd}\n"
    "        </div>\n"
    "      ) : (\n"
    '        <div className="-mx-8 border-b border-outline-soft px-8">',
    '    <div className="sticky top-0 z-20 -mx-3 mb-4 flex flex-col bg-background px-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">\n'
    "      {tabsEnd ? (\n"
    '        <div className="-mx-3 flex items-center gap-3 border-b border-outline-soft px-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">\n'
    '          <div className="min-w-0 flex-1">\n'
    "            <UnderlineTabs label={getString('search_tabs_label')} groups={groups} active={filterType} onChange={onFilterChange} />\n"
    "          </div>\n"
    "          {tabsEnd}\n"
    "        </div>\n"
    "      ) : (\n"
    '        <div className="-mx-3 border-b border-outline-soft px-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">',
    "SearchControlBar responsive horizontal bleed flush under topbar",
)
replace_optional(
    "src/components/music/player/PlayerTransport.tsx",
    '    <div dir="ltr" className={`flex w-full items-center ${split ? "justify-center gap-4" : "justify-between"}`}>',
    '    <div dir="ltr" className={`flex w-full items-center px-1 ${split ? "justify-between sm:justify-center sm:gap-4" : "justify-between"}`}>',
    "PlayerTransport prevent shuffle/repeat clipping on narrow phones",
)
replace_optional(
    "src/components/music/player/PlayerTransport.tsx",
    'const SIDE = "grid h-11 w-11 place-items-center rounded-full transition-colors duration-200 ease-out";',
    'const SIDE = "grid h-10 w-10 sm:h-11 sm:w-11 shrink-0 place-items-center rounded-full transition-colors duration-200 ease-out";',
    "PlayerTransport compact side toggle buttons on phones",
)
replace_optional(
    "src/components/music/player/SplitTransport.tsx",
    '    <div dir="ltr" className="flex max-w-full shrink-0 items-stretch" style={{ gap: SPLIT_GAP, height: sizes.height, width }}>',
    '    <div dir="ltr" className="flex w-full min-w-0 flex-1 items-stretch" style={{ gap: SPLIT_GAP, height: sizes.height, maxWidth: width }}>',
    "SplitTransport shrink to fit between Shuffle and Repeat on narrow phones",
)
replace_optional(
    "src/components/downloads/DownloadActivity.tsx",
    '    <div className="fixed bottom-6 start-6 z-[120] flex max-h-[70vh] w-[380px] max-w-[calc(100vw-3rem)] flex-col gap-2 overflow-y-auto overflow-x-hidden">',
    '    <div className="fixed bottom-[max(1.5rem,calc(max(var(--ios-tabbar-height,0px),var(--ios-mini-player-height,0px))+0.75rem))] start-4 z-[120] flex max-h-[65vh] w-[380px] max-w-[calc(100vw-2rem)] flex-col gap-2 overflow-y-auto overflow-x-hidden">',
    "DownloadActivity dock above native tab bar and music mini-player",
)
replace_optional(
    "src/components/downloads/dialog/DownloadDialogShell.tsx",
    '    <div className="pointer-events-none fixed inset-0 z-[120] grid place-items-center p-5">\n'
    "      <motion.div\n"
    '        role="dialog"\n'
    '        aria-modal="true"\n'
    "        initial={{ opacity: 0, scale: 0.97, y: 8 }}\n"
    "        animate={{ opacity: 1, scale: 1, y: 0 }}\n"
    "        exit={{ opacity: 0, scale: 0.98, y: 6 }}\n"
    "        transition={DOWNLOAD_SURFACE_SPRING}\n"
    '        className={`pointer-events-auto flex max-h-[calc(100vh-40px)] w-full ${width} flex-col overflow-hidden rounded-2xl border border-outline-soft bg-surface`}\n',
    '    <div className="pointer-events-none fixed inset-0 z-[120] grid place-items-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] pt-[max(1.25rem,env(safe-area-inset-top,0px))]">\n'
    "      <motion.div\n"
    '        role="dialog"\n'
    '        aria-modal="true"\n'
    "        initial={{ opacity: 0, scale: 0.97, y: 8 }}\n"
    "        animate={{ opacity: 1, scale: 1, y: 0 }}\n"
    "        exit={{ opacity: 0, scale: 0.98, y: 6 }}\n"
    "        transition={DOWNLOAD_SURFACE_SPRING}\n"
    '        className={`pointer-events-auto flex max-h-full w-full ${width} flex-col overflow-hidden rounded-2xl border border-outline-soft bg-surface`}\n',
    "DownloadDialogShell safe-area framing on iPhone",
)
replace_optional(
    "src/components/downloads/dialog/DownloadDialogShell.tsx",
    '      <div className="flex items-center gap-2">\n'
    '        <Button variant="ghost" onClick={onCancel}>{getString("cancel")}</Button>',
    '      <div className="flex w-full items-center justify-end gap-2 sm:w-auto">\n'
    '        <Button variant="ghost" onClick={onCancel}>{getString("cancel")}</Button>',
    "DownloadDialogShell responsive phone footer buttons",
)
replace_optional(
    "src/components/note/NoteEditorHost.tsx",
    '      className="fixed inset-0 z-[140] flex items-center justify-center bg-chrome-black/70 p-4"',
    '      className="fixed inset-0 z-[140] flex items-center justify-center bg-chrome-black/70 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]"',
    "NoteEditorHost safe-area padding",
)
replace_optional(
    "src/components/playlist/AddToPlaylistModal.tsx",
    '      className="fixed inset-0 z-[60] flex items-center justify-center bg-chrome-black/70 p-4"',
    '      className="fixed inset-0 z-[130] flex items-center justify-center bg-chrome-black/70 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]"',
    "AddToPlaylistModal safe-area padding and z-index above player",
)
replace_optional(
    "src/pages/LibraryPage.tsx",
    'className="max-w-[1800px] mx-auto px-6 md:px-8 pt-8 pb-12 flex flex-col gap-10"',
    'className="max-w-[1800px] mx-auto px-4 sm:px-6 md:px-8 pt-4 sm:pt-8 pb-12 flex flex-col gap-8 sm:gap-10"',
    "Library page responsive padding",
)
replace_optional(
    "src/pages/LibraryPage.tsx",
    '      <header className="flex items-center gap-5">\n'
    '\n'
    '        <div className="min-w-0">\n'
    '          <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-chrome-neutral-100">',
    '      <header className="flex flex-wrap items-center gap-3 sm:gap-5">\n'
    '\n'
    '        <div className="min-w-0">\n'
    '          <h1 className="text-2xl sm:text-4xl md:text-5xl font-bold tracking-tight text-chrome-neutral-100">',
    "Library header compact phone typography",
)
replace_optional(
    "src/pages/Subscriptions.tsx",
    'className="flex-grow overflow-y-auto px-6 py-6 md:px-8"',
    'className="flex-grow overflow-y-auto px-3 py-4 sm:px-6 sm:py-6 md:px-8"',
    "Subscriptions page responsive padding",
)

# 7b. Lift ContinueWatchingMini above the floating Liquid Glass tab bar and music mini-player so
#     it never bleeds behind the tab bar on launch, hide it on full-bleed Shorts, and hide it
#     while a toast is showing so toasts never stack on top of it as a double box.
replace_optional(
    "src/components/player/ContinueWatchingMini.tsx",
    'import { useNavigate } from "react-router-dom";\n',
    'import { useLocation, useNavigate } from "react-router-dom";\n'
    'import { useUiStore } from "../../store/useUiStore";\n',
    "import useLocation and useUiStore in ContinueWatchingMini",
)
replace_optional(
    "src/components/player/ContinueWatchingMini.tsx",
    "  const navigate = useNavigate();\n",
    "  const navigate = useNavigate();\n  const location = useLocation();\n  const hasToast = useUiStore((s) => s.toast !== null);\n",
    "read location and toast state in ContinueWatchingMini",
)
replace_optional(
    "src/components/player/ContinueWatchingMini.tsx",
    "  if (!video || elsewhere) return null;\n",
    '  if (!video || elsewhere || location.pathname.startsWith("/shorts") || hasToast) return null;\n',
    "hide ContinueWatchingMini on Shorts and while toast is shown",
)
replace_optional(
    "src/components/player/ContinueWatchingMini.tsx",
    'className="fixed bottom-6 end-6 z-40 flex w-[min(360px,calc(100vw-32px))] items-center gap-3 rounded-xl border border-outline-soft bg-surface-container p-2"',
    'className="fixed bottom-[max(1.5rem,calc(max(var(--ios-tabbar-height,0px),var(--ios-mini-player-height,0px))+0.75rem))] end-4 z-40 flex w-[min(360px,calc(100vw-32px))] items-center gap-3 rounded-xl border border-outline-soft bg-surface-container/95 p-2 shadow-lg backdrop-blur-md"',
    "ContinueWatchingMini above native tab bar",
)

# 7b-2. Lift PlayingElsewhereBar ("Play here") above the floating Liquid Glass tab bar and music
#       mini-player so the tab bar never covers it on Home, hide it on full-bleed Shorts so it
#       never covers the Shorts channel row, and hide it while a toast is shown.
replace_optional(
    "src/components/playon/PlayingElsewhereBar.tsx",
    'import { useRef, useState } from "react";\n',
    'import { useRef, useState } from "react";\n'
    'import { useLocation } from "react-router-dom";\n',
    "import useLocation in PlayingElsewhereBar",
)
replace_optional(
    "src/components/playon/PlayingElsewhereBar.tsx",
    "  const device = usePlayingElsewhere();\n",
    "  const location = useLocation();\n"
    "  const hasToast = useUiStore((s) => s.toast !== null);\n"
    "  const device = usePlayingElsewhere();\n",
    "read location and toast state in PlayingElsewhereBar",
)
replace_optional(
    "src/components/playon/PlayingElsewhereBar.tsx",
    "  useReserveBottomSpace(barRef, !!device);\n"
    "  if (!device) return null;\n",
    '  const hiddenOnRoute = location.pathname.startsWith("/shorts") || hasToast;\n'
    "  useReserveBottomSpace(barRef, !!device && !hiddenOnRoute);\n"
    "  if (!device || hiddenOnRoute) return null;\n",
    "hide PlayingElsewhereBar on Shorts and while toast is shown",
)
replace_optional(
    "src/components/playon/PlayingElsewhereBar.tsx",
    '    <div ref={barRef} className="fixed bottom-6 left-1/2 z-50 h-[72px] w-[90%] max-w-5xl -translate-x-1/2">\n',
    '    <div ref={barRef} className="fixed bottom-[max(1.5rem,calc(max(var(--ios-tabbar-height,0px),var(--ios-mini-player-height,0px))+0.75rem))] left-1/2 z-40 h-[72px] w-[min(94%,calc(100vw-24px))] max-w-5xl -translate-x-1/2">\n',
    "PlayingElsewhereBar above native tab bar",
)

# 7c. Hide desktop-only Keyboard Shortcuts category in Settings on iOS/mobile.
replace_optional(
    "src/components/settings/SettingsLayout.tsx",
    "        {categories.map((cat) => (\n",
    "        {categories.filter((cat) => !IS_ADAPTIVE_LAYOUT || cat.id !== 'keyboard').map((cat) => (\n",
    "hide desktop keyboard shortcuts on iOS settings",
)

# 7d. Music playlist / album collection header: stack cover above title on phones so long titles
#     and Play/Shuffle buttons never clip off the right edge.
replace_optional(
    "src/components/music/MusicCollectionHeader.tsx",
    '    <header className="relative flex h-[45vh] min-h-[350px] w-full items-end overflow-hidden bg-surface px-8 pb-8">',
    '    <header className="relative flex min-h-0 w-full items-end overflow-hidden bg-surface px-4 pb-5 pt-4 sm:h-[45vh] sm:min-h-[350px] sm:px-8 sm:pb-8 sm:pt-0">',
    "MusicCollectionHeader responsive height/padding",
)
replace_optional(
    "src/components/music/MusicCollectionHeader.tsx",
    '      <div className="relative z-10 mx-auto flex w-full max-w-[1600px] flex-row items-end gap-8">\n'
    '        <div className="aspect-square h-48 w-48 shrink-0 overflow-hidden rounded-xl shadow-2xl ring-1 ring-chrome-white/10 md:h-56 md:w-56 xl:h-64 xl:w-64">',
    '      <div className="relative z-10 mx-auto flex w-full max-w-[1600px] flex-col items-start gap-4 sm:flex-row sm:items-end sm:gap-8">\n'
    '        <div className="aspect-square h-36 w-36 shrink-0 overflow-hidden rounded-xl shadow-2xl ring-1 ring-chrome-white/10 sm:h-48 sm:w-48 md:h-56 md:w-56 xl:h-64 xl:w-64">',
    "MusicCollectionHeader phone vertical stack",
)
replace_optional(
    "src/components/music/MusicCollectionHeader.tsx",
    '          <h1 dir="auto" className="line-clamp-2 text-5xl font-extrabold leading-tight tracking-tighter text-chrome-white lg:text-7xl">',
    '          <h1 dir="auto" className="line-clamp-2 text-2xl font-extrabold leading-tight tracking-tight text-chrome-white sm:text-5xl lg:text-7xl">',
    "MusicCollectionHeader phone title size",
)
replace_optional(
    "src/pages/music/MusicCollectionPage.tsx",
    '      <div className="mx-auto flex max-w-[1600px] flex-col gap-4 px-8 pt-6">',
    '      <div className="mx-auto flex max-w-[1600px] flex-col gap-4 px-4 pt-4 sm:px-8 sm:pt-6">',
    "MusicCollectionPage responsive list padding",
)

# 7e. Video playlist page (`PlaylistDetailsPage.tsx`, `PlaylistAmbientHeader.tsx`,
#     `PlaylistSortableList.tsx`): on narrow phones let the page scroll as one vertical column
#     instead of crushing the ambient header into a 50%-height grid row, and keep the sort dropdown
#     from pushing Search/Select icons off the right edge.
replace_optional(
    "src/pages/PlaylistDetailsPage.tsx",
    '      <div className="mx-auto grid h-full min-h-0 w-full max-w-[1600px] grid-cols-1 gap-8 p-6 lg:grid-cols-[360px_1fr]">',
    '      <div className="mx-auto flex h-full min-h-0 w-full max-w-[1600px] flex-col gap-5 overflow-y-auto p-4 pb-app-chrome lg:grid lg:grid-cols-[360px_1fr] lg:gap-8 lg:overflow-hidden lg:p-6">',
    "PlaylistDetailsPage single-scroller phone layout",
)
replace_optional(
    "src/components/playlist/PlaylistSortableList.tsx",
    '    <section className="flex h-full min-h-0 min-w-0 flex-col">',
    '    <section className="flex min-h-0 min-w-0 flex-col lg:h-full">',
    "PlaylistSortableList phone height",
)
replace_optional(
    "src/components/playlist/PlaylistSortableList.tsx",
    '            className="w-full max-w-xs"\n',
    '            className="min-w-0 flex-1 max-w-xs"\n',
    "PlaylistSortableList prevent sort bar right overflow",
)
replace_optional(
    "src/components/playlist/PlaylistSortableList.tsx",
    '      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto pt-4 pb-app-chrome">',
    '      <div ref={scrollRef} className="min-h-0 pt-4 lg:flex-1 lg:overflow-y-auto lg:pb-app-chrome">',
    "PlaylistSortableList unified scroll on phone",
)
replace_optional(
    "src/components/playlist/PlaylistAmbientHeader.tsx",
    '    <aside className="flex h-full min-h-0 flex-col">\n'
    '      <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-3xl p-6">',
    '    <aside className="flex h-auto shrink-0 min-h-0 flex-col lg:h-full">\n'
    '      <div className="relative flex h-auto min-h-0 w-full flex-col overflow-hidden rounded-3xl p-4 sm:p-6 lg:h-full">',
    "PlaylistAmbientHeader responsive height",
)
replace_optional(
    "src/components/playlist/PlaylistAmbientHeader.tsx",
    '        <div className="relative z-10 flex h-full min-h-0 flex-col gap-6">',
    '        <div className="relative z-10 flex h-auto min-h-0 flex-col gap-4 sm:gap-6 lg:h-full">',
    "PlaylistAmbientHeader responsive inner spacing",
)
replace_optional(
    "src/components/playlist/PlaylistAmbientHeader.tsx",
    '          <div className="min-h-0 flex-1">\n'
    '            <h1 dir="auto" className="text-3xl font-bold tracking-tight text-chrome-neutral-100">',
    '          <div className="min-h-0 lg:flex-1">\n'
    '            <h1 dir="auto" className="text-2xl sm:text-3xl font-bold tracking-tight text-chrome-neutral-100">',
    "PlaylistAmbientHeader prevent title/button collision",
)

# 7f. Flow Android-style Watch Description (`...more` under title + bottom sheet below video)
#     and Flow Android-style Player Settings / Sleep Timer / Play On bottom sheet with mutual
#     closing (`useWatchSheetStore`) + Stats-for-nerds event listener.
replace_optional(
    "src/components/watch/WatchMetadata.tsx",
    'import { toggleWatchLaterWithToast } from "../../lib/watchLaterToggle";\n',
    'import { toggleWatchLaterWithToast } from "../../lib/watchLaterToggle";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n'
    'import { MobileDescriptionSheet, MobileDescriptionTrigger } from "./MobileDescriptionSheet";\n',
    "import MobileDescriptionSheet and trigger in WatchMetadata",
)
replace_optional(
    "src/components/watch/WatchMetadata.tsx",
    '        {showBadge && (\n'
    '          <span title={getString("watch_dearrow_badge_hint")} className="mt-1 shrink-0 text-primary/70">\n'
    '            <WandSparkles size={16} />\n'
    '          </span>\n'
    '        )}\n'
    '      </div>\n'
    '\n'
    '      {badges.length > 0 && (\n',
    '        {showBadge && (\n'
    '          <span title={getString("watch_dearrow_badge_hint")} className="mt-1 shrink-0 text-primary/70">\n'
    '            <WandSparkles size={16} />\n'
    '          </span>\n'
    '        )}\n'
    '      </div>\n'
    '\n'
    '      {IS_ADAPTIVE_LAYOUT && (\n'
    '        <MobileDescriptionTrigger currentVideo={currentVideo} videoData={videoData} />\n'
    '      )}\n'
    '\n'
    '      {badges.length > 0 && (\n',
    "render MobileDescriptionTrigger under title on WatchMetadata",
)
replace_optional(
    "src/components/watch/WatchMetadata.tsx",
    '          <Button variant="tonal" onClick={() => openVideoDownload(saveTarget)}>\n'
    '            {isDownloaded ? <Check size={18} /> : <Download size={18} />}\n'
    '            {getString(isDownloaded ? "downloaded" : "download")}\n'
    '          </Button>\n'
    '        </div>\n'
    '      </div>\n'
    '    </div>\n'
    '  );\n'
    '}\n',
    '          <Button variant="tonal" onClick={() => openVideoDownload(saveTarget)}>\n'
    '            {isDownloaded ? <Check size={18} /> : <Download size={18} />}\n'
    '            {getString(isDownloaded ? "downloaded" : "download")}\n'
    '          </Button>\n'
    '        </div>\n'
    '      </div>\n'
    '      {IS_ADAPTIVE_LAYOUT && (\n'
    '        <MobileDescriptionSheet currentVideo={currentVideo} videoData={videoData} rydData={rydData} />\n'
    '      )}\n'
    '    </div>\n'
    '  );\n'
    '}\n',
    "mount MobileDescriptionSheet in WatchMetadata",
)
replace_optional(
    "src/pages/Watch.tsx",
    '      description={tabsLayout ? null : description}\n',
    '      description={tabsLayout ? null : isLocalFile ? null : IS_ADAPTIVE_LAYOUT ? <WatchNote video={currentVideo} videoData={videoDetails} /> : description}\n',
    "replace inline DescriptionCard with mobile ...more description sheet on Watch",
)
replace_optional(
    "src/components/player/PlayerSettingsMenu.tsx",
    'import { interfaceDir } from "../../lib/direction";\n',
    'import { interfaceDir } from "../../lib/direction";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n'
    'import { MobilePlayerSettingsSheet } from "./MobilePlayerSettingsSheet";\n',
    "import MobilePlayerSettingsSheet in PlayerSettingsMenu",
)
replace_optional(
    "src/components/player/PlayerSettingsMenu.tsx",
    "}: PlayerSettingsMenuProps) {\n"
    "  const [lookSpeed, setLookSpeed] = useLookSpeed();\n",
    "}: PlayerSettingsMenuProps) {\n"
    "  if (IS_ADAPTIVE_LAYOUT) {\n"
    "    return (\n"
    "      <MobilePlayerSettingsSheet\n"
    "        qualities={qualities}\n"
    "        selectedQualityId={selectedQualityId}\n"
    "        activeQualityLabel={activeQualityLabel}\n"
    "        isDashPlayback={isDashPlayback}\n"
    "        onSelectQuality={onSelectQuality}\n"
    "        captions={captions}\n"
    "        selectedCaptionId={selectedCaptionId}\n"
    "        setSelectedCaptionId={setSelectedCaptionId}\n"
    "        audioTracks={audioTracks}\n"
    "        selectedAudioTrackId={selectedAudioTrackId}\n"
    "        setSelectedAudioTrackId={setSelectedAudioTrackId}\n"
    "        speedOptions={speedOptions}\n"
    "        speedSliderEnabled={speedSliderEnabled}\n"
    "        playbackRate={playbackRate}\n"
    "        onSelectPlaybackRate={onSelectPlaybackRate}\n"
    "        spherical={spherical}\n"
    "        loop={loop}\n"
    "        resize={resize}\n"
    "      />\n"
    "    );\n"
    "  }\n"
    "  const [lookSpeed, setLookSpeed] = useLookSpeed();\n",
    "render MobilePlayerSettingsSheet on mobile adaptive layouts",
)
replace_optional(
    "src/components/player/gesture/overlay.tsx",
    'import {\n'
    '  PLAYER_VIDEO_LAYER_ATTR,\n'
    '  classifyPlayerPress,\n'
    '  dismissForPress,\n'
    '} from "../../../lib/playerMenuDismiss";\n',
    'import {\n'
    '  PLAYER_VIDEO_LAYER_ATTR,\n'
    '  classifyPlayerPress,\n'
    '  dismissForPress,\n'
    '} from "../../../lib/playerMenuDismiss";\n'
    'import { FLOW_TOGGLE_STATS_EVENT } from "../../../store/useWatchSheetStore";\n',
    "import FLOW_TOGGLE_STATS_EVENT in PlayerGestureOverlay",
)
replace_optional(
    "src/components/player/gesture/overlay.tsx",
    "  // Opening the settings menu closes this one: one player menu at a time.\n"
    "  useEffect(() => {\n"
    "    if (settingsOpen) setContextMenu(null);\n"
    "  }, [settingsOpen]);\n",
    "  // Opening the settings menu closes this one: one player menu at a time.\n"
    "  useEffect(() => {\n"
    "    if (settingsOpen) setContextMenu(null);\n"
    "  }, [settingsOpen]);\n"
    "\n"
    "  useEffect(() => {\n"
    "    const handler = () => onToggleStats();\n"
    "    window.addEventListener(FLOW_TOGGLE_STATS_EVENT, handler);\n"
    "    return () => window.removeEventListener(FLOW_TOGGLE_STATS_EVENT, handler);\n"
    "  }, [onToggleStats]);\n",
    "listen for FLOW_TOGGLE_STATS_EVENT in PlayerGestureOverlay",
)

# 7g. Mobile-first polish for ALL 3-dot menus, submenus, Share, popovers, dialogs, and toasts:
#     - Native iOS Share Sheet (`share_link_ios`) for every Share button in the app.
#     - Remove desktop-only "Open in new window" / "Open in new tab" on iOS.
#     - Render `MediaMenu` (all 3-dot card menus) as a full-width slide-up bottom sheet (`MobileMediaSheet`).
#     - Safe-area-aware clamping + touch-outside dismissal in `AnchoredPortalMenu` (Subscribe,
#       Notifications, Profile, Select, FilterSelect, Playlist header, WatchOwner, etc.).
#     - Safe-area framing & mobile spacing in `InfoDialog`, `ConfirmDialog`, `AddToPlaylistModal`,
#       `NotificationsBell`, and centered elevated `ToastHost`/`Toast` above native bottom chrome.
replace_optional(
    "src/lib/clipboard.ts",
    "export async function copyText(text: string): Promise<boolean> {\n",
    'import { invoke } from "@tauri-apps/api/core";\n'
    'import { IS_MOBILE_RUNTIME } from "./platform";\n'
    "\n"
    "export async function copyText(text: string): Promise<boolean> {\n",
    "import invoke and IS_MOBILE_RUNTIME in clipboard",
)
replace_optional(
    "src/lib/clipboard.ts",
    "export async function copyText(text: string): Promise<boolean> {\n"
    "  try {\n",
    "export async function copyText(text: string): Promise<boolean> {\n"
    "  if (IS_MOBILE_RUNTIME) {\n"
    "    // The web view only copies during a tap on the page, and a native menu or sheet is none.\n"
    "    try {\n"
    '      await invoke("ios_glass_copy_text", { text });\n'
    "      return true;\n"
    "    } catch {\n"
    "      // Not on iOS; the page's own clipboard follows.\n"
    "    }\n"
    "  }\n"
    "  try {\n",
    "copy through the system pasteboard on iOS",
)
replace_optional(
    "src/lib/clipboard.ts",
    '    const textarea = document.createElement("textarea");\n'
    "    textarea.value = text;\n"
    '    textarea.style.position = "fixed";\n'
    '    textarea.style.opacity = "0";\n',
    '    const textarea = document.createElement("textarea");\n'
    "    textarea.value = text;\n"
    "    textarea.readOnly = true;\n"
    '    textarea.style.position = "fixed";\n'
    '    textarea.style.fontSize = "16px";\n'
    '    textarea.style.opacity = "0";\n',
    "prevent iOS keyboard/zoom during clipboard textarea fallback",
)
replace_optional(
    "src/lib/clipboard.ts",
    'export async function shareLink(title: string, url: string): Promise<"shared" | "copied" | "failed"> {\n'
    "  if (navigator.share) {\n",
    'export async function shareLink(title: string, url: string): Promise<"shared" | "copied" | "failed"> {\n'
    "  if (IS_MOBILE_RUNTIME) {\n"
    "    try {\n"
    '      await invoke("share_link_ios", { title, url });\n'
    '      return "shared";\n'
    "    } catch {\n"
    '      return (await copyText(url)) ? "copied" : "failed";\n'
    "    }\n"
    "  }\n"
    "  if (navigator.share) {\n",
    "native iOS UIActivityViewController share sheet in shareLink",
)
replace_optional(
    "src/components/common/openActions.tsx",
    "import { tabsEnabled } from '../../lib/tabs/tabsEnabled';\n",
    "import { tabsEnabled } from '../../lib/tabs/tabsEnabled';\n"
    "import { IS_ADAPTIVE_LAYOUT } from '../../lib/adaptive/runtime';\n",
    "import IS_ADAPTIVE_LAYOUT in openActions",
)
replace_optional(
    "src/components/common/openActions.tsx",
    "export function openActions(route: string, title?: string): MediaMenuAction[] {\n",
    "export function openActions(route: string, title?: string): MediaMenuAction[] {\n"
    "  if (IS_ADAPTIVE_LAYOUT) return [];\n",
    "hide desktop open-in-new-window/tab actions on iOS",
)
replace_optional(
    "src/components/ui/MediaMenu.tsx",
    'import { moveMenuFocus } from "./menuFocus";\n',
    'import { moveMenuFocus } from "./menuFocus";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n'
    'import { MobileMediaSheet } from "./MobileMediaSheet";\n',
    "import MobileMediaSheet in MediaMenu",
)
replace_optional(
    "src/components/ui/MediaMenu.tsx",
    'export function MediaMenu({ anchor, onClose, actions, header, note, groupLabels, className = "z-50" }: MediaMenuProps) {\n'
    "  const panelRef = useRef<HTMLDivElement>(null);\n",
    'export function MediaMenu({ anchor, onClose, actions, header, note, groupLabels, className = "z-50" }: MediaMenuProps) {\n'
    "  if (IS_ADAPTIVE_LAYOUT) {\n"
    "    return (\n"
    "      <MobileMediaSheet\n"
    "        onClose={onClose}\n"
    "        actions={actions}\n"
    "        header={header}\n"
    "        note={note}\n"
    "        groupLabels={groupLabels}\n"
    "      />\n"
    "    );\n"
    "  }\n"
    "  const panelRef = useRef<HTMLDivElement>(null);\n",
    "render MobileMediaSheet on mobile adaptive layouts",
)
replace_optional(
    "src/components/ui/AnchoredPortalMenu.tsx",
    'import { useExitGhost } from "../../lib/useExitGhost";\n',
    'import { useExitGhost } from "../../lib/useExitGhost";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n',
    "import IS_ADAPTIVE_LAYOUT in AnchoredPortalMenu",
)
replace_optional(
    "src/components/ui/AnchoredPortalMenu.tsx",
    "      let left = anchor.right != null ? anchor.right - width : anchor.left ?? 0;\n"
    "      left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - width - VIEWPORT_MARGIN));\n"
    "\n"
    "      const flipped = flippedRef.current || anchor.top + height > vh - VIEWPORT_MARGIN;\n"
    "      if (flipped) {\n"
    "        flippedRef.current = true;\n"
    "        const bottom = Math.max(VIEWPORT_MARGIN, vh - (anchor.flipBottom ?? anchor.top));\n"
    "        const maxTop = vh - bottom - height;\n"
    "        if (maxTop >= VIEWPORT_MARGIN) {\n"
    '          const horizontal = anchor.right != null ? "right" : "left";\n'
    "          setStyle((prev) =>\n"
    '            prev.bottom === bottom && prev.left === left && prev.top === undefined && prev.visibility === "visible"\n'
    "              ? prev\n"
    "              : {\n"
    '                  position: "fixed",\n'
    "                  bottom,\n"
    "                  left,\n"
    '                  visibility: "visible",\n'
    "                  transformOrigin: `bottom ${horizontal}`,\n"
    "                },\n"
    "          );\n"
    "          return;\n"
    "        }\n"
    "      }\n"
    "\n"
    "      const top = Math.max(VIEWPORT_MARGIN, Math.min(anchor.top, vh - height - VIEWPORT_MARGIN));\n"
    '      const horizontal = anchor.right != null ? "right" : "left";\n'
    "      setStyle((prev) =>\n"
    '        prev.top === top && prev.left === left && prev.bottom === undefined && prev.visibility === "visible"\n'
    "          ? prev\n"
    '          : { position: "fixed", top, left, visibility: "visible", transformOrigin: `top ${horizontal}` },\n'
    "      );\n",
    "      const rootStyle = IS_ADAPTIVE_LAYOUT ? getComputedStyle(document.documentElement) : null;\n"
    '      const topBarPx = rootStyle ? Number.parseFloat(rootStyle.getPropertyValue("--ios-topbar-height")) || 0 : 0;\n'
    '      const tabBarPx = rootStyle ? Number.parseFloat(rootStyle.getPropertyValue("--ios-tabbar-height")) || 0 : 0;\n'
    '      const miniPx = rootStyle ? Number.parseFloat(rootStyle.getPropertyValue("--ios-mini-player-height")) || 0 : 0;\n'
    "      const margin = IS_ADAPTIVE_LAYOUT ? 12 : VIEWPORT_MARGIN;\n"
    "      const minTop = IS_ADAPTIVE_LAYOUT ? Math.max(margin, topBarPx > 0 ? topBarPx + 6 : 56) : VIEWPORT_MARGIN;\n"
    "      const minBottom = IS_ADAPTIVE_LAYOUT ? Math.max(margin, tabBarPx, miniPx, 24) + 8 : VIEWPORT_MARGIN;\n"
    "      const availHeight = Math.max(160, vh - minTop - minBottom);\n"
    "      const clampedHeight = Math.min(height, availHeight);\n"
    "      const clampedWidth = Math.min(width, vw - margin * 2);\n"
    "\n"
    "      let left = anchor.right != null ? anchor.right - clampedWidth : anchor.left ?? 0;\n"
    "      left = Math.max(margin, Math.min(left, vw - clampedWidth - margin));\n"
    "\n"
    "      const flipped = flippedRef.current || anchor.top + clampedHeight > vh - minBottom;\n"
    "      if (flipped) {\n"
    "        flippedRef.current = true;\n"
    "        const bottom = Math.max(minBottom, vh - (anchor.flipBottom ?? anchor.top));\n"
    "        const maxTop = vh - bottom - clampedHeight;\n"
    "        if (maxTop >= minTop) {\n"
    '          const horizontal = anchor.right != null ? "right" : "left";\n'
    "          setStyle((prev) =>\n"
    '            prev.bottom === bottom && prev.left === left && prev.top === undefined && prev.visibility === "visible"\n'
    "              ? prev\n"
    "              : {\n"
    '                  position: "fixed",\n'
    "                  bottom,\n"
    "                  left,\n"
    "                  maxWidth: `calc(100vw - ${margin * 2}px)`,\n"
    "                  maxHeight: IS_ADAPTIVE_LAYOUT ? `${availHeight}px` : undefined,\n"
    "                  zIndex: IS_ADAPTIVE_LAYOUT ? 150 : undefined,\n"
    '                  visibility: "visible",\n'
    "                  transformOrigin: `bottom ${horizontal}`,\n"
    "                },\n"
    "          );\n"
    "          return;\n"
    "        }\n"
    "      }\n"
    "\n"
    "      const top = Math.max(minTop, Math.min(anchor.top, vh - clampedHeight - minBottom));\n"
    '      const horizontal = anchor.right != null ? "right" : "left";\n'
    "      setStyle((prev) =>\n"
    '        prev.top === top && prev.left === left && prev.bottom === undefined && prev.visibility === "visible"\n'
    "          ? prev\n"
    "          : {\n"
    '              position: "fixed",\n'
    "              top,\n"
    "              left,\n"
    "              maxWidth: `calc(100vw - ${margin * 2}px)`,\n"
    "              maxHeight: IS_ADAPTIVE_LAYOUT ? `${availHeight}px` : undefined,\n"
    "              zIndex: IS_ADAPTIVE_LAYOUT ? 150 : undefined,\n"
    '              visibility: "visible",\n'
    "              transformOrigin: `top ${horizontal}`,\n"
    "            },\n"
    "      );\n",
    "safe-area-aware popover clamping in AnchoredPortalMenu",
)
replace_optional(
    "src/components/ui/AnchoredPortalMenu.tsx",
    '    const onPointerDown = (event: MouseEvent) => {\n'
    '      if (ref.current && !ref.current.contains(event.target as Node)) onClose();\n'
    '    };\n',
    '    const onPointerDown = (event: Event) => {\n'
    '      if (ref.current && !ref.current.contains(event.target as Node)) onClose();\n'
    '    };\n',
    "widen outside-press listener type in AnchoredPortalMenu",
)
replace_optional(
    "src/components/ui/AnchoredPortalMenu.tsx",
    '    document.addEventListener("mousedown", onPointerDown);\n',
    '    document.addEventListener("mousedown", onPointerDown);\n'
    '    document.addEventListener("pointerdown", onPointerDown);\n',
    "add pointerdown dismissal in AnchoredPortalMenu",
)
replace_optional(
    "src/components/ui/AnchoredPortalMenu.tsx",
    '      document.removeEventListener("mousedown", onPointerDown);\n',
    '      document.removeEventListener("mousedown", onPointerDown);\n'
    '      document.removeEventListener("pointerdown", onPointerDown);\n',
    "remove pointerdown dismissal in AnchoredPortalMenu",
)
replace_optional(
    "src/components/ui/AnchoredPortalMenu.tsx",
    "  return createPortal(\n"
    "    <div\n"
    "      ref={ref}\n"
    "      style={style}\n"
    "      onClick={(event) => event.stopPropagation()}\n"
    "      onContextMenu={(event) => event.preventDefault()}\n"
    '      className={className ? `animate-menu-in ${className}` : "animate-menu-in"}\n'
    "    >\n"
    "      {children}\n"
    "    </div>,\n"
    "    document.body,\n"
    "  );\n",
    "  return createPortal(\n"
    "    <>\n"
    "      {IS_ADAPTIVE_LAYOUT && (\n"
    "        <div\n"
    '          aria-hidden="true"\n'
    '          className="fixed inset-0 z-[149] bg-chrome-black/35 backdrop-blur-[2px] transition-opacity"\n'
    "          onPointerDown={(event) => {\n"
    "            event.stopPropagation();\n"
    "          }}\n"
    "          onClick={(event) => {\n"
    "            event.stopPropagation();\n"
    "            onClose();\n"
    "          }}\n"
    "        />\n"
    "      )}\n"
    "      <div\n"
    '        data-flow-overlay="true"\n'
    "        ref={ref}\n"
    "        style={style}\n"
    "        onClick={(event) => event.stopPropagation()}\n"
    "        onContextMenu={(event) => event.preventDefault()}\n"
    '        className={className ? `animate-menu-in ${className}` : "animate-menu-in"}\n'
    "      >\n"
    "        {children}\n"
    "      </div>\n"
    "    </>,\n"
    "    document.body,\n"
    "  );\n",
    "mark AnchoredPortalMenu as video overlay with tap-swallowing mobile backdrop",
)
replace_optional(
    "src/components/ui/InfoDialog.tsx",
    '      className="fixed inset-0 z-[130] flex items-center justify-center bg-chrome-black/70 p-4"\n',
    '      className="fixed inset-0 z-[130] flex items-center justify-center bg-chrome-black/70 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]"\n',
    "InfoDialog safe-area padding",
)
replace_optional(
    "src/components/ui/InfoDialog.tsx",
    '        className={`flex max-h-full w-full ${wide ? "max-w-3xl": "max-w-xl"} flex-col overflow-hidden rounded-2xl border border-outline-soft bg-surface-container`}\n'
    '      >\n'
    '        <div className="flex items-center justify-between border-b border-outline-soft px-6 py-4">\n',
    '        className={`flex max-h-[85vh] w-full ${wide ? "max-w-3xl": "max-w-xl"} flex-col overflow-hidden rounded-2xl border border-outline-soft bg-surface-container shadow-2xl`}\n'
    '      >\n'
    '        <div className="flex items-center justify-between border-b border-outline-soft px-4 py-3.5 sm:px-6 sm:py-4">\n',
    "InfoDialog compact mobile header and max-height",
)
replace_optional(
    "src/components/ui/InfoDialog.tsx",
    '        <div className="overflow-y-auto p-6">{children}</div>\n',
    '        <div className="overflow-y-auto p-4 sm:p-6">{children}</div>\n',
    "InfoDialog compact mobile body padding",
)
replace_optional(
    "src/components/ui/ConfirmDialog.tsx",
    '      className="fixed inset-0 z-[140] flex items-center justify-center bg-chrome-black/70 p-4"\n',
    '      className="fixed inset-0 z-[140] flex items-center justify-center bg-chrome-black/70 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]"\n',
    "ConfirmDialog safe-area padding",
)
replace_optional(
    "src/components/playlist/AddToPlaylistModal.tsx",
    '        className="w-full max-w-sm rounded-2xl border border-outline-soft bg-surface-container p-5"\n',
    '        className="flex max-h-[85vh] w-full max-w-sm flex-col rounded-2xl border border-outline-soft bg-surface-container p-5 shadow-2xl"\n',
    "AddToPlaylistModal scrollable mobile height cap",
)
replace_optional(
    "src/components/playlist/AddToPlaylistModal.tsx",
    '        <div className="mt-4 max-h-72 space-y-1 overflow-y-auto">\n',
    '        <div className="mt-4 min-h-0 flex-1 space-y-1 overflow-y-auto">\n',
    "AddToPlaylistModal flexible scrollable playlist list",
)
replace_optional(
    "src/components/notifications/NotificationsBell.tsx",
    '          className="z-[70] flex max-h-[70vh] w-[22rem] flex-col overflow-hidden rounded-2xl border border-outline-soft bg-surface-container-high"\n',
    '          className="z-[130] flex max-h-[70vh] w-[min(24rem,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-outline-soft bg-surface-container-high shadow-2xl"\n',
    "NotificationsBell responsive phone width and shadow",
)
replace_optional(
    "src/components/profiles/ProfileMenuButton.tsx",
    '            className="w-72 rounded-xl border border-outline-soft bg-surface-container-high p-1.5 text-sm text-chrome-neutral-200"\n',
    '            className="w-[min(19rem,calc(100vw-24px))] rounded-2xl border border-outline-soft bg-surface-container-high p-2 text-sm text-chrome-neutral-200 shadow-2xl"\n',
    "ProfileMenuButton elevated rounded phone card",
)
replace_optional(
    "src/components/layout/ToastHost.tsx",
    'const ABOVE_BARS = `max(24px, var(${BOTTOM_INSET_VAR}, 0px))`;\n',
    'const ABOVE_BARS = `calc(max(12px, var(--ios-tabbar-height, 0px), var(--ios-mini-player-height, 0px), var(${BOTTOM_INSET_VAR}, 0px), env(safe-area-inset-bottom, 0px)) + 12px)`;\n',
    "ToastHost dock cleanly above native iOS tab bar and music mini-player",
)
replace_optional(
    "src/components/layout/ToastHost.tsx",
    '      className="pointer-events-none fixed end-6 z-[100] w-[360px] max-w-[calc(100vw-3rem)] transition-[bottom] duration-200 ease-out"\n'
    "      style={{ bottom: fullPlayerOpen ? 24 : ABOVE_BARS }}\n",
    '      className="pointer-events-none fixed inset-x-4 z-[125] mx-auto w-auto max-w-[390px] transition-[bottom] duration-200 ease-out sm:inset-x-auto sm:end-6 sm:mx-0 sm:w-[360px]"\n'
    '      style={{ bottom: fullPlayerOpen ? "calc(env(safe-area-inset-bottom, 0px) + 78px)" : ABOVE_BARS }}\n',
    "ToastHost centered phone layout with safe-area bottom",
)
replace_optional(
    "src/components/ui/Toast.tsx",
    '    <div className="flex w-full items-center gap-3 rounded-2xl border border-outline-soft bg-surface-container-high p-2.5 text-sm text-chrome-neutral-100">\n',
    '    <div className="flex w-full items-center gap-3 rounded-2xl border border-outline-soft bg-surface-container-high px-3 py-2.5 text-sm text-chrome-neutral-100 shadow-xl shadow-chrome-black/40">\n',
    "Toast elevated shadow and clean phone padding",
)

replace_optional(
    "src/components/layout/PageWrapper.tsx",
    "import { Suspense, useEffect, useRef } from 'react';\n",
    "import { Suspense, useEffect, useRef } from 'react';\n"
    "import { createPortal } from 'react-dom';\n",
    "import createPortal in PageWrapper",
)
replace_optional(
    "src/components/layout/PageWrapper.tsx",
    '      {usesDrawer && (\n'
    '        <div\n'
    '          data-open={isWatchSidebarOpen}\n'
    '          inert={!isWatchSidebarOpen}\n'
    '          className={`fixed inset-x-0 bottom-0 top-0 z-50 flex ${\n'
    '            isWatchSidebarOpen ? \'\' : \'pointer-events-none\'\n'
    '          }`}\n'
    '        >\n'
    '          <button\n'
    '            type="button"\n'
    '            tabIndex={-1}\n'
    '            aria-label={getString(\'sidebar_close\')}\n'
    '            className="sidebar-scrim absolute inset-0 bg-chrome-black/60"\n'
    '            onClick={() => setWatchSidebarOpen(false)}\n'
    '          />\n'
    '          <div ref={drawerRef} className="sidebar-drawer relative h-full">\n'
    '            <Sidebar mode="overlay" />\n'
    '          </div>\n'
    '        </div>\n'
    '      )}\n',
    '      {usesDrawer && typeof document !== "undefined" && createPortal(\n'
    '        <div\n'
    '          data-open={isWatchSidebarOpen}\n'
    '          data-flow-overlay={isWatchSidebarOpen ? "true" : undefined}\n'
    '          inert={!isWatchSidebarOpen}\n'
    '          className={`fixed inset-x-0 bottom-0 top-0 z-[90] flex ${\n'
    '            isWatchSidebarOpen ? \'\' : \'pointer-events-none\'\n'
    '          }`}\n'
    '        >\n'
    '          <button\n'
    '            type="button"\n'
    '            tabIndex={-1}\n'
    '            aria-label={getString(\'sidebar_close\')}\n'
    '            className="sidebar-scrim absolute inset-0 bg-chrome-black/60"\n'
    '            onClick={() => setWatchSidebarOpen(false)}\n'
    '          />\n'
    '          <div ref={drawerRef} className="sidebar-drawer relative h-full">\n'
    '            <Sidebar mode="overlay" />\n'
    '          </div>\n'
    '        </div>,\n'
    '        document.body,\n'
    '      )}\n',
    "portal sidebar drawer to document.body above floating miniplayer",
)

# 7h. Back-navigation & Sidebar polish:
#     - Leaving any `/watch/` route while the player is docked must always minimize (or dismiss) it,
#       even if `previousWatchId !== currentVideoId` after rapid back-navigation between videos.
#     - Remove the redundant second chevron on the Subscriptions header in the mobile Sidebar drawer.
replace_optional(
    "src/lib/watchRouteSync.ts",
    '  if (nextWatchId !== null || input.previousWatchId !== currentVideoId || input.videoPlayerMode !== "watch") {\n'
    '    return "none";\n'
    "  }\n",
    '  if (nextWatchId !== null || input.previousWatchId === null || input.videoPlayerMode !== "watch") {\n'
    '    return "none";\n'
    "  }\n",
    "always minimize docked player when leaving any /watch/ route",
)
replace_optional(
    "src/lib/watchRouteSync.test.ts",
    '  it("keeps the player when the page left was another video\'s", () => {\n'
    '    expect(decideRouteChangePlayerAction({ ...base, previousWatchId: "b" })).toBe("none");\n'
    "  });\n",
    '  it("minimizes the docked player when leaving any watch route on iOS", () => {\n'
    '    expect(decideRouteChangePlayerAction({ ...base, previousWatchId: "b" })).toBe("enter-pip");\n'
    "  });\n",
    "update watchRouteSync test for iOS docked minimize behavior",
)
replace_optional(
    "src/components/layout/Sidebar.tsx",
    "  const isSubsSectionCollapsed = useUiStore((s) => s.isSubsSectionCollapsed);\n"
    "  const toggleSubsSection = useUiStore((s) => s.toggleSubsSection);\n",
    "  const isSubsSectionCollapsed = false;\n",
    "remove unused toggleSubsSection in Sidebar",
)
replace_optional(
    "src/components/layout/Sidebar.tsx",
    "              <SectionHeader\n"
    "                label={getString('sidebar_subscriptions')}\n"
    '                to="/subscriptions"\n'
    "                onClick={closeOverlay}\n"
    "                collapsed={isSubsSectionCollapsed}\n"
    "                onToggleCollapse={toggleSubsSection}\n"
    "              />\n",
    "              <SectionHeader\n"
    "                label={getString('sidebar_subscriptions')}\n"
    '                to="/subscriptions"\n'
    "                onClick={closeOverlay}\n"
    "              />\n",
    "remove duplicate collapse chevron on Subscriptions in Sidebar",
)

# 7i. Mobile YouTube-style Watch History page (`History.tsx`, `HistoryDateGroup.tsx`):
#     - Scrollable compact header (search bar + filter chips + compact sort/year/actions row)
#       instead of a fixed desktop header eating 75% of the phone screen.
#     - Vertical YouTube-style compact horizontal video rows grouped by day instead of tiny
#       horizontal carousels.
replace_optional(
    "src/pages/History.tsx",
    'import { useUiStore } from "../store/useUiStore";\n',
    'import { useUiStore } from "../store/useUiStore";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../lib/adaptive/runtime";\n',
    "import IS_ADAPTIVE_LAYOUT in History",
)
replace_optional(
    "src/pages/History.tsx",
    "  const groupItems = useMemo(() => {\n"
    "    const items = visibleGroups.map((group) => (\n"
    '      <div key={group.dateLabel} className="pb-10">\n',
    "  const mobileControlsHeader = IS_ADAPTIVE_LAYOUT ? (\n"
    '    <div key="__mobile_header" className="mb-4 flex flex-col gap-2.5 pt-2">\n'
    '      <div className="flex items-center gap-2">\n'
    "        <SearchInput\n"
    "          value={searchQuery}\n"
    "          onChange={(event) => setSearchQuery(event.target.value)}\n"
    '          placeholder={getString("search_history_placeholder")}\n'
    '          containerClassName="min-w-0 flex-1"\n'
    "          disabled={loading || history.length === 0}\n"
    "        />\n"
    "        <Button\n"
    '          type="button"\n'
    '          variant="secondary"\n'
    '          size="sm"\n'
    "          onClick={() => void handleDeleteShorts()}\n"
    "          disabled={loading || history.length === 0}\n"
    '          title={getString("history_delete_shorts")}\n'
    '          aria-label={getString("history_delete_shorts")}\n'
    '          className="h-10 shrink-0 px-2.5"\n'
    "        >\n"
    '          <ShortsIcon className="h-4 w-4" />\n'
    "        </Button>\n"
    "        <Button\n"
    '          type="button"\n'
    '          variant="destructive"\n'
    '          size="sm"\n'
    "          onClick={() => setShowClearConfirm(true)}\n"
    "          disabled={loading || history.length === 0}\n"
    '          title={getString("clear_all")}\n'
    '          aria-label={getString("clear_all")}\n'
    '          className="h-10 shrink-0 px-2.5"\n'
    "        >\n"
    "          <Trash2 size={15} />\n"
    "        </Button>\n"
    "      </div>\n"
    "      <CategoryChips\n"
    "        categories={filters.map((f) => f.label)}\n"
    "        activeCategory={activeLabel}\n"
    "        onCategoryChange={(label) =>\n"
    '          setFilter(filters.find((f) => f.label === label)?.key ?? "all")\n'
    "        }\n"
    "        sticky={false}\n"
    '        className="py-0"\n'
    "      />\n"
    '      <div className="grid grid-cols-2 gap-2">\n'
    "        <Select\n"
    "          value={sort}\n"
    "          onChange={(value) => setSort(value as HistorySort)}\n"
    "          options={[\n"
    '            { value: "newest", label: getString("history_sort_newest") },\n'
    '            { value: "oldest", label: getString("history_sort_oldest") },\n'
    "          ]}\n"
    '          className="w-full whitespace-nowrap"\n'
    "        />\n"
    "        <Select\n"
    '          value={year === null ? "" : String(year)}\n'
    "          onChange={(value) => setYear(value ? Number(value) : null)}\n"
    "          options={[\n"
    '            { value: "", label: getString("history_filter_all_years") },\n'
    "            ...years.map((option) => ({ value: String(option), label: String(option) })),\n"
    "          ]}\n"
    '          className="w-full whitespace-nowrap"\n'
    "        />\n"
    "      </div>\n"
    "    </div>\n"
    "  ) : null;\n"
    "\n"
    "  const groupItems = useMemo(() => {\n"
    "    const items = visibleGroups.map((group) => (\n"
    '      <div key={group.dateLabel} className={IS_ADAPTIVE_LAYOUT ? "pb-6" : "pb-10"}>\n',
    "mobile scrollable compact header in History",
)
replace_optional(
    "src/pages/History.tsx",
    "    // The list scrolls on its own, so it leaves the room under the player bar itself.\n"
    '    items.push(<div key="__bottom_space" aria-hidden className="pb-app-chrome" />);\n'
    "    return items;\n"
    "  }, [visibleGroups, filter, expandedGroups, hasMore, loadingMore]);\n",
    "    if (mobileControlsHeader) items.unshift(mobileControlsHeader);\n"
    "    // The list scrolls on its own, so it leaves the room under the player bar itself.\n"
    '    items.push(<div key="__bottom_space" aria-hidden className="pb-app-chrome" />);\n'
    "    return items;\n"
    "  }, [visibleGroups, filter, expandedGroups, hasMore, loadingMore, mobileControlsHeader]);\n",
    "prepend mobile header into VList in History",
)
replace_optional(
    "src/pages/History.tsx",
    '  return (\n'
    '    <div className="flex min-h-0 flex-1 flex-col overflow-hidden pt-6">\n'
    '      <div className="mx-auto w-full shrink-0 px-4 sm:px-6 lg:px-8">\n',
    '  return (\n'
    '    <div className={IS_ADAPTIVE_LAYOUT ? "flex min-h-0 flex-1 flex-col overflow-hidden" : "flex min-h-0 flex-1 flex-col overflow-hidden pt-6"}>\n'
    '      {!IS_ADAPTIVE_LAYOUT && (\n'
    '      <div className="mx-auto w-full shrink-0 px-4 sm:px-6 lg:px-8">\n',
    "hide pinned desktop header on mobile in History",
)
replace_optional(
    "src/pages/History.tsx",
    "        </div>\n"
    "      </div>\n"
    "\n"
    "      {loading ? (\n",
    "        </div>\n"
    "      </div>\n"
    "      )}\n"
    "      {IS_ADAPTIVE_LAYOUT && (loading || history.length === 0 || visibleGroups.length === 0) && (\n"
    '        <div className="mx-auto w-full shrink-0 px-4">{mobileControlsHeader}</div>\n'
    "      )}\n"
    "\n"
    "      {loading ? (\n",
    "close desktop header conditional and show mobile header on empty state in History",
)
replace_optional(
    "src/pages/History.tsx",
    '          className="mt-8 w-full flex-1 min-h-0 px-4 sm:px-6 lg:px-8"\n',
    '          className={IS_ADAPTIVE_LAYOUT ? "w-full flex-1 min-h-0 px-3.5" : "mt-8 w-full flex-1 min-h-0 px-4 sm:px-6 lg:px-8"}\n',
    "remove top margin on mobile History VList",
)
replace_optional(
    "src/pages/History.tsx",
    '        <div className="fixed inset-0 z-50 flex items-center justify-center bg-chrome-black/75 p-4">\n',
    '        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-chrome-black/75 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]">\n',
    "elevate Clear Watch History confirm modal above native tab bar",
)
replace_optional(
    "src/components/history/HistoryDateGroup.tsx",
    'import { joinIsolated } from "../../lib/direction";\n',
    'import { X } from "lucide-react";\n'
    'import { joinIsolated } from "../../lib/direction";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n'
    'import { formatDuration } from "../../lib/downloadOptions";\n',
    "import mobile row helpers in HistoryDateGroup",
)
replace_optional(
    "src/components/history/HistoryDateGroup.tsx",
    "  return (\n"
    '    <section className="min-w-0">\n',
    "  if (IS_ADAPTIVE_LAYOUT) {\n"
    "    return (\n"
    '      <section className="min-w-0">\n'
    '        <div className="mb-2.5 flex items-baseline justify-between gap-3 px-0.5">\n'
    '          <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{dateLabel}</h2>\n'
    '          {countLabel && <span className="text-xs text-chrome-neutral-400">{countLabel}</span>}\n'
    "        </div>\n"
    "        {plainVideos.length > 0 && (\n"
    '          <div className="flex flex-col gap-3">\n'
    "            {plainVideos.map((video, index) => {\n"
    "              const progress =\n"
    "                video.watchProgressPercent && video.watchProgressPercent > 0\n"
    "                  ? Math.min(100, Math.round(video.watchProgressPercent))\n"
    "                  : 0;\n"
    "              return (\n"
    "                <div\n"
    "                  key={getHistoryVideoKey(video, index)}\n"
    '                  className="flex items-start gap-3 active:opacity-80"\n'
    "                >\n"
    "                  <button\n"
    '                    type="button"\n'
    "                    onClick={() => onPlay(video)}\n"
    '                    className="relative aspect-video w-[156px] shrink-0 overflow-hidden rounded-lg bg-chrome-zinc-900"\n'
    "                  >\n"
    "                    {video.thumbnailUrl && (\n"
    "                      <img\n"
    "                        src={video.thumbnailUrl}\n"
    "                        alt={video.title}\n"
    '                        loading="lazy"\n'
    '                        className="h-full w-full object-cover"\n'
    "                      />\n"
    "                    )}\n"
    "                    {video.durationSeconds && video.durationSeconds > 0 && (\n"
    '                      <span className="absolute bottom-1.5 end-1.5 rounded bg-chrome-black/85 px-1 py-0.5 text-[11px] font-semibold leading-none text-chrome-white">\n'
    "                        {formatDuration(video.durationSeconds)}\n"
    "                      </span>\n"
    "                    )}\n"
    "                    {progress > 0 && (\n"
    '                      <div className="absolute inset-x-0 bottom-0 h-[3px] bg-chrome-white/25">\n'
    '                        <div className="h-full bg-[var(--color-primary)]" style={{ width: `${progress}%` }} />\n'
    "                      </div>\n"
    "                    )}\n"
    "                  </button>\n"
    "                  <button\n"
    '                    type="button"\n'
    "                    onClick={() => onPlay(video)}\n"
    '                    className="flex min-w-0 flex-1 flex-col text-start"\n'
    "                  >\n"
    '                    <span dir="auto" className="line-clamp-2 text-[14px] font-medium leading-snug text-chrome-neutral-100">\n'
    "                      {video.title}\n"
    "                    </span>\n"
    '                    <span dir="auto" className="mt-1 truncate text-xs text-chrome-neutral-400">\n'
    "                      {video.channelName}\n"
    "                    </span>\n"
    "                  </button>\n"
    "                  <button\n"
    '                    type="button"\n'
    '                    aria-label={getString("music_remove_from_history")}\n'
    "                    onClick={() => onRemoveFromHistory(video.id)}\n"
    '                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-chrome-neutral-400 active:bg-surface-container-highest"\n'
    "                  >\n"
    '                    <X className="h-4 w-4" />\n'
    "                  </button>\n"
    "                </div>\n"
    "              );\n"
    "            })}\n"
    "          </div>\n"
    "        )}\n"
    "        {musicVideos.length > 0 && (\n"
    '          <div className={plainVideos.length > 0 ? "mt-5" : ""}>\n'
    "            <MusicHistoryGrid videos={musicVideos} onRemoveFromHistory={onRemoveFromHistory} />\n"
    "          </div>\n"
    "        )}\n"
    "      </section>\n"
    "    );\n"
    "  }\n"
    "\n"
    "  return (\n"
    '    <section className="min-w-0">\n',
    "YouTube-style compact vertical video rows on mobile HistoryDateGroup",
)

# 7i. YouTube-iOS-style Channel header & sticky tabs:
#     - `<main>` starts flush below `--ios-topbar-height` (via `PageWrapper.tsx` above), so the
#       top band stays solid `bg-background` and scrolling videos never peek above the tab strip.
#     - On mobile, `ChannelTabs` gives full horizontal width to the scrollable tabs (`Home`,
#       `Videos`, `Shorts`, `Live`, `Playlists`) and collapses channel search into a compact
#       icon button that expands inline when tapped.
#     - `ChannelHero` uses compact phone proportions for banner, avatar, and title.
replace_optional(
    "src/components/channel/ChannelTabs.tsx",
    'import React from "react";\n'
    'import { X } from "lucide-react";\n',
    'import React, { useState } from "react";\n'
    'import { Search, X } from "lucide-react";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n',
    "import mobile search toggle in ChannelTabs",
)
replace_optional(
    "src/components/channel/ChannelTabs.tsx",
    "export const ChannelTabs: React.FC<ChannelTabsProps> = ({\n"
    "  tabs,\n"
    "  activeKind,\n"
    "  onTabChange,\n"
    "  searchQuery,\n"
    "  onSearchQueryChange,\n"
    "  onSearchSubmit,\n"
    "  onSearchClear,\n"
    "}) => (\n"
    '  <div className="sticky top-0 z-40 w-full border-b border-outline-soft bg-background">\n'
    '    <div className="mx-auto px-4 sm:px-6 lg:px-8">\n'
    '      <div className="flex h-14 items-center justify-between gap-4 overflow-x-auto">\n'
    "        <UnderlineTabs\n"
    "          fill\n"
    '          className="min-w-0"\n'
    '          label={getString("channel_tabs_label")}\n'
    '          groups={[{ key: "tabs", tabs: tabs.map((tab) => ({ key: tab.kind, label: tabLabel(tab) })) }]}\n'
    "          active={activeKind}\n"
    "          onChange={(kind) => {\n"
    "            const tab = tabs.find((candidate) => candidate.kind === kind);\n"
    "            if (tab) onTabChange(tab);\n"
    "          }}\n"
    "        />\n"
    "\n"
    '        <div className="flex shrink-0 items-center gap-1">\n'
    "          <SearchInput\n"
    "            value={searchQuery}\n"
    "            onChange={(e) => onSearchQueryChange(e.target.value)}\n"
    "            onKeyDown={(e) => {\n"
    '              if (e.key === "Enter") onSearchSubmit();\n'
    "            }}\n"
    '            placeholder={getString("channel_search_placeholder")}\n'
    '            containerClassName="w-40 sm:w-56"\n'
    '            className="h-9 rounded-full"\n'
    "          />\n"
    "          {searchQuery && (\n"
    "            <button\n"
    '              type="button"\n'
    '              aria-label={getString("channel_search_clear")}\n'
    "              onClick={onSearchClear}\n"
    '              className="grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors hover:bg-surface-container-high"\n'
    "            >\n"
    "              <X size={14} />\n"
    "            </button>\n"
    "          )}\n"
    "        </div>\n"
    "      </div>\n"
    "    </div>\n"
    "  </div>\n"
    ");\n",
    "export const ChannelTabs: React.FC<ChannelTabsProps> = ({\n"
    "  tabs,\n"
    "  activeKind,\n"
    "  onTabChange,\n"
    "  searchQuery,\n"
    "  onSearchQueryChange,\n"
    "  onSearchSubmit,\n"
    "  onSearchClear,\n"
    "}) => {\n"
    "  const [mobileSearchOpen, setMobileSearchOpen] = useState(Boolean(searchQuery));\n"
    "\n"
    "  if (IS_ADAPTIVE_LAYOUT) {\n"
    "    const showSearchBar = mobileSearchOpen || Boolean(searchQuery);\n"
    "    return (\n"
    '      <div className="sticky top-0 z-40 w-full border-b border-outline-soft bg-background">\n'
    '        <div className="mx-auto px-3 sm:px-6">\n'
    "          {showSearchBar ? (\n"
    '            <div className="flex h-12 items-center gap-2">\n'
    "              <SearchInput\n"
    "                autoFocus\n"
    "                value={searchQuery}\n"
    "                onChange={(e) => onSearchQueryChange(e.target.value)}\n"
    "                onKeyDown={(e) => {\n"
    '                  if (e.key === "Enter") onSearchSubmit();\n'
    '                  if (e.key === "Escape") {\n'
    "                    onSearchClear();\n"
    "                    setMobileSearchOpen(false);\n"
    "                  }\n"
    "                }}\n"
    '                placeholder={getString("channel_search_placeholder")}\n'
    '                containerClassName="min-w-0 flex-1"\n'
    '                className="h-9 rounded-full"\n'
    "              />\n"
    "              <button\n"
    '                type="button"\n'
    '                aria-label={getString("channel_search_clear")}\n'
    "                onClick={() => {\n"
    "                  onSearchClear();\n"
    "                  setMobileSearchOpen(false);\n"
    "                }}\n"
    '                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-300 active:bg-surface-container-high"\n'
    "              >\n"
    "                <X size={18} />\n"
    "              </button>\n"
    "            </div>\n"
    "          ) : (\n"
    '            <div className="flex h-12 items-center gap-1">\n'
    '              <div className="min-w-0 flex-1 overflow-x-auto no-scrollbar">\n'
    "                <UnderlineTabs\n"
    "                  fill\n"
    '                  className="min-w-0"\n'
    '                  label={getString("channel_tabs_label")}\n'
    '                  groups={[{ key: "tabs", tabs: tabs.map((tab) => ({ key: tab.kind, label: tabLabel(tab) })) }]}\n'
    "                  active={activeKind}\n"
    "                  onChange={(kind) => {\n"
    "                    const tab = tabs.find((candidate) => candidate.kind === kind);\n"
    "                    if (tab) onTabChange(tab);\n"
    "                  }}\n"
    "                />\n"
    "              </div>\n"
    "              <button\n"
    '                type="button"\n'
    '                aria-label={getString("channel_search_placeholder")}\n'
    "                onClick={() => setMobileSearchOpen(true)}\n"
    '                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-300 active:bg-surface-container-high"\n'
    "              >\n"
    "                <Search size={18} />\n"
    "              </button>\n"
    "            </div>\n"
    "          )}\n"
    "        </div>\n"
    "      </div>\n"
    "    );\n"
    "  }\n"
    "\n"
    "  return (\n"
    '    <div className="sticky top-0 z-40 w-full border-b border-outline-soft bg-background">\n'
    '      <div className="mx-auto px-4 sm:px-6 lg:px-8">\n'
    '        <div className="flex h-14 items-center justify-between gap-4 overflow-x-auto">\n'
    "          <UnderlineTabs\n"
    "            fill\n"
    '            className="min-w-0"\n'
    '            label={getString("channel_tabs_label")}\n'
    '            groups={[{ key: "tabs", tabs: tabs.map((tab) => ({ key: tab.kind, label: tabLabel(tab) })) }]}\n'
    "            active={activeKind}\n"
    "            onChange={(kind) => {\n"
    "              const tab = tabs.find((candidate) => candidate.kind === kind);\n"
    "              if (tab) onTabChange(tab);\n"
    "            }}\n"
    "          />\n"
    "\n"
    '          <div className="flex shrink-0 items-center gap-1">\n'
    "            <SearchInput\n"
    "              value={searchQuery}\n"
    "              onChange={(e) => onSearchQueryChange(e.target.value)}\n"
    "              onKeyDown={(e) => {\n"
    '                if (e.key === "Enter") onSearchSubmit();\n'
    "              }}\n"
    '              placeholder={getString("channel_search_placeholder")}\n'
    '              containerClassName="w-40 sm:w-56"\n'
    '              className="h-9 rounded-full"\n'
    "            />\n"
    "            {searchQuery && (\n"
    "              <button\n"
    '                type="button"\n'
    '                aria-label={getString("channel_search_clear")}\n'
    "                onClick={onSearchClear}\n"
    '                className="grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors hover:bg-surface-container-high"\n'
    "              >\n"
    "                <X size={14} />\n"
    "              </button>\n"
    "            )}\n"
    "          </div>\n"
    "        </div>\n"
    "      </div>\n"
    "    </div>\n"
    "  );\n"
    "};\n",
    "YouTube-style full-width ChannelTabs with collapsible mobile search",
)
replace_optional(
    "src/components/channel/ChannelHero.tsx",
    '      <div className="relative h-48 w-full bg-surface-container-low md:h-64">\n',
    '      <div className="relative h-28 w-full bg-surface-container-low sm:h-48 md:h-64">\n',
    "ChannelHero compact mobile banner height",
)
replace_optional(
    "src/components/channel/ChannelHero.tsx",
    '            <div className="-mt-16 h-32 w-32 shrink-0 overflow-hidden rounded-full border-4 border-background bg-surface-container-high">\n',
    '            <div className="-mt-10 h-20 w-20 shrink-0 overflow-hidden rounded-full border-4 border-background bg-surface-container-high sm:-mt-16 sm:h-32 sm:w-32">\n',
    "ChannelHero compact mobile avatar",
)
replace_optional(
    "src/components/channel/ChannelHero.tsx",
    '              <h1 dir="auto" className="flex items-center justify-center gap-2 text-4xl font-bold tracking-tight text-chrome-neutral-100 md:justify-start">\n',
    '              <h1 dir="auto" className="flex items-center justify-center gap-2 text-2xl font-bold tracking-tight text-chrome-neutral-100 sm:text-4xl md:justify-start">\n',
    "ChannelHero responsive mobile title",
)

# 7j. Mobile-first Library quick-access shortcuts (replaces the old desktop Sidebar "You" links
#     so every destination — History, Playlists, Watch Later, Likes, Downloads, Albums, Saved
#     Shorts, Notes, Local Media, Your Taste, Explore, Titles — is 1 tap away on iOS).
replace_optional(
    "src/pages/LibraryPage.tsx",
    'import { Bookmark, Clock, Disc3, Download, FolderOpen, HardDriveDownload, History, ListVideo, Music2, ThumbsUp } from "lucide-react";\n',
    'import { Bookmark, Clock, Compass, Disc3, Download, Film, FolderOpen, HardDriveDownload, History, ListVideo, Music2, Sparkles, StickyNote, ThumbsUp } from "lucide-react";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../lib/adaptive/runtime";\n',
    "import mobile Library shortcut icons",
)
replace_optional(
    "src/pages/LibraryPage.tsx",
    '  const handleOpenAlbum = (album: StoredAlbum) => {\n'
    '    navigate(albumDetailPath(album));\n'
    '  };\n',
    '  const handleOpenAlbum = (album: StoredAlbum) => {\n'
    '    navigate(albumDetailPath(album));\n'
    '  };\n'
    '\n'
    '  const quickLinks = [\n'
    '    { to: "/history", icon: History, label: getString("library_history_label") },\n'
    '    { to: "/playlists", icon: ListVideo, label: getString("library_playlists_label") },\n'
    '    { to: "/watch-later", icon: Clock, label: getString("library_watch_later_label") },\n'
    '    { to: "/liked", icon: ThumbsUp, label: getString("library_likes_label") },\n'
    '    { to: "/downloads", icon: Download, label: getString("library_downloads_label") },\n'
    '    ...(musicEnabled ? [{ to: "/albums", icon: Disc3, label: getString("albums_title") }] : []),\n'
    '    ...(shortsEnabled ? [{ to: "/saved-shorts", icon: Bookmark, label: getString("library_saved_shorts_label") }] : []),\n'
    '    { to: "/notes", icon: StickyNote, label: getString("notes_title") },\n'
    '    { to: "/local-media", icon: FolderOpen, label: getString("library_local_media_label") },\n'
    '    { to: "/feed", icon: Sparkles, label: getString("sidebar_flowneuron") },\n'
    '    { to: "/explore", icon: Compass, label: getString("sidebar_explore") },\n'
    '    ...(titlesEnabled ? [{ to: "/titles", icon: Film, label: getString("titles_nav") }] : []),\n'
    '  ];\n',
    "define mobile Library quickLinks",
)
replace_optional(
    "src/pages/LibraryPage.tsx",
    '      </header>\n'
    '\n'
    '      <RecapEntryCard />\n',
    '      </header>\n'
    '\n'
    '      {IS_ADAPTIVE_LAYOUT && (\n'
    '        <nav aria-label={getString("library_page_title")} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 no-scrollbar sm:-mx-6 sm:px-6">\n'
    '          {quickLinks.map(({ to, icon: Icon, label }) => (\n'
    '            <button\n'
    '              key={to}\n'
    '              type="button"\n'
    '              onClick={() => navigate(to)}\n'
    '              className="flex shrink-0 items-center gap-2 rounded-full border border-outline-soft bg-surface-container-high px-3.5 py-2 text-xs font-medium text-chrome-neutral-100 active:scale-95 active:bg-surface-container-highest"\n'
    '            >\n'
    '              <Icon size={15} className="text-chrome-neutral-300" />\n'
    '              <span>{label}</span>\n'
    '            </button>\n'
    '          ))}\n'
    '        </nav>\n'
    '      )}\n'
    '\n'
    '      <RecapEntryCard />\n',
    "mobile Library quick-access shortcuts bar",
)

# 7k. Mobile polish from iOS Simulator QA:
#     - `GlobalVideoPlayer`: tag `glowHost` with `data-flow-glow-host` so `nativePlayer.ts`
#       makes it transparent and cuts the player hole out of `[data-player-ambient]` (fixes
#       inline portrait video being hidden behind upstream's new `glowHost` layer).
#     - `RecapEntryCard`: stack vertically on narrow phones so long localized text & button
#       never collide.
#     - `MusicItemCard`: render duration and action buttons side-by-side on touch devices
#       instead of overlapping `absolute end-0`.
replace_optional(
    "src/components/watch/GlobalVideoPlayer.tsx",
    '        <div\n'
    '          ref={bindGlowHost}\n'
    '          aria-hidden="true"\n'
    '          className={`pointer-events-none fixed z-30 bg-chrome-black ${isTheaterMode ? "" : "rounded-xl"}`}\n'
    '          style={frameStyle}\n'
    '        />\n',
    '        <div\n'
    '          ref={bindGlowHost}\n'
    '          data-flow-glow-host="true"\n'
    '          aria-hidden="true"\n'
    '          className={`pointer-events-none fixed z-30 bg-chrome-black ${isTheaterMode ? "" : "rounded-xl"}`}\n'
    '          style={frameStyle}\n'
    '        />\n',
    "tag glowHost in GlobalVideoPlayer for native AVPlayer hole punching",
)
replace_optional(
    "src/components/recap/RecapEntryCard.tsx",
    '    <section className="flex flex-wrap items-center gap-4 rounded-2xl surface-panel px-5 py-4">\n'
    '      <ChartNoAxesColumn className="h-6 w-6 shrink-0 text-chrome-neutral-400" />\n'
    '      <div className="min-w-0 flex-1">\n',
    '    <section className="flex flex-col items-start gap-3 rounded-2xl surface-panel px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4 sm:px-5">\n'
    '      <div className="flex w-full min-w-0 items-start gap-3 sm:w-auto sm:flex-1 sm:items-center">\n'
    '        <ChartNoAxesColumn className="mt-0.5 h-6 w-6 shrink-0 text-chrome-neutral-400 sm:mt-0" />\n'
    '        <div className="min-w-0 flex-1">\n',
    "RecapEntryCard mobile vertical header block",
)
replace_optional(
    "src/components/recap/RecapEntryCard.tsx",
    '        <p className="text-sm text-on-surface-variant">{getString(ready ? "recap_ready_body" : "recap_summary")}</p>\n'
    '      </div>\n'
    '      {ready && (\n',
    '          <p className="text-sm text-on-surface-variant">{getString(ready ? "recap_ready_body" : "recap_summary")}</p>\n'
    '        </div>\n'
    '      </div>\n'
    '      <div className="flex flex-wrap items-center gap-2">\n'
    '      {ready && (\n',
    "RecapEntryCard mobile button wrapper start",
)
replace_optional(
    "src/components/recap/RecapEntryCard.tsx",
    '      <Button variant="secondary" size="sm" onClick={open}>\n'
    '        {getString("recap_open")}\n'
    '      </Button>\n'
    '    </section>\n',
    '      <Button variant="secondary" size="sm" onClick={open}>\n'
    '        {getString("recap_open")}\n'
    '      </Button>\n'
    '      </div>\n'
    '    </section>\n',
    "RecapEntryCard mobile button wrapper end",
)
replace_optional(
    "src/components/music/MusicItemCard.tsx",
    "import { useHoverWashColor } from '../../lib/useHoverWashColor';\n",
    "import { useHoverWashColor } from '../../lib/useHoverWashColor';\n"
    "import { IS_ADAPTIVE_LAYOUT } from '../../lib/adaptive/runtime';\n",
    "import IS_ADAPTIVE_LAYOUT in MusicItemCard",
)
replace_optional(
    "src/components/music/MusicItemCard.tsx",
    '      <div className="relative h-8 w-24 shrink-0">\n'
    '        <span className="absolute end-0 top-1/2 flex -translate-y-1/2 items-center gap-1.5 transition-opacity duration-200 ease-out group-hover:opacity-0">\n'
    '          <TrackDownloadIndicator trackId={trackId} />\n'
    '          {duration && (\n'
    '            <span className="font-mono text-sm tabular-nums text-chrome-neutral-400">{duration}</span>\n'
    '          )}\n'
    '        </span>\n'
    '        <div className="absolute end-0 top-0 flex items-center gap-1 opacity-0 transition-opacity duration-200 ease-out group-hover:opacity-100">\n',
    '      <div className={IS_ADAPTIVE_LAYOUT ? "flex shrink-0 items-center gap-1.5" : "relative h-8 w-24 shrink-0"}>\n'
    '        <span className={IS_ADAPTIVE_LAYOUT ? "flex items-center gap-1.5" : "absolute end-0 top-1/2 flex -translate-y-1/2 items-center gap-1.5 transition-opacity duration-200 ease-out group-hover:opacity-0"}>\n'
    '          <TrackDownloadIndicator trackId={trackId} />\n'
    '          {duration && (\n'
    '            <span className="font-mono text-xs tabular-nums text-chrome-neutral-400 sm:text-sm">{duration}</span>\n'
    '          )}\n'
    '        </span>\n'
    '        <div className={IS_ADAPTIVE_LAYOUT ? "flex items-center gap-0.5" : "absolute end-0 top-0 flex items-center gap-1 opacity-0 transition-opacity duration-200 ease-out group-hover:opacity-100"}>\n',
    "MusicItemCard place duration and actions side-by-side on touch devices",
)

# 8. Edge-to-edge bottom scroll clearance + iOS drawer safe areas + translucent glass polish for
#    in-webview overlays (player seek badge, drawers, menus).
replace_optional(
    "src/App.css",
    "@utility pb-app-chrome {\n"
    "  padding-bottom: calc(var(--app-bottom-inset, 0px) + 1.5rem);\n"
    "  scroll-padding-bottom: calc(var(--app-bottom-inset, 0px) + 1.5rem);\n"
    "}\n",
    "@utility pb-app-chrome {\n"
    "  padding-bottom: calc(max(var(--app-bottom-inset, 0px), env(safe-area-inset-bottom, 0px)) + 1.5rem);\n"
    "  scroll-padding-bottom: calc(max(var(--app-bottom-inset, 0px), env(safe-area-inset-bottom, 0px)) + 1.5rem);\n"
    "}\n",
    "edge-to-edge pb-app-chrome",
)
append(
    "src/App.css",
    """
/* Native iOS Liquid Glass companion polish for full-height drawers & in-webview floating overlays. */
.sidebar-drawer {
  padding-top: env(safe-area-inset-top, 0px);
  padding-bottom: env(safe-area-inset-bottom, 0px);
  background-color: var(--color-surface-container-val, var(--color-background-val));
}

@supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {
  #flow-player-root [data-player-content] .rounded-full.bg-chrome-black\\/70 {
    -webkit-backdrop-filter: blur(18px) saturate(160%);
    backdrop-filter: blur(18px) saturate(160%);
    box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.18);
  }
}
""",
)

# The app's own menus in native Liquid Glass (`src-tauri/ios/FlowMenusGlass.m`):
#   - Card menus: `MobileMediaSheet` lifts the card and opens a system menu under it; a video's card
#     also carries its length and its channel's picture.
#   - Notifications and "Save to": list sheets that are glass at first and solid once pulled up.
#   - Profiles: a system menu under the top bar's button, with the pages a phone has no sidebar for.
replace(
    "src/components/ui/MediaMenu.tsx",
    '  imageShape?: "landscape" | "square" | "portrait";\n'
    "}\n",
    '  imageShape?: "landscape" | "square" | "portrait";\n'
    "  /** Shown on the picture, such as a video's length. */\n"
    "  badge?: string | null;\n"
    "  /** The channel's picture, beside the title. */\n"
    "  avatar?: string | null;\n"
    "}\n",
)
replace(
    "src/components/video/VideoCard.tsx",
    '        header={{ title: displayTitle, subtitle: byline, image: displayThumbnail, imageShape: "landscape" }}\n',
    "        header={{\n"
    "          title: displayTitle,\n"
    '          subtitle: [byline, video.viewCountText, publishedText].filter(Boolean).join(" · "),\n'
    "          image: displayThumbnail,\n"
    '          imageShape: "landscape",\n'
    "          badge: video.durationSeconds ? formatDuration(video.durationSeconds) : null,\n"
    "          avatar: resolvedAvatarUrl,\n"
    "        }}\n",
)
replace(
    "src/components/notifications/NotificationsBell.tsx",
    'import { joinIsolated } from "../../lib/direction";\n',
    'import { joinIsolated } from "../../lib/direction";\n'
    'import { isNativeGlassEnabled } from "../../lib/nativeGlass";\n'
    'import { NativeNotificationsSheet } from "./NativeNotificationsSheet";\n',
)
replace(
    "src/components/notifications/NotificationsBell.tsx",
    "      {open && anchor && (\n",
    "      {open && isNativeGlassEnabled() && (\n"
    "        <NativeNotificationsSheet\n"
    "          notifications={notifications}\n"
    "          onOpen={handleOpen}\n"
    "          onDismiss={handleDismiss}\n"
    "          onSave={(item) => void handleSave(item)}\n"
    "          onClear={() => void clearAll()}\n"
    "          onClose={closePanel}\n"
    "        />\n"
    "      )}\n"
    "\n"
    "      {open && anchor && !isNativeGlassEnabled() && (\n",
)
replace(
    "src/components/playlist/AddToPlaylistModal.tsx",
    'import { PlaylistChoiceCard } from "./PlaylistChoiceCard";\n',
    'import { PlaylistChoiceCard } from "./PlaylistChoiceCard";\n'
    'import { NativePlaylistSheet } from "./NativePlaylistSheet";\n'
    'import { isNativeGlassEnabled } from "../../lib/nativeGlass";\n',
)
replace(
    "src/components/playlist/AddToPlaylistModal.tsx",
    "  const handleCreate = async (event: React.FormEvent) => {\n"
    "    event.preventDefault();\n"
    "    const name = newName.trim();\n"
    "    if (!name) return;\n"
    "\n",
    "  const createNamed = async (entered: string) => {\n"
    "    const name = entered.trim();\n"
    "    if (!name) return;\n"
    "\n",
)
replace(
    "src/components/playlist/AddToPlaylistModal.tsx",
    '        message: getString("video_add_to_playlist_failed"),\n'
    "      });\n"
    "    }\n"
    "  };\n",
    '        message: getString("video_add_to_playlist_failed"),\n'
    "      });\n"
    "    }\n"
    "  };\n"
    "\n"
    "  if (isNativeGlassEnabled()) {\n"
    "    return (\n"
    "      <NativePlaylistSheet\n"
    "        video={addTarget}\n"
    "        loaded={loaded}\n"
    "        choices={choices}\n"
    "        onToggle={toggle}\n"
    "        onCreate={(name) => void createNamed(name)}\n"
    "        onClose={close}\n"
    "      />\n"
    "    );\n"
    "  }\n"
    "\n"
    "  const handleCreate = (event: React.FormEvent) => {\n"
    "    event.preventDefault();\n"
    "    void createNamed(newName);\n"
    "  };\n",
)
replace(
    "src/components/profiles/ProfileMenuButton.tsx",
    'import { alignToEnd } from "../../lib/direction";\n',
    'import { alignToEnd } from "../../lib/direction";\n'
    'import { isNativeGlassEnabled } from "../../lib/nativeGlass";\n'
    'import { openNativeProfileMenu } from "../../lib/profiles/nativeProfileMenu";\n',
)
replace(
    "src/components/profiles/ProfileMenuButton.tsx",
    "    if (anchor) return close();\n"
    "    const rect = button.getBoundingClientRect();\n"
    "    setAnchor({ top: rect.bottom + 8, ...alignToEnd(rect) });\n",
    "    if (anchor) return close();\n"
    "    const rect = button.getBoundingClientRect();\n"
    "    const showPanel = () => setAnchor({ top: rect.bottom + 8, ...alignToEnd(rect) });\n"
    "    if (!isNativeGlassEnabled() || !view) return showPanel();\n"
    "    openNativeProfileMenu({\n"
    "      profiles: view.profiles,\n"
    "      photos: view.photos,\n"
    "      activeId: view.activeId,\n"
    "      canAdd: !atLimit,\n"
    "      onSwitch,\n"
    "      onAdd: () => setCreating(true),\n"
    '      onManage: () => navigate("/settings", { state: { settingsCategory: "profiles" } }),\n'
    "      onOpenPage: (path) => navigate(path),\n"
    "    }).catch(showPanel);\n",
)

# The native top bar already names the page.
replace(
    "src/pages/Subscriptions.tsx",
    'import { getString } from "../lib/i18n/index";\n',
    'import { getString } from "../lib/i18n/index";\n'
    'import { isNativeGlassEnabled } from "../lib/nativeGlass";\n',
)
replace(
    "src/pages/Subscriptions.tsx",
    '          <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">\n'
    '            {getString("top_bar_subscriptions_title")}\n'
    "          </h1>\n",
    "          {!isNativeGlassEnabled() && (\n"
    '            <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">\n'
    '              {getString("top_bar_subscriptions_title")}\n'
    "            </h1>\n"
    "          )}\n",
)

# Under the floating top bar a row of chips scrolls away with its page, as on Home and Subscriptions.
# Pinned, it stops below the bar with the page showing in the gap above it.
PINNED = "src/components/layout/PinnedBar.tsx"
replace(
    PINNED,
    'import { useIsPinned } from "../../lib/useIsPinned";\n',
    'import { useIsPinned } from "../../lib/useIsPinned";\n'
    'import { isNativeGlassEnabled } from "../../lib/nativeGlass";\n',
)
replace(
    PINNED,
    "  const pinned = useIsPinned(ref);\n",
    "  const pinned = useIsPinned(ref);\n"
    "  if (isNativeGlassEnabled()) return <div className={className}>{children}</div>;\n",
)
EXPLORE = "src/pages/ExploreCategories.tsx"
replace(
    EXPLORE,
    "import { getString } from '../lib/i18n/index';\n",
    "import { getString } from '../lib/i18n/index';\n"
    "import { isNativeGlassEnabled } from '../lib/nativeGlass';\n",
)
replace(
    EXPLORE,
    '        <div className="sticky top-0 z-20 -mx-4 -mt-2 flex flex-col gap-4 border-b border-outline-soft bg-background px-4 pb-4 pt-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">\n',
    '        <div className={`-mx-4 -mt-2 flex flex-col gap-4 px-4 pt-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 ${isNativeGlassEnabled() ? "" : "sticky top-0 z-20 border-b border-outline-soft bg-background pb-4"}`}>\n',
)
SECTIONS = "src/components/titles/details/SectionNav.tsx"
replace(
    SECTIONS,
    'import { getString } from "../../../lib/i18n/index";\n',
    'import { getString } from "../../../lib/i18n/index";\n'
    'import { isNativeGlassEnabled } from "../../../lib/nativeGlass";\n',
)
replace(
    SECTIONS,
    "        className={`sticky top-0 z-20 -mt-px border-b",
    '        className={`${isNativeGlassEnabled() ? "relative" : "sticky top-0"} z-20 -mt-px border-b',
)

print("ios-liquid-glass: done")
