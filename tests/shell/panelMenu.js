// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// The Epictetus menu: overview, Applications and Places buttons and menus.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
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

    step('clicking Applications shows the app grid');
    button('epictetus-applications')._action();
    await waitFor(
        () => Main.overview.visible && Main.overview.dash.showAppsButton.checked,
        'app grid shown',
    );
    await hideOverview();

    step('hovering Applications opens its menu, leaving closes it');
    const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const moveTo = actor => {
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        pointer.notify_absolute_motion(t(), x + w / 2, y + h / 2);
    };
    const apps = button('epictetus-applications');
    moveTo(apps);
    await waitFor(() => apps.menu.isOpen, 'menu opened by hover');
    moveTo(apps.menu.box);
    await Scripting.sleep(500);
    assert(apps.menu.isOpen, 'stays open over the menu');
    pointer.notify_absolute_motion(t(), 640, 600);
    await waitFor(() => !apps.menu.isOpen, 'menu closed on leave');

    step('a click on the button while its menu is open runs the action');
    moveTo(apps);
    await waitFor(() => apps.menu.isOpen, 'menu reopened by hover');
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await waitFor(
        () => Main.overview.visible && !apps.menu.isOpen,
        'app grid shown, menu closed',
    );
    pointer.notify_absolute_motion(t(), 640, 600);
    await hideOverview();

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
    shell.reset('favorite-apps');
    const appsWidth = (await openMenu('epictetus-applications')).box.width;
    button('epictetus-applications').menu.close(false);
    menu = await openMenu('epictetus-places');
    assert(menu.box.width === appsWidth, `places ${menu.box.width}, apps ${appsWidth}`);
    menu.close(false);

    step('Places quick links: the most recent files, then More…');
    const recent = new GLib.BookmarkFile();
    const data = GLib.get_user_data_dir();
    GLib.mkdir_with_parents(data, 0o755);
    const addRecent = (uri, time) => {
        // GLib drops entries without an application.
        recent.add_application(uri, 'test', 'true');
        recent.set_modified_date_time(uri, GLib.DateTime.new_from_unix_utc(time));
    };
    for (let i = 0; i < 9; i++) {
        const path = GLib.build_filenamev([data, `epictetus-recent-${i}.txt`]);
        GLib.file_set_contents(path, 'x');
        addRecent(Gio.File.new_for_path(path).get_uri(), 1000 + i);
    }
    addRecent('file:///nope.txt', 2000);
    recent.to_file(GLib.build_filenamev([data, 'recently-used.xbel']));
    menu = await openMenu('epictetus-places');
    const recentShown = () => labels(menu).filter(l => l.startsWith('epictetus-recent-'));
    await waitFor(() => recentShown().length > 0, `recent: ${labels(menu)}`);
    assert(
        recentShown().join() ===
            [8, 7, 6, 5, 4, 3, 2].map(i => `epictetus-recent-${i}.txt`).join(),
        `newest 7 that exist: ${recentShown()}`,
    );
    assert(labels(menu).at(-1) === 'More…', `last item: ${labels(menu)}`);
    const itemX = text =>
        menu.box
            .get_children()[0]
            ._delegate._getMenuItems()
            .flatMap(column => column._getMenuItems())
            .flatMap(item => item._getMenuItems?.() ?? [item])
            .find(item => item.label?.text === text)
            .get_transformed_position()[0];
    await waitFor(
        () => itemX('More…') > itemX('My Home') + 100,
        'quick links in a second column',
    );
    const rule = menu.box.get_children()[0].get_children()[1].get_first_child();
    const [ruleX] = rule.get_transformed_position();
    assert(
        rule.has_style_class_name('epictetus-column-separator') &&
            ruleX > itemX('My Home') &&
            ruleX < itemX('More…') &&
            rule.child.width === 1 &&
            rule.child.height > 100,
        `a line between the columns (${rule.child.width}×${rule.child.height} at ${ruleX})`,
    );
    menu.close(false);

    step('Places quick links: starred files');
    settings.set_string('panelmenu-places-links', 'starred');
    await Scripting.sleep(200);
    menu = await openMenu('epictetus-places');
    await waitFor(() => labels(menu).includes('No Starred Files'), `${labels(menu)}`);
    assert(labels(menu).at(-1) === 'More…', `last item: ${labels(menu)}`);
    menu.close(false);
    settings.reset('panelmenu-places-links');
    await Scripting.sleep(200);

    step('holding Super opens Applications with numbers 1–9 and 0');
    const pressKey = (keyval, state) => keyboard.notify_keyval(t(), keyval, state);
    const {PRESSED, RELEASED} = Clutter.KeyState;
    const appsPopup = button('epictetus-applications').menu;
    /**
     * @param {PopupMenu.PopupMenu} [popup]
     * @returns {string[]} the visible number badges, menu order
     */
    const numbers = (popup = appsPopup) => {
        const shown = [];
        const walk = actor => {
            if (!actor.visible) return;
            if (actor.has_style_class_name?.('epictetus-shortcut-number'))
                shown.push(actor.text);
            actor.get_children().forEach(walk);
        };
        walk(popup.box);
        return shown;
    };
    const favoriteCount = AppFavorites.getAppFavorites().getFavorites().length;
    assert(favoriteCount > 0, 'some favourites');
    const expected = [
        ...Array.from({length: Math.min(favoriteCount, 9)}, (_, i) => `${i + 1}`),
        '0',
    ].join();
    pressKey(Clutter.KEY_Super_L, PRESSED);
    await waitFor(() => appsPopup.isOpen, 'menu opened by holding Super');
    await waitFor(() => numbers().join() === expected, `numbers: ${numbers()}`);

    step('releasing Super closes it, without the overview');
    pressKey(Clutter.KEY_Super_L, RELEASED);
    await waitFor(() => !appsPopup.isOpen, 'menu closed on release');
    await Scripting.sleep(300);
    assert(!Main.overview.visible, 'no overview after a hold');
    assert(numbers().length === 0, 'numbers hidden');

    step('a tap on Super still toggles the overview');
    pressKey(Clutter.KEY_Super_L, PRESSED);
    await Scripting.sleep(100);
    pressKey(Clutter.KEY_Super_L, RELEASED);
    await waitFor(() => Main.overview.visible, 'overview on tap');
    assert(!appsPopup.isOpen, 'no menu on tap');
    await hideOverview();

    step('Super+1 while held opens the first favourite');
    const first = AppFavorites.getAppFavorites().getFavorites()[0];
    let activated = false;
    first.activate = () => (activated = true);
    pressKey(Clutter.KEY_Super_L, PRESSED);
    await waitFor(() => appsPopup.isOpen, 'menu held open');
    pressKey(Clutter.KEY_1, PRESSED);
    pressKey(Clutter.KEY_1, RELEASED);
    await waitFor(() => activated && !appsPopup.isOpen, 'favourite 1 activated');
    pressKey(Clutter.KEY_Super_L, RELEASED);
    delete first.activate;
    await Scripting.sleep(300);
    assert(!Main.overview.visible, 'no overview after Super+1');

    step('Super+0 starts Force Quit, held or not');
    const superZero = () => {
        pressKey(Clutter.KEY_Super_L, PRESSED);
        pressKey(Clutter.KEY_0, PRESSED);
        pressKey(Clutter.KEY_0, RELEASED);
        pressKey(Clutter.KEY_Super_L, RELEASED);
    };
    const stopSelecting = async () => {
        pressKey(Clutter.KEY_Escape, PRESSED);
        pressKey(Clutter.KEY_Escape, RELEASED);
        await waitFor(() => !selecting() && Main.modalCount === 0, 'selection ended');
    };
    superZero();
    await waitFor(selecting, 'Force Quit from Super+0');
    await stopSelecting();
    pressKey(Clutter.KEY_Super_L, PRESSED);
    await waitFor(() => appsPopup.isOpen, 'menu held open');
    pressKey(Clutter.KEY_0, PRESSED);
    pressKey(Clutter.KEY_0, RELEASED);
    await waitFor(
        () => selecting() && !appsPopup.isOpen,
        'Force Quit from the held menu',
    );
    pressKey(Clutter.KEY_Super_L, RELEASED);
    await stopSelecting();

    step('option off: no 0, Super+0 does nothing');
    settings.set_boolean('panelmenu-super-force-quit', false);
    await Scripting.sleep(200);
    const offPopup = button('epictetus-applications').menu;
    pressKey(Clutter.KEY_Super_L, PRESSED);
    await waitFor(() => offPopup.isOpen, 'menu held open');
    const shownOff = () => numbers(offPopup);
    await waitFor(() => shownOff().length > 0, 'numbers shown');
    assert(!shownOff().includes('0'), `no 0: ${shownOff()}`);
    pressKey(Clutter.KEY_Super_L, RELEASED);
    await waitFor(() => !offPopup.isOpen, 'closed');
    superZero();
    await Scripting.sleep(300);
    assert(!selecting(), 'no Force Quit with the option off');
    settings.reset('panelmenu-super-force-quit');
    await Scripting.sleep(200);

    step('no Applications menu: holding Super opens nothing');
    settings.set_boolean('panelmenu-applications-menu', false);
    await Scripting.sleep(200);
    pressKey(Clutter.KEY_Super_L, PRESSED);
    await Scripting.sleep(800);
    assert(!Main.panel.menuManager.activeMenu, 'no menu open');
    pressKey(Clutter.KEY_Super_L, RELEASED);
    await Scripting.sleep(300);
    if (Main.overview.visible) await hideOverview();
    superZero();
    await waitFor(selecting, 'Super+0 still starts Force Quit');
    await stopSelecting();
    settings.reset('panelmenu-applications-menu');
    await Scripting.sleep(200);

    step('Overview menu: no windows');
    menu = await openMenu('epictetus-overview');
    assert(labels(menu).join() === 'No Open Windows', `items: ${labels(menu)}`);
    menu.close(false);

    step('Overview menu: windows by workspace, a separator between');
    new Gio.Settings({schema_id: 'org.gnome.mutter'}).set_boolean(
        'dynamic-workspaces',
        true,
    );
    for (let i = 0; i < 2; i++) await Scripting.createTestWindow({});
    await Scripting.waitTestWindows();
    const windows = global
        .get_window_actors()
        .map(a => a.meta_window)
        .filter(w => !w.is_skip_taskbar())
        .sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());
    assert(windows.length === 2, `two test windows (${windows.length})`);
    windows[0].change_workspace_by_index(1, true);
    await Scripting.waitLeisure();
    menu = await openMenu('epictetus-overview');
    const items = menu._getMenuItems();
    const kinds = items
        .map(i => (i instanceof PopupMenu.PopupSeparatorMenuItem ? '|' : 'W'))
        .join('');
    assert(kinds === 'W|W', `items: ${kinds}`);
    assert(
        items[0].label.text === windows[1].get_title(),
        `workspace 1 first: ${labels(menu)}`,
    );
    assert(items[0]._icon.gicon, 'an icon');

    step('activating a window goes to its workspace');
    items[2].activate(Clutter.get_current_event());
    await waitFor(
        () => global.workspace_manager.get_active_workspace_index() === 1,
        'workspace 2 active',
    );
    await waitFor(() => global.display.focus_window === windows[0], 'window focused');
    global.workspace_manager
        .get_workspace_by_index(0)
        .activate(global.get_current_time());
    await Scripting.waitLeisure();

    step('each menu can be turned off, keeping its button');
    for (const role of ['overview', 'applications', 'places'])
        settings.set_boolean(`panelmenu-${role}-menu`, false);
    await Scripting.waitLeisure();
    assert(shownRoles().join() === ROLES.join(), `buttons kept: ${shownRoles()}`);
    assert(
        ROLES.every(role => !button(role).menu?.box),
        'no menus',
    );
    assert(await bgToggleShowsWithMenu(), 'toggle restored without Applications menu');
    button('epictetus-overview')._action();
    await waitFor(() => Main.overview.visible, 'click still shows the overview');
    await hideOverview();
    for (const role of ['overview', 'applications', 'places'])
        settings.reset(`panelmenu-${role}-menu`);
    await Scripting.waitLeisure();
    assert(!(await bgToggleShowsWithMenu()), 'toggle hidden with the menu back');

    step('each button can be hidden');
    settings.set_boolean('panelmenu-applications', false);
    await Scripting.waitLeisure();
    assert(
        shownRoles().join() === 'epictetus-overview,epictetus-places',
        `shown: ${shownRoles()}`,
    );
    assert(await bgToggleShowsWithMenu(), 'toggle restored with Applications hidden');
    settings.set_boolean('panelmenu-overview-button', false);
    await Scripting.waitLeisure();
    assert(shownRoles().join() === 'epictetus-places', `shown: ${shownRoles()}`);
    for (const key of ['panelmenu-applications', 'panelmenu-overview-button'])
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
