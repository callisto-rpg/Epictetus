// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Top bar: hidden on the desktop, shown in the overview (uncovered by the
 * shrinking workspace), and revealed on demand by a three-finger swipe down,
 * a keyboard shortcut or pressure against the top edge. A revealed bar hides
 * again after a delay. Pulling the swipe three times as far opens Quick
 * Settings.
 *
 * Sources: Hide Top Bar (see panelController.js and CREDITS.md).
 */

import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../../core/feature.js';
import {PanelController} from './panelController.js';
import {PressureEdge} from '../../core/pressureEdge.js';
import {SWIPE_DISTANCE, SwipeDownGesture} from './swipeDownGesture.js';

const SHORTCUT_KEY = 'topbar-shortcut';
/** Swipe progress (in panel reveals) that opens Quick Settings. */
const MENU_PROGRESS = 3;
/** Release at or past this progress keeps the panel shown. */
const OPEN_PROGRESS = 0.5;

export default class TopBarFeature extends Feature {
    /** @type {PanelController | null} */
    _panel = null;
    /** @type {SwipeDownGesture | null} */
    _gesture = null;
    /** @type {PressureEdge | null} */
    _pressureEdge = null;
    /** @type {Gio.Settings | null} */
    _touchpadSettings = null;
    _shortcutBound = false;
    _dragStart = 0;
    _dragProgress = 0;
    _menuOpened = false;

    enable() {
        this._panel = new PanelController(this.settings.get_double('topbar-hide-delay'));
        this._panel.start();

        this._touchpadSettings = new Gio.Settings({
            schema_id: 'org.gnome.desktop.peripherals.touchpad',
        });
        this._gesture = new SwipeDownGesture({
            canBegin: () =>
                this.settings.get_boolean('topbar-gesture-enabled') && this._canReveal(),
            naturalScroll: () => this._touchpadSettings.get_boolean('natural-scroll'),
            onBegin: () => this._onSwipeBegin(),
            onUpdate: distance => this._onSwipeUpdate(distance),
            onEnd: () => this._onSwipeEnd(),
        });
        this.signals.connect(global.stage, 'captured-event::touchpad', (_stage, event) =>
            this._gesture.handleEvent(event),
        );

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

        this.onSettingsChanged(['topbar-hide-delay'], () => {
            this._panel.hideDelay = this.settings.get_double('topbar-hide-delay');
        });
        this.debug('enabled');
    }

    disable() {
        this._unbindShortcut();
        this._pressureEdge?.destroy();
        this._panel?.destroy();
        this._pressureEdge = null;
        this._panel = null;
        this._gesture = null;
        this._touchpadSettings = null;
        this.debug('disabled');
    }

    /** @returns {boolean} */
    _canReveal() {
        return (
            this._panel.canReveal &&
            Main.actionMode === Shell.ActionMode.NORMAL &&
            !Main.layoutManager.primaryMonitor?.inFullscreen
        );
    }

    /** @param {string} trigger - for the debug log */
    _reveal(trigger) {
        this.debug(`reveal (${trigger})`);
        this._panel.reveal();
    }

    _onSwipeBegin() {
        this._dragStart = this._panel.beginDrag();
        this._dragProgress = this._dragStart;
        this._menuOpened = false;
    }

    /** @param {number} distance */
    _onSwipeUpdate(distance) {
        if (this._menuOpened) return;
        this._dragProgress = Math.clamp(
            this._dragStart + distance / SWIPE_DISTANCE,
            0,
            MENU_PROGRESS,
        );
        this._panel.drag(this._dragProgress);
        if (this._dragProgress >= MENU_PROGRESS) {
            this._menuOpened = true;
            this.debug('swipe: quick settings');
            this._panel.reveal();
            this._panel.openQuickSettings();
        }
    }

    _onSwipeEnd() {
        if (this._menuOpened) return;
        if (this._dragProgress >= OPEN_PROGRESS) this._reveal('swipe');
        else this._panel.conceal();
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
                if (!this._canReveal()) return;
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
