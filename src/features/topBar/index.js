// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Top bar: hidden on the desktop, shown in the overview (uncovered by the
 * shrinking workspace), and revealed on demand by a three-finger swipe down,
 * a keyboard shortcut or pressure against the top edge. A revealed bar hides
 * again after a delay. Pulling on past the revealed bar unrolls a menu
 * (topbar-swipe-menu) under the finger; a three-finger swipe up rolls any
 * open top bar menu back up, and a two-finger swipe left or right opens
 * the next top bar menu that way, while three fingers sideways still switch
 * workspaces under it. With topbar-autohide off the bar stays shown
 * and in place, and the swipe goes straight to the menu.
 *
 * Sources: Hide Top Bar (see panelController.js and CREDITS.md).
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {Feature} from '../../core/feature.js';
import {MenuHover} from './menuHover.js';
import {MenuSwitchGesture} from './menuSwitchGesture.js';
import {MenuUnroll} from './menuUnroll.js';
import {PanelController} from './panelController.js';
import {PressureEdge} from '../../core/pressureEdge.js';
import {SignalTracker} from '../../core/signalTracker.js';
import {SWIPE_DISTANCE, VerticalSwipeGesture} from './verticalSwipeGesture.js';

const SHORTCUT_KEY = 'topbar-shortcut';
/**
 * Swipe progress (in panel reveals) where Quick Settings starts to unroll,
 * a little past the full bar so a generous reveal doesn't open it.
 */
const MENU_START = 1.2;
/** Swipe progress from rolled up to fully unrolled. */
const MENU_SPAN = 1.3;
/** Release at or past this unroll keeps the menu open. */
const MENU_KEEP = 0.5;
/** Release at or past this progress keeps the panel shown. */
const OPEN_PROGRESS = 0.5;
/** topbar-swipe-menu value → Main.panel.statusArea role. */
const SWIPE_MENUS = Object.freeze({
    applications: 'epictetus-applications',
    places: 'epictetus-places',
    calendar: 'dateMenu',
    system: 'quickSettings',
});

export default class TopBarFeature extends Feature {
    /** @type {PanelController | null} */
    _panel = null;
    /** @type {VerticalSwipeGesture | null} */
    _gesture = null;
    /** @type {VerticalSwipeGesture | null} rolls up the open Quick Settings */
    _rollUpGesture = null;
    /** @type {MenuSwitchGesture | null} opens the next menu left or right */
    _switchGesture = null;
    /** The workspace swipe's own allowed modes, while menus extend them. */
    _workspaceModes = /** @type {number | null} */ (null);
    /** @type {PressureEdge | null} */
    _pressureEdge = null;
    /** @type {Gio.Settings | null} */
    _touchpadSettings = null;
    _shortcutBound = false;
    _dragStart = 0;
    _dragProgress = 0;
    _menuTried = false;
    /** @type {MenuUnroll | null} */
    _unroll = null;
    /** Touchpad events go to the menu's grab while it unrolls. */
    _menuEvents = new SignalTracker();
    /** The open top bar menu's touchpad events, for the roll-up. */
    _rollUpEvents = new SignalTracker();
    /** @type {PopupMenu.PopupMenu | null} the menu the roll-up follows */
    _rollUpMenu = null;
    /** @type {InjectionManager | null} */
    _injections = null;
    /** @type {MenuHover | null} */
    _menuHover = null;
    /** Main.panel.style holds our height. */
    _heightSet = false;

