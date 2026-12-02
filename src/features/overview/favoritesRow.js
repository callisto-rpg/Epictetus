// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import GObject from 'gi://GObject';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import {DashIcon} from 'resource:///org/gnome/shell/ui/dash.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/**
 * The favourite apps as a row of icons under the overview's search entry.
 * The entry stays the search bin's child (shell styling wraps it in glass):
 * the bin asks for the row's height too, and lays the row out below itself.
 */
export class FavoritesRow {
    #injections = new InjectionManager();
    /** @type {St.BoxLayout | null} */
    #row = null;
    #favorites = AppFavorites.getAppFavorites();
    #favoritesId = 0;
    /** The app grid's layout, whose icon size the row follows. */
    #gridLayout;
    #gridLayoutId = 0;

    constructor() {
        const controls = Main.overview._overview._controls;
        const bin = controls._searchEntryBin;
        const row = new St.BoxLayout({name: 'epictetus-overview-favorites'});
        this.#row = row;
        controls.add_child(row);
        // The search entry falls from the top at login; the row falls with it.
        bin.bind_property(
            'translation-y',
            row,
            'translation-y',
            GObject.BindingFlags.SYNC_CREATE,
        );

        this.#injections.overrideMethod(
            bin,
            'get_preferred_height',
            original =>
                /**
                 * @this {any} the search entry's bin
                 * @param {number} forWidth
                 */
                function (forWidth) {
                    const [min, nat] = original.call(this, forWidth);
                    const [, rowHeight] = row.get_preferred_height(forWidth);
                    return [min + rowHeight, nat + rowHeight];
                },
        );
        this.#injections.overrideMethod(
            bin,
            'allocate',
            original =>
                /**
                 * @this {any} the search entry's bin
                 * @param {any} box - a Clutter.ActorBox
                 */
                function (box) {
                    const [, rowHeight] = row.get_preferred_height(box.get_width());
                    const entryBox = box.copy();
                    entryBox.y2 -= rowHeight;
                    original.call(this, entryBox);
                    const rowBox = box.copy();
                    rowBox.y1 = entryBox.y2;
                    row.allocate_align_fill(rowBox, 0.5, 0, false, false);
                },
        );

        this.#favoritesId = this.#favorites.connect('changed', () => this.#redisplay());
        this.#gridLayout = controls._appDisplay._grid.layout_manager;
        this.#gridLayoutId = this.#gridLayout.connect('notify::icon-size', () =>
            this.#redisplay(),
        );
        this.#redisplay();
    }

    #redisplay() {
        const row = /** @type {St.BoxLayout} */ (this.#row);
        row.destroy_all_children();
        for (const app of this.#favorites.getFavorites()) {
            const icon = new DashIcon(app);
            icon.icon.setIconSize(this.#gridLayout.iconSize);
            row.add_child(icon);
        }
        Main.overview._overview._controls._searchEntryBin.queue_relayout();
    }

    destroy() {
        this.#favorites.disconnect(this.#favoritesId);
        this.#gridLayout.disconnect(this.#gridLayoutId);
        this.#injections.clear();
        this.#row?.destroy();
        this.#row = null;
        Main.overview._overview._controls._searchEntryBin.queue_relayout();
    }
}
