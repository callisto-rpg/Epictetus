# Architecture

## Processes

Two processes load code from `src/`, and they never share modules:

| Process                              | Entry                                 | May import                                                                              | Must not import                                                     |
| ------------------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| gnome-shell                          | `extension.js` → `core/`, `features/` | `gi://St`, `Clutter`, `Meta`, `Shell`, `Gio`, `GLib`, `resource:///org/gnome/shell/...` | `Gtk`, `Gdk`, `Adw`, `resource:///org/gnome/Shell/Extensions/...`   |
| prefs (`org.gnome.Shell.Extensions`) | `prefs.js` → `prefs/`                 | `gi://Gtk`, `Adw`, `Gio`, `GLib`, `resource:///org/gnome/Shell/Extensions/js/...`       | `St`, `Clutter`, `Meta`, `Shell`, `resource:///org/gnome/shell/...` |

ESLint enforces the table (`no-restricted-imports`). They talk only through
GSettings (`org.gnome.shell.extensions.epictetus`).

## Shell side

```
EpictetusExtension (extension.js)
  enable():  settings = getSettings()
             logger = new Logger(getLogger(), settings)
             featureManager = new FeatureManager(settings, logger).start()
  disable(): featureManager.destroy(); logger.destroy(); drop references

FeatureManager (core/featureManager.js)
  for each {name, key} in FEATURES:
    on changed::<key> → sync
    sync: key true  → import(`../features/<name>/index.js`) → new Feature → enable()
          key false → feature.destroy() and drop it
  destroy(): disconnect, cancel pending imports, destroy features in reverse order

Feature (core/feature.js), base class of features/*/index.js
  enable()  / disable()             overridden by each feature
  signals: SignalTracker            disconnected automatically by destroy()
  onSettingsChanged(keys, handler)  tracked settings handler
  destroy() = disable() + signals.disconnectAll()
```

Nothing runs at import time: every object is created in `enable()` or in a
feature's `enable()`, and the reverse happens in `disable()`.

### Rules for feature code (v1 and later)

- Connect signals through `this.signals` (or disconnect them in `disable()`).
- Destroy every actor created; remove every `GLib` source (keep the id and
  `GLib.Source.remove(id)` in `disable()`).
- Monkey-patches go through the shell's `InjectionManager`
  (`resource:///org/gnome/shell/extensions/extension.js`), created in `enable()`
  and `clear()`ed in `disable()`.
- No polling. Use signals; if a timer is unavoidable, debounce it and remove it
  in `disable()`.
- `disable()` must leave the shell exactly as it was before `enable()`: enable →
  disable → enable leaves nothing behind.
- Feature-specific settings keys use the `<feature>-` prefix
  (`topbar-…`, `corners-…`, `dock-…`).

## Prefs side

```
EpictetusPreferences.fillPreferencesWindow(window)
  settings = getSettings(); window._settings = settings  (kept alive)
  Main     (prefs/mainPage.js):    one switch per feature (topbar-, dock-, corners-,
                                   overview-enabled),
                                   debug-logging, about rows
  Top bar  (prefs/topBarPage.js):  top bar options; groups sensitive ← topbar-enabled (GET)
           (prefs/shortcutRow.js): shortcut row + capture dialog for `as` keys
  Dock     (prefs/dockPage.js):    visibility and attention animations (string keys
                                   with <choices>, Adw.ComboRow); sensitive ← dock-enabled
  Corners  (prefs/cornersPage.js): an action per corner and trigger; banner when a
                                   conflicting extension is active (D-Bus
                                   GetExtensionInfo); sensitive ← corners-enabled
           (prefs/choiceRow.js):  combo row for string keys with <choices>
  Overview (prefs/overviewPage.js): at login, on an empty workspace;
                                   sensitive ← overview-enabled
  Theme    (prefs/themePage.js):   every shellstyle-* option (blur, darken, lock
                                   wallpaper, glass and its blur level, tint, app
                                   grid, search, menus, dark glass, dark shell,
                                   windows behind the glass); sensitive ←
                                   shellstyle-enabled.
                                   Dock group: dock-follow-overview-theme;
                                   sensitive ← dock-enabled
  Top bar  > Epictetus Menu group:  panelmenu-* rows, logo file chooser
                                   (Gtk.FileDialog); sensitive ← panelmenu-enabled
```

