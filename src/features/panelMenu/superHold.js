// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

/** How long Super is held alone before it counts, so a tap still opens the overview. */
const HOLD_DELAY_MS = 500;

const {SHIFT_MASK, CONTROL_MASK, MOD1_MASK, MOD4_MASK, MOD5_MASK} = Clutter.ModifierType;
const KEY_MODIFIERS = SHIFT_MASK | CONTROL_MASK | MOD1_MASK | MOD4_MASK | MOD5_MASK;
const {BUTTON1_MASK, BUTTON2_MASK, BUTTON3_MASK} = Clutter.ModifierType;
const BUTTONS = BUTTON1_MASK | BUTTON2_MASK | BUTTON3_MASK;

/**
 * Tells when Super is held down alone. Windows keep the keyboard, so the
 * shell sees no key events: the keymap's state-changed follows modifier
 * presses, and any shell shortcut (Super+1, Super+Left…) or window drag
 * started in the meantime cancels the hold.
 */
export class SuperHold {
    #signals = new SignalTracker();
    #timeoutId = 0;
    #held = false;
    /** The overlay key's next activation ends a hold. */
    #swallowOverlay = false;
    #onHold;
    #onRelease;

    /**
     * @param {object} handlers
     * @param {() => void} handlers.onHold - Super has been held alone a while
     * @param {() => void} handlers.onRelease - Super released after onHold
     */
    constructor({onHold, onRelease}) {
        this.#onHold = onHold;
        this.#onRelease = onRelease;
        const keymap = Clutter.get_default_backend().get_default_seat().get_keymap();
        this.#signals.connect(keymap, 'state-changed', () => this.#sync());
        // Runs after the shell's own filter, only for bindings it lets
        // through. Releasing Super after a hold isn't a tap: no overview.
        this.#signals.connect(
            global.window_manager,
            'filter-keybinding',
            (_wm, binding) => {
                this.#cancel();
                if (binding.get_name() !== 'overlay-key' || !this.#swallowOverlay)
                    return false;
                this.#swallowOverlay = false;
                return true;
            },
        );
        this.#signals.connect(global.display, 'grab-op-begin', () => this.#cancel());
    }

    destroy() {
        this.#cancel();
        this.#signals.disconnectAll();
    }

    /** @returns {boolean} only Super is down, with no pointer button */
    #superAlone() {
        const mods = global.get_pointer()[2];
        return (mods & KEY_MODIFIERS) === MOD4_MASK && !(mods & BUTTONS);
    }

    #sync() {
        const mods = global.get_pointer()[2];
        if (!(mods & MOD4_MASK)) {
            this.#cancel();
            if (this.#held) {
                this.#held = false;
                this.#onRelease();
            }
        } else if (!this.#superAlone()) {
            this.#cancel();
        } else if (!this.#held && !this.#timeoutId) {
            this.#swallowOverlay = false;
            this.#timeoutId = GLib.timeout_add(
                GLib.PRIORITY_DEFAULT,
                HOLD_DELAY_MS,
                () => {
                    this.#timeoutId = 0;
                    const modes = Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW;
                    if (this.#superAlone() && Main.actionMode & modes) {
                        this.#held = true;
                        this.#swallowOverlay = true;
                        this.#onHold();
                    }
                    return GLib.SOURCE_REMOVE;
                },
            );
        }
    }

    #cancel() {
        if (this.#timeoutId) GLib.source_remove(this.#timeoutId);
        this.#timeoutId = 0;
    }
}
