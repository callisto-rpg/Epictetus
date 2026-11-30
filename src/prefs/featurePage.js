// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

/**
 * @typedef {object} FeaturePageParams
 * @property {import('@girs/gio-2.0').default.Settings} settings
 * @property {string} key - the feature's `*-enabled` key
 * @property {string} title - page title
 * @property {string} iconName - page icon
 * @property {string} description - one-line summary shown above the switch
 */

/**
 * Build a feature page: an "Enable" switch bound to the feature's key, and
 * an "Options" group that is insensitive while the feature is off.
 *
 * @param {FeaturePageParams} params
 * @returns {{page: Adw.PreferencesPage, options: Adw.PreferencesGroup}}
 */
export function buildFeaturePage({settings, key, title, iconName, description}) {
    const page = new Adw.PreferencesPage({title, icon_name: iconName});

    const mainGroup = new Adw.PreferencesGroup({description});
    const enableRow = new Adw.SwitchRow({title: _('Enable')});
    settings.bind(key, enableRow, 'active', Gio.SettingsBindFlags.DEFAULT);
    mainGroup.add(enableRow);
    page.add(mainGroup);

    const options = new Adw.PreferencesGroup({title: _('Options')});
    settings.bind(key, options, 'sensitive', Gio.SettingsBindFlags.GET);
    options.add(
        new Adw.ActionRow({
            title: _('No options yet'),
            subtitle: _('Settings for this feature will arrive in a later version.'),
        }),
    );
    page.add(options);

    return {page, options};
}
