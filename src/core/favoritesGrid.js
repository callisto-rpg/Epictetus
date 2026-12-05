// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * The favourite apps as a grid of icons, shared by the Applications menu and
 * the overview so both show exactly the same icons in the same places.
 */

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';

export const COLUMNS = 4;
const ICON_SIZE = 64;

/** @returns {St.Widget} an empty grid, filled by fillFavoritesGrid() */
export function createFavoritesGrid() {
    return new St.Widget({
        style_class: 'epictetus-favorites-grid',
        layout_manager: new Clutter.GridLayout({column_spacing: 4, row_spacing: 4}),
    });
}

/**
 * @param {St.Widget} grid - from createFavoritesGrid()
 * @param {(app: any) => void} onActivate - a favourite was clicked
 * @returns {number} the number of favourites
 */
export function fillFavoritesGrid(grid, onActivate) {
    grid.destroy_all_children();
    const layout = /** @type {Clutter.GridLayout} */ (grid.layout_manager);
    const apps = AppFavorites.getAppFavorites().getFavorites();
    apps.forEach((app, i) => {
        const button = new St.Button({
            style_class: 'epictetus-favorite',
            can_focus: true,
            accessible_name: app.get_name(),
            child: app.create_icon_texture(ICON_SIZE),
        });
        button.connect('clicked', () => onActivate(app));
        layout.attach(button, i % COLUMNS, Math.floor(i / COLUMNS), 1, 1);
    });
    return apps.length;
}
