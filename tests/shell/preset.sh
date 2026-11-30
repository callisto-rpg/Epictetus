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
exec "$@"
