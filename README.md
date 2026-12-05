# Epictetus

A GNOME Shell extension for a clean, efficient desktop that makes the best use of
screen corners and screen space.

This is an **opinionated** project: While every setting can be toggled on and off,
every feature is designed to work together to form a cohesive desktop intended for
a specific work-flow.

## Features

- **Top bar**: hidden on the desktop, shown in the overview. A downwards
  three-finger swipe reveals it, with an additional swipe to open a menu.
  `Super`+`Z` or by pushing the pointer against the top edge also works.

- **Epictetus menu**: an Overview menu listing your open windows by workspace, an
  Applications menu with shortcuts and a couple useful
  features (such as force quit; hold `Super` to see each app's `Super`+number
  and `Super`+`0` for force quit) and a Places menu where folders and ejectable
  drives are added for that classic GNOME vibe, next to your recent or starred
  files.

- **Dock**: The dock is reinvented to allow easy navigation that respects your use
- of multiple workspaces. It show both the apps on the current workspace and a hint
- of what's on your other workspaces.

- **Overview tweaks**: open the overview at login, and when you switch
  to a workspace without windows. Each can be turned off.

- **Hot corners**: an action for each corner of the screen, to easily move your
  windows around. Fully editable to fit your preferences.

## Look and feel

The shell is rethought to communicate the desktop better. Enable for a modern glass
design or disable it to keep the default the GNOME look

## Install from source

```sh
make install
make enable
# log out and back in (Wayland)
```

Preferences: `make prefs`, or the Extensions app.

## Compatibility

Supports GNOME Shell 50. Will be added to GNOME Extensions soon.

### Compatible Shell Extensions

Compatibility with the following list of extensions is maintained as those are the
ones I use. Notify me if there are issues with other extensions. I guarantee nothing
but will try to help.

- Caffeine
- Clipboard indicator
- Day Progress
- GSConnect
- Ubuntu AppIndicators
- Ubuntu Tiling Assistant

## License

GPL-3.0-or-later. See `LICENSE`. Code borrowed from other extensions is listed in
`CREDITS.md`.
