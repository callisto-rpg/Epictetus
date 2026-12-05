// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import GLib from 'gi://GLib';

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

    constructor() {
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

    destroy() {
        this.#cancel();
        this.#disconnectButtons();
        this.#panelSignals.disconnectAll();
    }
}
