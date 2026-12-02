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
  base). Quick Settings unrolls from 360 to 750 units, following the finger.
  Release uses the halfway rule only (no velocity flick), as specified.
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

## 11. Overview tweaks (v1), 2026-11-30

User requirements: open the overview at login, and when an empty workspace
is opened. One "Overview tweaks" switch in Main, and both behaviours as
switches in an Overview tab (both on by default).

Design choices:

- **Login.** If the feature loads before the startup animation picks desktop
  or overview, it sets `LayoutManager._startInOverview`, so the shell runs its
  own start-in-overview animation. If it loads later (seen in the headless
  test), the desktop zooms in as usual and the overview opens at
  `startup-complete`. Off leaves GNOME's own `start-in-overview` setting in
  charge; the user's global setting is never changed.
- **Empty workspace** = no window on it except skip-taskbar and
  all-workspaces windows (so windows of a secondary monitor that keeps them
  on every workspace don't count). Minimized windows count.
- Only a switch of the active workspace opens the overview: closing the last
  window of the current workspace does not. Switches made from the overview,
  on the lock screen or in a modal dialog are left alone.
- The overview opens in a `BEFORE_REDRAW` later after the switch: a touchpad
  switch activates the workspace from inside its animation's completion
  handler. Opening the overview hides the window group, so a keyboard
  switch's slide is not seen under it.
- Written from scratch (the shell's own APIs, a few lines), no borrowed code.

## 12. Hot corners (v1), 2026-11-30

User requirements: CHC-E's corner part ("monitor" settings), with a "Hot
Corners" switch in Main and a "Corners" tab. Per corner, an action for no
click (pushing into the corner) and for left, right and middle click.
Defaults:

| Corner       | No click          | Left click         | Right click                       | Middle click                   |
| ------------ | ----------------- | ------------------ | --------------------------------- | ------------------------------ |
| Top left     | GNOME's: overview | App grid           | App grid                          | App grid                       |
| Top right    | none              | System menu        | System menu                       | System menu                    |
| Bottom left  | none              | Previous workspace | Move window to previous workspace | Move app to previous workspace |
| Bottom right | none              | Next workspace     | Move window to next workspace     | Move app to next workspace     |

Design choices:

- **Top-left push is not configurable.** §6 says GNOME's hot corner stays as
  it is, and the requested default is GNOME's. The Corners tab shows it as a
  fixed row pointing to Settings › Multitasking. CHC-E's way (replacing
  `_updateHotCorners`) was not taken.
- **Actions** (CHC-E's names in brackets): show the overview (toggle), app
  grid (toggle; switches to the grid when the overview is open), system menu
  (Quick Settings, through `Panel.toggleQuickSettings`, so a hidden top bar is
  revealed first), previous/next workspace, move window to the
  previous/next workspace and follow it, move app (all its windows on this
  workspace) likewise. Moving before the first workspace makes a new one with
  dynamic workspaces, as CHC-E and the shell's Super+Shift+Page Up do.
  "Previous/next" is by workspace index, so it doesn't depend on layout.
- Clicks act on press. A button set to "No effect" swallows the click on the
  3 px corner; a corner with no click action has no actor at all.
- Pressure threshold and barrier length are GNOME's (100 px, one panel
  height); no settings for them yet. No ripple setting: ripples always play.
- Not taken from CHC-E for now: scroll triggers, Ctrl variants, expanded
  click areas, per-trigger fullscreen option, other monitors.
- **Conflict warning (§6.2)**: a banner on the Corners tab when CHC-E or
  Ubuntu's Tiling Assistant is active, asked over the
  `org.gnome.Shell.Extensions` D-Bus interface. The dock's warning (§6.1) is
  not done yet.

## 13. Dock, part 4 (v1), 2026-11-30

User requirements: a new workspace button on the left as well as the right,
with a "Show new workspace button" switch (on by default). A "show tooltips"
switch (off by default). A "name workspaces" switch (off by default, needs
tooltips): right-click a workspace to type a name, shown in its tooltip
instead of "Workspace N".

Design choices:

- **Right "+" = the trailing empty workspace** that GNOME keeps with dynamic
  workspaces (the "+" grid of part 3). **Left "+"** inserts a workspace before
  the first one, as Super+Shift+Page Up does from the first workspace, and
  goes there; if the first workspace is already empty, it just goes there.
- **Static workspaces: no "+" at all.** The shell only inserts workspaces in
  dynamic mode, and the last fixed workspace is a real workspace, not a "new
  workspace" button.
- **Tooltips** covers both app and workspace labels. Off by default, as asked,
  which also turns the app names off.
- **Names are GNOME's own** `org.gnome.desktop.wm.preferences workspace-names`
  (a global GNOME setting, by position): other tools show the same names, and
  they persist. Epictetus keeps them with their workspace when one is
  inserted before (any `insertWorkspace`) or removed, while the dock and
  naming are on. With naming off, existing names are left alone and the
  tooltips say "Workspace N".
- The rename menu has a single entry: Enter saves, an empty name gives the
  default back, Escape or clicking away cancels.
- The current workspace has no grid, so it can't be renamed from the dock
  until you switch away from it.

## 14. Roll-up swipe and app grid button (v1), 2026-11-30

User requirements: while the system menu (Quick Settings) is open, a
three-finger swipe up rolls it up, like the unroll from the top bar swipe. On
a workspace with no windows, the dock shows an app grid button; a switch in
Dock > Workspaces turns it off (on by default).

Design choices:

- **Roll-up** works on Quick Settings however it was opened (swipe, click,
  Super+S, corner), under the same `topbar-gesture-enabled` switch. The menu's
  modal grab sends it the touchpad events, so the gesture listens on the menu
  actor; the overview tracker is inactive in popup mode. It follows the
  finger over the unroll's span (390 units) and uses the same halfway rule:
  released at less than half, the menu rolls up and closes; otherwise it
  unrolls again.
- **App grid button** is the shell's own `ShowAppsIcon`, in place of the app
  icons. The overview's hidden dash still holds the app grid state, so the
  button mirrors `Main.overview.dash.showAppsButton` and toggles it in the
  overview; on the desktop it runs `Main.overview.showApps()`.

## 15. Epictetus menu (v1), 2026-11-30

User requirements: at the left of the top bar, "[logo] Applications Places".
The logo (`LogoDarkBG.png` from the Callisto project) opens the overview and
can be replaced in the Top bar tab. Applications shows the favourite apps as a
grid ("No Favorites" when there are none), "Force Quit App", "System Monitor"
and the background apps, moved out of the system menu (they stay there when
the Applications menu is off). Places shows the bookmarks, a separator and
the mounted devices with an eject button. Settings in Top bar > "Epictetus
Menu": show the overview button, show Applications (menu or app grid), show
Places (menu or file manager); everything on and in menu mode by default.

Design choices:

- **Its own feature** (`panelMenu`, `panelmenu-*` keys) with a switch in Main,
  **on by default** as the buttons were asked to be. It works with or without
  the top bar tweaks.
- **The logo file is `icons/EpictetusLogo.svg`**: a white laurel wreath
  (it replaced the first `EpictetusLogo.png`).
- **Activities is left alone**: GNOME's workspace indicator stays after
  Places. Logo Menu hides it; that was not asked.
- **License**: Logo Menu is GPL-2.0 with no "or later", which can't be mixed
  into GPL-3.0 files, so its panel button and menu were rewritten from the
  shell's APIs (credited as "inspired by"). Its `selection.js` is MIT and
  was copied for Force Quit.
- **Background apps** come from the same D-Bus service the shell uses
  (`org.freedesktop.background.Monitor`), as a section that only shows when
  there are any. Quick Settings' own toggle is hidden by replacing its
  `_syncVisibility` on the instance (private API, `InjectionManager`) only
  while the Applications button shows its menu; app grid mode, hiding
  Applications or turning the feature off gives it back.
- **System Monitor** opens the first installed of GNOME System Monitor,
  Resources or Mission Center; the item hides when none is installed.
- **Favourites**: a 4-column grid of 48 px icons with names; a click
  activates the app (focuses it if running), like the dash.
- **Places**: the GTK bookmarks (`~/.config/gtk-3.0/bookmarks`) are read
  again each time the menu opens (no file monitor); "No Bookmarks" when
  there are none. Devices are Removable Drive Menu's: mounts that can be
  ejected or unmounted and are not network shares, followed live. The
  separator only shows with devices. "Opens the file manager" opens the home
  folder with the default handler.
- The overview button respects `shouldToggleByCornerOrButton()`, as the
  Activities button and the corners do; Applications in app grid mode uses
  the corners' app grid toggle.

## 16. Menu for the extended swipe (v1), 2026-11-30

User requirements: a Top bar setting "On extended swipe, open:" with
Disabled, Applications, Places, Calendar & Notifications (default) and
System. A swipe up closes whichever menu is open, whatever the setting, even
when disabled.

Design choices:

- The row sits under "Touchpad swipe" and is insensitive while the swipe is
  off. The swipe up still needs the touchpad swipe switch: "even when
  disabled" was read as the dropdown's "Disabled".
- "Whichever is open" covers every top bar menu, not just the four choices
  (an indicator of another extension too), since the roll-up follows
  `menuManager.activeMenu`.
- Applications and Places are the Epictetus menu's. If that button is
  hidden, set to its action (app grid, file manager) or the Epictetus menu
  is off, the extended swipe only reveals the bar, as with "Disabled".
- The default moves from Quick Settings (§14 and before) to the calendar, as
  asked.

## 17. Shell styling (v1), 2026-11-30

User requirements: an "Epictetus Shell Styling" section on the Overview tab
with two switches, both on by default. **Blur Shell**: in the overview the
wallpaper stays where it is, blurred. **Glass Workspaces**: when the overview
opens the wallpaper does not move; each workspace is a glass panel with the
wallpaper blurred behind it, keeping the workspace's shape and shadow.

Answers to the questions asked before implementing:

- Its own feature, with a "Shell styling" switch in Main (off by default, as
  every feature) that the section's group is bound to.
- The glass is a frosted tint: a stronger blur than the backdrop, a light
  white tint and a faint edge, so it reads on a sharp or a blurred backdrop.
- The blur, dim and glass follow the overview's progress (a slow swipe
  blurs gradually; the desktop is sharp at the start).
