// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// The Epictetus menu: overview, Applications and Places buttons.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';

const UUID = 'Epictetus@Callisto-RPG';
const ROLES = ['epictetus-overview', 'epictetus-applications', 'epictetus-places'];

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

/** @returns {number} microseconds, as virtual devices expect */
const t = () => GLib.get_monotonic_time();

/** @param {string} role */
const button = role => Main.panel.statusArea[role];

/** @returns {string[]} the roles shown, left to right */
const shownRoles = () =>
    ROLES.filter(button).sort(
        (a, b) =>
            Main.panel._leftBox.get_children().indexOf(button(a).container) -
            Main.panel._leftBox.get_children().indexOf(button(b).container),
    );

/**
 * @param {import('resource:///org/gnome/shell/ui/popupMenu.js').PopupMenuBase} menu
 * @returns {string[]} labels of the visible items, sections included
 */
function labels(menu) {
    return menu.box
        .get_children()
        .filter(a => a.visible)
        .flatMap(a => {
            if (a._delegate?.box) return labels(a._delegate);
            const text = a.label?.text;
            return text ? [text] : [];
        });
}

/** @param {string} role */
async function openMenu(role) {
    const {menu} = button(role);
    menu.open(false);
    await waitFor(() => menu.isOpen, `${role} menu open`);
    await Scripting.waitLeisure();
    // Places fills in its bookmarks after opening and moves once they are in.
    await waitFor(() => centred(role, menu), `${role} menu centred`);
    return menu;
}

/**
 * The menu is centred under its button, unless the screen edge pushes it.
 *
 * @param {string} role
 * @param {import('resource:///org/gnome/shell/ui/popupMenu.js').PopupMenu} menu
 * @returns {boolean}
 */
function centred(role, menu) {
    const [bx] = button(role).get_transformed_position();
    const buttonCentre = bx + button(role).width / 2;
    const [mx] = menu.box.get_transformed_position();
    const menuCentre = mx + menu.box.width / 2;
    const monitor = Main.layoutManager.primaryMonitor;
    const pushed =
        mx <= monitor.x + 16 || mx + menu.box.width >= monitor.x + monitor.width - 16;
    return pushed || Math.abs(menuCentre - buttonCentre) < 2;
}

async function hideOverview() {
    Main.overview.hide();
    await waitFor(
        () => !Main.overview.visible && !Main.overview.animationInProgress,
        'overview hidden',
    );
}

