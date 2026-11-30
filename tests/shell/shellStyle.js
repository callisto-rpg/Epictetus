// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// Shell styling: the overview backdrop and glass workspaces. Set
// EPICTETUS_SHOTS to a directory to save screenshots of the overview.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';

const UUID = 'epictetus@callisto-rpg';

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

/**
 * @param {import('gi://Clutter').default.Actor} actor
 * @param {string} name
 * @returns {import('gi://Clutter').default.Actor[]}
 */
function findNamed(actor, name) {
    const own = actor.name === name ? [actor] : [];
    return own.concat(actor.get_children().flatMap(c => findNamed(c, name)));
}

const overviewGroup = () => Main.layoutManager.overviewGroup;
const backdrop = () => findNamed(overviewGroup(), 'epictetus-overview-backdrop');
const panels = () => findNamed(overviewGroup(), 'epictetus-glass');
const stateValue = () => Main.overview._overview._controls._stateAdjustment.value;

async function showOverview() {
    Main.overview.show();
    await waitFor(
        () => Main.overview.visible && !Main.overview.animationInProgress,
        'overview shown',
    );
    await Scripting.sleep(100);
}

async function hideOverview() {
    Main.overview.hide();
    await waitFor(
        () => !Main.overview.visible && !Main.overview.animationInProgress,
        'overview hidden',
    );
}

/** @param {string} name */
async function screenshot(name) {
    const dir = GLib.getenv('EPICTETUS_SHOTS');
    if (!dir) return;
    const file = Gio.File.new_for_path(`${dir}/${name}.png`);
    const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Shell.Screenshot().screenshot(false, stream);
    stream.close(null);
}

/** @param {boolean} expectGlass */
async function checkOverview(expectGlass) {
    await showOverview();
    assert(backdrop().length === 1, 'one backdrop');
    assert(
        overviewGroup().get_child_at_index(0) === backdrop()[0],
        'backdrop at the bottom',
    );
    if (expectGlass) {
        assert(panels().length > 0, 'glass panels in the overview');
        for (const panel of panels()) {
            const background = panel.get_parent().get_parent();
            assert(!background._backgroundGroup.visible, 'workspace wallpaper hidden');
            assert(panel.get_n_children() === 2, 'backdrop and frost clones');
        }
    } else {
        assert(panels().length === 0, 'no glass panels');
    }
}

/** @returns {boolean} the workspaces show their own wallpaper again */
function wallpapersRestored() {
    const all = [];
    const walk = a => {
        if (a._backgroundGroup && a._bgManager) all.push(a);
        a.get_children().forEach(walk);
    };
    walk(overviewGroup());
    return all.every(b => b._backgroundGroup.visible);
}

export async function run() {
    await Scripting.waitLeisure();
    const ext = Main.extensionManager.lookup(UUID);
    assert(ext?.state === 1, `extension active (state ${ext?.state})`);
    const settings = ext.stateObj.getSettings();
    settings.set_boolean('debug-logging', true);
    if (Main.overview.visible) await hideOverview();
    await Scripting.createTestWindow({width: 640, height: 400});
    await Scripting.waitTestWindows();

    step('feature off: no backdrop');
    await showOverview();
    assert(backdrop().length === 0 && panels().length === 0, 'nothing added');
    await screenshot('off');
    await hideOverview();

    step('feature on, both options: backdrop and glass');
    settings.set_boolean('shellstyle-enabled', true);
    await Scripting.sleep(300);
    await checkOverview(true);
    const blur = backdrop()[0].get_first_child().get_effects()[0];
    assert(blur.radius > 0, `backdrop blurred (radius ${blur.radius})`);
    await screenshot('blur-glass');
    Main.overview.dash.showAppsButton.checked = true;
    await waitFor(
        () => stateValue() > 1.99 && !Main.overview.animationInProgress,
        'app grid',
    );
    await Scripting.sleep(200);
    await screenshot('blur-glass-apps');
    await hideOverview();
    assert(blur.radius === 0, 'no blur once hidden');

    step('blur and tint settings apply live');
    const root = backdrop()[0];
    settings.set_int('shellstyle-blur-radius', 70);
    settings.set_int('shellstyle-glass-blur-radius', 120);
    settings.set_int('shellstyle-glass-tint-strength', 250);
    await Scripting.sleep(100);
    assert(backdrop()[0] === root, 'not rebuilt by sliders');
    await showOverview();
    assert(blur.radius === 70, `backdrop radius follows (${blur.radius})`);
    const frost = backdrop()[0].get_child_at_index(1).get_effects()[0];
    assert(frost.radius === 120, `frost radius follows (${frost.radius})`);
    await screenshot('strong-tint');
    settings.set_boolean('shellstyle-glass-tint', false);
    await Scripting.sleep(100);
    await screenshot('no-tint');
    await hideOverview();
    for (const key of [
        'shellstyle-blur-radius',
        'shellstyle-glass-blur-radius',
        'shellstyle-glass-tint',
        'shellstyle-glass-tint-strength',
    ])
        settings.reset(key);

    step('blur only');
    settings.set_boolean('shellstyle-glass-workspaces', false);
    await Scripting.sleep(200);
    await checkOverview(false);
    assert(wallpapersRestored(), 'workspace wallpapers shown');
    await screenshot('blur');
    await hideOverview();

    step('glass only');
    settings.set_boolean('shellstyle-glass-workspaces', true);
    settings.set_boolean('shellstyle-blur', false);
    await Scripting.sleep(200);
    await checkOverview(true);
    await screenshot('glass');

    step('glass turned off while the overview is open');
    settings.set_boolean('shellstyle-glass-workspaces', false);
    await Scripting.sleep(200);
    assert(panels().length === 0, 'panels removed');
    assert(wallpapersRestored(), 'wallpapers restored in place');
    settings.set_boolean('shellstyle-glass-workspaces', true);
    await Scripting.sleep(200);
    assert(panels().length > 0, 'panels added to the open overview');
    await hideOverview();

    step('both options off: nothing');
    settings.set_boolean('shellstyle-glass-workspaces', false);
    await Scripting.sleep(200);
    await showOverview();
    assert(backdrop().length === 0, 'no backdrop');
    await hideOverview();
    settings.set_boolean('shellstyle-blur', true);
    settings.set_boolean('shellstyle-glass-workspaces', true);

    step('toggle the feature and the extension');
    for (let i = 0; i < 5; i++) {
        settings.set_boolean('shellstyle-enabled', false);
        settings.set_boolean('shellstyle-enabled', true);
    }
    for (let i = 0; i < 3; i++) {
        Main.extensionManager.disableExtension(UUID);
        Main.extensionManager.enableExtension(UUID);
    }
    await Scripting.sleep(300);
    await checkOverview(true);
    await hideOverview();

    settings.set_boolean('shellstyle-enabled', false);
    await Scripting.sleep(200);
    await showOverview();
    assert(backdrop().length === 0 && panels().length === 0, 'final: all removed');
    assert(wallpapersRestored(), 'final: wallpapers shown');
    await hideOverview();
    step('ALL PASSED');
}

export function finish() {}