- Glass on the main and adjacent workspaces and on the app grid's workspace
  previews, not on the workspace minimap.
- Light dim of the blurred backdrop (brightness 0.8 dark, 0.9 light).
- Fixed values, no sliders. _Revised 2026-11-30:_ a "Blur level" slider
  under Blur Shell and under Glass Workspaces (each insensitive while its
  switch is off), a "Darken" slider (0–90 %, works without blur), a Tint
  switch for the glass (the edge highlight stays when off) and "Apply glass
  effect to App grid" (folder tiles and the open folder dialog become glass
  panels, off by default). Sliders apply live, without rebuilding the
  backdrop.
- Every monitor, not just the primary (unlike §6.4).

Design choices:

- **Written from scratch**, not borrowed from Blur my Shell. GNOME 50's
  `Shell.BlurEffect` does the blurring. Blur my Shell's overview code depends
  on its pipeline and effects framework, and it does not do glass
  workspaces. Only its approach (a wallpaper per monitor at the bottom of
  `overviewGroup`) is reused, and credited as "inspired by".
- **Backdrop** = per monitor, a `Meta.BackgroundGroup` with its own
  `BackgroundManager` (follows wallpaper changes), blurred with a
  `Shell.BlurEffect` on the group, so the effect survives the manager
  replacing its actor. Blur radius 40 and brightness follow
  `min(controls state, 1)`.
