// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Automation script for gnome-shell-test-tool (run with `make test-shell`).
// Runs inside a headless GNOME Shell with the packed extension installed.
// Any thrown error fails the run.

import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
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
 * Wait until `condition()` is true, polling every frame-ish.
 *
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

const box = () => Main.layoutManager.panelBox;
const primary = () => Main.layoutManager.primaryMonitor;
const hidden = () => box().translation_y === -box().height && box().height > 0;
const shown = () => box().translation_y === 0;
const peek = () => Main.panel.has_style_class_name('epictetus-topbar-peek');
const workArea = () => Main.layoutManager.getWorkAreaForMonitor(primary().index);
const quickSettings = () => Main.panel.statusArea.quickSettings.menu;

/** @returns {number} microseconds, as virtual devices expect */
const now = () => GLib.get_monotonic_time();

function keyboard() {
    const seat = Clutter.get_default_backend().get_default_seat();
    return seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
}

function pointer() {
    const seat = Clutter.get_default_backend().get_default_seat();
    return seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
}

/**
 * @param {Clutter.VirtualInputDevice} kbd
 * @param {number[]} keyvals - pressed in order, released in reverse
 */
async function pressKeys(kbd, keyvals) {
    for (const k of keyvals) kbd.notify_keyval(now(), k, Clutter.KeyState.PRESSED);
    for (const k of [...keyvals].reverse())
        kbd.notify_keyval(now(), k, Clutter.KeyState.RELEASED);
    await Scripting.waitLeisure();
}

async function assertDesktopRestored(context) {
    await waitFor(
        () => workArea().y === primary().y + box().height,
        `${context}: strut restored`,
    );
    assert(shown(), `${context}: panel back in place`);
    assert(!box().has_clip, `${context}: no clip`);
    assert(
        !Main.panel.has_style_class_name('epictetus-topbar'),
        `${context}: no style class`,
    );
    assert(!peek(), `${context}: no peek class`);
    assert(
        !Main.overview._overview.controls._searchEntryBin.get_style(),
        `${context}: search entry style restored`,
    );
}

/**
 * Fake touchpad swipe events for the feature's gesture.
 *
 * @param {number} phase
 * @param {number} dy
 * @param {number} [dx]
 * @returns {object}
 */
function swipeEvent(phase, dy, dx = 0) {
    return {
        type: () => Clutter.EventType.TOUCHPAD_SWIPE,
        get_gesture_phase: () => phase,
        get_touchpad_gesture_finger_count: () => 3,
        get_gesture_motion_delta_unaccelerated: () => [dx, dy],
        get_time: () => 0,
        get_coords: () => [640, 360],
    };
}

/**
 * @param {object} gesture - the feature's VerticalSwipeGesture
 * @param {number[]} moves - dy per update (natural scrolling: positive is down)
 * @param {boolean} [release]
 */
function swipe(gesture, moves, release = true) {
    const {BEGIN, UPDATE, END} = Clutter.TouchpadGesturePhase;
    gesture.handleEvent(swipeEvent(BEGIN, 0));
    for (const dy of moves) gesture.handleEvent(swipeEvent(UPDATE, dy));
    if (release) gesture.handleEvent(swipeEvent(END, 0));
}

/**
 * A fake two-finger touchpad swipe (smooth scrolling, ended by 0, 0).
 *
 * @param {object} gesture - the feature's MenuSwitchGesture
 * @param {number} dx - total scroll, positive is right without natural scrolling
 * @param {number} [dy]
 */
function twoFingerSwipe(gesture, dx, dy = 0) {
    const scroll = (/** @type {number} */ x, /** @type {number} */ y) =>
        gesture.handleEvent({
            type: () => Clutter.EventType.SCROLL,
            get_scroll_direction: () => Clutter.ScrollDirection.SMOOTH,
            get_scroll_source: () => Clutter.ScrollSource.FINGER,
            get_scroll_delta: () => [x, y],
        });
    for (let i = 0; i < 4; i++) scroll(dx / 4, dy / 4);
    scroll(0, 0);
}

