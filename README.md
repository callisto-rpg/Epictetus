# Epictetus

A GNOME Shell extension for a clean, efficient desktop that makes the best use of
screen corners and screen space.

> Status: project base only. Every feature is a skeleton and defaults to off, so
> installing it changes nothing visible yet.

Planned for v1:

- **Top bar**: hidden on the desktop, shown in the overview, peek gesture.
- **Corners**: actions on all four corners, triggered by touch, pressure, or
  left/middle/right click.
- **Dock**: an autohiding dock (optionally hidden only when a window overlaps it)
  showing the current workspace's open apps, plus a 2×2 icon grid per workspace.

Supports GNOME Shell 50.

## Install from source

```sh
make install
make enable
# log out and back in (Wayland)
```

Preferences: `make prefs`, or the Extensions app.

## Development

See `CLAUDE.md` for the workflow and `docs/` for architecture and decisions.
Dev tooling needs Node.js: run `npm install` once, then `make check`.

## License

GPL-3.0-or-later. See `LICENSE`. Code borrowed from other extensions is listed in
`CREDITS.md`.
