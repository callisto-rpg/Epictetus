// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * The Applications menu: favourite apps, Force Quit, System Monitor and
 * the background apps. Menu layout and Force Quit inspired by Logo Menu
 * (see CREDITS.md).
 */

import Shell from 'gi://Shell';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {BackgroundAppsSection} from './backgroundApps.js';
import {SelectionWindow} from './selection.js';
import {createFavoritesGrid, fillFavoritesGrid} from '../../core/favoritesGrid.js';
import {SignalTracker} from '../../core/signalTracker.js';

/** The first one installed is used. */
const SYSTEM_MONITORS = Object.freeze([
    'org.gnome.SystemMonitor.desktop',
    'gnome-system-monitor.desktop',
    'gnome-system-monitor_gnome-system-monitor.desktop',
    'net.nokyan.Resources.desktop',
    'io.missioncenter.MissionCenter.desktop',
]);

/** @returns {Shell.App | null} */
function findSystemMonitor() {
    const appSystem = Shell.AppSystem.get_default();
    for (const id of SYSTEM_MONITORS) {
        const app = appSystem.lookup_app(id);
        if (app) return app;
    }
    return null;
}

/**
 * Fills `menu` and keeps it up to date until destroy().
 */
export class ApplicationsMenu {
    #menu;
    #signals = new SignalTracker();
    /** @type {SelectionWindow | null} */
    #forceQuit = null;
    #grid = createFavoritesGrid();

    #gridItem = new PopupMenu.PopupBaseMenuItem({
        reactive: false,
        can_focus: false,
        style_class: 'epictetus-favorites-item',
    });

    #noFavorites = new PopupMenu.PopupMenuItem(_('No Favorites'), {reactive: false});
    #systemMonitor;

    /** @param {PopupMenu.PopupMenu} menu */
    constructor(menu) {
        this.#menu = menu;

        this.#gridItem.add_child(this.#grid);
        menu.addMenuItem(this.#gridItem);
        menu.addMenuItem(this.#noFavorites);
        const favorites = AppFavorites.getAppFavorites();
        this.#signals.connect(favorites, 'changed', () => this.#syncFavorites());
        this.#syncFavorites();

        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction(_('Force Quit App'), () => {
            this.#forceQuit?.stop();
            this.#forceQuit = new SelectionWindow();
        });
        this.#systemMonitor = menu.addAction(_('System Monitor'), event =>
            findSystemMonitor()?.activate_full(-1, event.get_time()),
        );
        this.#signals.connect(Shell.AppSystem.get_default(), 'installed-changed', () =>
            this.#syncSystemMonitor(),
        );
        this.#syncSystemMonitor();

        menu.addMenuItem(new BackgroundAppsSection());
    }

    destroy() {
        this.#signals.disconnectAll();
        this.#forceQuit?.stop();
        this.#forceQuit = null;
        this.#menu.removeAll();
    }

    #syncSystemMonitor() {
        this.#systemMonitor.visible = !!findSystemMonitor();
    }

    #syncFavorites() {
        const count = fillFavoritesGrid(this.#grid, app => {
            this.#menu.close();
            Main.overview.hide();
            app.activate();
        });
        this.#gridItem.visible = count > 0;
        this.#noFavorites.visible = count === 0;
    }
}
