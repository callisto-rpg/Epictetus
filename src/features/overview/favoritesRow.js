// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import {DashIcon} from 'resource:///org/gnome/shell/ui/dash.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {
    ControlsState,
    SIDE_CONTROLS_ANIMATION_TIME,
} from 'resource:///org/gnome/shell/ui/overviewControls.js';

/**
 * The favourite apps as a row of icons under the overview's search entry.
 * The entry stays the search bin's child (shell styling wraps it in glass):
 * the bin asks for the row's height too, and lays the row out below itself.
 * The row only shows in the window picker: it fades out towards the app grid
 * and with the search results, keeping its space so the entry doesn't move.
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
    #stateId = 0;
    #searchId = 0;

    constructor() {
        const controls = Main.overview._overview._controls;
        const bin = controls._searchEntryBin;
        const row = new St.BoxLayout({name: 'epictetus-overview-favorites'});
        this.#row = row;
        // Under the workspaces, like the entry: the zooming desktop covers it.
        controls.insert_child_above(row, bin);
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

        this.#stateId = controls._stateAdjustment.connect('notify::value', () =>
            this.#syncVisibility(false),
        );
        this.#searchId = controls._searchController.connect('notify::search-active', () =>
            this.#syncVisibility(true),
        );
        this.#syncVisibility(false);
    }

    /** @param {boolean} animate - like the shell fades its views for search */
    #syncVisibility(animate) {
        const row = /** @type {St.BoxLayout} */ (this.#row);
        const controls = Main.overview._overview._controls;
        const state = controls._stateAdjustment.value;
        const opacity = controls._searchController.searchActive
            ? 0
            : 255 * Math.clamp(ControlsState.APP_GRID - state, 0, 1);
        row.remove_transition('opacity');
        if (!animate) {
            row.opacity = opacity;
            row.visible = opacity > 0;
            return;
        }
        row.show();
        row.ease({
            opacity,
            duration: SIDE_CONTROLS_ANIMATION_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => (row.visible = row.opacity > 0),
        });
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
        const controls = Main.overview._overview._controls;
        controls._stateAdjustment.disconnect(this.#stateId);
        controls._searchController.disconnect(this.#searchId);
        this.#favorites.disconnect(this.#favoritesId);
        this.#gridLayout.disconnect(this.#gridLayoutId);
        this.#injections.clear();
        this.#row?.destroy();
        this.#row = null;
        Main.overview._overview._controls._searchEntryBin.queue_relayout();
    }
}
