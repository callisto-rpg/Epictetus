#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 callisto-rpg
#
# gnome-shell-test-tool --wrap: add the settings in base.keyfile, then those
# in $1 (a GSettings keyfile), to the test shell's keyfile, then start the
# shell.
keyfile="$1"
shift
cat "$(dirname "$0")/base.keyfile" "$keyfile" >>"$XDG_CONFIG_HOME/glib-2.0/settings/keyfile"
# A new profile checks extensions.gnome.org for updates before loading any
# extension, which hangs without a network: mark the check done.
major=$("$1" --version | sed 's/[^0-9]*\([0-9]*\).*/\1/')
mkdir -p "$XDG_DATA_HOME/gnome-shell"
touch "$XDG_DATA_HOME/gnome-shell/update-check-$major"
exec "$@"
