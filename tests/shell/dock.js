// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {AppMenu} from 'resource:///org/gnome/shell/ui/appMenu.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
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

const primary = () => Main.layoutManager.primaryMonitor;
const workArea = () => Main.layoutManager.getWorkAreaForMonitor(primary().index);
const dock = () =>
    Main.layoutManager.uiGroup.get_children().find(c => c.name === 'epictetus-dock');
/** @returns {Clutter.Actor[]} items not animating out */
const items = () =>
    dock()
        ?.get_children()
        .filter(c => !c.animatingOut && c.child?.app) ?? [];
const isGrid = c => c.child?.has_style_class_name?.('epictetus-dock-workspace');
/** @returns {Clutter.Actor[]} workspace grid items, left to right */
const grids = () =>
    dock()
        ?.get_children()
        .filter(c => !c.animatingOut && isGrid(c)) ?? [];
/** @returns {Clutter.Actor[]} the [left, right] separators */
const separators = () =>
    dock()
        ?.get_children()
        .filter(c => c.has_style_class_name('epictetus-dock-separator')) ?? [];
// What a grid shows (icons and "+").
const gridContent = item => item.child.child.get_children();
const isPlus = a => a.icon_name === 'list-add-symbolic';
// Flying clones are icons parented straight to uiGroup.
const isFlying = a => a instanceof St.Icon;
const dockOrder = () =>
    dock()
        .get_children()
        .filter(c => c.visible && !c.animatingOut)
        .map(c => {
            if (isGrid(c)) return 'G';
            if (c instanceof Dash.ShowAppsIcon) return 'S';
            return c.child?.app ? 'A' : '|';
        });
const appNames = () => items().map(i => i.child.app.get_name());
const workspace = n => global.workspace_manager.get_workspace_by_index(n);
const testWindows = () =>
    global
        .get_window_actors()
        .map(a => a.meta_window)
        .filter(w => !w.is_skip_taskbar());

/** @param {number} n */
async function switchTo(n) {
    workspace(n).activate(global.get_current_time());
    await waitFor(
        () => global.workspace_manager.get_active_workspace_index() === n,
        `workspace ${n}`,
    );
}

function assertDockGeometry() {
    const actor = dock();
    const m = primary();
    const [x, y] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    assert(
        Math.abs(x + w / 2 - (m.x + m.width / 2)) <= 1,
        `dock centred (x=${x}, w=${w})`,
    );
    assert(y + h === m.y + m.height, `dock at the bottom (y=${y}, h=${h})`);
    const bg = actor.get_theme_node().get_background_color();
    assert(bg.alpha === 0, `dock background transparent (alpha ${bg.alpha})`);
}

const shown = () =>
    dock()?.translation_y === 0 && !dock().get_transition('translation-y');
const hidden = () =>
    dock()?.translation_y === dock().height && !dock().get_transition('translation-y');

/** @param {string} mode */
function assertNoStrut(mode) {
    assert(
        workArea().y + workArea().height === primary().y + primary().height,
        `${mode}: no bottom strut`,
    );
}

const seat = () => Clutter.get_default_backend().get_default_seat();
let pointer = null;
const t = () => GLib.get_monotonic_time();

/** Push the pointer down against the bottom edge until the dock shows. */
async function pushBottom() {
    const m = primary();
    pointer.notify_absolute_motion(t(), m.x + m.width / 2, m.y + m.height - 200);
    await Scripting.waitLeisure();
    for (let i = 0; i < 40 && !shown(); i++) {
        pointer.notify_relative_motion(t(), 0, 40);
        await Scripting.sleep(10);
    }
}

async function assertGone(context) {
    await waitFor(() => !dock(), `${context}: dock removed`);
    await waitFor(
        () => workArea().y + workArea().height === primary().y + primary().height,
        `${context}: bottom strut removed`,
    );
}