- **Glass** needs a stationary view of the wallpaper through a moving,
  scaling, rounded workspace. `Shell.BlurEffect`'s background mode can't be
  rounded (it has no corner radius, and a masking offscreen effect around it
  would read an empty framebuffer). So each `WorkspaceBackground` (patched
  `_init` with `InjectionManager`) gets a panel above its hidden wallpaper.
  The panel holds clones of the monitor's backdrop and of a hidden, more
  blurred "frost" layer (radius 90). It counters the workspace's transform
  (translation and scale only, so no relayout), and a small fragment shader
  cuts the rounded shape and adds the tint and edge.
- **Geometry is read on `stage::prepare-frame`**, which is after layout and
  before paint. The workspaces view scales and moves workspaces without
  reallocating them, so there is no allocation signal to use. The handler
  is connected only while the overview is shown. It returns early when
  nothing changed, so a still overview draws no extra frames. A
  mid-animation screenshot shows the glass lined up with the backdrop.
- The glass follows the overview progress, not the workspace's own state.
  The shell sets that state to 0 in the app grid, which would make the
  previews plain holes. The radius is the shell's 30 px in work-area
  pixels, scaled to the workspace.
- The panel requests no size: its full-monitor clones would otherwise widen
  the workspace.
- Any option, monitor or colour-scheme change rebuilds everything (rare
  events; keeps the code small).
