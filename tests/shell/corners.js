// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// Runs inside a headless GNOME Shell with the packed extension installed.
// Any thrown error fails the run.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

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

const primary = () => Main.layoutManager.primaryMonitor;
const cornerActors = () =>
    Main.layoutManager.uiGroup.get_children().filter(c => c.name === 'epictetus-corner');
const manager = () => global.workspace_manager;
const activeIndex = () => manager().get_active_workspace_index();
const quickSettings = () => Main.panel.statusArea.quickSettings.menu;
const appGridShown = () =>
    Main.overview.visible &&
    !Main.overview.animationInProgress &&
    Main.overview.dash.showAppsButton.checked;
const t = () => GLib.get_monotonic_time();

let pointer = null;

/** @param {string} corner */
function cornerPixel(corner) {
    const m = primary();
    return [
        corner.endsWith('left') ? m.x : m.x + m.width - 1,
        corner.startsWith('top') ? m.y : m.y + m.height - 1,
    ];
}

/**
 * @param {string} corner
 * @param {number} button
 */
async function click(corner, button) {
    const [x, y] = cornerPixel(corner);
    pointer.notify_absolute_motion(t(), x, y);
    await Scripting.waitLeisure();
    pointer.notify_button(t(), button, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), button, Clutter.ButtonState.RELEASED);
    await Scripting.waitLeisure();
}

/** @param {number} n */
async function switchTo(n) {
    manager().get_workspace_by_index(n).activate(global.get_current_time());
    await waitFor(() => activeIndex() === n, `workspace ${n}`);
}

async function hideOverview() {
    Main.overview.hide();
    await waitFor(
        () => !Main.overview.visible && !Main.overview.animationInProgress,
        'overview hidden',
    );
}

/**
 * The shell's switch animation throws if a window maps during it
 * (workspaceAnimation.js _syncStacking, 50.1), so let it finish first.
 */
async function switchDone() {
    await waitFor(() => !Main.wm._switchInProgress, 'workspace switch animation');
}

async function newWindow() {
    await switchDone();
    await Scripting.createTestWindow({});
    await Scripting.waitTestWindows();
    let window = null;
    await waitFor(() => {
        window = global.display.focus_window;
        return window?.get_workspace() === manager().get_active_workspace();
    }, 'focused test window');
    return window;
}

