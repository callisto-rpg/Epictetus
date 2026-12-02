// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// Dock: Super+Tab expands the dock to every workspace's apps and switches
// between them; Alt+Tab keeps the shell's switcher. Set EPICTETUS_SHOTS to a
// directory to save a screenshot of the expanded dock.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {AppSwitcherPopup} from 'resource:///org/gnome/shell/ui/altTab.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';

const UUID = 'Epictetus@Callisto-RPG';

export const METRICS = {};

/**
 * @param {boolean} condition
 * @param {string} message
 */
function assert(condition, message) {
    if (!condition) throw new Error(`Assertion failed: ${message}`);
}

/**
 * @param {() => boolean} condition
 * @param {string} what
 * @param {number} [timeout] - ms
 */
async function waitFor(condition, what, timeout = 3000) {
    const end = GLib.get_monotonic_time() + timeout * 1000;
    while (!condition()) {
        if (GLib.get_monotonic_time() > end)
            throw new Error(`Timed out waiting for ${what}`);
        await Scripting.sleep(20);
    }
}

/** @param {string} msg */
function step(msg) {
    console.log(`EPICTETUS-TEST: ${msg}`);
}

const t = () => GLib.get_monotonic_time();
const manager = () => global.workspace_manager;
const tracker = () => Shell.WindowTracker.get_default();
const dock = () =>
    Main.layoutManager.uiGroup.get_children().find(c => c.name === 'epictetus-dock');
const shown = () =>
    dock()
        .get_children()
        .filter(c => c.visible && !c.animatingOut);
const apps = () => shown().flatMap(c => (c.child?.app ? [c.child.app] : []));
const grids = () =>
    shown().filter(c => c.child?.has_style_class_name?.('epictetus-dock-workspace'));
const selected = () =>
    shown().filter(c => c.child?.app && c.child.has_style_pseudo_class('selected'));
const shellSwitcher = () =>
    Main.uiGroup.get_children().find(c => c instanceof AppSwitcherPopup);

let keyboard = null;

/**
 * Saved when EPICTETUS_SHOTS names a directory.
 *
 * @param {string} name
 */
async function screenshot(name) {
    const dir = GLib.getenv('EPICTETUS_SHOTS');
    if (!dir) return;
    const file = Gio.File.new_for_path(`${dir}/${name}.png`);
    const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Shell.Screenshot().screenshot(false, stream);
    stream.close(null);
}

/**
 * @param {number} keyval
 * @param {boolean} pressed
 */
function key(keyval, pressed) {
    keyboard.notify_keyval(
        t(),
        keyval,
        pressed ? Clutter.KeyState.PRESSED : Clutter.KeyState.RELEASED,
    );
}

/** @param {number} keyval */
async function tap(keyval) {
    key(keyval, true);
    key(keyval, false);
    await Scripting.sleep(100);
}

