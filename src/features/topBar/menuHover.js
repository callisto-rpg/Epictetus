// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {SignalTracker} from '../../core/signalTracker.js';

/** Hover time before a menu opens, so crossing the bar opens nothing. */
const OPEN_DELAY_MS = 150;

/**
 * Opens a top bar menu when its button is hovered: the shell's own menus
 * and those other extensions add. Once one is open the shell itself
 * switches menus as the pointer moves along the bar.
 */
export class MenuHover {
    #panelSignals = new SignalTracker();
    #timeoutId = 0;
    /** @type {Set<any>} the PanelMenu.Buttons followed */
    #buttons = new Set();
    /** Where the pointer entered the hovered button. */
    #entered = '';
    /** @type {Clutter.ClickGesture | null} replaces the clock's own */
    #clockClick = null;

    /** @param {import('gi://Gio').default.Settings} settings */
    constructor(settings) {
        this.#takeClockClick(settings);
        for (const box of [
            Main.panel._leftBox,
            Main.panel._centerBox,
            Main.panel._rightBox,
        ]) {
            this.#panelSignals.connect(box, 'child-added', () => this.#sync());
            this.#panelSignals.connect(box, 'child-removed', () => this.#sync());
        }
        this.#sync();
    }

    #sync() {
        for (const button of Object.values(Main.panel.statusArea)) {
            if (this.#buttons.has(button)) continue;
            // Buttons without a menu, like Activities, have a dummy one.
            if (!(button?.menu instanceof PopupMenu.PopupMenu)) continue;
            this.#buttons.add(button);
            // An autohidden bar slides in under a still pointer: wait
            // for the pointer to move on the button.
            button.connectObject(
                'enter-event',
                () => {
                    this.#cancel();
                    this.#entered = global.get_pointer().slice(0, 2).join();
                },
                'motion-event',
                () => {
                    const at = global.get_pointer().slice(0, 2).join();
                    if (at !== this.#entered && !this.#timeoutId) this.#queueOpen(button);
                },
                'leave-event',
                () => this.#cancel(),
                'destroy',
                () => {
                    this.#cancel();
                    this.#buttons.delete(button);
                },
                this,
            );
        }
    }

    #disconnectButtons() {
        for (const button of this.#buttons) button.disconnectObject(this);
        this.#buttons.clear();
    }

    /** @param {any} button - a PanelMenu.Button */
    #queueOpen(button) {
        if (Main.panel.menuManager.activeMenu) return;
        this.#timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, OPEN_DELAY_MS, () => {
            this.#timeoutId = 0;
            if (button.reactive && button.mapped && !Main.panel.menuManager.activeMenu)
                button.menu.open();
            return GLib.SOURCE_REMOVE;
        });
    }

    #cancel() {
        if (this.#timeoutId) GLib.source_remove(this.#timeoutId);
        this.#timeoutId = 0;
    }

    /**
     * The calendar opens on hover, so the clock's own click would close
     * it again: a click does topbar-clock-click instead.
     *
     * @param {import('gi://Gio').default.Settings} settings
     */
    #takeClockClick(settings) {
        const dateMenu = Main.panel.statusArea.dateMenu;
        if (!dateMenu?._clickGesture) return;
        const run = () => {
            this.#cancel();
            const action = settings.get_string('topbar-clock-click');
            if (action === 'calendar') {
                dateMenu.menu.open();
                return;
            }
            if (action === 'nothing') return;
            dateMenu.menu.close();
            if (action === 'overview') {
                Main.overview.toggle();
            } else {
                const id = settings.get_string('topbar-clock-app');
                if (id) Shell.AppSystem.get_default().lookup_app(id)?.activate();
            }
        };
        dateMenu._clickGesture.enabled = false;
        this.#clockClick = new Clutter.ClickGesture({recognize_on_press: true});
        this.#clockClick.connect('recognize', run);
        dateMenu.add_action(this.#clockClick);

        // The open calendar holds a grab and its manager closes it on any
        // press outside, the clock included. Re-adding the menu puts the
        // manager's handler after ours, which takes presses on the clock.
        const manager = Main.panel.menuManager;
        const menu = dateMenu.menu;
        menu.close();
        const position = manager._menus.indexOf(menu);
        manager.removeMenu(menu);
        menu.actor.connectObject(
            'captured-event',
            (_actor, event) => {
                const type = event.type();
                if (
                    type !== Clutter.EventType.BUTTON_PRESS &&
                    type !== Clutter.EventType.TOUCH_BEGIN
                )
                    return Clutter.EVENT_PROPAGATE;
                if (!dateMenu.contains(global.stage.get_event_actor(event)))
                    return Clutter.EVENT_PROPAGATE;
                run();
                return Clutter.EVENT_STOP;
            },
            this,
        );
        if (position >= 0) manager.addMenu(menu, position);
    }

    #restoreClockClick() {
        if (!this.#clockClick) return;
        const dateMenu = Main.panel.statusArea.dateMenu;
        dateMenu?.menu.actor.disconnectObject(this);
        dateMenu?.remove_action(this.#clockClick);
        if (dateMenu?._clickGesture) dateMenu._clickGesture.enabled = true;
        this.#clockClick = null;
    }

    destroy() {
        this.#restoreClockClick();
        this.#cancel();
        this.#disconnectButtons();
        this.#panelSignals.disconnectAll();
    }
}
