// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// The shell starts with the settings in overviewStartup.keyfile: the overview
// tweaks on, and GNOME's own start-in-overview off.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';

export const METRICS = {};

/**
 * @param {boolean} condition
 * @param {string} message
 */
function assert(condition, message) {
    if (!condition) throw new Error(`Assertion failed: ${message}`);
}

export async function run() {
    const shell = new Gio.Settings({schema_id: 'org.gnome.shell'});
    assert(!shell.get_boolean('start-in-overview'), 'GNOME would start on the desktop');
    await Scripting.waitLeisure();
    const end = GLib.get_monotonic_time() + 3e6;
    while (Main.layoutManager._startingUp && GLib.get_monotonic_time() < end)
        await Scripting.sleep(20);
    assert(Main.overview.visible, 'the session starts in the overview');
    assert(Main.layoutManager.uiGroup.opacity === 255, 'the UI is fully shown');
    console.log('EPICTETUS-TEST: login opens the overview');
    console.log('EPICTETUS-TEST: ALL PASSED');
}

export function finish() {}
