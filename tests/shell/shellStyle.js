// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// Shell styling: the overview backdrop and glass workspaces. Set
// EPICTETUS_SHOTS to a directory to save screenshots of the overview.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {WindowSwitcherPopup} from 'resource:///org/gnome/shell/ui/altTab.js';
import {AppFolderDialog, FolderIcon} from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {PopupMenu} from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';
import {
    GridSearchResults,
    ListSearchResult,
    ListSearchResults,
} from 'resource:///org/gnome/shell/ui/search.js';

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

/**
 * @param {import('gi://Clutter').default.Actor} actor
 * @param {string} name
 * @returns {import('gi://Clutter').default.Actor[]}
 */
function findNamed(actor, name) {
    const own = actor.name === name ? [actor] : [];
    return own.concat(actor.get_children().flatMap(c => findNamed(c, name)));
}

/**
 * @param {import('gi://Clutter').default.Actor} actor
 * @param {Function} klass
 * @returns {any[]}
 */
function findAll(actor, klass) {
    if (actor instanceof klass) return [actor];
    return actor.get_children().flatMap(c => findAll(c, klass));
}

const overviewGroup = () => Main.layoutManager.overviewGroup;
const t = () => GLib.get_monotonic_time();

/**
 * @param {any} pointer - a virtual pointer
 * @param {number} x - stage position
 * @param {number} y
 */
async function clickAt(pointer, x, y) {
    pointer.notify_absolute_motion(t(), x, y);
    await Scripting.sleep(100);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await Scripting.sleep(300);
}
const WRAPPER = 'epictetus-glass-wrapper';

/**
 * @param {any} panel
 * @returns {any} the actor it is on: a wrapper holds it in a bin's place
 */
function host(panel) {
    const parent = panel.get_parent();
    return parent?.name === WRAPPER ? parent.get_parent() : parent;
}

/**
 * @param {any} bin - a tile or another St.Bin
 * @returns {any} its glass panel, if any
 */
