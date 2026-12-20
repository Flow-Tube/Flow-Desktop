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
    "            ios_glass::top_bar::ios_glass_top_bar_metrics,\n"
    "            ios_glass::mini_player::ios_glass_update_music_mini_player,\n"
    "            ios_glass::menu::ios_glass_show_action_sheet,\n",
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
#    - On `/watch/`, offset `<main>` with `mt-[var(--ios-topbar-height,0px)]` instead of padding-top
#      so `WatchLayout`'s `sticky top-0` player stays pinned directly beneath the Back pill with
#      zero dead black gap and zero WebKit double-sticky offset.
replace_optional(
    "src/components/layout/PageWrapper.tsx",
    '              ? "flex min-h-0 flex-1 flex-col overflow-hidden"\n'
    '              : IS_ADAPTIVE_LAYOUT\n'
    '                ? "flex-1 overflow-y-auto pb-app-chrome overflow-x-hidden"\n'
    '                : "flex-1 overflow-y-auto pb-app-chrome"\n',
    '              ? "flex min-h-0 flex-1 flex-col overflow-hidden pt-[var(--ios-topbar-height,0px)]"\n'
    '              : IS_ADAPTIVE_LAYOUT\n'
    '                ? isWatchPage\n'
    '                  ? "flex-1 overflow-y-auto pb-app-chrome mt-[var(--ios-topbar-height,0px)] overflow-x-hidden"\n'
    '                  : "flex-1 overflow-y-auto pb-app-chrome pt-[var(--ios-topbar-height,0px)] scroll-pt-[var(--ios-topbar-height,0px)] overflow-x-hidden"\n'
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

# 5. Full Music Player Sheet (`FullLayer.tsx`): respect iOS notch / Dynamic Island and home
#    indicator safe areas now that App.tsx is edge-to-edge.
replace_optional(
    "src/components/music/sheet/FullLayer.tsx",
    'className="absolute top-0 z-40 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-4 p-6"',
    'className="absolute top-0 z-40 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 pb-4 pt-[max(1.5rem,env(safe-area-inset-top,0px))]"',
    "FullLayer top bar safe-area clearance",
)
replace_optional(
    "src/components/music/sheet/FullLayer.tsx",
    'className="relative flex min-h-0 flex-1 flex-col"',
    'className="relative flex min-h-0 flex-1 flex-col pb-[env(safe-area-inset-bottom,0px)]"',
    "FullLayer bottom safe-area clearance",
)

# 6. Shorts overlay metadata: lift bottom metadata clear of the floating Liquid Glass UITabBar.
replace_optional(
    "src/components/shorts/ShortMetadata.tsx",
    'className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 bg-gradient-to-t from-chrome-black/70 to-transparent px-4 pb-10 pt-12 [&_button]:pointer-events-auto"',
    'className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 bg-gradient-to-t from-chrome-black/75 to-transparent px-4 pb-[max(2.5rem,calc(var(--ios-tabbar-height,0px)+0.75rem))] pt-12 [&_button]:pointer-events-auto"',
    "Shorts overlay metadata above native tab bar",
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
#     it never bleeds behind the tab bar on launch.
replace_optional(
    "src/components/player/ContinueWatchingMini.tsx",
    'className="fixed bottom-6 end-6 z-40 flex w-[min(360px,calc(100vw-32px))] items-center gap-3 rounded-xl border border-outline-soft bg-surface-container p-2"',
    'className="fixed bottom-[max(1.5rem,calc(max(var(--ios-tabbar-height,0px),var(--ios-mini-player-height,0px))+0.75rem))] end-4 z-40 flex w-[min(360px,calc(100vw-32px))] items-center gap-3 rounded-xl border border-outline-soft bg-surface-container/95 p-2 shadow-lg backdrop-blur-md"',
    "ContinueWatchingMini above native tab bar",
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

print("ios-liquid-glass: done")
