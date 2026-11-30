# Decisions

## 1. License: GPL-3.0-or-later

Source licenses (see `docs/sources.md`):

| License          | Extensions                                                          |
| ---------------- | ------------------------------------------------------------------- |
| GPL-2.0-or-later | Dash to Dock (and GNOME Shell itself)                               |
| GPL-3.0-or-later | Hide Top Bar, Top Bar Organizer, Auto Theme Switcher, Blur my Shell |
| GPL-3.0-only     | Just Perfection, Custom Hot Corners - Extended (bare "GPL-3.0")     |

GPL-2.0-only would block every GPL-3.0 source, and GPL-2.0-or-later code can be
relicensed under GPL-3.0. **GPL-3.0-or-later** keeps every source usable and is
what the brief asked for.

The GPL-3.0-only sources need care. Their code cannot be relicensed "or later".
Any file that copies or adapts Just Perfection or Custom Hot Corners code keeps
`SPDX-License-Identifier: GPL-3.0-only` in its header. Mixing such files into
the project is fine. The combined extension can then only be distributed under
GPL-3.0, which EGO accepts (compatible with GNOME Shell's GPL-2.0-or-later). All
original Epictetus files stay GPL-3.0-or-later.

Tooling: `eslint.config.js` is based on GNOME Shell's config (MIT OR
LGPL-2.1-or-later), which is compatible.

## 2. Repository layout changes

- **Added `src/prefs/featurePage.js`.** The three feature pages share one
  builder (switch bound to the key, Options group bound for sensitivity), so the
  binding pattern exists once instead of three times. Each `*Page.js` stays as
  the place for that feature's options.
- **Added `types/ambient.d.ts`.** `@girs` needs ambient imports to type the
  `resource:///` and `gi://` modules. It is referenced from `jsconfig.json`,
  ignored by ESLint, and never shipped.
- **Added `.prettierignore`** so `LICENSE`, the lockfile and build output are not
  formatted.
- **`CREDITS.md` ships in the extension zip.** The General page links to it, and
  borrowed code should carry its attribution in the distributed copy.
- `~/Documents/Dev` is itself an (empty) git repo. Epictetus has its own repo,
  which the parent sees as a nested repository.

## 3. Tooling

- **ESLint 9, not 10.** GNOME's shared config `eslint-config-gnome` is not on
  npm. It is installed from git, pinned to the same commit GNOME Shell 50.1 uses
  (`c479d059`, also upstream HEAD), and it depends on `@eslint/js` ^9. npm marks
  ESLint 9 as unsupported; move to 10 when eslint-config-gnome does.
- **Prettier owns formatting.** `eslint-config-prettier` turns off the GNOME
  config's stylistic rules so the two tools never disagree. `.prettierrc`
  follows GNOME style where Prettier can (4 spaces, single quotes, no bracket
  spacing, trailing commas, `arrowParens: avoid`). Prettier puts short `if`
  bodies on one line, which GNOME Shell code does not. Accepted for
  tool-enforced consistency.
- ESLint enforces the process split: Shell libraries / `resource:///org/gnome/shell`
  are rejected in `src/prefs*`, and Gtk/Gdk/Adw / `resource:///org/gnome/Shell/Extensions`
  are rejected in Shell-side files.
- `@girs/gnome-shell` is pinned to `50.0.4`, the last 50.x types release.

## 4. metadata.json

- No SPDX header: JSON has no comments (the license is in `LICENSE`).
- No `session-modes`: EGO requires dropping it when only `user` is used.
- No `version`: deprecated and set by EGO. `version-name` ("0.1.0") is shown in
  prefs.
- `url` is https://github.com/callisto-rpg/Epictetus (public repo, created
  2026-11-30). Prefs show it as the "Source code" row.

## 5. Runtime design

- `FeatureManager` keeps one frozen module-level constant (the feature
  table). EGO allows built-in constants at module scope; there is no GObject or
  state there.
- Dynamic `import()` cancellation uses a per-load token, so on → off → on while
  an import is pending, or `disable()` during an import, can never enable a
  stale feature.
- GJS caches ES modules for the life of the shell, so an unloaded feature's
  _module_ stays in memory. Its _instances_ and everything they created are
  released. Freeing the module itself is not possible in GJS.
- `Logger` wraps the shell's `getLogger()` console. Debug lines use
  `console.log` (not `console.debug`, which the journal filters out) and only
  print when `debug-logging` is on. This keeps the EGO "no excessive logging"
  rule.
- `make enable` falls back to writing `org.gnome.shell enabled-extensions` when
  the running shell does not know the extension yet (first install on Wayland).

## 6. v1 product decisions (user answers, 2026-11-30)