Feature switches live on Main. Each implemented feature gets its own tab whose
groups are bound insensitive while the feature is off. Corners gets its switch
and tab when it is implemented.

## Build and ship

`src/` is exactly what ships. `make build` copies it plus `CREDITS.md` to
`build/Epictetus@Callisto-RPG/` and compiles the schema. `make pack` zips that
with `gnome-extensions pack` (default files, `core/ features/ prefs/ CREDITS.md`
and the schema XML). New top-level dirs under `src/` must be added to
`EXTRA_DIRS` in the Makefile.

## Top bar feature

```
features/topBar/
  index.js            TopBarFeature: wires triggers to the controller, settings
  panelController.js  panel position, strut, styles, auto-hide, overview, menus
  verticalSwipeGesture.js touchpad state machine (no Shell imports, unit-tested)
  menuUnroll.js       Quick Settings unrolled by the swipe (clip + paper roll)
core/pressureEdge.js  PressureBarrier + Meta.Barrier on the top (or bottom) edge,
                      shared with the dock
```

- **Hidden** = `panelBox.translation_y = -height`, panel strut removed
  (`untrackChrome` / `trackChrome({affectsStruts: false})`), overview search
  entry padded by the panel height. LayoutManager still owns the panel's
  position and fullscreen visibility.
- **Revealed on the desktop** = translation 0, `epictetus-topbar-peek` class
  (black), unredirection paused. Auto-hide after `topbar-hide-delay`; it waits
  while a panel menu is open or the pointer is on the panel.
- **Overview** = translation 0, transparent. If the panel was hidden, it is
  clipped to the rows above `controls._workspacesDisplay` on every allocation
  change, so the shrinking workspace uncovers it (and covers it again on the
  way out).
- **Swipe** = `captured-event::touchpad` on the stage. Direction is decided
  after 8 units, before the shell's own trackers (16), so a down swipe never
  reaches the overview tracker and other swipes are untouched. Progress =
  distance / 300; release ≥ 0.5 keeps the bar.
- **Unroll** = pulling on past 1.2 opens the menu chosen in
  `topbar-swipe-menu` (none, the Epictetus Applications or Places menu,
  the calendar `dateMenu`, Quick Settings `quickSettings`; default calendar)
  with no animation and unrolls it under the finger (fully at 2.5). An
  Epictetus button that is hidden or set to an action (dummy menu) opens
  nothing. `MenuUnroll` clips the menu actor below an edge that carries a
  paper roll (an actor with the `popup-menu-content` class, so it has the
  menu's colours, sized and placed in a `BEFORE_REDRAW` later after
  allocation changes). The menu's modal grab takes the rest of the swipe
  from the stage, so the gesture also listens on `captured-event::touchpad`
  of the menu actor. Release at half unrolled or more finishes the unroll;
  less rolls it back up and closes it.
- **Roll-up** = a second `VerticalSwipeGesture` (`up: true`) on the open top
  bar menu, whatever `topbar-swipe-menu` says (also `none`), while it is not
  unrolling. Nothing signals a menu opening, so `PopupMenu.prototype.open`
  is wrapped (`InjectionManager`): when the opened menu is
  `Main.panel.menuManager.activeMenu`, the gesture listens on its actor
  (the grab) until it closes. `MenuUnroll.hold()` takes the open menu at
  progress 1; the swipe lowers it over the unroll's span, and the same
  release rule applies.
- **Super+S / Super+V** (`Panel.toggleQuickSettings` / `toggleCalendar`) are
  wrapped with `InjectionManager` so a hidden panel is shown before its menu
  opens.

## Dock feature

