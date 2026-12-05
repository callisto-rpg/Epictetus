// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * The Epictetus menu: at the left of the top bar, a logo button that
 * toggles the overview, an Applications button and a Places button. Each
 * can be hidden. Hovering a button shows its menu (open windows,
 * favourites and app tools, places), which can be turned off; clicking
 * opens the overview, the app grid or the file manager. While the
 * Applications menu is shown, it holds the background apps instead of
 * Quick Settings.
 *
 * Inspired by Logo Menu (logomenu@aryan_k); see CREDITS.md.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ApplicationsMenu} from './applicationsMenu.js';
import {Feature} from '../../core/feature.js';
import {PanelButton} from './panelButton.js';
import {PlacesMenu} from './placesMenu.js';
import {QuickSettingsBackgroundApps} from './backgroundApps.js';
import {WindowsMenu} from './windowsMenu.js';
import {runAction} from '../corners/actions.js';

const KEYS = Object.freeze([
    'panelmenu-overview-button',
    'panelmenu-overview-menu',
    'panelmenu-logo',
    'panelmenu-applications',
    'panelmenu-applications-menu',
    'panelmenu-places',
    'panelmenu-places-menu',
    'panelmenu-places-links',
]);

export default class PanelMenuFeature extends Feature {
    /** @type {PanelButton[]} */
    _buttons = [];
    /** @type {Array<WindowsMenu | ApplicationsMenu | PlacesMenu>} */
    _menus = [];
    /** @type {QuickSettingsBackgroundApps | null} */
    _backgroundApps = null;

    enable() {
        this._backgroundApps = new QuickSettingsBackgroundApps();
        this.onSettingsChanged(KEYS, () => this._rebuild());
        this._rebuild();
        this.debug('enabled');
    }

    disable() {
        this._clear();
        this._backgroundApps?.restore();
        this._backgroundApps = null;
        this.debug('disabled');
    }

    _clear() {
        for (const menu of this._menus) menu.destroy();
        for (const button of this._buttons) button.destroy();
        this._menus = [];
        this._buttons = [];
    }

    _rebuild() {
        this._clear();
        const s = this.settings;

        if (s.get_boolean('panelmenu-overview-button')) {
            const icon = new St.Icon({
                gicon: new Gio.FileIcon({file: this._logoFile()}),
                style_class: 'epictetus-panel-logo',
            });
            const menu = s.get_boolean('panelmenu-overview-menu');
            const button = this._add('overview', {
                name: _('Overview'),
                label: _('Overview'),
                icon,
                action: () => runAction('overview'),
                menu,
            });
            if (menu) this._menus.push(new WindowsMenu(button.menu));
        }

        const appsMenu =
            s.get_boolean('panelmenu-applications') &&
            s.get_boolean('panelmenu-applications-menu');
        if (s.get_boolean('panelmenu-applications')) {
            const button = this._add('applications', {
                name: _('Applications'),
                label: _('Applications'),
                action: () => runAction('app-grid'),
                menu: appsMenu,
            });
            if (appsMenu) this._menus.push(new ApplicationsMenu(button.menu));
        }
        if (appsMenu) this._backgroundApps.hide();
        else this._backgroundApps.restore();

        if (s.get_boolean('panelmenu-places')) {
            const menu = s.get_boolean('panelmenu-places-menu');
            const button = this._add('places', {
                name: _('Places'),
                label: _('Places'),
                action: () => this._openFileManager(),
                menu,
            });
            if (menu)
                this._menus.push(
                    new PlacesMenu(button.menu, s.get_string('panelmenu-places-links')),
                );
        }
        this.debug(`buttons: ${this._buttons.length}`);
    }

    /**
     * @param {string} role
     * @param {ConstructorParameters<typeof PanelButton>[0]} params
     * @returns {PanelButton}
     */
    _add(role, params) {
        const button = new PanelButton(params);
        Main.panel.addToStatusArea(
            `epictetus-${role}`,
            button,
            this._buttons.length,
            'left',
        );
        this._buttons.push(button);
        return button;
    }

    /** @returns {Gio.File} the chosen image, or the Epictetus logo */
    _logoFile() {
        const path = this.settings.get_string('panelmenu-logo');
        if (path && GLib.file_test(path, GLib.FileTest.IS_REGULAR))
            return Gio.File.new_for_path(path);
        return Gio.File.new_for_uri(
            GLib.Uri.resolve_relative(
                import.meta.url,
                '../../icons/EpictetusLogo.svg',
                GLib.UriFlags.NONE,
            ),
        );
    }

    _openFileManager() {
        Main.overview.hide();
        const context = global.create_app_launch_context(0, -1);
        try {
            Gio.AppInfo.launch_default_for_uri(
                Gio.File.new_for_path(GLib.get_home_dir()).get_uri(),
                context,
            );
        } catch (e) {
            Main.notifyError(_('Failed to open the file manager'), e.message);
        }
    }
}
