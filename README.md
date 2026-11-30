# Epictetus

A GNOME Shell extension for a clean, efficient desktop that makes the best use of
screen corners and screen space.

> Status: the top bar and the dock work, corners are not implemented yet.
> Every feature is off by default.

- **Top bar** (done): hidden on the desktop so windows get the full height, and
  shown in the overview, where the shrinking desktop uncovers it. Reveal it with
  a three-finger swipe down (keep pulling to open the system menu), `Super`+`Z`,
  or by pushing the pointer against the top edge. It hides again after a few
  seconds.

- **Dock** (done): the apps open on the current workspace, centred at the
  bottom of the screen on a transparent background, with a 2×2 grid of small
  icons for each other workspace on its side (click to switch; the icons fly
  between the grid and the dock). Always shown, autohidden, or dodging windows
  (hidden while a window overlaps it); push the pointer against the bottom edge
  to reveal a hidden dock. Always shown in the overview, in place of the
  overview's dash. Icons of apps that demand attention bounce or wiggle (also
  out of a hidden dock).

Planned for v1:

- **Corners**: actions on all four corners, triggered by touch, pressure, or
  left/middle/right click.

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