```
features/dock/
  index.js          DockFeature: visibility mode, slide, pressure reveal, hold,
                    overview, unredirection
  dock.js           Dock: chrome actor, placement, strut, the active workspace's
                    apps, the other workspaces' grids, workspace-switch flights,
                    which apps demand attention
  workspaceGrid.js  WorkspaceGrid: a button with up to 4 small icons (2×2)
  workspaceMenu.js  WorkspaceMenu: right-click menu with the workspace's name
  workspaceNames.js WorkspaceNames: GNOME's workspace-names, kept in step with
                    inserted and removed workspaces
  iconFlights.js    IconFlights: clones flying between dock places on a switch
  windowOverlap.js  WindowOverlap: does a window of the active workspace cover
                    the dock's shown area (dodge)
  attention.js      AttentionAnimator + bounce/wiggle curves (unit-tested)
  runningDots.js    RunningDots: a theme dot per window (up to 4) under an icon,
                    in whole device pixels
  switcher.js       DockSwitcher (dock-super-tab): Super+Tab expands the dock to
                    every workspace's apps (Dock.setExpanded) and moves a
                    :selected icon under a modal grab until the modifier is up
```

- Super+Tab: DockFeature replaces the shell's handler of `switch-applications`
  and `switch-applications-backward` (`Main.wm.setCustomKeybindingHandler`)
  and hands bindings without Super, or a fullscreen monitor, to
  `Main.wm._startSwitcher`. Putting a bound `_startSwitcher` back restores the
  shell's handler. The shell allows these bindings in `ActionMode.NORMAL`
  only; ours is also allowed in `OVERVIEW`, where bindings without Super do
  nothing, as before.

- The dock is an `St.BoxLayout` chrome actor (`trackFullscreen: true`). A
  `Clutter.Constraint` puts its box at the bottom centre of the primary
  monitor during allocation. Moving it with `set_position` from `notify::size`
  queued a relayout every frame while items animated, and left a stale one
  (Clutter warnings) when the dock was destroyed right after its first
  allocation. For the same reason it is first filled in a `BEFORE_REDRAW`
  later, not in its constructor. `min-height` is one tile, so its height
  doesn't change.
- Children, left to right: the left "+", a grid per earlier workspace, a
  separator, the active workspace's app items, a separator, a grid per later
  workspace. Separators show only when their side has grids. Items and grids are both
  `Dash.DashItemContainer`s, so they grow and shrink (scale) when they come
  and go, and show a label on hover ("Workspace N" for grids).
- App items are the shell's own `AppDisplay.AppIcon` (not draggable), so
  clicks, the running dot, the right-click menu and the hover label behave
  like the dash.
- A workspace's apps come from `workspace.list_windows()` (minus skip-taskbar
  windows), in the order the windows were opened. Everything is rebuilt on
  every workspace's `window-added`/`window-removed`, `workspace-added`/
  `-removed`/`workspaces-reordered`, `tracked-windows-changed`,
  `app-state-changed`, `window-demands-attention` and `window-marked-urgent`,
  coalesced into one `BEFORE_REDRAW` later (workspace signals fire before the
  window list changes).
- **Grids** (`WorkspaceGrid`): fixed positions in a 44 px square (a
  `GridLayout` divides by zero while its item is at scale 0). 1–4 apps: their
  icons row by row; more: three icons and a "+"; none: one large "+".
  Left click activates the workspace; right click opens the rename menu
  (when names are on).
- **New workspace buttons** (`dock-new-workspace-buttons`, dynamic workspaces
  only): the left "+" is a `WorkspaceGrid` with no workspace; it runs
  `Main.wm.insertWorkspace(0)` (unless the first workspace is already empty)
  and activates workspace 0. The right "+" is the grid of the trailing empty
  workspace the shell always keeps; it is hidden when the option is off.
  Both are labelled "New workspace" and have no rename menu.
- **App grid button** (`dock-app-grid-button`): the shell's `ShowAppsIcon`
  in place of the app icons while the active workspace has none. Its
  `checked` follows the hidden overview dash's `showAppsButton`; a click
  toggles that button in the overview, or opens the overview on the app grid.
- **Tooltips** (`dock-tooltips`): the items' hover labels (apps and grids)
  only show when on.
- **Names** (`dock-workspace-names`, needs tooltips): `WorkspaceNames` reads
  and writes `org.gnome.desktop.wm.preferences workspace-names` (by
  position). It splices the list on `workspace-removed` and wraps
  `WindowManager.prototype.insertWorkspace` (InjectionManager) to insert an
  empty name, so names stay with their workspace. A grid's label is its name,
  or "Workspace N". The `WorkspaceMenu` (a `PopupMenu` with an `St.Entry`,
  one `PopupMenuManager` per dock) saves on Enter; it holds the dock open
  like the app menus.