export async function run() {
    await Scripting.waitLeisure();
    const ext = Main.extensionManager.lookup(UUID);
    assert(ext?.state === 1, `extension active (state ${ext?.state})`);
    const settings = ext.stateObj.getSettings();
    settings.set_boolean('debug-logging', true);

    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    mutter.set_boolean('dynamic-workspaces', false);
    new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'}).set_int(
        'num-workspaces',
        3,
    );
    await waitFor(() => manager().n_workspaces === 3, 'three workspaces');
    if (Main.overview.visible) await hideOverview();
    const seat = Clutter.get_default_backend().get_default_seat();
    pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);

    step('feature off: no corners');
    assert(cornerActors().length === 0, 'no corner actors');

    step('feature on: a click target in each corner');
    settings.set_boolean('corners-enabled', true);
    await waitFor(() => cornerActors().length === 4, 'four corner actors');
    for (const corner of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) {
        const [x, y] = cornerPixel(corner);
        const picked = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        assert(picked?.name === 'epictetus-corner', `${corner} pixel picks the corner`);
    }

    step('top left: a click opens the app grid, another closes it');
    await click('top-left', Clutter.BUTTON_PRIMARY);
    await waitFor(appGridShown, 'app grid shown');
    await click('top-left', Clutter.BUTTON_SECONDARY);
    await waitFor(() => !Main.overview.visible, 'overview closed');

    step('top left in the overview: switches to the app grid');
    Main.overview.show();
    await waitFor(
        () => Main.overview.visible && !Main.overview.animationInProgress,
        'overview shown',
    );
    await click('top-left', Clutter.BUTTON_MIDDLE);
    await waitFor(appGridShown, 'app grid from the overview');
    await hideOverview();

    step('top right: a click opens the system menu');
    await click('top-right', Clutter.BUTTON_PRIMARY);
    await waitFor(() => quickSettings().isOpen, 'quick settings open');
    Main.panel.closeQuickSettings();
    await waitFor(() => !quickSettings().isOpen, 'quick settings closed');

    step('bottom corners: left click switches workspace');
    await switchTo(1);
    await click('bottom-right', Clutter.BUTTON_PRIMARY);
    await waitFor(() => activeIndex() === 2, 'next workspace');
    await click('bottom-right', Clutter.BUTTON_PRIMARY);
    await Scripting.sleep(200);
    assert(activeIndex() === 2, 'no workspace after the last one');
    await click('bottom-left', Clutter.BUTTON_PRIMARY);
    await waitFor(() => activeIndex() === 1, 'previous workspace');

    step('right click moves the focused window along');
    const first = await newWindow();
    await click('bottom-right', Clutter.BUTTON_SECONDARY);
    await waitFor(
        () => activeIndex() === 2 && first.get_workspace().index() === 2,
        'window moved to the next workspace, and followed',
    );
    await click('bottom-left', Clutter.BUTTON_SECONDARY);
    await waitFor(
        () => activeIndex() === 1 && first.get_workspace().index() === 1,
        'window moved back',
    );

    step('middle click moves every window of the app');
    const second = await newWindow();
    const tracker = Shell.WindowTracker.get_default();
    const sameApp = tracker.get_window_app(first) === tracker.get_window_app(second);
    await click('bottom-left', Clutter.BUTTON_MIDDLE);
    await waitFor(
        () => activeIndex() === 0 && second.get_workspace().index() === 0,
        'focused window moved to the previous workspace',
    );
    if (sameApp)
        assert(first.get_workspace().index() === 0, 'the other window of the app too');
    else console.log('EPICTETUS-TEST: (test windows are separate apps here)');

    step('before the first workspace, a new one is made (dynamic workspaces)');
    mutter.set_boolean('dynamic-workspaces', true);
    await Scripting.sleep(200);
    const count = manager().n_workspaces;
    second.activate(global.get_current_time());
    await waitFor(() => global.display.focus_window === second, 'second window focused');
    await click('bottom-left', Clutter.BUTTON_SECONDARY);
    await waitFor(
        () => manager().n_workspaces > count && second.get_workspace().index() === 0,
        'window on a new first workspace',
    );
    assert(activeIndex() === 0, 'followed to the new workspace');

    step('push into a corner (top right set to the app grid)');
    settings.set_string('corners-top-right-push', 'app-grid');
    await Scripting.sleep(100);
    const m = primary();
    pointer.notify_absolute_motion(t(), m.x + m.width - 10, m.y + 10);
    await Scripting.waitLeisure();
    for (let i = 0; i < 40 && !Main.overview.visible; i++) {
        pointer.notify_relative_motion(t(), 30, -30);
        await Scripting.sleep(10);
    }
    await waitFor(appGridShown, 'app grid shown by a push');
    await hideOverview();
    settings.reset('corners-top-right-push');

    step('"No effect" on every click: no click target');
    for (const button of ['left', 'middle', 'right'])
        settings.set_string(`corners-bottom-right-${button}-click`, 'none');
    await waitFor(() => cornerActors().length === 3, 'three corner actors');
    for (const button of ['left', 'middle', 'right'])
        settings.reset(`corners-bottom-right-${button}-click`);
    await waitFor(() => cornerActors().length === 4, 'four again');

    step('toggle the feature and the extension');
    for (let i = 0; i < 5; i++) {
        settings.set_boolean('corners-enabled', false);
        settings.set_boolean('corners-enabled', true);
    }
    await waitFor(() => cornerActors().length === 4, 'four after toggling');
    for (let i = 0; i < 3; i++) {
        Main.extensionManager.disableExtension(UUID);
        assert(cornerActors().length === 0, 'extension disabled: no corners');
        Main.extensionManager.enableExtension(UUID);
        await waitFor(() => cornerActors().length === 4, 'extension enabled: corners');
    }

    settings.set_boolean('corners-enabled', false);
    await waitFor(() => cornerActors().length === 0, 'final: feature off');
    step('ALL PASSED');
}

export function finish() {}
