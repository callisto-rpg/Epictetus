# Credits

Epictetus reuses code from other GNOME Shell extensions. Borrowed code is copied
into this project (never imported from an installed extension), and every
borrowed file names its origin in a header comment.

Kind: **copied** (verbatim or near-verbatim), **adapted** (rewritten from the
source, logic kept), **inspired by** (approach only, no code).

## Extension code

| Source extension                                              | Upstream URL                                  | License          | File(s) here                             | What was taken                                                                                                                                                                                                                                                                                                         | Kind        |
| ------------------------------------------------------------- | --------------------------------------------- | ---------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Hide Top Bar (`hidetopbar@mathieu.bidon.ca`) 129, Thomas Vogt | https://gitlab.gnome.org/tuxor1337/hidetopbar | GPL-3.0-or-later | `src/features/topBar/panelController.js` | From `panelVisibilityManager.js`: re-tracking the panel without a strut (kept off while locked), padding the overview search entry, pausing unredirection while the panel is shown, revealing the panel before Super+S/Super+V open a menu (after the frame that paints it), waiting on open panel menus before hiding | adapted     |
| Dash to Dock (`dash-to-dock@micxgx.gmail.com`) 110            | https://github.com/micheleg/dash-to-dock      | GPL-2.0-or-later | `src/features/dock/windowOverlap.js`     | Approach of `intellihide.js`: hide the dock while a window of the active workspace overlaps it, tracking each window's position and size                                                                                                                                                                               | inspired by |
| Dash to Dock (`dash-to-dock@micxgx.gmail.com`) 110            | https://github.com/micheleg/dash-to-dock      | GPL-2.0-or-later | `src/features/dock/index.js`             | Approach of `docking.js`: hiding the overview's dash and overriding its `get_preferred_height` so the overview keeps room for the dock                                                                                                                                                                                 | inspired by |

## Development tooling (not shipped as code)

| Source                                    | Upstream URL                               | License                  | File(s) here       | What was taken                                 | Kind    |
| ----------------------------------------- | ------------------------------------------ | ------------------------ | ------------------ | ---------------------------------------------- | ------- |
| GNOME Shell 50.1 `tools/eslint.config.js` | https://gitlab.gnome.org/GNOME/gnome-shell | MIT OR LGPL-2.1-or-later | `eslint.config.js` | Rule overrides on top of `eslint-config-gnome` | adapted |