    enable() {
        this.onSettingsChanged(['topbar-autohide'], () => this._syncAutohide());
        this._syncAutohide();

        this._touchpadSettings = new Gio.Settings({
            schema_id: 'org.gnome.desktop.peripherals.touchpad',
        });
        const naturalScroll = () => this._touchpadSettings.get_boolean('natural-scroll');
        this._gesture = new VerticalSwipeGesture({
            canBegin: () =>
                this.settings.get_boolean('topbar-gesture-enabled') && this._canReveal(),
            naturalScroll,
            onBegin: () => this._onSwipeBegin(),
            onUpdate: distance => this._onSwipeUpdate(distance),
            onEnd: () => this._onSwipeEnd(),
        });
        this.signals.connect(global.stage, 'captured-event::touchpad', (_stage, event) =>
            this._gesture.handleEvent(event),
        );

        this._rollUpGesture = new VerticalSwipeGesture({
            up: true,
            canBegin: () =>
                this.settings.get_boolean('topbar-gesture-enabled') &&
                !!this._rollUpMenu?.isOpen &&
                !this._unroll?.active,
            naturalScroll,
            onBegin: () => this._onRollUpBegin(this._rollUpMenu),
            onUpdate: distance => {
                if (this._unroll?.active)
                    this._unroll.progress = 1 - distance / (SWIPE_DISTANCE * MENU_SPAN);
            },
            onEnd: () => this._onRollUpEnd(),
        });
        this._switchGesture = new MenuSwitchGesture({
            canBegin: () =>
                this.settings.get_boolean('topbar-gesture-enabled') &&
                !!this._rollUpMenu?.isOpen &&
                !this._unroll?.active,
            naturalScroll,
            onSwipe: direction => this._switchMenu(direction),
        });
        // An open menu's modal grab sends it the touchpad events, and
        // nothing signals which menu opens: follow PopupMenu.open().
        this._injections = new InjectionManager();
        const feature = this;
        this._injections.overrideMethod(
            PopupMenu.PopupMenu.prototype,
            'open',
            original =>
                /**
                 * @this {PopupMenu.PopupMenu}
                 * @param {...any} args
                 */
                function (...args) {
                    original.apply(this, args);
                    feature._followOpenMenu(this);
                },
        );
        this._followOpenMenu(Main.panel.menuManager.activeMenu);

        this._pressureEdge = new PressureEdge(St.Side.TOP, () => {
            if (this._canReveal()) this._reveal('pressure');
        });
        this.signals.connect(Main.layoutManager, 'monitors-changed', () =>
            this._syncPressureEdge(),
        );
        this.signals.connect(Main.layoutManager.panelBox, 'notify::height', () =>
            this._syncPressureEdge(),
        );
        this.onSettingsChanged(
            ['topbar-pressure-enabled', 'topbar-pressure-threshold'],
            () => this._syncPressureEdge(),
        );
        this._syncPressureEdge();

        this.onSettingsChanged(['topbar-shortcut-enabled'], () => this._syncShortcut());
        this._syncShortcut();

        this.onSettingsChanged(['topbar-hide-workspace-switcher'], () =>
            this._syncWorkspaceSwitcher(),
        );
        this._syncWorkspaceSwitcher();

        this.onSettingsChanged(['topbar-hover-menus'], () => this._syncMenuHover());
        this._syncMenuHover();

        this.onSettingsChanged(['topbar-height'], () => this._syncHeight());
        // The theme's height is in em: follow theme and font changes.
        this.signals.connect(St.ThemeContext.get_for_stage(global.stage), 'changed', () =>
            this._syncHeight(),
        );
        this._syncHeight();

        this.onSettingsChanged(['topbar-hide-delay'], () => {
            if (this._panel)
                this._panel.hideDelay = this.settings.get_double('topbar-hide-delay');
        });
        this.debug('enabled');
    }

    disable() {
        if (this._heightSet) Main.panel.style = null;
        this._heightSet = false;
        this._menuHover?.destroy();
        this._menuHover = null;
        this._workspaceSwitcher()?.show();
        this._injections?.clear();
        this._injections = null;
        this._rollUpEvents.disconnectAll();
        this._rollUpMenu = null;
        this._allowWorkspaceSwipe(false);
        this._menuEvents.disconnectAll();
        this._unroll?.destroy();
        this._unroll = null;
        this._unbindShortcut();
        this._pressureEdge?.destroy();
        this._panel?.destroy();
        this._pressureEdge = null;
        this._panel = null;
        this._gesture = null;
        this._rollUpGesture = null;
        this._switchGesture = null;
        this._touchpadSettings = null;
        this.debug('disabled');
    }

    /** @returns {St.Bin | undefined} the Activities button's container */
    _workspaceSwitcher() {
        return Main.panel.statusArea.activities?.container;
    }

    _syncWorkspaceSwitcher() {
        const hide = this.settings.get_boolean('topbar-hide-workspace-switcher');
        const switcher = this._workspaceSwitcher();
        if (switcher) switcher.visible = !hide;
    }

    /**
     * Scales the theme's panel height and font by topbar-height percent. The
     * theme sizes the panel's labels, icons and workspace dots in em, so they
     * grow with the font.
     */
    _syncHeight() {
        const scale = this.settings.get_int('topbar-height') / 100;
        if (this._heightSet) Main.panel.style = null;
        this._heightSet = false;
        if (scale === 1) return;
        const node = Main.panel.get_theme_node();
        const height = node.get_height();
        if (height <= 0) return;
        const font = node.get_font();
        const size = (font.get_size() / Pango.SCALE) * scale;
        const unit = font.get_size_is_absolute() ? 'px' : 'pt';
        Main.panel.style =
            `height: ${Math.round(height * scale)}px; ` +
            `font-size: ${size.toFixed(2)}${unit};`;
        this._heightSet = true;
    }

