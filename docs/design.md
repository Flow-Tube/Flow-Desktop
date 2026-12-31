# UI design rules

Every UI change follows these principles and recorded decisions.
Only document what no linter or test checks. Nothing here may be reversed without asking the project owner.

## Principles

- English default, German selectable in the app; every new UI string ships in both (`ios-strings/en.json` and `ios-strings/de.json` / `de-shared.json`).
- Use logical CSS/Tailwind directions (`start`/`end`, `ms`/`me`, `ps`/`pe`) instead of physical `left`/`right` sides so RTL layouts stay valid (`direction.test.ts` enforces this).
- Respect iOS safe areas (status bar, Dynamic Island, home indicator, keyboard height) across portrait and landscape orientations.
- Preserve responsive window-size-class layouts (`Compact`, `Medium`, `Expanded`) so iPad Split View and Stage Manager behave appropriately.

## Decisions

- **Bottom navigation bar (iPhone):** Show 4 focused tabs (`Home`, `Music`, `Subscriptions`, `Library`) by default in the native floating Liquid Glass `UITabBar` (`Shorts` is opt-in and off by default; no `More` tab), with per-tab visibility toggles in **Settings → Appearance → Navigation bar** (always keeping at least one tab visible) (#153, #182); place `Explore` as a chip in Home's `AdaptiveChipRow`. Hide the tab bar only on sustained downward scrolls and restore it when scrolling stops or when returning from a video (#9), unless `Hide navigation bar on scroll` is turned off in Settings → Appearance → Navigation bar, which keeps the bottom bar fixed (#120).
- **Search overlay & results:** Render the Search overlay seamlessly behind the status bar and native Search pill with consistent Liquid Glass blur (#8). Keep Search suggestions bounded above the iOS keyboard and dismiss the keyboard on vertical drag without leaving search mode. Keep `Search → Videos` results compact on phones without 2-line description snippets or extra spacing (#11).
- **Watch page & player:** Pin the sticky video player opaque (`bg-chrome-black`) at the top while loading so scrolling cards never bleed through (#24). Keep portrait videos/livestreams in portrait when entering fullscreen. In the compact portrait player quality pill, display resolution only (omit codec labels like `VP9`/`H264`/`AV1`) (#10); show full resolution + codec rows inside the Quality menu sheet (Variant A) (#2).
- **Watch sheets:** Anchor Description, Chapters, Transcript, and Player Settings in consistent mobile bottom sheets below the sticky video player (#15). Collapse Watch comments by default on single-column phones until tapped.
- **Playback error & premiere banners:** Use a compact, readable mobile error layout that fits action buttons cleanly within the 16:9 player frame (#16); render upcoming premieres as a fitting countdown rather than an error box.
- **Settings hierarchy:** Match the Flow Android Settings hierarchy with a Spotify-style translucent glass top bar (Mockup C), omit desktop-only/no-op iOS toggles (such as Keyboard Shortcuts), and index all pages and links in Settings search (#3, #25).
- **Music player (iPhone):** Use the Apple Music-inspired full-screen sheet with native Liquid Glass buttons/menus, drag-to-dismiss spring behavior, and left-aligned lyrics.
- **Album / music collection track rows (iPhone):** Hide the desktop `# / TITLE / TIME` table header, show clean track numbers without hover play overlays, and lay out duration, Like, and the `⋮` overflow button side-by-side in a non-overlapping trailing flex row (#119).
- **Artist page (iPhone):** Use a natural-height responsive hero header (`min-h-0`, full visible circular avatar `h-28 w-28 sm:h-36 sm:w-36 md:h-52 md:w-52`, `w-full min-w-0` info column, responsive wrappable heading, bullet-separated wrapped subscriber/listener stats, and comfortably sized action buttons) so neither the avatar nor long artist names/stats clip; wrap long URLs and words in the About card (`[overflow-wrap:anywhere]`) without an expanded `max-h` cap, place the Show more/less toggle in normal flow, and clamp/truncate About link chips cleanly (#142).
- **Video playlist page (iPhone):** Match the YouTube iOS playlist layout with a full-bleed ambient cover header, a single action row (white full-pill `Play all` button beside circular translucent `Shuffle`, `Save`/`Download`, and overflow buttons), a dismissible translucent unavailable-videos notice, drag handles shown only on editable playlists, and spacious compact rows with `136px` thumbnails and single-line truncated views/date metadata (#104).
- **Downloads (iPhone):** Render the floating download indicator as a slim translucent capsule at `z-40` above the bottom bar / music mini-player and hide it automatically on immersive players, sheets, modals, search, toasts, and `/downloads`; present active download progress (`DownloadActivityDialog`) as an `aria-modal="true"` Settings-style glass sheet with a 2-line title summary, non-cramped progress card, and full-width action buttons underneath (#130).
- **Gestures:** Single upward swipe goes home cleanly while inline video plays (no double-swipe hold-back); fullscreen still guards the first swipe against accidental exit (#28).
