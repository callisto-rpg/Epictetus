// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// Dock: new workspace buttons, tooltips and workspace names (dynamic
// workspaces). dock.js covers the rest of the dock.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Dash from 'resource:///org/gnome/shell/ui/dash.js';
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
const dock = () =>
    Main.layoutManager.uiGroup.get_children().find(c => c.name === 'epictetus-dock');
const isGrid = c => c.child?.has_style_class_name?.('epictetus-dock-workspace');
const visibleChildren = () =>
    dock()
        .get_children()
        .filter(c => c.visible && !c.animatingOut);
/**
 * @returns {string} e.g. "N|A|N": N = "+", G = workspace grid, A = app,
 *   S = app grid button, | = separator
 */
const order = () =>
    visibleChildren()
        .map(c => {
            if (isGrid(c)) return labelOf(c) === 'New workspace' ? 'N' : 'G';
            if (c instanceof Dash.ShowAppsIcon) return 'S';
            return c.child?.app ? 'A' : '|';
        })
        .join('');
/**
 * @param {object} item - a DashItemContainer
 * @returns {string} its tooltip text (copied to its label when shown)
 */
const labelOf = item => item._labelText;
const grids = () => visibleChildren().filter(isGrid);
const names = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
const savedNames = () => names.get_strv('workspace-names');
const settled = () => !Main.wm._switchInProgress;

let pointer = null;
let keyboard = null;

/**
 * @param {Clutter.Actor} actor
 * @param {number} button
 */
async function clickOn(actor, button) {
    const [x, y] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    pointer.notify_absolute_motion(t(), x + w / 2, y + h / 2);
    await Scripting.sleep(100);
    pointer.notify_button(t(), button, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), button, Clutter.ButtonState.RELEASED);
    await Scripting.waitLeisure();
}

/** @param {Clutter.Actor} actor */
async function hover(actor) {
    const [x, y] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    pointer.notify_absolute_motion(t(), x + w / 2, y + h / 2);
    await Scripting.sleep(100);
}

const entryFocused = () =>
    global.stage
        .get_key_focus()
        ?.get_parent?.()
        ?.has_style_class_name?.('epictetus-workspace-name');

/** @param {number[]} keyvals */
async function type(keyvals) {
    for (const k of keyvals) {
        keyboard.notify_keyval(t(), k, Clutter.KeyState.PRESSED);
        keyboard.notify_keyval(t(), k, Clutter.KeyState.RELEASED);
    }
    await Scripting.waitLeisure();
}

async function parkPointer() {
    const m = Main.layoutManager.primaryMonitor;
    pointer.notify_absolute_motion(t(), m.x + m.width / 2, m.y + 100);
    await Scripting.sleep(200);
}