    _syncMenuHover() {
        const hover = this.settings.get_boolean('topbar-hover-menus');
        if (hover && !this._menuHover) {
            this._menuHover = new MenuHover(this.settings);
        } else if (!hover && this._menuHover) {
            this._menuHover.destroy();
            this._menuHover = null;
        }
    }

    _syncAutohide() {
        const autohide = this.settings.get_boolean('topbar-autohide');
        if (autohide && !this._panel) {
            this._panel = new PanelController(
                this.settings.get_double('topbar-hide-delay'),
            );
            this._panel.start();
        } else if (!autohide && this._panel) {
            this._panel.destroy();
            this._panel = null;
        }
    }

    /** @returns {boolean} a swipe, the shortcut or pressure can act */
    _canReveal() {
        return (
            (this._panel ? this._panel.canReveal : !Main.overview.visible) &&
            Main.actionMode === Shell.ActionMode.NORMAL &&
            !Main.layoutManager.primaryMonitor?.inFullscreen
        );
    }

    /** @param {string} trigger - for the debug log */
    _reveal(trigger) {
        if (!this._panel) return;
        this.debug(`reveal (${trigger})`);
        this._panel.reveal();
    }

    _onSwipeBegin() {
        // A bar that stays shown is fully revealed.
        this._dragStart = this._panel?.beginDrag() ?? 1;
        this._dragProgress = this._dragStart;
        this._menuTried = false;
    }

    /** @param {number} distance */
    _onSwipeUpdate(distance) {
        this._dragProgress = Math.clamp(
            this._dragStart + distance / SWIPE_DISTANCE,
            0,
            MENU_START + MENU_SPAN,
        );
        this._panel?.drag(this._dragProgress);

        const unroll = (this._dragProgress - MENU_START) / MENU_SPAN;
        if (unroll > 0 && !this._menuTried) this._openMenu();
        if (this._unroll?.active) this._unroll.progress = unroll;
    }

    _onSwipeEnd() {
        this._menuEvents.disconnectAll();
        if (this._unroll?.active && this._unroll.progress >= MENU_KEEP) {
            this.debug('swipe: unrolled menu');
            this._unroll.unroll();
            this._panel?.reveal();
            return;
        }
        if (this._unroll?.active) this._unroll.rollUp();
        if (this._dragProgress >= OPEN_PROGRESS) this._reveal('swipe');
        else this._panel?.conceal();
    }

    /** @param {import('resource:///org/gnome/shell/ui/popupMenu.js').PopupMenu} menu */
    _onRollUpBegin(menu) {
        this._unroll?.destroy();
        this._unroll = new MenuUnroll(menu);
        if (!this._unroll.hold()) this._unroll = null;
    }

    _onRollUpEnd() {
        if (!this._unroll?.active) return;
        if (this._unroll.progress < MENU_KEEP) {
            this.debug('swipe: roll up menu');
            this._unroll.rollUp();
        } else {
            this._unroll.unroll();
        }
    }

    /**
     * Let the roll-up take the touchpad events of `menu` while it is the
     * open top bar menu.
     *
     * @param {PopupMenu.PopupMenu | null} menu
     */
    _followOpenMenu(menu) {
        if (!menu?.isOpen || menu === this._rollUpMenu) return;
        if (Main.panel.menuManager.activeMenu !== menu) return;
        this._rollUpEvents.disconnectAll();
        this._rollUpMenu = menu;
        this._allowWorkspaceSwipe(true);
        this._rollUpEvents.connect(
            menu.actor,
            'captured-event::touchpad',
            (_actor, event) =>
                this._rollUpGesture.handleEvent(event) ||
                this._forwardWorkspaceSwipe(event),
        );
        this._rollUpEvents.connect(
            menu.actor,
            'captured-event::scroll',
            (_actor, event) => this._switchGesture.handleEvent(event),
        );
        this._rollUpEvents.connect(menu, 'open-state-changed', (_menu, open) => {
            if (open) return;
            this._rollUpEvents.disconnectAll();
            this._rollUpMenu = null;
            this._allowWorkspaceSwipe(false);
        });
        this._rollUpEvents.connect(menu.actor, 'destroy', () => {
            this._rollUpEvents.disconnectAll();
            this._rollUpMenu = null;
            this._allowWorkspaceSwipe(false);
        });
    }

