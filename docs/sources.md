# Source extensions map

A map of where the planned v1 behaviour already exists in other extensions.
**Nothing here has been copied yet.** When code is borrowed, follow the credits
policy in `CLAUDE.md` and add a row to `CREDITS.md`.

Surveyed 2026-11-30 from `~/.local/share/gnome-shell/extensions/`.

## Summary

| Extension                     | UUID                                          | Installed version | Shell versions | License                          | Evidence                                                                                                                |
| ----------------------------- | --------------------------------------------- | ----------------- | -------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Dash to Dock                  | `dash-to-dock@micxgx.gmail.com`               | 110               | 45–51          | **GPL-2.0-or-later**             | `COPYING` is GPLv2; upstream README: "version 2 or later". `desktopIconsIntegration.js` is 1-clause BSD.                |
| Hide Top Bar                  | `hidetopbar@mathieu.bidon.ca`                 | 129               | 45–51          | **GPL-3.0-or-later**             | `COPYING.txt` is GPLv3; file headers: "version 3 … or any later version". `desktopIconsIntegration.js` is 1-clause BSD. |
| Custom Hot Corners - Extended | `custom-hot-corners-extended@G-dH.github.com` | 50 ("50.0")       | 45–50          | **GPL-3.0** (treat as **-only**) | `LICENSE` is GPLv3; file headers say `@license GPL-3.0` with no "or later".                                             |
| Just Perfection               | `just-perfection-desktop@just-perfection`     | 37                | 45–51          | **GPL-3.0-only**                 | File headers: `@license GPL-3.0-only`.                                                                                  |
| Top Bar Organizer             | `top-bar-organizer@julian.gse.jsts.xyz`       | 16                | 45–50          | **GPL-3.0-or-later**             | No license in the installed copy; GitLab API: `gpl-3.0+`, upstream `COPYING`.                                           |
| Auto Theme Switcher           | `auto-theme-switcher@amritashan.github.io`    | 11                | 45–50          | **GPL-3.0-or-later**             | No license in the installed copy; upstream `LICENSE` notice: "version 3 … or any later version".                        |
| Blur my Shell                 | `blur-my-shell@aunetx`                        | 78                | 46–51          | **GPL-3.0-or-later**             | `LICENSE` is GPLv3; upstream README: "version 3 or later".                                                              |

| Logo Menu | `logomenu@aryan_k` | 45 ("25.2") | 49–51 | **GPL-2.0** (`selection.js`: MIT) | Upstream `LICENSE` is GPLv2 with no "or later" notice; `selection.js` has an MIT header (from force-quit). |
| Removable Drive Menu | `drive-menu@gnome-shell-extensions.gcampax.github.com` | 82 ("50.4") | 50 | **GPL-2.0-or-later** | SPDX headers. |
| Places Status Indicator | `places-menu@gnome-shell-extensions.gcampax.github.com` | 50.4 | 50 | **GPL-2.0-or-later** | SPDX headers. |

Upstream URLs:

- Dash to Dock: https://github.com/micheleg/dash-to-dock
- Hide Top Bar: https://gitlab.gnome.org/tuxor1337/hidetopbar (GitHub mirror: tuxor1337/hidetopbar)
- Custom Hot Corners - Extended: https://github.com/G-dH/custom-hot-corners-extended
- Just Perfection: https://gitlab.gnome.org/jrahmatzadeh/just-perfection
- Top Bar Organizer: https://gitlab.gnome.org/june/top-bar-organizer
- Auto Theme Switcher: https://github.com/amritashan/gnome-shell-extension-auto-theme-switcher
- Blur my Shell: https://github.com/aunetx/blur-my-shell
- Logo Menu: https://github.com/Aryan20/Logomenu
- Removable Drive Menu, Places Status Indicator: https://gitlab.gnome.org/GNOME/gnome-shell-extensions

Licensing consequences: see `docs/decisions.md`. In short, code from Just
Perfection or Custom Hot Corners can only be used under GPL-3.0, so a file that
adapts it keeps `SPDX-License-Identifier: GPL-3.0-only`.

## Per feature

### topBar: hidden on the desktop, shown in the overview, peek gesture