export async function run() {
    await Scripting.waitLeisure();
    const ext = Main.extensionManager.lookup(UUID);
    assert(ext?.state === 1, `extension active (state ${ext?.state})`);
    const settings = ext.stateObj.getSettings();
    settings.set_boolean('debug-logging', true);
    // Two fixed workspaces, so moving the only window doesn't remove one.
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    mutter.set_boolean('dynamic-workspaces', false);
    new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'}).set_int(
        'num-workspaces',
        2,
    );
    await waitFor(() => global.workspace_manager.n_workspaces === 2, 'two workspaces');
    pointer = seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    // The pointer starts at the top left, on the Epictetus menu's logo, whose
    // windows menu would open on hover and take the clicks.
    pointer.notify_absolute_motion(t(), primary().x + 100, primary().y + 300);
    if (Main.overview.visible) {
        Main.overview.hide();
        await waitFor(() => !Main.overview.visible, 'overview hidden');
    }

    step('feature off: no dock');
    assert(!dock(), 'no dock while off');

    step('feature on (dodge by default): empty dock shown, no strut');
    settings.set_boolean('dock-enabled', true);
    await waitFor(() => dock(), 'dock created');
    assert(settings.get_string('dock-visibility') === 'dodge', 'dodge is the default');
    assert(items().length === 0, `no apps yet (${appNames()})`);
    await waitFor(() => dock().height > 0, 'empty dock has its height');
    const emptyHeight = dock().height;
    await waitFor(shown, 'empty dock shown');
    assertNoStrut('dodge');

    step('always: bottom centre, transparent, reserves its space');
    settings.set_string('dock-visibility', 'always');
    await waitFor(
        () => workArea().y + workArea().height < primary().y + primary().height,
        'strut added',
    );
    assertDockGeometry();

    step('a window on this workspace adds its app');
    await Scripting.createTestWindow({});
    await Scripting.waitTestWindows();
    await waitFor(() => items().length === 1, 'one app in the dock');
    await waitFor(() => dock().width > 0 && items()[0].scale_x === 1, 'item shown');
    assertDockGeometry();
    assert(
        dock().height === emptyHeight,
        `same height with and without apps (${dock().height}, ${emptyHeight})`,
    );
    const bottom = workArea().y + workArea().height;
    assert(
        bottom === primary().y + primary().height - dock().height,
        `work area stops above the dock (${bottom})`,
    );

    step('another workspace shows only its own apps');
    const [window] = testWindows();
    assert(window, 'test window found');
    await switchTo(1);
    await waitFor(() => items().length === 0, 'empty dock on workspace 2');
    await switchTo(0);
    await waitFor(() => items().length === 1, 'app back on workspace 1');

    step('moving the window away removes the app');
    window.change_workspace_by_index(1, false);
    await waitFor(() => items().length === 0, 'app gone from workspace 1');
    await switchTo(1);
    await waitFor(() => items().length === 1, 'app shown on workspace 2');
    window.change_workspace_by_index(0, false);
    await switchTo(0);
    await waitFor(() => items().length === 1, 'app back with its window');

    step('clicking the icon activates the window');
    window.minimize();
    await waitFor(() => window.minimized, 'window minimized');
    await waitFor(() => items()[0].scale_x === 1, 'item fully shown');
    await Scripting.waitLeisure();
    const [ix, iy] = items()[0].get_transformed_position();
    pointer.notify_absolute_motion(t(), ix + 20, iy + 20);
    await Scripting.sleep(50);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await waitFor(() => !window.minimized && window.has_focus(), 'window activated');

    step('click to minimize: off by default, then minimizes and restores');
    assert(!settings.get_boolean('dock-click-minimize'), 'off by default');
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await Scripting.sleep(200);
    assert(!window.minimized && window.has_focus(), 'off: the focused window stays');
    settings.set_boolean('dock-click-minimize', true);
    await Scripting.sleep(50);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await waitFor(() => window.minimized, 'on: the focused app is minimized');
    await waitFor(() => items()[0]?.scale_x === 1, 'item still shown');
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await waitFor(() => !window.minimized && window.has_focus(), 'restored by a click');
    settings.reset('dock-click-minimize');
    pointer.notify_absolute_motion(t(), primary().x + 100, primary().y + 300);

    step('overview: dock stays, replaces the hidden overview dash');
    const dash = Main.overview.dash;
    assert(!dash.visible, 'overview dash hidden');
    assert(
        dash.get_preferred_height(-1)[1] === dock().height,
        'overview keeps the dock height for its dash slot',
    );
    Main.overview.show();
    await waitFor(() => Main.overview.visible, 'overview shown');
    await Scripting.waitLeisure();
    assert(dock().visible && shown(), 'dock shown in the overview');
    Main.overview.hide();
    await waitFor(() => !Main.overview.visible && shown(), 'dock still there');

    step('dodge: hides under a window, shows when the space is free');
    settings.set_string('dock-visibility', 'dodge');
    await waitFor(
        () => workArea().y + workArea().height === primary().y + primary().height,
        'strut removed',
    );
    const m = primary();
    const wx = window.get_frame_rect().x;
    window.move_frame(true, wx, m.y + m.height - 300);
    await waitFor(hidden, 'dock hidden by the window');
    window.move_frame(true, wx, m.y + 50);
    await waitFor(shown, 'dock back when the window moves away');
    window.move_frame(true, wx, m.y + m.height - 300);
    await waitFor(hidden, 'hidden again');

    step('overview shows a dodged dock');
    Main.overview.show();
    await waitFor(() => Main.overview.visible && shown(), 'shown in the overview');
    Main.overview.hide();
    await waitFor(() => !Main.overview.visible && hidden(), 'hidden after the overview');

    step('pressure on the bottom edge reveals; stays while hovered');
    await pushBottom();
    await waitFor(shown, 'revealed by pressure');
    const [dx, dy] = items()[0].get_transformed_position();
    pointer.notify_absolute_motion(t(), dx + 20, dy + 20);
    await Scripting.sleep(1500);
    assert(shown(), 'stays while the pointer is on the dock');
    pointer.notify_absolute_motion(t(), m.x + 100, m.y + 300);
    await waitFor(hidden, 'hidden after the pointer leaves', 3000);

    step('autohide: hidden even with free space, revealed by pressure');
    window.move_frame(true, wx, m.y + 50);
    settings.set_string('dock-visibility', 'autohide');
    await Scripting.sleep(300);
    assert(hidden(), 'autohide dock hidden');
    assertNoStrut('autohide');
    await pushBottom();
    await waitFor(shown, 'revealed by pressure');
    pointer.notify_absolute_motion(t(), m.x + 100, m.y + 300);
    await waitFor(hidden, 'hidden after the delay', 3000);

    step('peek: the icon of a minimized app tops out of a hidden dock');
    const icon = () => items()[0].child;
    window.minimize();
    const edge = m.y + m.height;
    const peekTop = () => icon().icon._iconBin.get_transformed_position()[1];
    await waitFor(() => peekTop() < edge && peekTop() > edge - 30, 'icon peeks');
    assert(hidden(), 'dock itself stays hidden');
    const [px, py] = icon().icon._iconBin.get_transformed_position();
    pointer.notify_absolute_motion(t(), px + 10, py + 3);
    await Scripting.sleep(100);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await waitFor(() => !window.minimized, 'click restores the window');
    pointer.notify_absolute_motion(t(), m.x + 100, m.y + 300);
    await waitFor(() => hidden() && icon().translation_y === 0, 'icon back in the dock');

    step('peek off: no icon shows');
    settings.set_boolean('dock-peek-minimized', false);
    window.minimize();
    await Scripting.sleep(300);
    assert(icon().translation_y === 0, 'icon stays in the hidden dock');
    settings.reset('dock-peek-minimized');
    window.unminimize();

    step('attention, hidden dock: the icon bounces out of the edge');
    window.minimize();
    window.set_demands_attention();
    await waitFor(() => icon().translation_y < -dock().height, 'icon pops out', 3000);
    assert(hidden(), 'dock itself stays hidden');

    step('attention, shown dock: the icon wiggles');
    settings.set_string('dock-attention-revealed', 'wiggle');
    settings.set_string('dock-visibility', 'always');
    await waitFor(shown, 'dock shown');
    await waitFor(() => Math.abs(icon().rotation_angle_z) > 2, 'icon wiggles', 3000);

    step('focusing the window stops the animation');
    window.activate(global.get_current_time());
    await waitFor(() => !window.demands_attention, 'attention cleared');
    await waitFor(
        () => icon().rotation_angle_z === 0 && icon().translation_y === 0,
        'icon at rest',
    );

    step('other workspaces: a grid each, beside separators');
    await waitFor(() => grids().length === 1, 'one grid (workspace 2)');
    assert(dockOrder().join('') === 'A|G', `order on workspace 1: ${dockOrder()}`);
    assert(!separators()[0].visible && separators()[1].visible, 'right separator only');
    const [sepLeft, sepRight] = separators().map(s => s.get_theme_node());
    assert(
        sepLeft.get_width() === sepRight.get_width() &&
            sepLeft.get_height() === sepRight.get_height() &&
            sepLeft.get_background_color().equal(sepRight.get_background_color()),
        'both separators look the same',
    );
    assert(
        sepLeft.get_margin(St.Side.LEFT) > sepLeft.get_margin(St.Side.RIGHT) &&
            sepRight.get_margin(St.Side.RIGHT) > sepRight.get_margin(St.Side.LEFT),
        'more space on the outer side of each separator',
    );
    let content = gridContent(grids()[0]);
    assert(content.length === 1 && isPlus(content[0]), 'empty workspace is a "+"');

    window.change_workspace_by_index(1, false);
    await waitFor(
        () => items().length === 0 && gridContent(grids()[0]).length === 1,
        'window moved',
    );
    content = gridContent(grids()[0]);
    assert(!isPlus(content[0]), 'grid shows the app icon');
    assert(
        dockOrder().join('') === 'S|G',
        `order with an empty workspace: ${dockOrder()}`,
    );

    step('clicking a grid switches workspace; icons fly');
    await Scripting.waitLeisure();
    const [gx, gy] = grids()[0].get_transformed_position();
    pointer.notify_absolute_motion(t(), gx + 15, gy + 15);
    await Scripting.sleep(50);
    let sawFlight = false;
    const switchId = global.workspace_manager.connect('active-workspace-changed', () => {
        sawFlight = items()[0]?.child.icon.icon.opacity === 0;
    });
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await waitFor(
        () => global.workspace_manager.get_active_workspace_index() === 1,
        'switched to workspace 2',
    );
    global.workspace_manager.disconnect(switchId);
    assert(sawFlight, 'the expanded icon waits for its flying clone');
    await waitFor(
        () => items().length === 1 && items()[0].child.icon.icon.opacity === 255,
        'icon landed',
    );
    await waitFor(() => grids().length === 1, 'grid for workspace 1');
    assert(dockOrder().join('') === 'G|A', `order on workspace 2: ${dockOrder()}`);
    assert(separators()[0].visible && !separators()[1].visible, 'left separator only');
    pointer.notify_absolute_motion(t(), primary().x + 100, primary().y + 300);

    step('more than four apps: three icons and a "+"');
    for (let i = 0; i < 4; i++) await Scripting.createTestWindow({});
    await Scripting.waitTestWindows();
    await waitFor(() => testWindows().length === 5, 'five windows');
    await Scripting.waitLeisure();
    const appCount = items().length;
    await switchTo(0);
    await waitFor(() => grids().length === 1, 'grid for workspace 2');
    content = gridContent(grids()[0]);
    if (appCount > 4) {
        assert(
            content.length === 4 &&
                isPlus(content[3]) &&
                !content.slice(0, 3).some(isPlus),
            `3 icons and a "+" (${content.map(a => a.icon_name)})`,
        );
    } else {
        assert(content.length === appCount, `${appCount} icons, no "+"`);
    }
    await waitFor(
        () => !Main.layoutManager.uiGroup.get_children().some(isFlying),
        'landed',
    );

    step('size: icons, grids and height follow dock-size');
    await switchTo(1);
    await waitFor(() => items().length === appCount, 'apps of workspace 2');
    await Scripting.waitLeisure();

    step("double-click: spreads an app's windows");
    const multi = items().find(
        i =>
            i.child.app.get_windows().filter(w => w.located_on_workspace(workspace(1)))
                .length > 1,
    );
    assert(multi, 'an app with several windows');
    const spread = () =>
        Main.layoutManager.uiGroup
            .get_children()
            .find(c => c.has_style_class_name?.('epictetus-window-spread'));
    const doubleClick = async item => {
        const [dx2, dy2] = item.get_transformed_position();
        pointer.notify_absolute_motion(t(), dx2 + 20, dy2 + 20);
        await Scripting.sleep(50);
        for (let i = 0; i < 2; i++) {
            pointer.notify_button(
                t(),
                Clutter.BUTTON_PRIMARY,
                Clutter.ButtonState.PRESSED,
            );
            pointer.notify_button(
                t(),
                Clutter.BUTTON_PRIMARY,
                Clutter.ButtonState.RELEASED,
            );
            await Scripting.sleep(30);
        }
    };
    await doubleClick(multi);
    await waitFor(() => spread(), 'spread shown');
    const clones = spread().get_children();
    assert(clones.length > 1, `one clone per window (${clones.length})`);
    const previews = clones.map(c => c.get_transformed_extents());
    const rowLeft = Math.min(...previews.map(r => r.get_x()));
    const rowRight = Math.max(...previews.map(r => r.get_x() + r.get_width()));
    assert(
        previews.every(r => r.get_width() <= primary().width * 0.25 + 1),
        'each preview within 25% of the width',
    );
    assert(rowRight - rowLeft <= primary().width, 'previews within the screen');
    assert(
        Math.abs(rowLeft + rowRight - 2 * primary().x - primary().width) < 2,
        'previews centred',
    );
    assert(
        new Set(previews.map(r => Math.round(r.get_y()))).size === 1,
        'previews on one row',
    );
    assert(
        Math.max(...previews.map(r => r.get_y() + r.get_height())) <=
            dock().get_transformed_position()[1],
        'previews above the dock',
    );
    const ui = Main.layoutManager.uiGroup.get_children();
    assert(ui.indexOf(dock()) > ui.indexOf(spread()), 'dock above the spread');
    assert(dock().translation_y === 0, 'dock shown');
    assert(
        dock()
            .get_children()
            .every(c => c.opacity === (c === multi ? 255 : 128)),
        'other dock items at half opacity',
    );
    const target = clones[0].get_child().get_first_child().source.meta_window;
    const [cx, cy] = clones[0].get_transformed_position();
    pointer.notify_absolute_motion(t(), cx + 10, cy + 10);
    await Scripting.sleep(50);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await waitFor(() => !spread() && target.has_focus(), 'clicked window focused');
    assert(
        dock()
            .get_children()
            .every(c => c.opacity === 255),
        'dock items opaque again',
    );

    step('double-click: a click on the background closes the spread');
    await doubleClick(multi);
    await waitFor(() => spread(), 'spread shown again');
    pointer.notify_absolute_motion(t(), primary().x + 2, primary().y + 2);
    await Scripting.sleep(50);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await waitFor(() => !spread(), 'spread closed');

    step('the hidden overview dash redisplays without throwing');
    Main.overview.dash._redisplay();

    step('double-click off: no spread');
    settings.set_boolean('dock-double-click-spread', false);
    await Scripting.sleep(50);
    await doubleClick(multi);
    await Scripting.sleep(300);
    assert(!spread(), 'no spread');
    settings.reset('dock-double-click-spread');
    pointer.notify_absolute_motion(t(), primary().x + 100, primary().y + 300);
    const defaultHeight = dock().height;
    /**
     * @param {number} size - dock-size
     * @param {number} appSize - app icon size
     * @param {number} plus - the empty workspace's "+" size
     */
    const assertSize = async (size, appSize, plus) => {
        settings.set_int('dock-size', size);
        await waitFor(
            () =>
                items().length === appCount &&
                items().every(i => i.child.icon.iconSize === appSize) &&
                grids().length === 1 &&
                gridContent(grids()[0])[0]?.icon_size === plus,
            `icons at ${size}%`,
        );
        await Scripting.waitLeisure();
    };
    await assertSize(50, 24, 14);
    assert(dock().height < defaultHeight, 'smaller dock');
    await assertSize(150, 72, 34);
    assert(dock().height > defaultHeight, 'larger dock');
    await assertSize(250, 120, 54);
    assert(dock().height > defaultHeight, 'largest dock');
    await assertSize(100, 48, 24);
    assert(dock().height === defaultHeight, 'default height back');

    step('a dot per window, up to four, the same under every app');
    await switchTo(1);
    await waitFor(() => items().length === appCount, 'apps of workspace 2');
    await waitFor(
        () => !Main.layoutManager.uiGroup.get_children().some(isFlying),
        'landed',
    );
    await Scripting.waitLeisure();
    const tracker = Shell.WindowTracker.get_default();
    const allDots = [];
    for (const item of items()) {
        const {app} = item.child;
        const windows = testWindows().filter(
            w =>
                tracker.get_window_app(w) === app && w.located_on_workspace(workspace(1)),
        ).length;
        const row = item.child._iconContainer
            .get_children()
            .find(c => c.has_style_class_name?.('epictetus-dock-dots'));
        assert(row, 'dot row under the icon');
        const dots = row.get_children();
        assert(
            dots.length === Math.min(windows, 4),
            `${dots.length} dots for ${windows} windows`,
        );
        allDots.push(...dots);
    }
    assert(allDots.length > 1, `several dots (${allDots.length})`);
    const [w0, h0] = allDots[0].get_size();
    assert(
        allDots.every(d => d.width === w0 && d.height === h0 && d.visible && d.mapped),
        'every dot has the same size',
    );
    assert(
        items().every(i => i.child._dot.opacity === 0),
        "the shell's single dot is hidden",
    );

    step('dragging an icon reorders the apps');
    /**
     * @param {Clutter.Actor} from
     * @param {number} toX - stage coordinates
     * @param {number} toY
     */
    const drag = async (from, toX, toY) => {
        const [fx, fy] = from.get_transformed_position();
        const [fw, fh] = from.get_transformed_size();
        const [x, y] = [fx + fw / 2, fy + fh / 2];
        pointer.notify_absolute_motion(t(), x, y);
        await Scripting.sleep(50);
        pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
        await Scripting.sleep(300);
        for (let i = 1; i <= 10; i++) {
            pointer.notify_absolute_motion(
                t(),
                x + ((toX - x) * i) / 10,
                y + ((toY - y) * i) / 10,
            );
            await Scripting.sleep(30);
        }
        await Scripting.sleep(100);
        pointer.notify_button(t(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
        await Scripting.sleep(100);
        await Scripting.waitLeisure();
    };
    // Test windows all belong to one app: another process makes a second one.
    const otherApp = Gio.Subprocess.new(
        [
            'gjs',
            '-c',
            "imports.gi.versions.Gtk = '4.0'; const {Gtk, GLib} = imports.gi; Gtk.init();" +
                " new Gtk.Window({title: 'Other app'}).present();" +
                ' new GLib.MainLoop(null, false).run();',
        ],
        Gio.SubprocessFlags.NONE,
    );
    await waitFor(() => items().length === appCount + 1, 'a second app', 10000);
    await Scripting.waitLeisure();
    const before = items().map(i => i.child.app);
    const last = items().at(-1);
    const [lx, ly] = last.get_transformed_position();
    await drag(items()[0], lx + last.width - 2, ly + last.height / 2);
    await waitFor(() => items().every(i => i.child.opacity === 255), 'icons at rest');
    const after = items().map(i => i.child.app);
    assert(
        after.at(-1) === before[0] && after[0] === before[1],
        `first app moved last (${appNames()})`,
    );
    await switchTo(0);
    await switchTo(1);
    await waitFor(() => items().length === appCount + 1, 'apps of workspace 2 again');
    assert(
        items().every((i, n) => i.child.app === after[n]),
        `order kept after switching workspaces (${appNames()})`,
    );

    step('dropping an icon on a workspace sends its windows there');
    await waitFor(
        () => !Main.layoutManager.uiGroup.get_children().some(isFlying),
        'landed',
    );
    await waitFor(() => grids()[0]?.scale_x === 1, 'grid shown');
    await Scripting.waitLeisure();
    const sent = items()[0].child.app;
    const [gridX, gridY] = grids()[0].get_transformed_position();
    await drag(items()[0], gridX + grids()[0].width / 2, gridY + grids()[0].height / 2);
    await waitFor(() => items().length === appCount, 'app left workspace 2');
    assert(
        testWindows()
            .filter(w => tracker.get_window_app(w) === sent)
            .every(w => w.get_workspace() === workspace(0)),
        'its windows are on workspace 1',
    );
    assert(global.workspace_manager.get_active_workspace_index() === 1, 'no switch');
    assert(shown(), 'dock still shown');
    pointer.notify_absolute_motion(t(), primary().x + 100, primary().y + 300);
    otherApp.force_exit();
    await waitFor(
        () => !testWindows().some(w => w.get_title() === 'Other app'),
        'other app closed',
    );

    step('closing the windows removes the apps');
    await Scripting.destroyTestWindows();
    await waitFor(() => testWindows().length === 0, 'windows closed');
    await waitFor(() => items().length === 0, 'dock empty');
    await waitFor(
        () =>
            !dock()
                .get_children()
                .some(c => c.child?.app),
        'items destroyed',
    );
    await waitFor(() => isPlus(gridContent(grids()[0])[0]), 'grid back to "+"');

    step('app menus say "Add to favorites", and the shell\'s label comes back');
    const favorites = AppFavorites.getAppFavorites();
    const appSystem = Shell.AppSystem.get_default();
    const unpinned = appSystem
        .get_installed()
        .filter(info => info.should_show())
        .map(info => appSystem.lookup_app(info.get_id()))
        .find(app => app && !favorites.isFavorite(app.id));
    assert(unpinned, 'an installed app that is not a favorite');
    const appMenu = new AppMenu(Main.layoutManager.dummyCursor, St.Side.TOP, {
        favoritesSection: true,
    });
    appMenu.setApp(unpinned);
    const favoriteLabel = () => appMenu._toggleFavoriteItem.label.text;
    assert(favoriteLabel() === 'Add to favorites', `dock on: "${favoriteLabel()}"`);
    settings.set_boolean('dock-enabled', false);
    await assertGone('favorites label');
    assert(favoriteLabel() !== 'Add to favorites', `dock off: "${favoriteLabel()}"`);
    settings.set_boolean('dock-enabled', true);
    await waitFor(() => dock(), 'dock back');
    assert(favoriteLabel() === 'Add to favorites', `dock on again: "${favoriteLabel()}"`);
    appMenu.destroy();

    step('toggle the feature on and off repeatedly');
    for (let i = 0; i < 5; i++) {
        settings.set_boolean('dock-enabled', false);
        settings.set_boolean('dock-enabled', true);
    }
    await waitFor(() => dock(), 'dock after toggling');
    assert(
        Main.layoutManager.uiGroup.get_children().filter(c => c.name === 'epictetus-dock')
            .length === 1,
        'exactly one dock',
    );
    settings.set_boolean('dock-enabled', false);
    await assertGone('feature off');

    step('disable / enable the whole extension');
    settings.set_boolean('dock-enabled', true);
    await waitFor(() => dock(), 'dock on');
    for (let i = 0; i < 3; i++) {
        Main.extensionManager.disableExtension(UUID);
        await assertGone(`extension disabled (${i})`);
        assert(Main.overview.dash.visible, 'overview dash restored');
        Main.extensionManager.enableExtension(UUID);
        await waitFor(() => dock(), `dock back (${i})`);
    }
    settings.set_boolean('dock-enabled', false);
    await assertGone('final');
    for (const key of ['dock-visibility', 'dock-attention-revealed', 'debug-logging'])
        settings.reset(key);

    step('ALL PASSED');
}