1. **Conflicting docks.** When Ubuntu Dock (`ubuntu-dock@ubuntu.com`), Dash to
   Dock (`dash-to-dock@micxgx.gmail.com`) or Dash to Panel
   (`dash-to-panel@jderose9.github.com`) is active, Epictetus **detects it and
   warns**. It does not refuse to run and does not disable the other extension
   (EGO discourages touching other extensions).
2. **Corners.**
    - GNOME's built-in top-left hot corner stays as it is: Epictetus must not
      change, replace or disable it.
    - Warn if Custom Hot Corners - Extended
      (`custom-hot-corners-extended@G-dH.github.com`) is installed and active.
    - Warn if Ubuntu's Tiling Assistant (`tiling-assistant@ubuntu.com`) is active.
3. **Top bar peek triggers.** All three supported, each configurable:
    - pointer pressure at the top edge,
    - a three-finger touchpad swipe down (**on by default**),
    - a keyboard shortcut.
4. **Monitors.** Corners and dock work on the **primary monitor only** for now.
5. **Repo.** Public at https://github.com/callisto-rpg/Epictetus. Set as `url` in
   `metadata.json`.
6. **Hide Top Bar** is installed locally as a reference for the top bar task (see
   `docs/sources.md`).

Warnings (points 1 and 2) are a shared need, so they will likely be a small core
helper used by each feature. Where they appear (prefs banner, log line,
notification) is decided in the first feature task. The prefs process cannot
read the shell's extension manager, but it can ask the shell over the
`org.gnome.Shell.Extensions` D-Bus interface.

## 7. Top bar (v1), 2026-11-30

User requirements: hidden on the desktop, shown in the overview and appearing
_under_ the shrinking desktop; revealed by a three-finger swipe down (on by
default, follows the finger, release past halfway keeps it, swiping back up
hides it), `Super`+`Z` and edge pressure, each toggleable; a revealed bar stays
3 s by default; black on the desktop, transparent in the overview; pulling 3×
as far opens the system menu; prefs split into a Main tab (feature switch) and
a Top bar tab.

Design choices:

- **"System menu" = Quick Settings** (`Main.panel.toggleQuickSettings()`).
- **Position with `translation_y`, not `y` or `hide()`.** LayoutManager resets
  `panelBox` position on monitor changes and toggles its visibility for
  fullscreen; translation stays out of its way. The panel stays mapped, so
  menu toggles keep working.
