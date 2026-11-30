# Credits

Epictetus reuses code from other GNOME Shell extensions. Borrowed code is copied
into this project (never imported from an installed extension), and every
borrowed file names its origin in a header comment.

Kind: **copied** (verbatim or near-verbatim), **adapted** (rewritten from the
source, logic kept), **inspired by** (approach only, no code).

## Extension code

| Source extension | Upstream URL | License | File(s) here | What was taken | Kind |
| ---------------- | ------------ | ------- | ------------ | -------------- | ---- |

## Development tooling (not shipped as code)

| Source                                    | Upstream URL                               | License                  | File(s) here       | What was taken                                 | Kind    |
| ----------------------------------------- | ------------------------------------------ | ------------------------ | ------------------ | ---------------------------------------------- | ------- |
| GNOME Shell 50.1 `tools/eslint.config.js` | https://gitlab.gnome.org/GNOME/gnome-shell | MIT OR LGPL-2.1-or-later | `eslint.config.js` | Rule overrides on top of `eslint-config-gnome` | adapted |
