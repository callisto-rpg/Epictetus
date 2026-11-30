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
  General   (prefs/generalPage.js):  debug-logging, about rows
  Top Bar   (prefs/topBarPage.js)  ┐
  Corners   (prefs/cornersPage.js) ├─ prefs/featurePage.js: Enable switch ↔ *-enabled,
  Dock      (prefs/dockPage.js)    ┘  Options group sensitive ← *-enabled (GET)
```

New feature options go into the `options` group returned by `buildFeaturePage()`,
so they turn insensitive automatically when the feature is off.

## Build and ship

`src/` is exactly what ships. `make build` copies it plus `CREDITS.md` to
`build/epictetus@callisto-rpg/` and compiles the schema. `make pack` zips that
with `gnome-extensions pack` (default files + `core/ features/ prefs/ CREDITS.md`

- schema XML). New top-level dirs under `src/` must be added to `EXTRA_DIRS` in
  the Makefile.
