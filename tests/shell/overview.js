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

    step('favourites at the top left, where the Applications menu shows them');
    const controls = Main.overview._overview._controls;
    const overviewGrid = () =>
        Main.layoutManager.overviewGroup
            .get_children()
            .find(c => c.name === 'epictetus-overview-favorites');
    const space = () =>
        controls
            .get_children()
            .find(c => c.name === 'epictetus-overview-favorites-space');
    const workspaceShare = () => {
        const view = controls._workspacesDisplay._workspacesViews[0];
        return view.getActiveWorkspace().allocation.get_width() / view.width;
    };
    const entryY = () => Main.overview.searchEntry.get_transformed_position()[1];
    // The menu's grid also holds the hidden Super+number badges.
    const buttons = grid => grid.get_children().filter(c => c.visible);
    const iconPositions = grid =>
        buttons(grid).map(b => b.get_transformed_position().join(','));
    settings.set_boolean('panelmenu-enabled', true);
    await waitFor(
        () => Main.panel.statusArea['epictetus-applications'],
        'Applications button',
    );
    await showOverview();
    const grid = overviewGrid();
    assert(grid, 'favourites grid');
    const favorites = AppFavorites.getAppFavorites().getFavorites();
    assert(favorites.length > 0, 'favourites to show');
    assert(grid.get_n_children() === favorites.length, 'one icon per favourite');
    assert(space()?.opacity === 0, 'old row space kept, invisible');
    const [spaceY] = [space().get_transformed_position()[1]];
    assert(
        spaceY >= entryY() + Main.overview.searchEntry.height,
        'space under the entry',
    );
    const [entryX] = Main.overview.searchEntry.get_transformed_position();
    const entryCentre = entryX + Main.overview.searchEntry.width / 2;
    assert(
        Math.abs(entryCentre - global.stage.width / 2) <= 1,
        `search entry centred (${entryCentre})`,
    );
    assert(
        workspaceShare() <= 0.65,
        `workspace at most 1.3 × half (${workspaceShare()})`,
    );
    const closedPositions = iconPositions(grid);
    const appsMenu = Main.panel.statusArea['epictetus-applications'].menu;
    appsMenu.open(false);
    await waitFor(() => appsMenu.isOpen, 'Applications menu open');
    await Scripting.waitLeisure();
    const menuGrid = appsMenu.box
        .get_children()
        .map(item =>
            item.get_children().find(c => c.style_class === 'epictetus-favorites-grid'),
        )
        .find(g => g);
    // The menu's grid may still wait for its first allocation.
    await waitFor(
        () => !iconPositions(menuGrid).join().includes('NaN'),
        'menu grid laid out',
    );
    const menuPositions = iconPositions(menuGrid);
    assert(
        menuPositions.join(' ') === closedPositions.join(' '),
        `icons exactly under the menu's (${menuPositions} vs ${closedPositions})`,
    );
    assert(
        buttons(menuGrid).every((b, i) => {
            const [w, h] = b.get_transformed_size();
            const [ow, oh] = grid.get_child_at_index(i).get_transformed_size();
            return w === ow && h === oh;
        }),
        "icons the same size as the menu's",
    );
    appsMenu.close(false);
    assert(grid.visible && grid.opacity === 255, 'grid shown in the window picker');
    const entryBefore = entryY();
    Main.overview.searchEntry.set_text('a');
    await Scripting.sleep(500);
    assert(grid.visible && grid.opacity === 255, 'grid shown while searching');
    assert(entryY() === entryBefore, 'entry still while searching');
    Main.overview.searchEntry.set_text('');
    controls.dash.showAppsButton.checked = true;
    await Scripting.sleep(500);
    assert(grid.visible && grid.opacity === 255, 'grid shown in the app grid');
    assert(iconPositions(grid).join(' ') === closedPositions.join(' '), 'grid still');
    const idsBefore = favorites.map(a => a.get_id());
    const [first, second] = grid.get_children();
    assert(
        grid._delegate.acceptDrop(first._delegate, null, second.x + 1, second.y + 1),
        'favourite dropped on the second one',
    );
    await waitFor(
        () => AppFavorites.getAppFavorites().getFavorites()[1].get_id() === idsBefore[0],
        'favourites reordered',
    );
    AppFavorites.getAppFavorites().moveFavoriteToPos(idsBefore[0], 0);
    await Scripting.waitLeisure();
    grid.get_child_at_index(0).emit('popup-menu');
    await waitFor(
        () =>
            Main.uiGroup
                .get_children()
                .some(c => c.visible && c.has_style_class_name?.('app-menu')),
        'app menu shown',
    );
    Main.overview.hide();
    await Scripting.sleep(300);
    Main.overview.show();
    await Scripting.sleep(300);
    controls.dash.showAppsButton.checked = true;
    await Scripting.sleep(300);
    controls.dash.showAppsButton.checked = false;
    await Scripting.sleep(500);
    const [, closedY] = grid.get_transformed_position();
    settings.set_boolean('topbar-autohide', true);
    settings.set_boolean('topbar-enabled', true);
    await Scripting.sleep(200);
    const autohidePositions = iconPositions(grid);
    appsMenu.open(false);
    await Scripting.sleep(100);
    const autohideMenuPositions = iconPositions(menuGrid);
    appsMenu.close(false);
    assert(
        autohidePositions.join(' ') === autohideMenuPositions.join(' '),
        `autohidden top bar: icons exactly under the menu's (${autohidePositions} vs ${autohideMenuPositions})`,
    );
    assert(
        grid.get_transformed_position()[1] === closedY,
        'autohidden top bar: same place as with a fixed one',
    );
    settings.set_boolean('topbar-enabled', false);
    await Scripting.sleep(200);
    assert(
        grid.get_transformed_position()[1] === closedY,
        'back up with the top bar off',
    );
    settings.set_boolean('overview-enabled', false);
    await Scripting.sleep(100);
    assert(!overviewGrid() && !space(), 'grid gone with the feature off');
    assert(workspaceShare() > 0.65, `workspace back to size (${workspaceShare()})`);
    settings.set_boolean('overview-enabled', true);
    await Scripting.sleep(100);
    assert(overviewGrid(), 'grid back with the feature on');
    settings.set_boolean('panelmenu-enabled', false);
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
