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