- **Workspace switch** (`active-workspace-changed`, from a grid click or
  anywhere else): before rebuilding, the stage rectangles of the new
  workspace's grid icons and of the current full icons are recorded; then
  every item is replaced (`replaceItems`), the new workspace's grid shrinks
  out and the old one's grows in. `IconFlights` puts a clone of each app icon
  above the shell and moves it from its recorded rectangle to its target
  (the new full icon, or the old workspace's grid slot; apps behind a "+"
  fade), following the target every frame, while the target stays hidden.
  One `Clutter.Timeline` of `WINDOW_ANIMATION_TIME` (250 ms), ease-out cubic,
  as the shell's own switch animation. Targets under a container at scale 0
  have NaN transforms: those frames are skipped. No flights when the dock is
  not fully shown or animations are off.
- The dock also tears itself down if the shell destroys its actor (shutdown,
  without disabling the extension).
- **Visibility** (`dock-visibility`): shown = `translation_y = 0`, hidden =
  `translation_y = height` (slid below the monitor, clipped at its bottom
  edge so it never shows on a monitor below). Shown when: mode `always` (the
  only mode with a strut), in the overview, while _held_ (pointer on the dock
  or one of its menus open), within 1 s of a pressure reveal or of the last
  hold, or in `dodge` when `WindowOverlap` finds no window over it.
- **WindowOverlap** watches `position-changed`, `size-changed` and
  `notify::minimized` of the active workspace's windows (re-connected on
  `window-added`/`window-removed` and workspace switches) and checks once per
  frame. Windows count if they are normal/dialog/utility/toolbar/splash types
  and `showing_on_its_workspace()`.
- **Pressure**: `core/pressureEdge.js` on the bottom edge (100 px), inset by
  the panel height at each end, not created when a monitor sits below.
- **Overview**: the dock stays shown and replaces the overview's dash: the
  dash is hidden and its `get_preferred_height` (InjectionManager) returns the
  dock height, so the overview keeps the same slot at the bottom (its layout
  ignores bottom struts). The dash's "Show Apps" button goes with it;
  `Super`+`A` still opens the app grid.
- **Attention**: the urgent apps' `AppIcon`s are animated by one
  `Clutter.Timeline` (repeating) while there is any. Offsets are relative to
  the dock's slide: bounce = `-(slide + 20) × curve`, wiggle = `-slide` plus
  a rotation, so on a hidden dock the icon pops out of the edge (bounce) or
  stays up (wiggle). The style follows the dock's target state
  (`dock-attention-revealed` / `-hidden`).
- **Unredirection** is paused while the dock (or a popped-out icon) is shown
  without a strut outside the overview, as for the top bar.

## Corners feature

```
features/corners/
  index.js    CornersFeature: a Corner per corner of the primary monitor,
              rebuilt on settings, monitors-changed and panel height changes
  corner.js   Corner: two Meta.Barriers + a PressureBarrier for pushes, a 3 px
              reactive top-chrome actor for clicks, ripples (from CHC-E)
  actions.js  the actions (from CHC-E)
```

- Keys: `corners-<corner>-<trigger>`, corner = top-left | top-right |
  bottom-left | bottom-right, trigger = push | left-click | middle-click |
  right-click. `corners-top-left-push` doesn't exist: GNOME's own hot corner
  owns it and is never touched (§6).
- Barriers and actor are created only for triggers that have an action.
  Barriers are one panel height long, like GNOME's, and the top bar and dock
  pressure edges stop that far from each corner, so they never overlap.
- Pushes work in NORMAL and OVERVIEW action modes, not over a fullscreen
  window (outside the overview). The click actor is tracked with
  `trackFullscreen`, so fullscreen apps get their corners back.
- A corner another monitor continues past (sideways or vertically) gets
  nothing, as GNOME does for its hot corners.
- Not borrowed from CHC-E: replacing `LayoutManager._updateHotCorners` and
  subclassing `Layout.HotCorner`.

