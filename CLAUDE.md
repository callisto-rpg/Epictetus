# Epictetus: notes for Claude Code

GNOME Shell extension that keeps the desktop clean and efficient by making the
best use of screen corners and screen space. Read `docs/architecture.md` before
changing code, and `docs/sources.md` before implementing a feature. The v1
product decisions (conflict warnings, triggers, primary monitor only) are in
`docs/decisions.md` §6.

## Fixed facts

- Source: `~/Documents/Dev/Epictetus/`. Shipped code lives in `src/`. What is in
  `src/` is what runs: plain JavaScript ES modules with JSDoc types, no
  TypeScript, no transpile step.
- UUID `epictetus@callisto-rpg`; installed to
  `~/.local/share/gnome-shell/extensions/epictetus@callisto-rpg/`.
- GSettings schema `org.gnome.shell.extensions.epictetus`, path
  `/org/gnome/shell/extensions/epictetus/`.
- Target **GNOME Shell 50 only** (`"shell-version": ["50"]`). The machine runs 50.1
  on Ubuntu 26.04, Wayland.
- License GPL-3.0-or-later. Every file starts with an SPDX header. Files adapting
  GPL-3.0-only sources (Just Perfection, Custom Hot Corners) use
  `GPL-3.0-only` (see `docs/decisions.md`).
- Goal: publish on extensions.gnome.org (EGO). Follow the review guidelines:
  https://gjs.guide/extensions/review-guidelines/review-guidelines.html

## Verify APIs, don't rely on memory

Before using any GNOME Shell / Mutter / Clutter / St API, check it against the
**installed shell** or gjs.guide. Shell internals change every release (49/50
removed ClickAction, Meta.Rectangle, X11 and more).

```sh
gresource list /usr/lib/gnome-shell/libshell-18.so | grep ui/
gresource extract /usr/lib/gnome-shell/libshell-18.so /org/gnome/shell/ui/layout.js
gresource list /usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource   # prefs side
```

Typelibs: `/usr/lib/x86_64-linux-gnu/mutter-18/` (Meta, Clutter, Mtk) and
`/usr/lib/gnome-shell/` (Shell, St). `@girs/*` in `node_modules` are editor
hints only, and can be wrong.

## Architecture rules

- **Nothing at import time.** No module-level state, signals or objects (frozen
  constants are fine). Create everything in `enable()`, tear it all down in
  `disable()`.
- **Lazy features.** `core/featureManager.js` dynamically imports
  `features/<name>/index.js` only while `<name>-enabled` is true, and destroys it
  when the key turns false. Changes apply live.
- **Complete disable.** Disconnect every signal (use `this.signals`, a
  `SignalTracker`), destroy every actor, remove every GLib source, restore every
  patch (`InjectionManager`). enable → disable → enable must leave nothing behind.
- **No polling.** React to signals. Unavoidable timers are debounced and removed
  in `disable()`.
- **Process split.** `prefs.js` and `prefs/*` run in a separate GTK process: only
  Gtk4/Adw/Gio/GLib there. The Shell side never imports Gtk/Gdk/Adw. ESLint
  enforces both.
- User session mode only (no `session-modes` key) unless a decision says
  otherwise.
- Gettext-ready: `gettext as _` from the `extension.js` / `prefs.js` resource
  modules. No translations yet.
- Logging: `logger.debug()` (silent unless `debug-logging`), `warn`/`error`
  always print. No other `console.log`.
- Keep code lean and explainable (EGO rejects unnecessary code and LLM-style
  comments). Comments say why, not what.

## Adding a feature option

1. Add the key to the schema with a `<feature>-` prefix.
2. Add the row to the feature's tab, `src/prefs/<feature>Page.js`, in a group
   bound insensitive while the feature is off.
3. Read it in the feature via `this.settings` and react with
   `this.onSettingsChanged([...keys], handler)`.

## Credits policy

- Code from other extensions may be reused, but it is **copied** into this
  project. Never import from or depend on another installed extension.
- Heavy or inefficient borrowed code gets rewritten, and is still credited.
- Every borrowed file gets a header comment naming its origin (extension, upstream
  URL, original file, license), and a row in `CREDITS.md` (copied / adapted /
  inspired by).
- Check the source's license first (`docs/sources.md`). GPL-3.0-only code keeps a
  `GPL-3.0-only` SPDX header.

## Workflow

```sh
make check          # ESLint + Prettier check (run before every commit)
make format         # Prettier --write
make install        # build/ → ~/.local/share/gnome-shell/extensions/<uuid> (copy)
make enable         # gnome-extensions enable, or writes enabled-extensions on first install
make run-nested     # install + devkit shell (needs: sudo apt install mutter-dev-bin)
make log            # follow journal, filtered to Epictetus
make prefs          # open preferences (extension must be known to the running shell)
make pack           # dist/epictetus@callisto-rpg.shell-extension.zip for EGO
make test           # test-unit + test-shell (headless shell, see Testing)
make uninstall | disable | clean
```

## Testing

- **Automated (run before every commit with behaviour changes):** `make test`.
  `test-shell` runs `tests/shell/*.js` with `gnome-shell-test-tool --headless`
  in its own XDG dirs: real shell, real settings, virtual keyboard/pointer, test
  windows. Touchpad swipes can't be synthesized; feed fake events to the
  gesture instead (see `tests/shell/topBar.js`). Add a test for each feature.

- **Real session (Wayland):** `make install && make enable`, then log out and back
  in. A new or changed extension is only loaded at login. Then
  `gnome-extensions info epictetus@callisto-rpg` should say `State: ACTIVE`, and
  `make log` shows messages (turn on Debug logging in prefs).
- **Devkit (nested window):** `make run-nested` runs
  `dbus-run-session gnome-shell --devkit --wayland`. Requires `mutter-dev-bin`.
  There is no `--nested` flag any more.
- **Headless, scripted:** `gnome-shell --headless --wayland --no-x11
--wayland-display=<name> --virtual-monitor 1280x720` inside `dbus-run-session`,
  with a private `XDG_CONFIG_HOME` so it has its own dconf database (only
  Epictetus enabled) and does not touch real settings. Drive it with `gsettings`
  and `gnome-extensions`; logs go to stdout. See `docs/environment.md`. Stop it
  cleanly or delete `$XDG_RUNTIME_DIR/gnome-shell-disable-extensions` after
  killing it (a shell killed in its first 60 s leaves that crash-guard file).
- For every feature: toggle on/off repeatedly and disable/enable the extension.
  Expect balanced enable/disable debug lines and no `JS ERROR` or `CRITICAL` lines.
