// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * The "Background Apps" list of Quick Settings, as a section of the
 * Applications menu, while Quick Settings' own toggle is kept hidden.
 *
 * Adapted from GNOME Shell 50.1 js/ui/status/backgroundApps.js
 * (GPL-2.0-or-later): the org.freedesktop.background.Monitor proxy, the app
 * list and the quit button (quit action, then `flatpak kill`). See CREDITS.md.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {
    InjectionManager,
    gettext as _,
} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Util from 'resource:///org/gnome/shell/misc/util.js';
import {loadInterfaceXML} from 'resource:///org/gnome/shell/misc/dbusUtils.js';

import {SignalTracker} from '../../core/signalTracker.js';

/** @param {Shell.App} app */
async function quitApp(app) {
    try {
        await app.activate_action('quit', null, 0, -1, null);
    } catch {
        try {
            Util.trySpawn(['flatpak', 'kill', app.get_id().replace(/\.desktop$/, '')]);
        } catch (e) {
            console.error(`Epictetus: failed to quit ${app.get_id()}: ${e}`);
        }
    }
}

/**
 * Background apps as a menu section: a title and one item per app, hidden
 * while there are none.
 */
export class BackgroundAppsSection extends PopupMenu.PopupMenuSection {
    #signals = new SignalTracker();
    #cancellable = new Gio.Cancellable();
    /** @type {Gio.DBusProxy | null} */
    #proxy = null;
    #apps = new PopupMenu.PopupMenuSection();

    constructor() {
        super();
        this.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(_('Background Apps')));
        this.addMenuItem(this.#apps);
        this.actor.hide();

        const Proxy = Gio.DBusProxy.makeProxyWrapper(
            loadInterfaceXML('org.freedesktop.background.Monitor'),
        );
        new Proxy(
            Gio.DBus.session,
            'org.freedesktop.background.Monitor',
            '/org/freedesktop/background/monitor',
            (proxy, error) => {
                if (error) return;
                this.#proxy = proxy;
                this.#signals.connect(proxy, 'g-properties-changed', () => this.#sync());
                this.#sync();
            },
            this.#cancellable,
            Gio.DBusProxyFlags.DO_NOT_AUTO_START,
        );
    }

    #sync() {
        this.#apps.removeAll();
        const appSystem = Shell.AppSystem.get_default();
        const apps = new Set(
            (this.#proxy.BackgroundApps ?? [])
                .map(a => appSystem.lookup_app(`${a.app_id.deepUnpack()}.desktop`))
                .filter(app => app),
        );
        const sorted = [...apps].sort((a, b) => a.get_name().localeCompare(b.get_name()));
        for (const app of sorted) {
            const item = new PopupMenu.PopupImageMenuItem(app.get_name(), app.get_icon());
            const quit = new St.Button({
                icon_name: 'window-close-symbolic',
                style_class: 'icon-button',
                x_expand: true,
                x_align: Clutter.ActorAlign.END,
            });
            quit.connect('clicked', () => quitApp(app));
            item.add_child(quit);
            item.connect('activate', () => {
                Main.overview.hide();
                app.activate();
            });
            this.#apps.addMenuItem(item);
        }
        this.actor.visible = sorted.length > 0;
    }

    destroy() {
        this.#cancellable.cancel();
        this.#signals.disconnectAll();
        this.#proxy = null;
        super.destroy();
    }
}

/**
 * Keeps Quick Settings' "Background Apps" toggle hidden, by replacing its
 * visibility sync (private shell API: QuickSettings._backgroundApps).
 */
export class QuickSettingsBackgroundApps {
    #injections = new InjectionManager();
    #signals = new SignalTracker();
    #hidden = false;
    /** @type {import('resource:///org/gnome/shell/ui/quickSettings.js').QuickToggle | null} */
    #toggle = null;

    hide() {
        if (this.#hidden) return;
        this.#hidden = true;
        this.#apply();
    }

    #apply() {
        const quickSettings = Main.panel.statusArea.quickSettings;
        const toggle = quickSettings?._backgroundApps?.quickSettingsItems?.[0];
        if (!toggle) {
            // Quick Settings makes its indicators after extensions may be
            // enabled, the toggle just before adding the first of them.
            const indicators = quickSettings?._indicators;
            if (indicators) {
                const id = this.#signals.connect(indicators, 'child-added', () => {
                    this.#signals.disconnect(id);
                    this.#apply();
                });
            }
            return;
        }
        this.#toggle = toggle;
        this.#injections.overrideMethod(toggle, '_syncVisibility', () => () => {
            toggle.visible = false;
        });
        toggle._syncVisibility();
    }

    restore() {
        if (!this.#hidden) return;
        this.#hidden = false;
        this.#signals.disconnectAll();
        this.#injections.clear();
        this.#toggle?._syncVisibility();
        this.#toggle = null;
    }
}
