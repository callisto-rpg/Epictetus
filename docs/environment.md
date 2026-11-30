# Environment (step 0 findings, 2026-11-30)

## Machine

| Item        | Value                                                          |
| ----------- | -------------------------------------------------------------- |
| OS          | Ubuntu 26.04.1 LTS                                             |
| GNOME Shell | 50.1 (`gnome-shell 50.1-0ubuntu1.5`)                           |
| Mutter      | 50.1 (`libmutter-18-0 50.1-0ubuntu2.5`, API version 18)        |
| GJS         | 1.88.0                                                         |
| libadwaita  | 1.9.1                                                          |
| Session     | `XDG_SESSION_TYPE=wayland`, `XDG_CURRENT_DESKTOP=ubuntu:GNOME` |
| Node / npm  | v22.22.1 / 9.2.0 (dev tooling only)                            |

Wayland only: the shell cannot be restarted in place (`Alt+F2 r` is gone; X11
support was removed in 49/50). A changed extension is loaded by logging out and
back in, or by testing in a devkit shell.

A newly installed extension is **unknown to the running shell** until the next
login. `gnome-extensions info|enable|prefs` reply "doesn't exist" until then.
That is why `make enable` falls back to writing `enabled-extensions` directly.

System extensions to keep in mind (`/usr/share/gnome-shell/extensions/`):
`ubuntu-dock@ubuntu.com` (Ubuntu's Dash to Dock fork), `tiling-assistant@ubuntu.com`,
`ding@rastersoft.com`, `ubuntu-appindicators@ubuntu.com`, `snapd-*`,
`web-search-provider@ubuntu.com`, `gsconnect@andyholmes.github.io`.

## Nested / devkit shell

`gnome-shell --help` on this install lists `--devkit`, `--wayland`, `--no-x11`,
`--wayland-display`, `--headless`, `--virtual-monitor WxH[@R]`, `--display-server`.
There is **no `--nested`** (removed with X11, see gjs.guide "Port to 49").

The documented replacement is:

```sh
dbus-run-session gnome-shell --devkit --wayland
```

`--devkit` needs `/usr/libexec/mutter-devkit`, which is **not installed**. It is
in the `mutter-dev-bin` package (candidate `50.1-0ubuntu2.5`, same version as
mutter):

```sh
sudo apt install mutter-dev-bin
```

`make run-nested` checks for the binary and prints that command if missing.

### Headless shell (works without the devkit)

`--headless` is available and was used to verify the base in a real 50.1 shell:

```sh
XDG_CONFIG_HOME=<empty tmp dir> dbus-run-session -- sh -c '
  gsettings set org.gnome.shell enabled-extensions "[\"epictetus@callisto-rpg\"]"
  gnome-shell --headless --wayland --no-x11 --wayland-display=epictetus-test \
              --virtual-monitor 1280x720 &
  ...gsettings / gnome-extensions commands...'
```

A private `XDG_CONFIG_HOME` gives the test shell its own dconf database, so the
real session's settings are not touched and only Epictetus is loaded. Logs go to
the shell's stdout instead of the journal.

### Automated tests in a real shell

`gnome-shell-test-tool` (in the `gnome-shell` package) installs a zip into
throwaway XDG dirs and runs an automation script (`--automation-script`, an ES
module whose `run()` is awaited) in a headless shell, then exits cleanly. Used
by `make test-shell`. Virtual input devices
(`Clutter.get_default_backend().get_default_seat().create_virtual_device()`)
and `Scripting.createTestWindow()` work headless; pointer barriers react to
the virtual pointer.

## APIs checked against the installed shell

Extracted with `gresource list|extract` from `/usr/lib/gnome-shell/libshell-18.so`
and `/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource`.

| What                                       | Import path (verified)                                                |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `Extension`, `InjectionManager`, `gettext` | `resource:///org/gnome/shell/extensions/extension.js`                 |
| `ExtensionPreferences`, `gettext`          | `resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js`       |
| `Main`, `layoutManager`                    | `resource:///org/gnome/shell/ui/main.js`, `.../ui/layout.js`          |
| `HotCorner`, `PressureBarrier`             | `resource:///org/gnome/shell/ui/layout.js` (no separate hotCorner.js) |
| Dash / overview / panel                    | `.../ui/dash.js`, `.../ui/overview.js`, `.../ui/panel.js`             |
| Shell signal helpers                       | `.../misc/signalTracker.js` (`connectObject`/`disconnectObject`)      |

Findings:

- `ExtensionBase` (shared by both sides) provides `metadata`, `uuid`, `dir`,
  `path`, `getSettings()`, `initTranslations()`, `gettext()` and **`getLogger()`**,
  which returns a console that prefixes `[<metadata.name>]`. Epictetus' `Logger`
  wraps it.
- `getSettings()` loads `schemas/gschemas.compiled` from the extension dir if
  `schemas/` exists. The installed copy must contain a compiled schema;
  `make build` compiles it.
- The prefs host is still an `Adw.PreferencesWindow` subclass
  (`ExtensionPrefsDialog`). It awaits `fillPreferencesWindow(window)` and shows an
  error page if no page was added. `getPreferencesWidget()` is the fallback.
- `gettext as _` imported from the resource works in any extension submodule: the
  wrapper finds the extension from the call stack path (`/gnome-shell/extensions/`).
- `gnome-extensions pack` has `--extra-source`, `--schema`, `--podir`,
  `--gettext-domain`, `--force`, `--out-dir`. `install` gained `--print-uuid` in 50.

### gjs.guide porting notes (49 and 50)

No changes to `metadata.json`, `extension.js` or `prefs.js` conventions in either
release. Changes relevant to the planned features:

- **49**: X11 off by default and nested mode gone (use `--devkit`).
  `Clutter.ClickAction` / `TapAction` removed; use `Clutter.ClickGesture` /
  `LongPressGesture` (matters for corner clicks). `Meta.Rectangle` removed (use
  `Mtk.Rectangle`). `Meta.Window.get_maximized()` removed (use `is_maximized()`),
  `maximize()` takes no flags. `CursorTracker.set_pointer_visible()` replaced by
  `inhibit/uninhibit_cursor_visibility()`. `panel.AppMenuButton` removed. New
  `Meta.LogicalMonitor` / `Meta.Monitor`; Display monitor functions are being
  phased out.
- **50**: X11 removed (`restart` signals gone). `Clutter.Actor.easeAsync()` and
  `logErrorUnlessCancelled()`. `GLib.idle_add_once`, `timeout_add_once`,
  `timeout_add_seconds_once`. `gnome-shell-test-tool --extension <zip> <test.js>`
  for automated tests.
- `Meta.Barrier` takes `backend` (not `display`) since 46. Custom Hot Corners
  still carries both code paths.

Not covered by the porting guides and still to verify when implementing:
`Main.layoutManager` hot-corner internals, `PressureBarrier` signature, and the
dash/overview internals the dock will patch.
