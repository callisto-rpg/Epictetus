// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * The Applications menu: favourite apps, Force Quit, System Monitor and
 * the background apps. Menu layout and Force Quit inspired by Logo Menu
 * (see CREDITS.md). While open, Super+1…9 opens a favourite (the shell's own
 * shortcut, which the menu's grab blocks) and Super+0 starts Force Quit.
 */

import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {BackgroundAppsSection} from './backgroundApps.js';
import {
    COLUMNS,
    createFavoritesGrid,
    fillFavoritesGrid,
} from '../../core/favoritesGrid.js';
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

/** Favourites with a Super+number shortcut. */
const NUMBERED = 9;

/**
 * @param {string} text
 * @returns {St.Label} a hidden number badge
 */
function numberBadge(text) {
    return new St.Label({
        text,
        style_class: 'epictetus-shortcut-number',
        x_align: Clutter.ActorAlign.END,
        y_align: Clutter.ActorAlign.START,
        visible: false,
    });
}

/**
 * Fills `menu` and keeps it up to date until destroy().
 */
export class ApplicationsMenu {
    #menu;
    #signals = new SignalTracker();
    #grid = createFavoritesGrid();
    /** @type {St.Label[]} over the first favourites, in the grid's cells */
    #badges = [];
    #forceQuitBadge = numberBadge('0');
    #numbersShown = false;
    #onForceQuit;
    #superZero;

    #gridItem = new PopupMenu.PopupBaseMenuItem({
        reactive: false,
        can_focus: false,
        style_class: 'epictetus-favorites-item',
    });

    #noFavorites = new PopupMenu.PopupMenuItem(_('No Favorites'), {reactive: false});
    #systemMonitor;

    /**
     * @param {PopupMenu.PopupMenu} menu
     * @param {object} options
     * @param {() => void} options.onForceQuit
     * @param {boolean} options.superZero - Super+0 starts Force Quit
     */
    constructor(menu, {onForceQuit, superZero}) {
        this.#menu = menu;
        this.#onForceQuit = onForceQuit;
        this.#superZero = superZero;

        this.#gridItem.add_child(this.#grid);
        menu.addMenuItem(this.#gridItem);
        menu.addMenuItem(this.#noFavorites);
        const favorites = AppFavorites.getAppFavorites();
        this.#signals.connect(favorites, 'changed', () => this.#syncFavorites());
        this.#syncFavorites();

        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const forceQuit = menu.addAction(_('Force Quit App'), () => onForceQuit());
        this.#forceQuitBadge.x_expand = true;
        this.#forceQuitBadge.y_align = Clutter.ActorAlign.CENTER;
        forceQuit.add_child(this.#forceQuitBadge);
        this.#systemMonitor = menu.addAction(_('System Monitor'), event =>
            findSystemMonitor()?.activate_full(-1, event.get_time()),
        );
        this.#signals.connect(Shell.AppSystem.get_default(), 'installed-changed', () =>
            this.#syncSystemMonitor(),
        );
        this.#syncSystemMonitor();

        menu.addMenuItem(new BackgroundAppsSection());

        this.#signals.connect(menu.actor, 'captured-event::key', (_actor, event) =>
            this.#onKey(event),
        );
        this.#signals.connect(menu, 'open-state-changed', (_menu, open) => {
            if (!open) this.showNumbers(false);
        });
    }

    /**
     * Shows each shortcut's number: 1 to 9 on the favourites, 0 on Force
     * Quit. Hidden again when the menu closes.
     *
     * @param {boolean} shown
     */
    showNumbers(shown) {
        this.#numbersShown = shown;
        for (const badge of this.#badges) badge.visible = shown;
        this.#forceQuitBadge.visible = shown && this.#superZero;
    }

    /**
     * @param {Clutter.Event} event
     * @returns {boolean}
     */
    #onKey(event) {
        if (event.type() !== Clutter.EventType.KEY_PRESS) return Clutter.EVENT_PROPAGATE;
        if (!(event.get_state() & Clutter.ModifierType.MOD4_MASK))
            return Clutter.EVENT_PROPAGATE;
        const number = event.get_key_symbol() - Clutter.KEY_0;
        if (number === 0 && this.#superZero) {
            this.#menu.close();
            this.#onForceQuit();
            return Clutter.EVENT_STOP;
        }
        const app = AppFavorites.getAppFavorites().getFavorites()[number - 1];
        if (number >= 1 && number <= NUMBERED && app) {
            this.#activate(app);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    /** @param {Shell.App} app */
    #activate(app) {
        this.#menu.close();
        Main.overview.hide();
        app.activate();
    }

    destroy() {
        this.#signals.disconnectAll();
        this.#menu.removeAll();
    }

    #syncSystemMonitor() {
        this.#systemMonitor.visible = !!findSystemMonitor();
    }

    #syncFavorites() {
        const count = fillFavoritesGrid(this.#grid, app => this.#activate(app));
        const layout = /** @type {Clutter.GridLayout} */ (this.#grid.layout_manager);
        this.#badges = [];
        for (let i = 0; i < Math.min(count, NUMBERED); i++) {
            const badge = numberBadge(String(i + 1));
            // Same cell as the favourite, drawn over its top right corner.
            layout.attach(badge, i % COLUMNS, Math.floor(i / COLUMNS), 1, 1);
            badge.visible = this.#numbersShown;
            this.#badges.push(badge);
        }
        this.#gridItem.visible = count > 0;
        this.#noFavorites.visible = count === 0;
    }
}
