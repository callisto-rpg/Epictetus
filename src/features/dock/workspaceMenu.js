// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import St from 'gi://St';

import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

/**
 * The right-click menu of a workspace grid: one entry with the workspace's
 * name. Enter saves it; an empty name gives the workspace its default back.
 */
export class WorkspaceMenu {
    #menu;
    #entry;

    /**
     * @param {import('gi://Clutter').default.Actor} source - the grid button
     * @param {PopupMenu.PopupMenuManager} manager
     * @param {(name: string) => void} onSave
     */
    constructor(source, manager, onSave) {
        this.#menu = new PopupMenu.PopupMenu(source, 0.5, St.Side.BOTTOM);
        this.#entry = new St.Entry({
            style_class: 'epictetus-workspace-name',
            can_focus: true,
            x_expand: true,
        });
        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        item.add_child(this.#entry);
        this.#menu.addMenuItem(item);

        this.#entry.clutter_text.connect('activate', () => {
            onSave(this.#entry.text);
            this.#menu.close();
        });

        Main.uiGroup.add_child(this.#menu.actor);
        this.#menu.actor.hide();
        manager.addMenu(this.#menu);
    }

    /** @returns {PopupMenu.PopupMenu} */
    get menu() {
        return this.#menu;
    }

    /**
     * @param {string} name - '' if it has none
     * @param {string} defaultName - shown as the hint
     */
    open(name, defaultName) {
        this.#entry.text = name;
        this.#entry.hint_text = defaultName;
        this.#menu.open(BoxPointer.PopupAnimation.FULL);
        // After open(): the menu's modal grab focuses the menu itself.
        this.#entry.clutter_text.grab_key_focus();
        this.#entry.clutter_text.set_selection(0, name.length);
    }

    destroy() {
        this.#menu.destroy();
    }
}
