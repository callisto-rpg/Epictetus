# Epictetus

A GNOME Shell extension for a clean, efficient desktop that makes the best use of
screen corners and screen space.

> Status: the top bar, the Epictetus menu, the dock, hot corners and the
> overview tweaks work. Every feature but the Epictetus menu is off by default.

- **Top bar** (done): hidden on the desktop so windows get the full height, and
  shown in the overview, where the shrinking desktop uncovers it. Reveal it with
  a three-finger swipe down (keep pulling to unroll a menu: the calendar, the
  system menu, Applications or Places; swipe up to roll it back), `Super`+`Z`,
  or by pushing the pointer against the top edge. It hides again after a few
  seconds.

- **Epictetus menu** (done): at the left of the top bar, a logo that opens the
  overview (any image can replace it), an Applications menu (favourite apps,
  Force Quit, System Monitor and the background apps) and a Places menu
  (bookmarks and removable devices with an eject button). Applications can
  open the app grid instead, and Places the file manager.

- **Dock** (done): the apps open on the current workspace, centred at the
  bottom of the screen on a transparent background, with a 2×2 grid of small
  icons for each other workspace on its side (click to switch; the icons fly
  between the grid and the dock). Always shown, autohidden, or dodging windows
  (hidden while a window overlaps it); push the pointer against the bottom edge
  to reveal a hidden dock. Always shown in the overview, in place of the
  overview's dash. Icons of apps that demand attention bounce or wiggle (also
  out of a hidden dock). With dynamic workspaces, a "+" at each end adds a
  workspace. Optional tooltips, and workspace names (right-click a
  workspace).

- **Overview tweaks** (done): open the overview at login, and when you switch
  to a workspace without windows. Each can be turned off.

- **Hot corners** (done): an action for each corner of the screen, on a push
  into the corner or a left, right or middle click: the app grid, the system
  menu, switching workspace, moving a window or app to the next or previous
  workspace. GNOME's own top-left hot corner stays as it is.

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