export async function run() {
    await Scripting.waitLeisure();
    const ext = Main.extensionManager.lookup(UUID);
    assert(ext?.state === 1, `extension active (state ${ext?.state})`);
    const settings = ext.stateObj.getSettings();
    settings.set_boolean('debug-logging', true);
    if (Main.overview.visible) {
        Main.overview.hide();
        await waitFor(() => !Main.overview.visible, 'overview hidden');
    }
    const seat = Clutter.get_default_backend().get_default_seat();
    keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);

    settings.set_string('dock-visibility', 'autohide');
    settings.set_boolean('dock-enabled', true);
    await waitFor(() => !!dock(), 'dock');

    // Static workspaces: the first stays when it is empty.
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    const wm = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
    mutter.set_boolean('dynamic-workspaces', false);
    wm.set_int('num-workspaces', 2);
    await waitFor(() => manager().n_workspaces === 2, 'two workspaces');
    const [first, second] = [0, 1].map(i => manager().get_workspace_by_index(i));

    // Test windows share one app: all on the second workspace, so the
    // first one's dock gains it only when expanded.
    for (let i = 0; i < 2; i++) await Scripting.createTestWindow({});
    await Scripting.waitTestWindows();
    await Scripting.sleep(300);
    const windows = global
        .get_window_actors()
        .map(a => a.meta_window)
        .filter(w => !w.is_skip_taskbar());
    assert(windows.length === 2, `two windows (${windows.length})`);
    for (const window of windows) window.change_workspace(second);
    first.activate(global.get_current_time());
    await waitFor(() => !Main.wm._switchInProgress && apps().length === 0, 'empty first');
    const all = [...new Set(windows.map(w => tracker().get_window_app(w)))];
    await waitFor(() => dock().translation_y > 0, 'autohidden dock');

    step('Super+Tab expands the dock to every workspace’s apps');
    key(Clutter.KEY_Super_L, true);
    await tap(Clutter.KEY_Tab);
    await waitFor(() => dock().translation_y === 0, 'dock revealed');
    await waitFor(
        () => apps().length === all.length && all.every(a => apps().includes(a)),
        `all apps in the middle (${apps().length} of ${all.length})`,
    );
    assert(grids().length === 0, 'no workspace grids while expanded');
    assert(!shellSwitcher(), 'no shell switcher');
    assert(selected().length === 1, 'one icon selected');
    await waitFor(() => selected()[0].label.visible, 'its name shown');
    await Scripting.sleep(300);
    await screenshot('dock-super-tab');

    step('Tab, Shift+Tab and the arrows move the selection');
    const start = selected()[0];
    await tap(Clutter.KEY_Tab);
    key(Clutter.KEY_Shift_L, true);
    await tap(Clutter.KEY_Tab);
    key(Clutter.KEY_Shift_L, false);
    assert(selected()[0] === start, 'Tab then Shift+Tab: back where it was');
    await tap(Clutter.KEY_Right);
    await tap(Clutter.KEY_Left);
    assert(selected()[0] === start, 'Right then Left: back where it was');
    assert(selected().length === 1, 'still one icon selected');

    step('Escape cancels');
    await tap(Clutter.KEY_Escape);
    await waitFor(() => selected().length === 0, 'selection gone');
    key(Clutter.KEY_Super_L, false);
    await waitFor(() => apps().length === 0, 'collapsed: the first workspace’s apps');
    await waitFor(() => grids().length > 0, 'grids back');
    await Scripting.sleep(100);
    assert(manager().get_active_workspace() === first, 'still on the first workspace');

    step('releasing Super switches to the selected app');
    key(Clutter.KEY_Super_L, true);
    await tap(Clutter.KEY_Tab);
    await waitFor(() => selected().length === 1, 'switching');
    const [app] = all;
    const [expected] = app.get_windows();
    key(Clutter.KEY_Super_L, false);
    await waitFor(() => selected().length === 0, 'selection gone');
    await waitFor(
        () => global.display.focus_window === expected,
        'the app’s most recent window focused',
    );
    assert(manager().get_active_workspace() === second, 'on its workspace');
    await waitFor(() => grids().length > 0, 'grids back');
    await waitFor(() => dock().translation_y > 0, 'dock hidden again');

    step('in the overview, Super+Tab switches in the dock too');
    first.activate(global.get_current_time());
    await waitFor(() => !Main.wm._switchInProgress && apps().length === 0, 'empty first');
    Main.overview.show();
    await waitFor(
        () => Main.overview.visible && !Main.overview.animationInProgress,
        'overview',
    );
    key(Clutter.KEY_Super_L, true);
    await tap(Clutter.KEY_Tab);
    await waitFor(
        () => apps().length === all.length && selected().length === 1,
        'expanded, one icon selected',
    );
    assert(grids().length === 0, 'no workspace grids while expanded');
    key(Clutter.KEY_Super_L, false);
    await waitFor(() => selected().length === 0, 'selection gone');
    await waitFor(() => !Main.overview.visible, 'overview hidden');
    await waitFor(
        () => global.display.focus_window === expected,
        'the app’s most recent window focused',
    );
    assert(manager().get_active_workspace() === second, 'on its workspace');
    await waitFor(() => dock().translation_y > 0, 'dock hidden again');

    step('Alt+Tab on switch-applications keeps the shell’s switcher');
    // As in GNOME's defaults; the test profile binds Alt+Tab to switch-windows.
    const keys = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.keybindings'});
    keys.set_strv('switch-windows', []);
    keys.set_strv('switch-applications', ['<Super>Tab', '<Alt>Tab']);
    await Scripting.sleep(100);
    key(Clutter.KEY_Alt_L, true);
    await tap(Clutter.KEY_Tab);
    await waitFor(() => !!shellSwitcher(), 'shell switcher');
    assert(selected().length === 0, 'dock not switching');
    await tap(Clutter.KEY_Escape);
    key(Clutter.KEY_Alt_L, false);
    await waitFor(() => !shellSwitcher(), 'shell switcher closed');
    keys.reset('switch-windows');
    keys.reset('switch-applications');

    step('option off: Super+Tab is the shell’s switcher');
    settings.set_boolean('dock-super-tab', false);
    await Scripting.sleep(100);
    key(Clutter.KEY_Super_L, true);
    await tap(Clutter.KEY_Tab);
    await waitFor(() => !!shellSwitcher(), 'shell switcher');
    assert(selected().length === 0, 'dock not switching');
    await tap(Clutter.KEY_Escape);
    key(Clutter.KEY_Super_L, false);
    await waitFor(() => !shellSwitcher(), 'shell switcher closed');
    settings.reset('dock-super-tab');

    step('dock off: Super+Tab is the shell’s switcher');
    settings.set_boolean('dock-enabled', false);
    await waitFor(() => !dock(), 'dock gone');
    key(Clutter.KEY_Super_L, true);
    await tap(Clutter.KEY_Tab);
    await waitFor(() => !!shellSwitcher(), 'shell switcher');
    await tap(Clutter.KEY_Escape);
    key(Clutter.KEY_Super_L, false);
    await waitFor(() => !shellSwitcher(), 'shell switcher closed');

    step('dock disabled while switching');
    settings.set_boolean('dock-enabled', true);
    await waitFor(() => !!dock(), 'dock');
    await Scripting.sleep(300);
    key(Clutter.KEY_Super_L, true);
    await tap(Clutter.KEY_Tab);
    await waitFor(() => selected().length === 1, 'switching');
    settings.set_boolean('dock-enabled', false);
    await waitFor(() => !dock(), 'dock gone');
    key(Clutter.KEY_Super_L, false);
    await Scripting.sleep(100);
    assert(Main.modalCount === 0, 'grab released');
    key(Clutter.KEY_Super_L, true);
    await tap(Clutter.KEY_Tab);
    await waitFor(() => !!shellSwitcher(), 'shell switcher back');
    await tap(Clutter.KEY_Escape);
    key(Clutter.KEY_Super_L, false);

    settings.reset('dock-visibility');
    await Scripting.destroyTestWindows();
    mutter.reset('dynamic-workspaces');
    wm.reset('num-workspaces');
    step('ALL PASSED');
}
