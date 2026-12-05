// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

/** Hover delays (ms): brushing past the bar doesn't open a menu. */
const OPEN_DELAY = 120;
const CLOSE_DELAY = 300;

/**
 * A top bar button showing an icon, a label, or both. A click (or Return,
 * Space) runs `action`. With `menu`, hovering the button opens its menu and
 * leaving button and menu closes it; Down opens it from the keyboard.
 */
export class PanelButton extends PanelMenu.Button {
    static {
        GObject.registerClass(this);
    }

    /** @type {number} GLib source of the pending hover open or close */
    #timeout = 0;
    /** The pointer has been on the button or the open menu. */
    #pointerIn = false;

    /**
     * @param {object} params
     * @param {string} params.name - accessible name
     * @param {string} [params.label] - text shown on the button
     * @param {St.Icon} [params.icon] - shown before the label
     * @param {() => void} params.action - run on click
     * @param {boolean} [params.menu] - also give the button a hover menu
     */
    constructor({name, label, icon, action, menu = false}) {
        super(0.5, name, !menu);
        this.add_style_class_name('epictetus-panel-button');
        const box = new St.BoxLayout({style_class: 'epictetus-panel-button-box'});
        if (icon) box.add_child(icon);
        if (label)
            box.add_child(
                new St.Label({text: label, y_align: Clutter.ActorAlign.CENTER}),
            );
        this.add_child(box);

        // A click runs the action; the menu belongs to hovering.
        this._clickGesture.set_enabled(false);
        this.accessible_role = Atk.Role.PUSH_BUTTON;
        const click = new Clutter.ClickGesture();
        click.connect('recognize', () => this.#activate());
        this.add_action(click);
        this._action = action;

        if (!menu) return;
        this.connect('notify::hover', () => {
            if (this.hover && !this.menu.isOpen) this.#schedule(OPEN_DELAY, true);
            else if (!this.hover && !this.menu.isOpen) this.#cancel();
        });
        this.menu.connect('open-state-changed', (_menu, open) => {
            this.#cancel();
            this.#pointerIn = open && this.hover;
        });
        // An open menu holds a modal grab: the button sees no events, so
        // follow the pointer, and clicks on the button, from the menu.
        this.menu.actor.connect('captured-event', (_actor, event) =>
            this.#onMenuEvent(event),
        );
    }

    #activate() {
        this.#cancel();
        this.menu.close();
        this._action();
    }

    /** @param {Clutter.Event} event */
    #onMenuEvent(event) {
        const type = event.type();
        const [x, y] = event.get_coords();
        const onButton = this.#contains(this, x, y);
        if (type === Clutter.EventType.BUTTON_PRESS && onButton) {
            this.#activate();
            return Clutter.EVENT_STOP;
        }
        if (type === Clutter.EventType.MOTION) {
            if (onButton || this.#contains(this.menu.box, x, y)) {
                this.#pointerIn = true;
                this.#cancel();
            } else if (this.#pointerIn && !this.#timeout) {
                this.#schedule(CLOSE_DELAY, false);
            }
        }
        return Clutter.EVENT_PROPAGATE;
    }

    /**
     * @param {Clutter.Actor} actor
     * @param {number} x
     * @param {number} y
     */
    #contains(actor, x, y) {
        const [ax, ay] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        return x >= ax && x < ax + w && y >= ay && y < ay + h;
    }

    /**
     * @param {number} delay - ms
     * @param {boolean} open
     */
    #schedule(delay, open) {
        this.#cancel();
        this.#timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this.#timeout = 0;
            if (open) this.menu.open(BoxPointer.PopupAnimation.FULL);
            else this.menu.close(BoxPointer.PopupAnimation.FULL);
            return GLib.SOURCE_REMOVE;
        });
    }

    #cancel() {
        if (this.#timeout) GLib.source_remove(this.#timeout);
        this.#timeout = 0;
    }

    /** @param {Clutter.Event} event */
    vfunc_key_release_event(event) {
        const symbol = event.get_key_symbol();
        if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_space) {
            this.#activate();
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_key_release_event(event);
    }

    /** @param {Clutter.Event} event */
    vfunc_key_press_event(event) {
        if (event.get_key_symbol() === Clutter.KEY_Down && this.menu.box) {
            this.menu.open();
            this.menu.actor.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_key_press_event(event);
    }

    _onDestroy() {
        this.#cancel();
        super._onDestroy();
    }
}
