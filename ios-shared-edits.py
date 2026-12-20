#!/usr/bin/env python3
"""Edits to upstream files that the iOS port needs, applied at build time.

The iOS port (taken from Enumave/FlowiOS) changed three upstream files directly. Keeping those
changes here instead lets `main` follow Flow-Tube/Flow-Desktop without merge conflicts: the
repository only adds files, and every change to an upstream file happens in a script like this.

Run from the repository root, before `tauri ios build`. Every edit is an exact-text replacement
and the script stops with an error if a snippet is not found, so a changed upstream file shows
up as a clear failure instead of a silent miss.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-shared-edits: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


def append(path, block):
    with open(path, "a", encoding="utf-8", newline="\n") as f:
        f.write(block)
    print(f"appended to {path}")


# ---------------------------------------------------------------------------
# Cargo.toml: the recycle bin crate is desktop only, and iOS needs the Apple keychain backend.
# ---------------------------------------------------------------------------
CARGO = "src-tauri/Cargo.toml"
replace(CARGO, 'trash = "5"\n', "")
replace(
    CARGO,
    'tauri-plugin-global-shortcut = "2"\n',
    'tauri-plugin-global-shortcut = "2"\n'
    "# Recycle bin support: desktop only, iOS has no trash.\n"
    'trash = "5"\n',
)
replace(
    CARGO,
    "\n[profile.release]\n",
    "\n# iOS: the Apple keychain backend only compiles with `protected` enabled.\n"
    "[target.'cfg(target_os = \"ios\")'.dependencies]\n"
    'apple-native-keyring-store = { version = "1", features = ["protected"] }\n'
    "# rquickjs ships no prebuilt bindings for aarch64-apple-ios; generate them while building.\n"
    'rquickjs = { version = "0.15", optional = true, features = ["bindgen"] }\n'
    "\n[profile.release]\n",
)

# ---------------------------------------------------------------------------
# App.css: phone cards set their own meta height; the player sheet hides its controls in motion.
# ---------------------------------------------------------------------------
CSS = "src/App.css"
replace(CSS, "* 0.5625 + 4.5rem", "* 0.5625 + var(--flow-grid-meta, 4.5rem)")
append(
    CSS,
    """
/*
  The player frame follows a vertical swipe (lib/playerSheet.ts). Its controls fade out for as long
  as it is in motion, so they never stretch with it, and the watch page's "playing in mini player"
  cover stays out of sight while the frame leaves the slot.
*/
[data-flow-player-frame][data-flow-sheet] #flow-player-root > [data-player-ambient],
[data-flow-player-frame][data-flow-sheet] [data-player-content] > :not(video) {
  opacity: 0 !important;
  transition: opacity 90ms linear !important;
}

body[data-flow-sheet-settling] [data-flow-watch-player-slot="true"] > button {
  display: none;
}
""",
)

# ---------------------------------------------------------------------------
# GlobalVideoPlayer.tsx: fullscreen hides the iOS chrome, and swiping the player down minimizes it.
# ---------------------------------------------------------------------------
PLAYER = "src/components/watch/GlobalVideoPlayer.tsx"
replace(
    PLAYER,
    'import { useTabsStore } from "../../store/useTabsStore";\n',
    'import { activeTab, useTabsStore } from "../../store/useTabsStore";\n'
    'import { MINIMIZE_REQUEST_EVENT } from "../../lib/playerSheet";\n'
    'import { useImmersiveChrome } from "../../lib/immersiveChrome";\n'
    'import { usePhoneLandscapeFullscreen } from "../../lib/adaptive/usePhoneLandscapeFullscreen";\n',
)
replace(
    PLAYER,
    "  const isVideoFullscreen = usePlayerStore((s) => s.isVideoFullscreen);\n",
    "  const isVideoFullscreen = usePlayerStore((s) => s.isVideoFullscreen);\n"
    "  useImmersiveChrome(isVideoFullscreen);\n"
    "  usePhoneLandscapeFullscreen();\n",
)
replace(
    PLAYER,
    "  const miniPlayerSize = useAppSettingsStore((state) => state.values[SETTINGS.MINI_PLAYER_SIZE]);\n",
    """  // Swiping the watch page's player down: the video goes to the mini player first, so leaving the
  // page does not stop it, and the page it was opened from comes back underneath.
  const minimizeFromWatch = useCallback(() => {
    if (!currentVideo) return;
    enterVideoPip("manual");
    if (!watchVideoIdFromPath(location.pathname)) return;
    const tabs = useTabsStore.getState();
    const tab = activeTab(tabs);
    let targetIndex = tab.index - 1;
    while (targetIndex >= 0 && watchVideoIdFromPath(tab.entries[targetIndex]?.pathname ?? "")) {
      targetIndex -= 1;
    }
    if (targetIndex >= 0) tabs.go(targetIndex - tab.index);
    else navigate("/");
  }, [currentVideo, enterVideoPip, location.pathname, navigate]);

  useEffect(() => {
    window.addEventListener(MINIMIZE_REQUEST_EVENT, minimizeFromWatch);
    return () => window.removeEventListener(MINIMIZE_REQUEST_EVENT, minimizeFromWatch);
  }, [minimizeFromWatch]);
  const miniPlayerSize = useAppSettingsStore((state) => state.values[SETTINGS.MINI_PLAYER_SIZE]);
""",
)
replace(PLAYER, "        ref={frameRef}\n", '        ref={frameRef}\n        data-flow-player-frame=""\n')