    /**
     * The shell's workspace swipe only runs in the NORMAL action mode, from
     * touchpad events on the stage. An open menu's grab gives it the events
     * and the POPUP mode: let the swipe run in that mode too, and pass it the
     * menu's events. Once the swipe begins it grabs the stage itself (NORMAL
     * mode, its own events) and the menu stays open under it.
     *
     * @param {boolean} allow
     */
    _allowWorkspaceSwipe(allow) {
        const tracker = workspaceSwipeTracker();
        if (allow && this._workspaceModes === null) {
            this._workspaceModes = tracker._allowedModes;
            const modes = tracker._allowedModes | Shell.ActionMode.POPUP;
            tracker._allowedModes = tracker._touchpadGesture._allowedModes = modes;
        } else if (!allow && this._workspaceModes !== null) {
            tracker._allowedModes = tracker._touchpadGesture._allowedModes =
                this._workspaceModes;
            this._workspaceModes = null;
        }
    }

    /**
     * @param {Clutter.Event} event - from the open menu
     * @returns {boolean} whether the workspace swipe took it
     */
    _forwardWorkspaceSwipe(event) {
        if (Main.actionMode !== Shell.ActionMode.POPUP) return Clutter.EVENT_PROPAGATE;
        return workspaceSwipeTracker()._touchpadGesture._handleEvent(global.stage, event);
    }

    /**
     * Opens the next shown top bar menu left (-1) or right (1) of the open one,
     * the way the shell switches menus when the pointer moves to another button.
     *
     * @param {-1 | 1} direction
     */
    _switchMenu(direction) {
        const menus = topBarMenus();
        const index = menus.indexOf(this._rollUpMenu);
        const next = index < 0 ? null : menus[index + direction];
        if (next) next.open(BoxPointer.PopupAnimation.FADE);
    }

    /** @returns {PopupMenu.PopupMenu | null} the menu the swipe unrolls */
    _swipeMenu() {
        const role = SWIPE_MENUS[this.settings.get_string('topbar-swipe-menu')];
        const menu = role && Main.panel.statusArea[role]?.menu;
        // An Epictetus button set to an action has a dummy menu.
        return menu instanceof PopupMenu.PopupMenu ? menu : null;
    }

    _openMenu() {
        this._menuTried = true;
        const menu = this._swipeMenu();
        if (!menu) return;
        this._unroll?.destroy();
        this._unroll = new MenuUnroll(menu);
        if (!this._unroll.open()) {
            this._unroll = null;
            return;
        }
        // The menu's modal grab keeps the rest of the swipe from the stage.
        this._menuEvents.connect(
            menu.actor,
            'captured-event::touchpad',
            (_actor, event) => this._gesture.handleEvent(event),
        );
    }

    _syncPressureEdge() {
        if (this.settings.get_boolean('topbar-pressure-enabled'))
            this._pressureEdge.update(this.settings.get_int('topbar-pressure-threshold'));
        else this._pressureEdge.destroy();
    }

    _syncShortcut() {
        this._unbindShortcut();
        if (!this.settings.get_boolean('topbar-shortcut-enabled')) return;
        Main.wm.addKeybinding(
            SHORTCUT_KEY,
            this.settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL,
            () => {
                if (!this._canReveal() || !this._panel) return;
                this.debug('shortcut');
                this._panel.toggle();
            },
        );
        this._shortcutBound = true;
    }

    _unbindShortcut() {
        if (this._shortcutBound) Main.wm.removeKeybinding(SHORTCUT_KEY);
        this._shortcutBound = false;
    }
}

/** @returns {any} the shell's three-finger workspace swipe */
function workspaceSwipeTracker() {
    return Main.wm._workspaceAnimation._swipeTracker;
}

/** @returns {PopupMenu.PopupMenu[]} the shown top bar buttons' menus, left to right */
function topBarMenus() {
    const panel = Main.panel;
    const buttons = Object.values(panel.statusArea);
    return [panel._leftBox, panel._centerBox, panel._rightBox]
        .flatMap(box => box.get_children())
        .filter(container => container.visible)
        .map(container => buttons.find(b => b.container === container))
        .filter(button => button?.visible && button.menu instanceof PopupMenu.PopupMenu)
        .map(button => button.menu);
}