## Overview feature

```
features/overview/
  index.js        OverviewFeature: start in the overview, show it on empty
                  workspaces, smaller workspace
  favoritesRow.js FavoritesRow: favourite apps under the search entry
```

- **Login**: during startup, before the startup animation has read it,
  `LayoutManager._startInOverview` is set (and restored by `disable()` if
  still unread). Later in startup, the overview is shown on `startup-complete`.
  Never after startup (unlocking re-enables extensions).
- **Empty workspace**: `active-workspace-changed` → `BEFORE_REDRAW` later →
  `Main.overview.show()` if the overview is hidden, the action mode is NORMAL
  and the workspace has no window other than skip-taskbar or all-workspaces
  ones.
- **Favourites row**: `DashIcon`s (no labels) of `AppFavorites`, at the app
  grid's icon size, rebuilt on `AppFavorites` `changed` and the grid layout's
  `notify::icon-size`, in an `St.BoxLayout` child of the controls. The search entry
  stays the child of `_searchEntryBin` (shell styling wraps it in glass); the
  bin's `get_preferred_height` and `allocate` are overridden on the instance
  so it asks for the row's height too and allocates the row below the entry.
  Search results, app grid and workspaces move down with it.
- **Smaller workspace**: `WorkspacesView._getFirstFitSingleWorkspaceBox` is
  overridden so, on the primary monitor, the workspace is at most 1.3 × (half
  the view less the spacing), so part of each neighbour shows, scaled with
  `_overviewAdjustment` from 0 (desktop, full size) to 1 (window picker).

## Epictetus menu feature

```
features/panelMenu/
  index.js            PanelMenuFeature: builds the buttons from the settings
  panelButton.js      PanelButton: label or icon; an action on click, a menu on hover
  windowsMenu.js      Overview menu: open windows by workspace, refilled on open
  applicationsMenu.js favourites grid, Force Quit, System Monitor, background apps
  backgroundApps.js   BackgroundAppsSection (D-Bus list), QuickSettingsBackgroundApps
                      (hides Quick Settings' toggle)
  placesMenu.js       two columns: bookmarks + MountMenuItems | quick links + More…
  placesLinks.js      recent (recently-used.xbel) or starred files (tinysparql)
  selection.js        SelectionWindow: force quit pick (MIT, from Logo Menu)
  superHold.js        SuperHold: Super held alone, from the keymap's state-changed
icons/EpictetusLogo.svg  default logo
```

- Buttons are `PanelMenu.Button`s added with `Main.panel.addToStatusArea`
  (roles `epictetus-overview`, `-applications`, `-places`) at indices 0–2
  of the left box, so they come before Activities. Any `panelmenu-*` change
  destroys and rebuilds all of them.
- `PanelMenu.Button`'s click gesture is always off: a click runs the action
  through its own `Clutter.ClickGesture` (and Return/space). A button whose
  menu is turned off (`panelmenu-<button>-menu`) is created with
  `dontCreateMenu`, so its `menu` is a `PopupDummyMenu`.
- The background apps toggle is found at
  `Main.panel.statusArea.quickSettings._backgroundApps.quickSettingsItems[0]`;
  its `_syncVisibility` is overridden on the instance to keep it hidden, and
  restored (then re-run) when the menu goes.
- A menu with no visible item doesn't open, so Places starts with "No
  Bookmarks" until the asynchronous read finishes, and the Overview menu is
  filled once before its first open.
- Super held (`SuperHold`): windows keep the keyboard, so the shell sees
  no key events. The seat keymap's `state-changed` fires on modifier changes
  and `global.get_pointer()` gives the modifiers. After 500 ms with only
  Super (MOD4) down and no button, the Applications menu opens with number
  badges. A shell shortcut in the meantime (`filter-keybinding` on
  `global.window_manager`) or a window grab cancels the hold. Releasing
  Super after a hold would toggle the overview, so the next `overlay-key`
  is filtered: that handler runs after the shell's own, so only for
  bindings the shell lets through.