export async function run() {
    await Scripting.waitLeisure();
    const ext = Main.extensionManager.lookup(UUID);
    assert(ext?.state === 1, `extension active (state ${ext?.state})`);
    const settings = ext.stateObj.getSettings();
    // Captured while the feature is still off (its default).
    const originalOpen = PopupMenu.PopupMenu.prototype.open;
    settings.set_boolean('debug-logging', true);
    settings.set_double('topbar-hide-delay', 0.5);

    step('feature off: nothing changed');
    assert(shown(), 'panel shown with feature off');
    assert(workArea().y === primary().y + box().height, 'strut present with feature off');

    step('feature on: panel hidden, full-height work area');
    settings.set_boolean('topbar-enabled', true);
    await waitFor(hidden, 'panel hidden');
    assert(Main.panel.has_style_class_name('epictetus-topbar'), 'style class added');
    assert(!peek(), 'no peek class while hidden');
    await waitFor(() => workArea().y === primary().y, 'strut removed');
    assert(workArea().height === primary().height, 'work area is full height');

    step('maximized window gets the full height');
    await Scripting.createTestWindow({maximized: true});
    await Scripting.waitTestWindows();
    const maximized = () =>
        global
            .get_window_actors()
            .map(a => a.meta_window)
            .find(w => w.is_maximized() && w.get_frame_rect().height > 0);
    await waitFor(() => maximized(), 'maximized test window');
    const rect = maximized().get_frame_rect();
    assert(rect.y === primary().y, `maximized window at the top (y=${rect.y})`);
    assert(
        rect.height === primary().height,
        `maximized window full height (${rect.height})`,
    );

    step('shortcut Super+Z reveals, then auto-hides');
    // Park the pointer away from the panel: a hovered panel stays shown.
    const ptr = pointer();
    const {x, y, width} = primary();
    ptr.notify_absolute_motion(now(), x + width / 2, y + 400);
    const kbd = keyboard();
    await pressKeys(kbd, [Clutter.KEY_Super_L, Clutter.KEY_z]);
    await waitFor(() => shown() && peek(), 'panel revealed by shortcut');
    await waitFor(hidden, 'panel hidden after the delay', 3000);
    await waitFor(() => !peek(), 'peek class removed');

    step('shortcut toggles');
    await pressKeys(kbd, [Clutter.KEY_Super_L, Clutter.KEY_z]);
    await waitFor(shown, 'revealed');
    await pressKeys(kbd, [Clutter.KEY_Super_L, Clutter.KEY_z]);
    await waitFor(hidden, 'hidden again by second press', 1000);

    step('shortcut off: no reveal');
    settings.set_boolean('topbar-shortcut-enabled', false);
    await Scripting.waitLeisure();
    await pressKeys(kbd, [Clutter.KEY_Super_L, Clutter.KEY_z]);
    await Scripting.sleep(400);
    assert(hidden(), 'disabled shortcut does nothing');
    settings.set_boolean('topbar-shortcut-enabled', true);

    step('pressure at the top edge reveals; stays while hovered');
    ptr.notify_absolute_motion(now(), x + width / 2, y + 300);
    await Scripting.waitLeisure();
    for (let i = 0; i < 40 && !shown(); i++) {
        ptr.notify_relative_motion(now(), 0, -40);
        await Scripting.sleep(10);
    }
    await waitFor(shown, 'revealed by pressure');
    await Scripting.sleep(900);
    assert(shown(), 'stays while the pointer is on the panel');
    ptr.notify_absolute_motion(now(), x + width / 2, y + 400);
    await waitFor(hidden, 'hidden after the pointer leaves', 3000);

    step('Super+S on a hidden panel reveals it, then opens Quick Settings');
    Main.panel.toggleQuickSettings();
    await waitFor(() => quickSettings().isOpen, 'quick settings open');
    assert(shown(), 'panel shown under the menu');
    await Scripting.sleep(900);
    assert(shown(), 'panel stays while the menu is open');
    Main.panel.closeQuickSettings();
    await waitFor(hidden, 'hidden after the menu closes', 3000);

    step('overview: uncovered by the shrinking workspace, transparent');
    const clips = [];
    const display = Main.overview._overview.controls._workspacesDisplay;
    const clipId = display.connect('notify::allocation', () => {
        if (box().has_clip) clips.push(box().get_clip()[3]);
    });
    Main.overview.show();
    await waitFor(
        () => Main.overview.visible && !Main.overview.animationInProgress,
        'overview shown',
    );
    display.disconnect(clipId);
    assert(shown() && !box().has_clip, 'panel fully shown in the overview');
    assert(!peek(), 'no black background in the overview');
    const partial = clips.filter(h => h > 0 && h < box().height);
    assert(
        partial.length > 0,
        `panel uncovered progressively (clips: ${clips.join(',')})`,
    );
    const [, entryY] =
        Main.overview._overview.controls._searchEntry.get_transformed_position();
    assert(
        entryY >= primary().y + box().height,
        `search entry below the panel (y=${entryY})`,
    );
    Main.overview.hide();
    await waitFor(() => !Main.overview.visible, 'overview hidden');
    await waitFor(hidden, 'panel hidden after the overview');
    assert(!box().has_clip, 'clip removed after the overview');

    step('hide the workspace switcher');
    const switcher = Main.panel.statusArea.activities.container;
    assert(switcher.visible, 'workspace switcher shown by default');
    settings.set_boolean('topbar-hide-workspace-switcher', true);
    assert(!switcher.visible, 'workspace switcher hidden');
    settings.set_boolean('topbar-enabled', false);
    await waitFor(shown, 'feature off with the switcher hidden');
    assert(switcher.visible, 'feature off: workspace switcher back');
    settings.set_boolean('topbar-enabled', true);
    await waitFor(() => !switcher.visible, 'feature on: switcher hidden again');
    settings.set_boolean('topbar-hide-workspace-switcher', false);
    assert(switcher.visible, 'option off: workspace switcher shown');

    step('swipe gesture (fake touchpad events into a private feature instance)');
    settings.set_boolean('topbar-enabled', false);
    await waitFor(shown, 'feature off');
    await assertDesktopRestored('feature toggled off');
    const {default: TopBarFeature} = await import(
        `file://${ext.path}/features/topBar/index.js`
    );
    const logger = {debug: () => {}, warn: console.warn, error: console.error};
    let feature = new TopBarFeature({name: 'topBarTest', settings, logger});
    feature.enable();
    await waitFor(hidden, 'test feature hid the panel');
    const gesture = feature._gesture;

    swipe(gesture, [10, 40], false);
    const midway = box().translation_y;
    assert(
        midway > -box().height && midway < 0,
        `panel follows the finger (y=${midway})`,
    );
    swipe(gesture, [], true);
    await waitFor(hidden, 'short swipe released: hidden');

    swipe(gesture, [10, 160]);
    await waitFor(() => shown() && peek(), 'past halfway: revealed');
    await waitFor(hidden, 'swipe reveal auto-hides', 3000);

    swipe(gesture, [10, 300, -400]);
    await waitFor(hidden, 'down then back up: hidden');

    // Quick Settings unrolls past 1.2 reveals; fully unrolled at 2.5.
    settings.set_string('topbar-swipe-menu', 'system');
    const menu = quickSettings();
    const rolls = () =>
        Main.uiGroup
            .get_children()
            .filter(c => c.has_style_class_name?.('epictetus-menu-roll'));
    /** @returns {number} visible part of the menu content, 0 to 1 */
    const unrolled = () => {
        const [, clipY, , clipHeight] = menu.actor.get_clip();
        const {y: top} = menu.box.apply_relative_transform_to_point(
            menu.actor,
            new Graphene.Point3D(),
        );
        return (clipY + clipHeight - top) / menu.box.height;
    };

    swipe(gesture, [10, 300, 140], false);
    await waitFor(() => menu.isOpen, 'pulling past the bar opens the menu');
    await Scripting.waitLeisure();
    assert(menu.actor.has_clip, 'menu clipped while unrolling');
    const partly = unrolled();
    assert(partly > 0.1 && partly < 0.4, `menu partly unrolled (${partly})`);
    assert(rolls().length === 1 && rolls()[0].visible, 'paper roll on the edge');
    swipe(gesture, [], true);
    await waitFor(() => !menu.isOpen, 'released early: rolled back up and closed');
    assert(!menu.actor.has_clip, 'clip removed after rolling up');
    assert(rolls().length === 0, 'roll removed after rolling up');
    await waitFor(hidden, 'bar auto-hides after the closed menu', 3000);

    swipe(gesture, [10, 300, 300, 300]);
    await waitFor(
        () => menu.isOpen && !menu.actor.has_clip,
        'a long pull unrolls Quick Settings',
    );
    assert(rolls().length === 0, 'roll removed once unrolled');
    assert(shown(), 'bar shown under the menu');

    // Swiping up rolls the open menu back up (negative dy is up).
    const rollUp = feature._rollUpGesture;
    swipe(rollUp, [-10, -60], false);
    await Scripting.waitLeisure();
    const held = unrolled();
    assert(menu.actor.has_clip && held > 0.7 && held < 0.9, `rolling up (${held})`);
    swipe(rollUp, [], true);
    await waitFor(
        () => menu.isOpen && !menu.actor.has_clip,
        'short swipe up: unrolled again',
    );
    swipe(rollUp, [10, 40]);
    await Scripting.sleep(300);
    assert(menu.isOpen && rolls().length === 0, 'swipe down ignored by the roll-up');
    swipe(rollUp, [-10, -300]);
    await waitFor(() => !menu.isOpen, 'swipe up rolls Quick Settings up and closes it');
    assert(!menu.actor.has_clip && rolls().length === 0, 'roll-up leaves nothing');
    await waitFor(hidden, 'hidden after Quick Settings rolls up', 3000);

    Main.panel.toggleQuickSettings();
    await waitFor(() => menu.isOpen, 'Quick Settings opened directly');
    swipe(rollUp, [-10, -300]);
    await waitFor(() => !menu.isOpen, 'swipe up closes a menu opened by hand');

    step('extended swipe opens the chosen menu, swipe up rolls it up');
    const longPull = [10, 300, 300, 300];
    /**
     * @param {import('resource:///org/gnome/shell/ui/popupMenu.js').PopupMenu} target
     * @param {string} what
     */
    const unrollsAndRollsUp = async (target, what) => {
        await waitFor(hidden, `hidden before unrolling ${what}`, 3000);
        swipe(gesture, longPull);
        await waitFor(
            () => target.isOpen && !target.actor.has_clip,
            `a long pull unrolls ${what}`,
        );
        swipe(rollUp, [-10, -300]);
        await waitFor(() => !target.isOpen, `swipe up rolls ${what} up`);
        assert(!target.actor.has_clip && rolls().length === 0, `${what}: nothing left`);
    };
    const calendar = Main.panel.statusArea.dateMenu.menu;
    settings.reset('topbar-swipe-menu');
    await unrollsAndRollsUp(calendar, 'the calendar (default)');
    settings.set_string('topbar-swipe-menu', 'applications');
    await unrollsAndRollsUp(
        Main.panel.statusArea['epictetus-applications'].menu,
        'Applications',
    );
    settings.set_string('topbar-swipe-menu', 'places');
    await unrollsAndRollsUp(Main.panel.statusArea['epictetus-places'].menu, 'Places');

    step('swiping left and right opens the next top bar menu that way');
    const menuSwitch = feature._switchGesture;
    // Scroll deltas follow the fingers only without natural scrolling.
    const fingers = feature._touchpadSettings.get_boolean('natural-scroll') ? -1 : 1;
    const overviewMenu = Main.panel.statusArea['epictetus-overview'].menu;
    const appsMenu = Main.panel.statusArea['epictetus-applications'].menu;
    const placesMenu = Main.panel.statusArea['epictetus-places'].menu;
    placesMenu.open();
    await waitFor(() => placesMenu.isOpen, 'Places open');
    twoFingerSwipe(menuSwitch, fingers * -8);
    await waitFor(() => appsMenu.isOpen && !placesMenu.isOpen, 'left: Applications');
    twoFingerSwipe(menuSwitch, fingers * -8);
    await waitFor(() => overviewMenu.isOpen && !appsMenu.isOpen, 'left: Overview');
    twoFingerSwipe(menuSwitch, fingers * -8);
    await Scripting.sleep(300);
    assert(overviewMenu.isOpen, 'nothing further left: Overview stays open');
    twoFingerSwipe(menuSwitch, fingers * 8);
    await waitFor(() => appsMenu.isOpen && !overviewMenu.isOpen, 'right: Applications');
    twoFingerSwipe(menuSwitch, fingers * 8);
    await waitFor(() => placesMenu.isOpen && !appsMenu.isOpen, 'right: Places');
    twoFingerSwipe(menuSwitch, fingers * 8);
    await waitFor(
        () => Main.panel.menuManager.activeMenu === calendar,
        'right again: the calendar, in the centre box',
    );
    twoFingerSwipe(menuSwitch, fingers);
    await Scripting.sleep(300);
    assert(calendar.isOpen, 'a short swipe switches nothing');
    twoFingerSwipe(menuSwitch, 0, 8);
    await Scripting.sleep(300);
    assert(calendar.isOpen, 'a vertical swipe switches nothing');
    step('three fingers sideways switch workspaces under an open menu');
    const tracker = Main.wm._workspaceAnimation._swipeTracker;
    const modes = tracker._allowedModes;
    assert(modes & Shell.ActionMode.POPUP, 'workspace swipe allowed with a menu open');
    const {BEGIN, UPDATE, END} = Clutter.TouchpadGesturePhase;
    feature._forwardWorkspaceSwipe(swipeEvent(BEGIN, 0));
    for (let i = 0; i < 5; i++) feature._forwardWorkspaceSwipe(swipeEvent(UPDATE, 1, 10));
    assert(Main.wm._workspaceAnimation._switchData, 'workspace swipe under way');
    assert(calendar.isOpen, 'menu open during the swipe');
    // The swipe holds its own grab now: the stage gets the rest.
    tracker._touchpadGesture._handleEvent(global.stage, swipeEvent(END, 0));
    await waitFor(() => !Main.wm._workspaceAnimation._switchData, 'swipe ended');
    assert(calendar.isOpen, 'menu still open after the swipe');
    assert(Main.actionMode === Shell.ActionMode.POPUP, 'the menu has its grab back');
    calendar.close();
    await waitFor(() => !calendar.isOpen, 'calendar closed');
    assert(
        !(tracker._allowedModes & Shell.ActionMode.POPUP),
        'workspace swipe modes restored once the menu closes',
    );

    step('disabled: no menu, but a swipe up still closes an open one');
    settings.set_string('topbar-swipe-menu', 'none');
    await waitFor(hidden, 'hidden before the pull', 3000);
    swipe(gesture, longPull);
    await Scripting.sleep(300);
    assert(!Main.panel.menuManager.activeMenu, 'disabled: no menu opened');
    Main.panel.toggleCalendar();
    await waitFor(() => calendar.isOpen, 'calendar opened by hand');
    swipe(rollUp, [-10, -300]);
    await waitFor(() => !calendar.isOpen, 'disabled: swipe up closes the calendar');
    settings.set_string('topbar-swipe-menu', 'system');

    swipe(gesture, [10, 300, 200], false);
    await waitFor(() => menu.isOpen, 'menu unrolling before the feature goes');

    feature.destroy();
    assert(!menu.actor.has_clip && rolls().length === 0, 'destroy drops the unroll');
    Main.panel.closeQuickSettings();
    await waitFor(() => !menu.isOpen, 'menu closed');
    feature = new TopBarFeature({name: 'topBarTest', settings, logger});
    feature.enable();
    await waitFor(hidden, 'test feature hid the panel again');

    settings.set_boolean('topbar-gesture-enabled', false);
    swipe(feature._gesture, [10, 300]);
    await Scripting.sleep(300);
    assert(hidden(), 'gesture off: swipe ignored');
    settings.set_boolean('topbar-gesture-enabled', true);

    step('autohide off: the bar stays, the extended swipe still opens the menu');
    settings.set_boolean('topbar-autohide', false);
    await assertDesktopRestored('autohide off');
    swipe(feature._gesture, longPull);
    await waitFor(
        () => menu.isOpen && !menu.actor.has_clip,
        'autohide off: menu unrolled',
    );
    swipe(feature._rollUpGesture, [-10, -300]);
    await waitFor(() => !menu.isOpen, 'autohide off: swipe up rolls it up');
    assert(shown(), 'autohide off: bar still shown');
    await pressKeys(kbd, [Clutter.KEY_Super_L, Clutter.KEY_z]);
    await Scripting.sleep(400);
    assert(shown() && !peek(), 'autohide off: shortcut leaves the bar alone');
    settings.set_boolean('topbar-autohide', true);
    await waitFor(hidden, 'autohide on: hidden again');
    await waitFor(() => workArea().y === primary().y, 'autohide on: strut removed');

    feature.destroy();
    await assertDesktopRestored('test feature destroyed');

    step('toggle the feature on and off repeatedly');
    for (let i = 0; i < 5; i++) {
        settings.set_boolean('topbar-enabled', true);
        await Scripting.sleep(i % 2 ? 0 : 50);
        settings.set_boolean('topbar-enabled', false);
    }
    settings.set_boolean('topbar-enabled', true);
    await waitFor(hidden, 'hidden after the toggle storm');

    step('disable / enable the whole extension');
    for (let i = 0; i < 3; i++) {
        Main.extensionManager.disableExtension(UUID);
        await waitFor(shown, 'extension disabled: panel back');
        await assertDesktopRestored(`extension disabled (${i})`);
        assert(!Main.wm._allowedKeybindings['topbar-shortcut'], 'keybinding removed');
        Main.extensionManager.enableExtension(UUID);
        await waitFor(hidden, 'extension enabled: hidden');
    }

    step('menus open on hover');
    settings.set_boolean('topbar-autohide', false);
    await waitFor(shown, 'panel shown without autohide');
    const mouse = pointer();
    const dateMenu = Main.panel.statusArea.dateMenu;
    const hoverDateMenu = async () => {
        mouse.notify_absolute_motion(now(), primary().x + 1, primary().y + 300);
        await Scripting.sleep(50);
        const [menuX, menuY] = dateMenu.get_transformed_position();
        mouse.notify_absolute_motion(
            now(),
            menuX + dateMenu.width / 2,
            menuY + dateMenu.height / 2,
        );
        await Scripting.sleep(20);
        mouse.notify_relative_motion(now(), 2, 0);
    };
    await hoverDateMenu();
    await waitFor(() => dateMenu.menu.isOpen, 'date menu opened by hover');
    dateMenu.menu.close();
    settings.set_boolean('topbar-hover-menus', false);
    await hoverDateMenu();
    await Scripting.sleep(400);
    assert(!dateMenu.menu.isOpen, 'no hover opening with the option off');
    settings.reset('topbar-hover-menus');
    settings.reset('topbar-autohide');
    mouse.notify_absolute_motion(now(), primary().x + 1, primary().y + 300);

    step('panel height: a percent of the theme height, restored when off');
    const themeHeight = Main.panel.height;
    // The theme sizes status icons in em: they follow the panel's font.
    const findIcon = actor =>
        actor instanceof St.Icon
            ? actor
            : actor.get_children().reduce((found, c) => found ?? findIcon(c), null);
    const icon = findIcon(Main.panel.statusArea.quickSettings);
    const iconSize = () => icon?.get_theme_node().get_length('icon-size') ?? 0;
    const themeIconSize = iconSize();
    const fontSize = () => Main.panel.get_theme_node().get_font().get_size();
    const themeFontSize = fontSize();
    settings.set_int('topbar-height', 200);
    await waitFor(
        () => Math.abs(Main.panel.height - 2 * themeHeight) <= 1,
        `twice the height (${Main.panel.height}, theme ${themeHeight})`,
    );
    assert(
        Math.abs(fontSize() - 2 * themeFontSize) <= themeFontSize / 50,
        `twice the font (${fontSize()}, theme ${themeFontSize})`,
    );
    assert(
        themeIconSize > 0 && iconSize() >= 1.9 * themeIconSize,
        `icons grow (${iconSize()}, theme ${themeIconSize})`,
    );
    settings.set_int('topbar-height', 150);
    await waitFor(
        () => Math.abs(Main.panel.height - 1.5 * themeHeight) <= 1,
        `one and a half (${Main.panel.height})`,
    );
    settings.set_boolean('topbar-enabled', false);
    await waitFor(() => Main.panel.height === themeHeight, 'feature off: theme height');
    assert(!Main.panel.style, 'no style left');
    settings.set_boolean('topbar-enabled', true);
    await waitFor(
        () => Math.abs(Main.panel.height - 1.5 * themeHeight) <= 1,
        'feature on: height back',
    );
    settings.reset('topbar-height');
    await waitFor(() => Main.panel.height === themeHeight, 'reset: theme height');
    assert(fontSize() === themeFontSize, 'reset: theme font');

    step('clicking the clock runs topbar-clock-click');
    settings.set_boolean('topbar-autohide', false);
    await waitFor(shown, 'panel shown');
    const clock = Main.panel.statusArea.dateMenu;
    const clockPtr = pointer();
    const clickClock = async () => {
        const [cx, cy] = clock.get_transformed_position();
        const [w, h] = clock.get_transformed_size();
        clockPtr.notify_absolute_motion(now(), cx + w / 2, cy + h / 2);
        clockPtr.notify_button(
            now(),
            Clutter.BUTTON_PRIMARY,
            Clutter.ButtonState.PRESSED,
        );
        await Scripting.sleep(50);
        clockPtr.notify_button(
            now(),
            Clutter.BUTTON_PRIMARY,
            Clutter.ButtonState.RELEASED,
        );
        await Scripting.sleep(300);
    };
    const away = () => clockPtr.notify_absolute_motion(now(), 640, 600);
    settings.set_boolean('topbar-hover-menus', false);
    await clickClock();
    settings.set_boolean('topbar-hover-menus', true);
    await clickClock();
    assert(clock.menu.isOpen, 'calendar: open after click and hover');
    await clickClock();
    assert(clock.menu.isOpen, 'calendar: a second click keeps it open');
    clock.menu.close();
    away();
    settings.set_string('topbar-clock-click', 'overview');
    await clickClock();
    await waitFor(() => Main.overview.visible, 'overview: shown');
    assert(!clock.menu.isOpen, 'overview: calendar closed');
    away();
    Main.overview.hide();
    await waitFor(
        () => !Main.overview.visible && !Main.overview.animationInProgress,
        'overview hidden',
    );
    settings.set_boolean('topbar-hover-menus', false);
    settings.set_string('topbar-clock-click', 'nothing');
    await clickClock();
    assert(clock.menu.isOpen, 'hover off: the shell click opens the calendar');
    clock.menu.close();
    away();
    settings.reset('topbar-hover-menus');
    settings.reset('topbar-clock-click');
    settings.reset('topbar-autohide');

    settings.set_boolean('topbar-enabled', false);
    await waitFor(shown, 'final: feature off');
    await assertDesktopRestored('final');
    assert(
        PopupMenu.PopupMenu.prototype.open === originalOpen,
        'PopupMenu.open restored',
    );
    step('ALL PASSED');
}

export function finish() {}