- **Hide Top Bar** (installed 2026-11-30, version 129): the most direct match for v1.
    - `panelVisibilityManager.js` (671 lines): show/hide with animation, overview
      tie-in, a pressure barrier at the top edge, a keyboard shortcut with delay and
      toggle (`shortcut-delay`, `shortcut-toggles`), and a "mouse triggers overview"
      option. Line 42 reads `Main.overview._overview._controls._searchEntryBin` at
      **module import time**, which breaks the EGO rule. Adapt the code rather than
      copying it.
    - `intellihide.js` (366 lines, Copyright 2020 Thomas Vogt): window overlap
      tracking.
    - `desktopIconsIntegration.js`: 1-clause BSD; the same file is in Dash to Dock.
    - It has no touchpad swipe. The three-finger swipe-down peek is new work: check
      the shell's `SwipeTracker` / `Clutter.SwipeGesture` in 50.
- **Just Perfection** `lib/API.js`: `panelHide(mode)` / `panelShow()` (around
  lines 373–520, including how the panel's space is released and the overview
  layout kept), `panelGetSize`/`panelSetSize`, `panelSetPosition`.
  `lib/Manager.js` shows how options are wired to the API.
- **Top Bar Organizer** `extensionModules/BoxOrderManager.js`: how panel boxes and
  items are tracked. Only relevant if the peek view needs to know panel children.
- **Blur my Shell** `components/panel/` (`panel_background.js`,
  `window_proximity.js`): panel styling and window proximity detection.
- Also installed but not on the list: `peek-top-bar-on-fullscreen@marcinjahn.com`
  (peek mechanism), `panel-free@fthx`. Check their licenses before using them.

### corners: per-corner actions via touch, pressure, left/middle/right click

- **Custom Hot Corners - Extended** (GPL-3.0):
    - `src/extension/hotCorners.js`: `CustomHotCorner extends Layout.HotCorner`,
      `Layout.PressureBarrier` use, `Meta.Barrier` construction with `backend` (46+),
      and the mapping of button-press/-release to primary/middle/secondary triggers
      (lines ~330–410).
    - `src/extension/actionTrigger.js`: dispatch from trigger to action.
    - `src/extension/actions.js`: the action implementations (2,100 lines; take
      only what v1 needs).
    - `src/common/settings.js`, `src/prefs/monitorPages.js`, `actionChooserDialog.js`:
      per-corner settings model and prefs UI.
- **GNOME Shell** `ui/layout.js`: `HotCorner`, `PressureBarrier`,
  `LayoutManager._updateHotCorners()` (core code, GPL-2.0-or-later).
- Note: Ubuntu's `tiling-assistant@ubuntu.com` also reacts near screen edges.
  Check for conflicts.

### dock: autohiding dock, smart autohide, current-workspace apps, 2×2 workspace grids, no favourites

- **Dash to Dock** (GPL-2.0-or-later):
    - `docking.js` (2,983 lines): `DockedDash` (slide in/out, autohide, pressure
      barrier via `_updatePressureBarrier`), `DockManager`.
    - `intellihide.js`: `Intellihide`, which tracks windows overlapping the dock.
      This is the "smart autohide" model.
    - `dash.js`: `DockDash`, the dash subclass. `appIcons.js`:
      `getInterestingWindows()` filters per workspace/monitor
      (`isolate-workspaces` setting).
    - `utils.js`: `GlobalSignalsHandler`, `InjectionsHandler` (cleanup patterns).
- **Blur my Shell** `components/dock/` (`dash_to_dock.js`, `dock_surface.js`):
  dock background styling.
- Conflict: Ubuntu ships `ubuntu-dock@ubuntu.com` (a Dash to Dock fork) enabled by
  default, and the user also has `dash-to-dock` and `dash-to-panel` installed. The
  dock feature has to detect or document these.

### panelMenu: logo, Applications and Places buttons (added 2026-11-30)

- **Logo Menu**: GPL-2.0 without "or later", so its `extension.js` can't be
  used in GPL-3.0 code; only the approach was taken. `selection.js` (force
  quit) is MIT and was copied.
- **Removable Drive Menu** `extension.js`: `MountMenuItem`, eject/unmount.
- **Places Status Indicator** `placeDisplay.js`: bookmarks file, mounting a
  bookmark's volume.
- **GNOME Shell** `ui/status/backgroundApps.js`: the background apps list.

### Not tied to a v1 feature

- **Auto Theme Switcher**: light/dark switching from sun times
  (`themeController.js`, `solarCalculator.js`). Nothing in v1 uses it. Its
  `logger.js` / `migrationManager.js` are reference patterns for settings
  migrations later.