export async function run() {
    await Scripting.waitLeisure();
    const ext = Main.extensionManager.lookup(UUID);
    assert(ext?.state === 1, `extension active (state ${ext?.state})`);
    const settings = ext.stateObj.getSettings();
    settings.set_boolean('debug-logging', true);
    new Gio.Settings({schema_id: 'org.gnome.mutter'}).set_boolean(
        'dynamic-workspaces',
        true,
    );
    if (Main.overview.visible) {
        Main.overview.hide();
        await waitFor(() => !Main.overview.visible, 'overview hidden');
    }
    const seat = Clutter.get_default_backend().get_default_seat();
    pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    // The pointer starts at the top left, on the Epictetus menu's logo, whose
    // windows menu would open on hover and take the clicks.
    pointer.notify_absolute_motion(t(), 640, 400);
    keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const originalInsert = Main.wm.insertWorkspace;

    await Scripting.createTestWindow({});
    await Scripting.waitTestWindows();
    const window = global
        .get_window_actors()
        .map(a => a.meta_window)
        .find(w => !w.is_skip_taskbar());
    assert(window, 'test window');
    await waitFor(() => manager().n_workspaces === 2, 'a trailing empty workspace');

    step('defaults: a "+" at each end');
    settings.set_string('dock-visibility', 'always');
    settings.set_boolean('dock-enabled', true);
    await waitFor(() => dock() && order() === 'N|A|N', 'N|A|N');
    assert(!settings.get_boolean('dock-tooltips'), 'tooltips off by default');

    step('switch off: no "+"');
    settings.set_boolean('dock-new-workspace-buttons', false);
    await waitFor(() => order() === 'A', `only the app (${order()})`);
    settings.set_boolean('dock-new-workspace-buttons', true);
    await waitFor(() => order() === 'N|A|N', 'back');

    step('app grid button on an empty workspace');
    manager().get_workspace_by_index(1).activate(global.get_current_time());
    await waitFor(() => settled() && order() === 'NG|S', `NG|S (${order()})`);
    settings.set_boolean('dock-app-grid-button', false);
    await waitFor(() => order() === 'NG|', `button off (${order()})`);
    settings.set_boolean('dock-app-grid-button', true);
    await waitFor(() => order() === 'NG|S', 'button back');
    const showApps = visibleChildren().find(c => c instanceof Dash.ShowAppsIcon);
    await waitFor(() => showApps.scale_x === 1, 'button grown in');
    await clickOn(showApps, Clutter.BUTTON_PRIMARY);
    await waitFor(
        () => Main.overview.visible && Main.overview.dash.showAppsButton.checked,
        'click opens the app grid',
    );
    assert(!showApps.toggleButton.checked, 'no checked background in the app grid');
    Main.overview.hide();
    await waitFor(() => !Main.overview.visible, 'overview hidden');
    manager().get_workspace_by_index(0).activate(global.get_current_time());
    await waitFor(() => settled() && order() === 'N|A|N', 'back on the app workspace');
    await parkPointer();

    step('tooltips off: no label on hover');
    await hover(grids()[1]);
    await Scripting.sleep(400);
    assert(!grids()[1].label.visible, 'no label');

    step('tooltips on: "New workspace" on the "+"');
    settings.set_boolean('dock-tooltips', true);
    await parkPointer();
    await hover(grids()[1]);
    await waitFor(() => grids()[1].label.visible, 'label shown');
    assert(labelOf(grids()[1]) === 'New workspace', 'label text');
    await parkPointer();

    step('the left "+" makes a new first workspace and goes there');
    await clickOn(grids()[0].child, Clutter.BUTTON_PRIMARY);
    await waitFor(
        () =>
            manager().n_workspaces === 3 &&
            manager().get_active_workspace_index() === 0 &&
            window.get_workspace().index() === 1,
        'new empty first workspace, active',
    );
    await waitFor(settled, 'switch done');
    await waitFor(() => order() === 'N|S|GN', `N|S|GN (${order()})`);
    assert(labelOf(grids()[1]) === 'Workspace 2', 'default name');

    step('right click does nothing while naming is off');
    await clickOn(grids()[1].child, Clutter.BUTTON_SECONDARY);
    await Scripting.sleep(200);
    assert(!entryFocused(), 'no menu');

    step('naming on: right click, type a name, Enter');
    settings.set_boolean('dock-workspace-names', true);
    await Scripting.sleep(100);
    await clickOn(grids()[1].child, Clutter.BUTTON_SECONDARY);
    await waitFor(entryFocused, 'name entry focused');
    await type([
        Clutter.KEY_m,
        Clutter.KEY_a,
        Clutter.KEY_i,
        Clutter.KEY_l,
        Clutter.KEY_Return,
    ]);
    await waitFor(() => savedNames()[1] === 'mail', `saved (${savedNames()})`);
    await waitFor(() => labelOf(grids()[1]) === 'mail', 'shown in the tooltip');
    assert(!entryFocused(), 'menu closed');

    step('names follow their workspace when one before it goes away');
    window.get_workspace().activate(global.get_current_time());
    await waitFor(
        () =>
            manager().n_workspaces === 2 && manager().get_active_workspace_index() === 0,
        'the empty first workspace was removed',
    );
    await waitFor(() => savedNames()[0] === 'mail', `shifted down (${savedNames()})`);

    step('...and when one is inserted before it (left "+")');
    await waitFor(settled, 'switch done');
    await waitFor(() => order() === 'N|A|N', `N|A|N (${order()})`);
    await clickOn(grids()[0].child, Clutter.BUTTON_PRIMARY);
    await waitFor(
        () => window.get_workspace().index() === 1 && savedNames()[1] === 'mail',
        `shifted up (${savedNames()})`,
    );
    assert(savedNames()[0] === '', 'new workspace has no name');

    step('an empty name gives the default back');
    await waitFor(settled, 'switch done');
    await waitFor(() => order() === 'N|S|GN', `N|S|GN (${order()})`);
    await clickOn(grids()[1].child, Clutter.BUTTON_SECONDARY);
    await waitFor(entryFocused, 'name entry focused');
    await type([Clutter.KEY_BackSpace, Clutter.KEY_Return]);
    await waitFor(() => savedNames().length === 0, `cleared (${savedNames()})`);
    await waitFor(() => labelOf(grids()[1]) === 'Workspace 2', 'default again');

    step('disabling leaves the shell as it was');
    settings.set_boolean('dock-enabled', false);
    await waitFor(() => !dock(), 'dock gone');
    assert(Main.wm.insertWorkspace === originalInsert, 'insertWorkspace restored');
    assert(!Object.hasOwn(Main.wm, 'insertWorkspace'), 'nothing left on Main.wm');
    for (let i = 0; i < 3; i++) {
        settings.set_boolean('dock-enabled', true);
        await Scripting.sleep(50);
        settings.set_boolean('dock-enabled', false);
    }
    assert(Main.wm.insertWorkspace === originalInsert, 'still restored after toggling');
    step('ALL PASSED');
}

export function finish() {}
