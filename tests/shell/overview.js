// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// Overview tweaks after startup; overviewStartup.js covers the login.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';
import {WindowPreview} from 'resource:///org/gnome/shell/ui/windowPreview.js';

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

const activeIndex = () => global.workspace_manager.get_active_workspace_index();

/** @param {number} n */
async function switchTo(n) {
    global.workspace_manager
        .get_workspace_by_index(n)
        .activate(global.get_current_time());
    await waitFor(() => activeIndex() === n, `workspace ${n} active`);
}

async function hideOverview() {
    Main.overview.hide();
    await waitFor(
        () => !Main.overview.visible && !Main.overview.animationInProgress,
        'overview hidden',
    );
}

/**
 * Switch, then check the overview stays hidden.
 *
 * @param {number} n
 * @param {string} why
 */
async function switchExpectingNoOverview(n, why) {
    await switchTo(n);
    await Scripting.sleep(400);
    assert(!Main.overview.visible, why);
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
    await waitFor(() => global.workspace_manager.n_workspaces === 3, 'three workspaces');
    if (Main.overview.visible) await hideOverview();

    step('a window on workspace 1 only');
    await switchTo(1);
    await Scripting.createTestWindow({});
    await Scripting.waitTestWindows();
    await switchTo(0);

    step('feature off: an empty workspace is just a workspace');
    await switchExpectingNoOverview(2, 'no overview with the feature off');

    step('feature on: switching to an empty workspace opens the overview');
    settings.set_boolean('overview-enabled', true);
    await Scripting.sleep(200);
    await switchTo(0);
    await waitFor(() => Main.overview.visible, 'overview shown on empty workspace 0');
    await hideOverview();

    step('a workspace with a window does not');
    await switchExpectingNoOverview(1, 'no overview on a workspace with a window');

    step('switching from the overview leaves it to the overview');
    Main.overview.show();
    await waitFor(
        () => Main.overview.visible && !Main.overview.animationInProgress,
        'shown',
    );
    await switchTo(2);
    await Scripting.sleep(300);
    assert(Main.overview.visible, 'still in the overview');
    await hideOverview();
    await switchExpectingNoOverview(1, 'back on the window');

    step('option off: no overview');
    settings.set_boolean('overview-empty-workspace', false);
    await switchExpectingNoOverview(2, 'option off');
    settings.set_boolean('overview-empty-workspace', true);
    await switchExpectingNoOverview(1, 'back on the window');

    step('workspace thumbnails hidden by default, shown with the option off');
    const thumbnails = () => Main.overview._overview._controls._thumbnailsBox;
    const showOverview = async () => {
        Main.overview.show();
        await waitFor(
            () => Main.overview.visible && !Main.overview.animationInProgress,
            'overview shown',
        );
    };
    await showOverview();
    await waitFor(() => !thumbnails().visible, 'thumbnails hidden');
    assert(!thumbnails().shouldShow, 'thumbnails should not show');
    settings.set_boolean('overview-hide-thumbnails', false);
    await waitFor(() => thumbnails().visible, 'thumbnails back with the option off');
    settings.set_boolean('overview-hide-thumbnails', true);
    await waitFor(() => !thumbnails().visible, 'thumbnails hidden again');
    settings.set_boolean('overview-enabled', false);
    await waitFor(() => thumbnails().visible, 'thumbnails back with the feature off');
    settings.set_boolean('overview-enabled', true);
    await waitFor(() => !thumbnails().visible, 'thumbnails hidden with the feature on');
    await hideOverview();

    step('favourites under the search entry, part of the next workspace shown');
    const controls = Main.overview._overview._controls;
    const favoritesRow = () =>
        controls.get_children().find(c => c.name === 'epictetus-overview-favorites');
    const workspaceShare = () => {
        const view = controls._workspacesDisplay._workspacesViews[0];
        return view.getActiveWorkspace().allocation.get_width() / view.width;
    };
    await showOverview();
    const row = favoritesRow();
    assert(row, 'favourites row');
    const favorites = AppFavorites.getAppFavorites().getFavorites();
    assert(favorites.length > 0, 'favourites to show');
    assert(row.get_n_children() === favorites.length, 'one icon per favourite');
    const children = controls.get_children();
    assert(
        children.indexOf(row) < children.indexOf(controls._workspacesDisplay),
        'row under the workspaces, revealed by the zooming desktop',
    );
    const [, entryY] = Main.overview.searchEntry.get_transformed_position();
    const [, rowY] = row.get_transformed_position();
    assert(rowY >= entryY + Main.overview.searchEntry.height, 'row under the entry');
    const gridIconSize = controls._appDisplay._grid.layout_manager.iconSize;
    assert(
        row.get_child_at_index(0).icon.iconSize === gridIconSize,
        `icons at the app grid's size (${gridIconSize})`,
    );
    assert(
        workspaceShare() <= 0.65,
        `workspace at most 1.3 × half (${workspaceShare()})`,
    );
    assert(row.visible && row.opacity === 255, 'row shown in the window picker');
    Main.overview.searchEntry.set_text('a');
    await waitFor(() => !row.visible, 'row hidden while searching');
    Main.overview.searchEntry.set_text('');
    await waitFor(() => row.visible && row.opacity === 255, 'row back after search');
    controls.dash.showAppsButton.checked = true;
    await waitFor(() => !row.visible, 'row hidden in the app grid');
    controls.dash.showAppsButton.checked = false;
    await waitFor(
        () => row.visible && row.opacity === 255,
        'row back in the window picker',
    );
    settings.set_boolean('overview-enabled', false);
    await Scripting.sleep(100);
    assert(!favoritesRow(), 'row gone with the feature off');
    assert(workspaceShare() > 0.65, `workspace back to size (${workspaceShare()})`);
    settings.set_boolean('overview-enabled', true);
    await Scripting.sleep(100);
    assert(favoritesRow(), 'row back with the feature on');
    await hideOverview();

    step('window captions never show');
    await switchTo(1);
    await showOverview();
    const previews = () => findAll(Main.layoutManager.overviewGroup, WindowPreview);
    assert(previews().length > 0, 'a window preview');
    for (const preview of previews()) {
        preview.showOverlay(false);
        assert(!preview._title.visible, 'caption hidden with the overlay');
        preview.hideOverlay(false);
    }
    settings.set_boolean('overview-enabled', false);
    for (const preview of previews()) {
        preview.showOverlay(false);
        assert(preview._title.visible, 'caption shown with the feature off');
        preview.hideOverlay(false);
    }
    settings.set_boolean('overview-enabled', true);
    await hideOverview();

    step('startup override is undone if the shell has not used it yet');
    const layout = Main.layoutManager;
    const {default: OverviewFeature} = await import(
        `file://${ext.path}/features/overview/index.js`
    );
    const logger = {debug: () => {}, warn: console.warn, error: console.error};
    const original = layout._startInOverview;
    layout._startInOverview = false;
    layout._startingUp = true;
    try {
        const feature = new OverviewFeature({name: 'overviewTest', settings, logger});
        feature.enable();
        assert(layout._startInOverview === true, 'startup goes to the overview');
        feature.destroy();
        assert(layout._startInOverview === false, 'override undone');
    } finally {
        layout._startingUp = false;
        layout._startInOverview = original;
    }

    step('toggle the feature and the extension');
    for (let i = 0; i < 5; i++) {
        settings.set_boolean('overview-enabled', false);
        settings.set_boolean('overview-enabled', true);
    }
    for (let i = 0; i < 3; i++) {
        Main.extensionManager.disableExtension(UUID);
        Main.extensionManager.enableExtension(UUID);
    }
    await Scripting.sleep(200);
    await switchTo(2);
    await waitFor(() => Main.overview.visible, 'still works after toggling');
    await waitFor(
        () => !Main.overview.animationInProgress && !thumbnails().visible,
        'thumbnails still hidden after toggling',
    );
    await hideOverview();

    settings.set_boolean('overview-enabled', false);
    await Scripting.sleep(200);
    assert(thumbnails().shouldShow, 'final: thumbnails should show');
    await switchExpectingNoOverview(0, 'final: feature off');
    step('ALL PASSED');
}

/**
 * @param {any} actor
 * @param {Function} klass
 * @returns {any[]} the instances of klass under actor
 */
function findAll(actor, klass) {
    if (actor instanceof klass) return [actor];
    return actor.get_children().flatMap(child => findAll(child, klass));
}

export function finish() {}