- The badges are `St.Label`s attached to the favourite's grid cell (the grid
  aligns them over its top right corner). With the menu's grab the shell's
  `switch-to-application-N` is blocked, so the menu handles Super+1…9 itself.
  `Super`+`0` is a keybinding (`panelmenu-force-quit-shortcut`) allowed in
  POPUP mode too, so it works with any menu open. Force Quit belongs to the
  feature, not the menu, so it works without the Applications menu.
- Overview menu: windows not skipping the taskbar, in stable-sequence order,
  grouped by workspace with a `PopupSeparatorMenuItem` between non-empty
  groups; windows on all workspaces come last. Activating one calls
  `Main.activateWindow`, which switches workspace.
- Places columns: a `PopupMenuSection` whose box is turned horizontal and
  homogeneous, holding one section per column, so items keep the menu's
  signals and keyboard navigation. Its width (`.epictetus-places-menu`) is set
  in CSS to the Applications menu's four-column grid; the test compares them.
- Quick links (`panelmenu-places-links`): recent files come from
  `recently-used.xbel` (GLib.BookmarkFile), starred ones from Files' private
  TinySPARQL database (`~/.local/share/nautilus/tags`), read with the
  `tinysparql query` command, since Files doesn't export it on D-Bus.
  Both are read on open; missing files are skipped. More… launches the
  `inode/directory` handler with `recent:///` or `starred:///`.

## Shell styling feature

```
features/shellStyle/
  index.js     ShellStyleFeature: rebuilds on option, monitor or colour-scheme change
  backdrop.js  Backdrop: per monitor, the wallpaper at the bottom of overviewGroup
               (blurred and dimmed with the overview progress) and a hidden frost layer
  glass.js     Glass: a panel in each WorkspaceBackground (patched _init) cloning
               the backdrop and frost, optionally in app folder tiles and the
               folder dialog, and in the dock's workspace buttons and hovered app tiles
               (dock-follow-overview-theme, always fully frosted), and in the overview's
               hovered favourites (shellstyle-glass-search); GlassEffect
               shader for shape, tint, edge. Dark glass (shellstyle-dark-glass):
               the same panel shaded 70% black, untinted, on hovered search results,
               unchecked system menu buttons (QuickSettingsItem, scanned on each open)
               and one panel per glass menu following its active item (ItemBox)
  windowScene.js WindowScene (shellstyle-glass-windows): a hidden actor in uiGroup
               with the wallpaper and a clone of each window actor, in stacking order
               and position; the dock and menu glass panels clone it into a clipped,
               blurred layer, faded out as the overview opens
  darkTheme.js DarkTheme (shellstyle-dark): replaces the light St.Theme with one
               built on the session's -dark.css, with the same extension and
               user theme stylesheets; redone on each ThemeContext::changed,
               Main.loadTheme() on destroy. Apps keep the system colour scheme.
```

- The backdrop is a `Meta.BackgroundGroup` + `BackgroundManager` per monitor;
  the `Shell.BlurEffect` sits on the group, so it survives wallpaper changes.
- A glass panel hides the workspace's own wallpaper (`_backgroundGroup`) and
  shows clones that counter the workspace's stage transform, so the wallpaper
  stays put. The transform is read on `stage::prepare-frame` while the overview
  is shown, and only applied when it changed.
- Glass strength and radius follow the overview controls' state (clamped to
  1), so the app grid's workspace previews are glass too. That state stays at
  1 once the overview is hidden after startup: read it only while
  `Main.overview.visible`.
- `global.window_group` can't be cloned: Mutter culls it against the stage in
  a clone paint, so the clone paints nothing, and the background under
  windows is culled too. Window actors clone fine, so WindowScene clones each.

## Tests

`tests/` is dev-only (never shipped).

- `make test-unit`: `tests/unit/*.test.js` in plain gjs (pure logic, fake events).
- `make test-shell`: `tests/shell/*.js` are `gnome-shell-test-tool` automation
  scripts. Each runs in a throwaway headless shell with the packed zip
  installed, drives it with virtual keyboard/pointer devices and test windows,
  and fails on any assertion or on a JS error mentioning Epictetus.
  A `tests/shell/<name>.keyfile` holds settings that test's shell starts
  with (`preset.sh`, passed as `--wrap`), for behaviour at login.
  Logs: `build/test-shell-<name>.log`.
