// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesPage}
 */
export function buildOverviewPage(settings) {
    const page = new Adw.PreferencesPage({
        title: _('Overview'),
        icon_name: 'view-grid-symbolic',
    });

    const group = new Adw.PreferencesGroup({
        title: _('Show the Overview'),
        description: _('Turn on “Overview tweaks” in Main to use these settings.'),
    });
    settings.bind('overview-enabled', group, 'sensitive', Gio.SettingsBindFlags.GET);

    const rows = [
        ['overview-on-startup', _('At login'), _('When off, GNOME Shell decides.')],
        [
            'overview-empty-workspace',
            _('On an empty workspace'),
            _('When switching to a workspace without windows.'),
        ],
    ];
    for (const [key, title, subtitle] of rows) {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(row);
    }
    page.add(group);

    const styleGroup = new Adw.PreferencesGroup({
        title: _('Epictetus Shell Styling'),
        description: _('Turn on “Shell styling” in Main to use these settings.'),
    });
    settings.bind(
        'shellstyle-enabled',
        styleGroup,
        'sensitive',
        Gio.SettingsBindFlags.GET,
    );
    const styleRows = [
        [
            'shellstyle-blur',
            _('Blur Shell'),
            _('The wallpaper stays in place and is blurred behind the overview.'),
        ],
        [
            'shellstyle-glass-workspaces',
            _('Glass Workspaces'),
            _('Workspaces are frosted glass panels over the wallpaper.'),
        ],
    ];
    for (const [key, title, subtitle] of styleRows) {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        styleGroup.add(row);
    }
    page.add(styleGroup);

    return page;
}