function glassOf(bin) {
    return bin.child?.name === WRAPPER ? bin.child.get_first_child() : null;
}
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
            const background = host(panel).get_parent();
            if (!background._bgManager) continue; // an app folder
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
    const pointer = Clutter.get_default_backend()
        .get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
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

    step('glass app folders');
    const folderGlass = () =>
        panels().filter(
            p =>
                host(p) instanceof FolderIcon ||
                host(p)?.get_parent() instanceof AppFolderDialog,
        );
    const folders = () => findAll(overviewGroup(), FolderIcon).filter(f => f.visible);
    await showOverview();
    Main.overview.dash.showAppsButton.checked = true;
    await waitFor(
        () => stateValue() > 1.99 && !Main.overview.animationInProgress,
        'app grid',
    );
    assert(folders().length > 0, 'app folders to test with');
    assert(folderGlass().length === 0, 'folders not glass by default');
    settings.set_boolean('shellstyle-glass-app-folders', true);
    await Scripting.sleep(200);
    for (const folder of folders()) {
        assert(glassOf(folder)?.name === 'epictetus-glass', 'tile glass');
        assert(folder.style.includes('transparent'), 'tile background off');
    }
    await screenshot('folders-grid');
    folders()[0].open();
    await Scripting.sleep(800);
    const dialog = folders()[0]._dialog;
    assert(glassOf(dialog.child)?.name === 'epictetus-glass', 'dialog glass');
    assert(dialog.child.child.get_last_child() === dialog._viewBox, 'dialog box wrapped');
    // The dialog closes on a click outside its box, tested in its child's
    // coordinates against the box's allocation.
    const box = dialog._viewBox.get_transformed_extents();
    await clickAt(
        pointer,
        box.get_x() + box.get_width() - 4,
        box.get_y() + box.get_height() - 4,
    );
    assert(dialog._isOpen, 'a click inside the dialog keeps it open');
    await screenshot('folders-dialog');
    dialog.popdown();
    await Scripting.sleep(800);
    settings.set_boolean('shellstyle-glass-app-folders', false);
    await Scripting.sleep(200);
    assert(folderGlass().length === 0, 'folder glass removed');
    assert(
        folders().every(f => !f.style?.includes('transparent')),
        'tile background back',
    );
    assert(
        folders().every(f => f.child === f.icon),
        'tile has its own child back',
    );
    assert(dialog.child.child === dialog._viewBox, 'dialog has its own box back');
    assert(!dialog._viewBox.style?.includes('transparent'), 'dialog background back');
    settings.set_boolean('shellstyle-glass-app-folders', true);
    await Scripting.sleep(200);
    assert(
        folderGlass().length === folders().length + 1,
        'folder glass added to the open grid',
    );
    await hideOverview();

    step('glass search');
    const entry = () => Main.overview.searchEntry;
    const behind = (/** @type {any} */ actor) => actor.get_previous_sibling();
    const searchGlass = () =>
        findNamed(overviewGroup(), 'epictetus-glass').filter(
            p =>
                p.get_next_sibling() === entry() ||
                host(p) instanceof ListSearchResult ||
                host(p)?.get_parent()?.has_style_class_name?.('grid-search-results') ||
                p.get_next_sibling()?.has_style_class_name?.('search-section-content'),
        );
    await showOverview();
    assert(searchGlass().length === 0, 'search not glass by default');
    settings.set_boolean('shellstyle-glass-search', true);
    await Scripting.sleep(200);
    assert(behind(entry())?.name === 'epictetus-glass', 'search bar glass');
    assert(entry().style.includes('transparent'), 'search bar background off');
    const sameBox = (/** @type {any} */ a, /** @type {any} */ b) =>
        b.width > 0 && a.allocation.equal(b.allocation);
    assert(sameBox(behind(entry()), entry()), 'search bar glass on the entry');
    entry().set_text('settings');
    await waitFor(
        () => findAll(overviewGroup(), ListSearchResults).some(r => r.visible),
        'search results',
        5000,
    );
    await Scripting.sleep(500);
    for (const results of findAll(overviewGroup(), ListSearchResults)) {
        assert(
            behind(results._container)?.name === 'epictetus-glass',
            'result card glass',
        );
        assert(results._container.style.includes('transparent'), 'card background off');
        if (results.visible)
            assert(
                sameBox(behind(results._container), results._container),
                'card glass box',
            );
    }
    const icons = findAll(overviewGroup(), GridSearchResults).flatMap(r =>
        Object.values(r._resultDisplays),
    );
    assert(icons.length > 0, 'app results');
    for (const icon of icons) {
        const panel = glassOf(icon);
        assert(panel?.name === 'epictetus-glass', 'app result glass');
        assert(icon.style.includes('transparent'), 'app result background off');
        const lit =
            icon.has_style_pseudo_class('focus') ||
            icon.has_style_pseudo_class('selected');
        assert(
            panel.opacity === (lit ? 255 : 0),
            'app result glass only when focused or selected',
        );
    }
    // Not the default result, which is selected while the entry has the focus.
    const shown = icons.filter(icon => icon.mapped)[1];
    shown.grab_key_focus();
    await Scripting.sleep(100);
    assert(glassOf(shown).opacity === 255, 'focused app result glass');
    await screenshot('search-focus');
    entry().grab_key_focus();
    await Scripting.sleep(100);
    assert(glassOf(shown).opacity === 0, 'unfocused app result no glass');
    for (const item of findAll(overviewGroup(), ListSearchResult)) {
        const panel = glassOf(item);
        assert(panel.name === 'epictetus-glass', 'list result glass');
        assert(
            panel.opacity === 0 || item.hover || item.has_style_pseudo_class('selected'),
            'list result glass only when lit',
        );
    }
    await screenshot('search');
    settings.set_boolean('shellstyle-glass-search', false);
    await Scripting.sleep(200);
    assert(searchGlass().length === 0, 'search glass removed');
    assert(!entry().style?.includes('transparent'), 'search bar background back');
    assert(entry().get_parent().child === entry(), 'search bar back in its bin');
    assert(entry().contains(global.stage.key_focus), 'search bar keeps the key focus');
    settings.set_boolean('shellstyle-glass-search', true);
    await Scripting.sleep(200);
    assert(
        entry().contains(global.stage.key_focus),
        'wrapped search bar keeps the focus',
    );
    assert(searchGlass().length > 1, 'search glass added to open results');
    entry().set_text('');
    await hideOverview();
    settings.set_boolean('shellstyle-glass-search', false);

    step('dock follows the overview theme: glass workspace buttons');
    const dockActor = () =>
        Main.layoutManager.uiGroup.get_children().find(c => c.name === 'epictetus-dock');
    const dockButtons = () =>
        (dockActor()?.get_children() ?? [])
            .map(item => item.child)
            .filter(b => b?.has_style_class_name?.('epictetus-dock-workspace'));
    const dockGlass = () =>
        (dockActor() ? findNamed(dockActor(), 'epictetus-glass') : []).filter(p =>
            host(p).has_style_class_name('epictetus-dock-workspace'),
        );
    const tileGlass = () =>
        (dockActor() ? findNamed(dockActor(), 'epictetus-glass') : []).filter(p =>
            host(p).has_style_class_name('overview-tile'),
        );
    settings.set_boolean('dock-enabled', true);
    await waitFor(() => dockButtons().length > 0, 'dock workspace buttons');
    await waitFor(
        () => dockGlass().length === dockButtons().length,
        'on by default: a glass panel on every workspace button',
    );
    assert(
        dockButtons().every(b => b.style?.includes('transparent')),
        'theme background replaced',
    );
    assert(
        tileGlass().length > 0 && tileGlass().every(p => p.opacity === 0),
        'app tiles: glass hidden until hovered',
    );
    await showOverview();
    assert(dockGlass().length === dockButtons().length, 'still glass in the overview');
    await hideOverview();
    // A dock made later (feature toggled) gets glass too.
    settings.set_boolean('dock-enabled', false);
    await waitFor(() => !dockActor(), 'dock gone');
    settings.set_boolean('dock-enabled', true);
    await waitFor(
        () => dockButtons().length > 0 && dockGlass().length === dockButtons().length,
        'new dock gets glass',
    );
    settings.set_boolean('dock-follow-overview-theme', false);
    await waitFor(() => dockGlass().length === 0, 'dock glass removed');
    assert(tileGlass().length === 0, 'app tile glass removed');
    assert(
        dockButtons().every(b => !b.style?.includes('transparent')),
        'button background back',
    );
    settings.set_boolean('dock-follow-overview-theme', true);
    await waitFor(() => dockGlass().length > 0, 'dock glass again');
    settings.set_boolean('shellstyle-enabled', false);
    await waitFor(
        () => dockGlass().length === 0,
        'shell styling off: dock glass removed',
    );
    settings.set_boolean('shellstyle-enabled', true);
    await waitFor(() => dockGlass().length > 0, 'shell styling on: dock glass back');
    settings.set_boolean('dock-enabled', false);
    settings.reset('dock-follow-overview-theme');

    step('glass menus: shell menus and later menus get glass on opening');
    // The menu's glass is first in its wrapper; a hover panel can follow.
    const menuGlass = menu =>
        findNamed(menu.actor, 'epictetus-glass').filter(
            p =>
                p.get_parent().get_children().includes(menu.box) &&
                p.get_parent().get_first_child() === p,
        );
    const hoverGlass = menu =>
        findNamed(menu.actor, 'epictetus-glass').filter(
            p =>
                p.get_parent().get_children().includes(menu.box) &&
                p.get_parent().get_first_child() !== p,
        );
    const openMenu = async menu => {
        menu.open(false);
        await waitFor(() => menu.actor.mapped, 'menu shown');
        await Scripting.sleep(100);
    };
    const {dateMenu, quickSettings} = Main.panel.statusArea;
    for (const {menu} of [dateMenu, quickSettings]) {
        await openMenu(menu);
        assert(menuGlass(menu).length === 1, 'one glass panel behind the menu');
        assert(menu.box.style?.includes('transparent'), 'menu theme background replaced');
        await screenshot(menu === dateMenu.menu ? 'menu-date' : 'menu-quick');
        menu.close(false);
    }
    const later = new PopupMenu(Main.panel.statusArea.quickSettings, 0.5, St.Side.TOP);
    later.addAction('Item', () => {});
    Main.uiGroup.add_child(later.actor);
    await openMenu(later);
    assert(menuGlass(later).length === 1, 'a menu made later gets glass');
    later.close(false);
    later.destroy();
    settings.set_boolean('shellstyle-glass-menus', false);
    await Scripting.sleep(100);
    assert(menuGlass(dateMenu.menu).length === 0, 'menu glass removed');
    assert(
        dateMenu.menu.box.get_parent().child === dateMenu.menu.box,
        'menu back in its bin',
    );
    assert(!dateMenu.menu.box.style?.includes('transparent'), 'menu background back');
    await openMenu(dateMenu.menu);
    assert(menuGlass(dateMenu.menu).length === 0, 'off: no glass on opening');
    dateMenu.menu.close(false);
    settings.reset('shellstyle-glass-menus');
    await Scripting.sleep(100);
    await openMenu(dateMenu.menu);
    assert(menuGlass(dateMenu.menu).length === 1, 'on again: glass on opening');
    dateMenu.menu.close(false);

    step('dark glass: system menu buttons and hovered menu items');
    const qsMenu = quickSettings.menu;
    const toggle = new QuickToggle({title: 'Test', toggleMode: true});
    qsMenu.addItem(toggle);
    await openMenu(qsMenu);
    const toggleGlass = () => glassOf(toggle);
    assert(toggleGlass(), 'a toggle added later gets dark glass on opening');
    await Scripting.sleep(100);
    assert(toggleGlass().opacity === 255, 'unchecked: dark glass shown');
    assert(toggle.style?.includes('transparent'), 'unchecked: theme background replaced');
    toggle.checked = true;
    await waitFor(() => toggleGlass().opacity === 0, 'checked: dark glass hidden');
    assert(!toggle.style?.includes('transparent'), 'checked: theme colour back');
    toggle.checked = false;
    await waitFor(() => toggleGlass().opacity === 255, 'unchecked again: dark glass');
    const descendants = a => [a, ...a.get_children().flatMap(descendants)];
    const roundButtons = descendants(qsMenu.box).filter(
        b =>
            b instanceof St.Button &&
            b.has_style_class_name('icon-button') &&
            !b.has_style_class_name('flat'),
    );
    assert(
        roundButtons.some(b => glassOf(b)),
        'round system buttons get dark glass',
    );
    await screenshot('dark-glass-quick');
    qsMenu.close(false);

    const hoverMenu = new PopupMenu(Main.panel.statusArea.dateMenu, 0.5, St.Side.TOP);
    const first = hoverMenu.addAction('First', () => {});
    hoverMenu.addAction('Second', () => {});
    Main.uiGroup.add_child(hoverMenu.actor);
    await openMenu(hoverMenu);
    const [hoverPanel] = hoverGlass(hoverMenu);
    assert(hoverPanel && hoverPanel.opacity === 0, 'a hidden hover panel in the menu');
    first.active = true;
    await waitFor(
        () => hoverPanel.opacity === 255,
        'hover panel shown on the active item',
    );
    const [hx, hy] = hoverPanel.get_transformed_position();
    const [ix, iy] = first.get_transformed_position();
    assert(
        Math.abs(hx - ix) < 1 &&
            Math.abs(hy - iy) < 1 &&
            Math.abs(hoverPanel.width - first.width) < 1,
        `hover panel on the item: ${hx},${hy} vs ${ix},${iy}`,
    );
    assert(first.style?.includes('transparent'), 'hovered item background replaced');
    await screenshot('dark-glass-hover');
    first.active = false;
    await waitFor(() => hoverPanel.opacity === 0, 'hover panel hidden again');
    assert(!first.style?.includes('transparent'), 'item background back');
    hoverMenu.close(false);

    settings.set_boolean('shellstyle-dark-glass', false);
    await Scripting.sleep(200);
    assert(!toggleGlass(), 'off: no toggle glass');
    assert(!toggle.style?.includes('transparent'), 'off: toggle background back');
    await openMenu(qsMenu);
    assert(!toggleGlass(), 'off: no dark glass on opening');
    qsMenu.close(false);
    settings.reset('shellstyle-dark-glass');
    await Scripting.sleep(200);
    toggle.destroy();
    hoverMenu.destroy();

    step('windows behind the glass menus and dock');
    await Scripting.createTestWindow({});
    await Scripting.waitTestWindows();
    await Scripting.sleep(300);
    const windowsOf = panel =>
        panel.get_children().find(c => c.name === 'epictetus-glass-windows');
    const scene = () =>
        Main.layoutManager.uiGroup
            .get_children()
            .find(c => c.name === 'epictetus-window-scene');
    // The scene: wallpaper clones, then the window clones in stacking order.
    const sceneWindows = () => scene().get_last_child().get_children();
    const windowActors = global.get_window_actors();
    assert(scene() && !scene().visible, 'a hidden window scene');
    assert(
        sceneWindows().length === windowActors.length &&
            sceneWindows().every((c, i) => c.source === windowActors[i]),
        'a clone of each window, in stacking order',
    );
    const [win] = windowActors;
    const [winClone] = sceneWindows();
    assert(
        winClone.x === win.x && winClone.y === win.y && winClone.visible,
        'window clone in place',
    );
    await openMenu(dateMenu.menu);
    const [menuPanel] = menuGlass(dateMenu.menu);
    const windows = windowsOf(menuPanel);
    assert(windows?.get_first_child().source === scene(), 'clone of the scene');
    assert(windows.clip_to_allocation && windows.visible, 'clipped and shown');
    const [cx, cy] = windows.get_first_child().get_transformed_position();
    assert(
        Math.abs(cx) < 1 && Math.abs(cy) < 1,
        `clone in place on screen, at ${cx},${cy}`,
    );
    const [px, py] = menuPanel.get_transformed_position();
    const [lx, ly] = windows.get_transformed_position();
    assert(lx < px && ly < py, 'layer reaches past the panel for the blur');
    assert(
        menuPanel
            .get_children()
            .filter(c => c instanceof Clutter.Clone)
            .every(c => !c.visible),
        'wallpaper clones not painted under the windows',
    );
    await screenshot('menu-windows');
    settings.set_boolean('shellstyle-glass-windows', false);
    await Scripting.sleep(100);
    assert(!windowsOf(menuPanel), 'off: windows layer removed');
    assert(
        menuPanel.get_children().every(c => c.visible),
        'off: wallpaper clones back',
    );
    settings.reset('shellstyle-glass-windows');
    await Scripting.sleep(100);
    assert(windowsOf(menuPanel), 'on again: windows layer');
    dateMenu.menu.close(false);
    // The scene was made again with the option.
    const cloneOf = () => sceneWindows().find(c => c.source === win);
    win.meta_window.minimize();
    await waitFor(() => !cloneOf().visible, 'minimized window clone hidden');
    win.meta_window.unminimize();
    await waitFor(() => cloneOf().visible, 'restored window clone shown');
    settings.set_boolean('dock-enabled', true);
    await waitFor(() => dockGlass().length > 0, 'dock glass');
    await Scripting.sleep(100);
    assert(
        dockGlass().every(p => windowsOf(p)),
        'dock panels show the windows',
    );
    await showOverview();
    assert(
        dockGlass().every(p => !windowsOf(p).visible),
        'overview: windows faded out',
    );
    await hideOverview();
    await Scripting.sleep(100);
    assert(
        dockGlass().every(p => windowsOf(p).visible),
        'desktop: windows back',
    );
    settings.set_boolean('dock-enabled', false);
    await Scripting.destroyTestWindows();
    await waitFor(() => sceneWindows().length === 0, 'closed window clone removed');

    step('glass switchers: the Alt+Tab list and its selected item');
    for (let i = 0; i < 2; i++) await Scripting.createTestWindow({});
    await Scripting.waitTestWindows();
    await Scripting.sleep(300);
    const switcherGlass = list =>
        list.get_children().filter(c => c.name === 'epictetus-glass');
    const openSwitcher = async () => {
        const popup = new WindowSwitcherPopup();
        assert(popup.show(false, 'switch-windows', 0), 'switcher shown');
        // Without a modifier held, it would pick a window after a while.
        GLib.source_remove(popup._noModsTimeoutId);
        popup._noModsTimeoutId = 0;
        popup._showImmediately();
        await waitFor(() => popup._switcherList.mapped, 'switcher mapped');
        await Scripting.sleep(100);
        return popup;
    };
    let popup = await openSwitcher();
    let list = popup._switcherList;
    const [listPanel, selectedPanel] = switcherGlass(list);
    assert(list.get_first_child() === listPanel, 'glass under the list content');
    assert(
        listPanel.width === list.width && listPanel.height === list.height,
        'glass covers the list',
    );
    assert(list.style?.includes('transparent'), 'list theme background replaced');
    assert(windowsOf(listPanel)?.visible, 'switcher glass shows the windows');
    const onItem = item => {
        const [sx, sy] = selectedPanel.get_transformed_position();
        const [tx, ty] = item.get_transformed_position();
        return (
            selectedPanel.opacity === 255 &&
            Math.abs(sx - tx) < 1 &&
            Math.abs(sy - ty) < 1 &&
            Math.abs(selectedPanel.width - item.width) < 1
        );
    };
    assert(onItem(list._items[1]), 'dark glass under the selected item');
    assert(list._items[1].style?.includes('transparent'), 'selected background replaced');
    await screenshot('switcher');
    popup._select(0);
    await waitFor(() => onItem(list._items[0]), 'dark glass follows the selection');
    assert(!list._items[1].style?.includes('transparent'), 'unselected background back');
    popup.destroy();
    settings.set_boolean('shellstyle-glass-switchers', false);
    await Scripting.sleep(100);
    popup = await openSwitcher();
    list = popup._switcherList;
    assert(switcherGlass(list).length === 0, 'off: no switcher glass');
    assert(!list.style?.includes('transparent'), 'off: list background kept');
    popup.destroy();
    settings.reset('shellstyle-glass-switchers');
    await Scripting.sleep(100);
    popup = await openSwitcher();
    assert(switcherGlass(popup._switcherList).length === 2, 'on again: switcher glass');
    settings.set_boolean('shellstyle-glass-switchers', false);
    await Scripting.sleep(100);
    list = popup._switcherList;
    assert(switcherGlass(list).length === 0, 'off while open: glass removed');
    assert(!list.style?.includes('transparent'), 'off while open: background back');
    assert(
        list._items.every(item => !item.style?.includes('transparent')),
        'off while open: item backgrounds back',
    );
    popup.destroy();
    settings.reset('shellstyle-glass-switchers');
    await Scripting.destroyTestWindows();

    step('dark shell style while apps are light');
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const stylesheet = () =>
        St.ThemeContext.get_for_stage(global.stage)
            .get_theme()
            .default_stylesheet.get_basename();
    iface.set_string('color-scheme', 'prefer-light');
    await Scripting.sleep(200);
    assert(Main.getStyleVariant() === 'light', 'shell variant is light');
    assert(stylesheet().endsWith('-dark.css'), `dark stylesheet, got ${stylesheet()}`);
    assert(
        St.ThemeContext.get_for_stage(global.stage)
            .get_theme()
            .get_custom_stylesheets()
            .some(f => f.get_path()?.includes(UUID)),
        'extension stylesheet kept',
    );
    settings.set_boolean('shellstyle-dark', false);
    await Scripting.sleep(200);
    assert(!stylesheet().endsWith('-dark.css'), 'off: light stylesheet back');
    settings.reset('shellstyle-dark');
    await Scripting.sleep(200);
    assert(stylesheet().endsWith('-dark.css'), 'on again: dark stylesheet');
    settings.set_boolean('shellstyle-enabled', false);
    await Scripting.sleep(200);
    assert(!stylesheet().endsWith('-dark.css'), 'feature off: light stylesheet back');
    settings.set_boolean('shellstyle-enabled', true);
    await Scripting.sleep(200);
    iface.reset('color-scheme');
    await Scripting.sleep(200);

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
    assert(
        !Main.layoutManager.uiGroup
            .get_children()
            .some(c => c.name === 'epictetus-window-scene'),
        'final: window scene removed',
    );
    assert(wallpapersRestored(), 'final: wallpapers shown');
    await hideOverview();
    step('ALL PASSED');
}

export function finish() {}
