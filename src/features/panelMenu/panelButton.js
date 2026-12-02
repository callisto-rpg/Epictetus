// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

/**
 * A top bar button showing a label or an icon. With `action`, a click runs
 * it; without, the button opens its menu (`this.menu`).
 */
export class PanelButton extends PanelMenu.Button {
    static {
        GObject.registerClass(this);
    }

    /**
     * @param {object} params
     * @param {string} params.name - accessible name
     * @param {string} [params.label] - text shown on the button
     * @param {St.Icon} [params.icon] - shown instead of a label
     * @param {() => void} [params.action] - run on click instead of a menu
     */
    constructor({name, label, icon, action}) {
        super(0.5, name, !!action);
        this.add_style_class_name('epictetus-panel-button');
        this.add_child(
            icon ?? new St.Label({text: label, y_align: Clutter.ActorAlign.CENTER}),
        );
        if (!action) return;

        // PanelMenu.Button's own click gesture is off without a menu.
        this.accessible_role = Atk.Role.PUSH_BUTTON;
        const click = new Clutter.ClickGesture();
        click.connect('recognize', action);
        this.add_action(click);
        this._action = action;
    }

    /** @param {Clutter.Event} event */
    vfunc_key_release_event(event) {
        const symbol = event.get_key_symbol();
        if (
            this._action &&
            (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_space)
        ) {
            this._action();
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_key_release_event(event);
    }
}