- **No strut while the feature is on**, so maximized windows use the full
  height (verified by the shell test). The overview search entry gets the
  panel height as top padding instead (Hide Top Bar's approach).
- **"Under the shrinking desktop".** `#overviewGroup` has an opaque background
  in Yaru, so lowering the panel below it would hide it in the overview.
  Instead the panel stays above, at its final position, and is clipped to the
  rows above the workspaces display while the overview opens or closes. The
  result looks the same: the panel is uncovered from the top as the desktop
  shrinks. The clip is updated on `notify::allocation` of the workspaces
  display (no timer). A panel already revealed when the overview opens is not
  clipped.
- **Gesture input.** The shell's overview tracker handles every vertical
  three-finger swipe on the stage and stops the event, so a second
  `SwipeTracker` never sees one. Epictetus reads `captured-event::touchpad`
  (runs first) and decides the direction after 8 units, before the shell's
  trackers (16 units). A down swipe is then consumed entirely; up and
  sideways swipes are never touched. "Down" follows the shell's convention
  (opposite of the overview direction, so it respects natural scrolling).
  This also avoids a GNOME 50.1 bug: a down swipe on the desktop makes the
  overview tracker throw `Invalid overview shown transition from HIDDEN to
HIDING` (seen 20 times in this machine's journal).
- **Swipe distance** = 300 touchpad units for a full reveal (the shell's own
  base), so Quick Settings opens at 900 units. Release uses the halfway rule
  only (no velocity flick), as specified.
- **Shortcut toggles** (a second press hides). Default `<Super>z`, unbound on
  this machine.
- **Pressure barrier** spans the primary monitor's top edge minus one panel
  height at each end (the built-in hot corner stays untouched, §6) and is not
  created when a monitor sits above the primary one.
- **Auto-hide** waits while a panel menu is open (until it closes) or the
  pointer is on the panel (until it leaves), then restarts the full delay.
- **Fullscreen**: no reveal. LayoutManager hides the panel over fullscreen
  windows (`trackFullscreen`), and Epictetus keeps that.
- **Colours**: black background and white panel text while revealed, because
  the user's shell theme is light Yaru (white panel). In the overview the bar
  is transparent.
- **Prefs**: Main holds the feature switches, debug logging and About; the
  Corners and Dock tabs and switches are removed until those features exist
  (their schema keys stay). `Adw.ShortcutLabel` replaces the deprecated
  `Gtk.ShortcutLabel`.

Not done (candidates for later): message tray banners can overlap a revealed
bar (Hide Top Bar patches `_bannerBin.ease` for this); desktop icons (DING)
don't get a top margin; keyboard focus via Ctrl+Alt+Tab "Top Bar" is not handled (it may not
reveal the hidden bar); the shell's right-edge panel barrier stays at the top
of the primary monitor.

## 8. Dock, part 1 (v1), 2026-11-30

User requirements (part 1 of 3): a switch on the Main tab; the dock sits at
the bottom, centred, on a transparent background, and shows only the apps
open on the current workspace. Part 2 is autohide and behaviour, part 3 the
icons of the other workspaces.

Design choices:

- **Own actor, shell's icons.** The dock is a new chrome actor, not the
  overview dash moved out (the dash is built around favourites and the
  overview). Its items reuse `DashItemContainer` and `AppIcon` from the shell
  (shell modules, not another extension), so they look and behave like dash
  icons. Icon size 48 px for now.
- **Clicks** use `AppIcon`'s default: `app.activate()` focuses the app's most
  recent window, preferring the current workspace; middle or Ctrl click opens
  a new window. Drag and drop is off. Changing this is part 2.
- **It reserves space** (a bottom strut of one tile height, also while
  empty), so windows don't go under it. Part 2's autohide will revisit this.
- **Order**: by when each app's first window on the workspace was opened.
- **"On the current workspace"** = in the active workspace's window list.
  Windows shown on all workspaces count everywhere, which includes windows on
  secondary monitors when workspaces are on the primary monitor only.
- **Overview**: the dock fades out, because the overview has its own dash at
  the bottom. It keeps its strut while hidden, so windows don't move.
  (Replaced in part 2, §9: the dock stays and the overview's dash is hidden.)
- **Primary monitor only** (§6). Hidden over fullscreen windows.

## 9. Dock, part 2 (v1), 2026-11-30

User requirements: a "Dock" tab in the preferences with:

- Visibility: "always show", "autohide" (revealed by pressure on the bottom
  edge) and "dodge" (default: hidden while a window overlaps it, shown when
  the space is free).
- Animation for windows demanding attention while the dock is shown: none,
  bounce, wiggle (default).
- The same while the dock is hidden: none, bounce (default), wiggle.
- The dock never hides in the overview.

Decisions (asked and answered):

- **Overview**: the dock is shown in the overview and the overview's own dash
  is hidden (it sat at the same place). This replaces part 1's fade-out.
- **Hidden-dock animations**: only the urgent app's icon pops out of the
  bottom edge; the rest of the dock stays hidden. Bounce = hops out and drops
  back; wiggle = rises and wiggles until the window is attended to.

Design choices:

- Only "always" reserves space (strut). Autohide and dodge let windows use the
  full height.
- Dodge can be revealed by pressure too (otherwise a covered dock would be
  unreachable). A revealed dock stays while the pointer is on it or one of its
  menus is open, then hides 1 s later. Pressure threshold and hide delay are
  fixed (100 px, 1 s); no extra settings were asked for.
- "Overlaps" = any normal/dialog/utility/toolbar/splash window of the active
  workspace that is not minimized and whose frame intersects the dock's shown
  area (the dock's own width, not the whole bottom edge).
- "Demanding attention" = `demands-attention` or `urgent` on a window of the
  active workspace; focusing it clears it. Apps on other workspaces have no
  icon yet (part 3).
- No reveal over fullscreen windows (the dock is hidden there, part 1).

## 10. Dock, part 3 (v1), 2026-11-30

User requirements: left and right of the current apps, a separator, then for
each other workspace a box with up to 4 small app icons on a 2×2 grid
(earlier workspaces left, later ones right, in order). More than 4 apps:
three apps and a "+". An empty workspace: a square with a "+". Clicking a
grid moves to that workspace, expands it in the dock and turns the previous
workspace's icons into a grid. Fluid animation in step with the shell's
switch animation: the new icons grow to full size and slide into place, the
old ones shrink into their grid.

Design choices:

- **Grid order** = the dock's order (first window opened first), so the
  icons a grid shows are the first ones of the expanded row. "Top apps" was
  read this way.
- Every workspace switch animates (keyboard, gestures, overview, a grid
  click), as long as the dock is fully shown and animations are on.
- Dynamic workspaces: the trailing empty workspace shows as the "+" square,
  so clicking it goes to a new, empty workspace.
- An empty current workspace shows nothing between the separators.
- Grids have a light translucent rounded background (the dock itself stays
  transparent) and a hover highlight. No settings were added.
- Attention animations stay on the current workspace's icons; grid icons
  don't animate.
