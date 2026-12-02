// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Super+Tab in the dock: the dock expands to the apps of every workspace and
 * a selection moves over its icons. Tab and the arrow keys move it, Shift
 * goes back; releasing the modifier, Enter or a click switches to the
 * selected app, Escape or a click outside cancels. Like the shell's
 * SwitcherPopup, it holds a modal grab while the modifier is down.
 */

import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

const FORWARD = Object.freeze([Clutter.KEY_Tab, Clutter.KEY_Right]);
const BACKWARD = Object.freeze([Clutter.KEY_ISO_Left_Tab, Clutter.KEY_Left]);
const ACTIVATE = Object.freeze([
    Clutter.KEY_Return,
    Clutter.KEY_KP_Enter,
    Clutter.KEY_ISO_Enter,
    Clutter.KEY_space,
]);

/**
 * @param {number} mask - a keybinding's modifiers
 * @returns {number} its highest modifier, the one held while switching
 */
function primaryModifier(mask) {
    let primary = 0;
    for (let bit = 1; bit && bit <= mask; bit <<= 1) if (mask & bit) primary = bit;
    return primary;
}

export class DockSwitcher {
    #signals = new SignalTracker();
    /** @type {import('./dock.js').Dock} */
    #dock;
    /** @type {Clutter.Grab | null} */
    #grab = null;
    #modifier;
    /** @type {import('gi://Shell').default.App | null} */
    #selected = null;
    /** @type {() => void} */
    #onEnd;
    #ended = false;

    /**
     * @param {import('./dock.js').Dock} dock
     * @param {object} params
     * @param {boolean} params.backward - starts from the app before the focused one
     * @param {number} params.mask - the keybinding's modifiers
     * @param {() => void} params.onEnd
     */
    constructor(dock, {backward, mask, onEnd}) {
        this.#dock = dock;
        this.#modifier = primaryModifier(mask);
        this.#onEnd = onEnd;

        dock.setExpanded(true);
        const {actor} = dock;
        this.#grab = Main.pushModal(actor);
        actor.grab_key_focus();
        this.#signals.connect(actor, 'key-press-event', (_a, event) =>
            this.#onKeyPress(event),
        );
        this.#signals.connect(actor, 'key-release-event', () => this.#onKeyRelease());
        this.#signals.connect(actor, 'captured-event', (_a, event) =>
            this.#onCaptured(event),
        );
        for (const signal of ['notify::allocation', 'transitions-completed'])
            this.#signals.connect(actor, signal, () => this.#showLabel());

        const focused = global.display.focus_window;
        const apps = this.#apps;
        const start = apps.findIndex(
            ({app}) => focused && app.get_windows().includes(focused),
        );
        if (start < 0) this.#select(backward ? apps.length - 1 : 0);
        else this.#select(start + (backward ? -1 : 1));

        // The modifier may be up before the grab, which then never hears it.
        this.#onKeyRelease();
    }

    /** @returns {boolean} ended, or never started: no app to switch to */
    get ended() {
        return this.#ended;
    }

    /** @returns {{app: import('gi://Shell').default.App, item: any}[]} */
    get #apps() {
        return this.#dock.destroyed ? [] : this.#dock.appItems;
    }

    /** @param {number} index - wraps around */
    #select(index) {
        const apps = this.#apps;
        if (!apps.length) {
            this.#end(false);
            return;
        }
        const n = apps.length;
        const next = apps[((index % n) + n) % n].app;
        if (next === this.#selected) return;
        this.#setHighlight(false);
        this.#selected = next;
        this.#setHighlight(true);
    }

    /** @param {number} step */
    #move(step) {
        const index = this.#apps.findIndex(({app}) => app === this.#selected);
        this.#select(index < 0 ? 0 : index + step);
    }

    /** @returns {any} the selected app's DashItemContainer */
    get #selectedItem() {
        return this.#apps.find(({app}) => app === this.#selected)?.item ?? null;
    }

    /** @param {boolean} on */
    #setHighlight(on) {
        const item = this.#selectedItem;
        if (!item) return;
        if (on) {
            item.child.add_style_pseudo_class('selected');
            this.#showLabel();
        } else {
            item.child.remove_style_pseudo_class('selected');
            item.hideLabel();
        }
    }

    /**
     * The label is placed from the item's position on screen: not before
     * the item has one, as the dock's new items grow in when it expands,
     * nor while a hidden dock slides in.
     */
    #showLabel() {
        const item = this.#selectedItem;
        if (!item || item.label.visible) return;
        if (
            item.has_allocation() &&
            !item.get_transition('scale-x') &&
            !this.#dock.actor.get_transition('translation-y')
        )
            item.showLabel();
    }

    /**
     * @param {Clutter.Event} event
     * @returns {boolean}
     */
    #onKeyPress(event) {
        const key = event.get_key_symbol();
        const shift = (event.get_state() & Clutter.ModifierType.SHIFT_MASK) !== 0;
        if (FORWARD.includes(key)) this.#move(shift ? -1 : 1);
        else if (BACKWARD.includes(key)) this.#move(-1);
        else if (ACTIVATE.includes(key)) this.#end(true);
        else if (key === Clutter.KEY_Escape) this.#end(false);
        return Clutter.EVENT_STOP;
    }

    /** @returns {boolean} */
    #onKeyRelease() {
        const [, , mods] = global.get_pointer();
        if (!(mods & this.#modifier)) this.#end(true);
        return Clutter.EVENT_STOP;
    }

    /**
     * A click on an icon switches to its app, a click elsewhere cancels.
     *
     * @param {Clutter.Event} event
     * @returns {boolean}
     */
    #onCaptured(event) {
        if (event.type() !== Clutter.EventType.BUTTON_PRESS)
            return Clutter.EVENT_PROPAGATE;
        const target = global.stage.get_event_actor(event);
        const clicked = this.#apps.find(({item}) => item.contains(target));
        if (clicked) {
            this.#setHighlight(false);
            this.#selected = clicked.app;
        }
        this.#end(!!clicked);
        return Clutter.EVENT_STOP;
    }

    /**
     * @param {boolean} activate - switch to the selected app
     * @param {boolean} [collapse] - false when the dock goes too
     */
    #end(activate, collapse = true) {
        if (this.#ended) return;
        this.#ended = true;
        this.#signals.disconnectAll();
        this.#setHighlight(false);
        if (this.#grab) Main.popModal(this.#grab);
        this.#grab = null;
        if (collapse && !this.#dock.destroyed) this.#dock.setExpanded(false);
        const app = this.#selected;
        this.#selected = null;
        this.#onEnd();
        if (!activate || !app) return;
        // The most recent window, the active workspace's first.
        const [window] = app.get_windows();
        if (window) {
            Main.activateWindow(window);
        } else {
            app.activate();
            Main.overview.hide();
        }
    }

    /** Before the dock is destroyed. */
    destroy() {
        this.#end(false, false);
    }
}