export async function run() {
    await Scripting.waitLeisure();
    const ext = Main.extensionManager.lookup(UUID);
    assert(ext?.state === 1, `extension active (state ${ext?.state})`);
    const settings = ext.stateObj.getSettings();
    settings.set_boolean('debug-logging', true);
    if (Main.overview.visible) await hideOverview();
    const shell = new Gio.Settings({schema_id: 'org.gnome.shell'});
    const seat = Clutter.get_default_backend().get_default_seat();
    const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const bgToggle =
        Main.panel.statusArea.quickSettings._backgroundApps.quickSettingsItems[0];
    // The background apps toggle shows while its own menu is open.
    const bgToggleShowsWithMenu = async () => {
        bgToggle.menu.open(false);
        const shown = bgToggle.visible;
        bgToggle.menu.close(false);
        await Scripting.waitLeisure();
        return shown;
    };

    step('on by default: overview, Applications, Places from the left');
    await waitFor(() => shownRoles().length === 3, 'three buttons');
    assert(shownRoles().join() === ROLES.join(), `order ${shownRoles().join()}`);
    const firstLeft = Main.panel._leftBox.get_first_child();
    assert(firstLeft === button('epictetus-overview').container, 'logo first');

    step('the logo toggles the overview');
    button('epictetus-overview')._action();
    await waitFor(() => Main.overview.visible, 'overview shown');
    await hideOverview();

    step('Applications: favorites grid, Force Quit, background apps moved');
    shell.set_strv('favorite-apps', ['org.gnome.Nautilus.desktop', 'nope.desktop']);
    let menu = await openMenu('epictetus-applications');
    assert(labels(menu).includes('Force Quit App'), `items: ${labels(menu)}`);
    assert(!labels(menu).includes('No Favorites'), 'favorites shown');
    menu.close(false);
    shell.set_strv('favorite-apps', []);
    menu = await openMenu('epictetus-applications');
    assert(labels(menu).includes('No Favorites'), 'no favorites label');
    assert(!(await bgToggleShowsWithMenu()), 'Quick Settings toggle kept hidden');

    step('Force Quit grabs the pointer until Escape');
    const selecting = () =>
        Main.uiGroup.get_children().some(a => a.name === 'area-selection');
    const forceQuit = menu._getMenuItems().find(i => i.label?.text === 'Force Quit App');
    forceQuit.activate(Clutter.get_current_event());
    await waitFor(
        () => selecting() && !menu.isOpen && Main.modalCount === 1,
        'selection grab',
    );
    keyboard.notify_keyval(t(), Clutter.KEY_Escape, Clutter.KeyState.PRESSED);
    keyboard.notify_keyval(t(), Clutter.KEY_Escape, Clutter.KeyState.RELEASED);
    await waitFor(() => !selecting() && Main.modalCount === 0, 'grab released');

    step('Applications showing the app grid: no menu, toggle back in Quick Settings');
    settings.set_string('panelmenu-applications-action', 'app-grid');
    await Scripting.waitLeisure();
    assert(!button('epictetus-applications').menu.box, 'no menu');
    assert(await bgToggleShowsWithMenu(), 'Quick Settings toggle restored');
    button('epictetus-applications')._action();
    await waitFor(
        () => Main.overview.visible && Main.overview.dash.showAppsButton.checked,
        'app grid shown',
    );
    await hideOverview();
    settings.reset('panelmenu-applications-action');

    step('Places: bookmarks from the GTK bookmarks file');
    const dir = GLib.build_filenamev([GLib.get_user_config_dir(), 'gtk-3.0']);
    GLib.mkdir_with_parents(dir, 0o755);
    const home = Gio.File.new_for_path(GLib.get_home_dir()).get_uri();
    GLib.file_set_contents(
        GLib.build_filenamev([dir, 'bookmarks']),
        `${home} My Home\nfile:///tmp\n`,
    );
    // Let the rebuilt buttons get allocated before a menu points at them.
    await Scripting.sleep(200);
    menu = await openMenu('epictetus-places');
    await waitFor(() => labels(menu).includes('My Home'), `bookmarks: ${labels(menu)}`);
    assert(labels(menu).includes('tmp'), 'unlabelled bookmark uses its name');
    menu.close(false);

    step('each button can be hidden');
    settings.set_boolean('panelmenu-applications', false);
    await Scripting.waitLeisure();
    assert(
        shownRoles().join() === 'epictetus-overview,epictetus-places',
        `shown: ${shownRoles()}`,
    );
    assert(await bgToggleShowsWithMenu(), 'toggle restored with Applications hidden');
    settings.set_boolean('panelmenu-overview-button', false);
    settings.set_string('panelmenu-places-action', 'file-manager');
    await Scripting.waitLeisure();
    assert(shownRoles().join() === 'epictetus-places', `shown: ${shownRoles()}`);
    assert(!button('epictetus-places').menu.box, 'Places has no menu');
    for (const key of [
        'panelmenu-applications',
        'panelmenu-overview-button',
        'panelmenu-places-action',
    ])
        settings.reset(key);

    step('toggle the feature and the extension');
    for (let i = 0; i < 5; i++) {
        settings.set_boolean('panelmenu-enabled', false);
        settings.set_boolean('panelmenu-enabled', true);
    }
    for (let i = 0; i < 3; i++) {
        Main.extensionManager.disableExtension(UUID);
        Main.extensionManager.enableExtension(UUID);
    }
    await waitFor(() => shownRoles().length === 3, 'buttons back');
    assert(!(await bgToggleShowsWithMenu()), 'toggle hidden again');

    settings.set_boolean('panelmenu-enabled', false);
    await waitFor(() => shownRoles().length === 0, 'buttons removed');
    assert(await bgToggleShowsWithMenu(), 'final: toggle restored');
    step('ALL PASSED');
}

export function finish() {}
