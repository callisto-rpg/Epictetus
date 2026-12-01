// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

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

    const layoutGroup = new Adw.PreferencesGroup({
        title: _('Overview Layout'),
        description: _('Turn on “Overview tweaks” in Main to use these settings.'),
    });
    settings.bind(
        'overview-enabled',
        layoutGroup,
        'sensitive',
        Gio.SettingsBindFlags.GET,
    );
    const thumbnailsRow = new Adw.SwitchRow({
        title: _('Hide Workspace Thumbnails'),
        subtitle: _('The row of small workspaces above the workspaces.'),
    });
    settings.bind(
        'overview-hide-thumbnails',
        thumbnailsRow,
        'active',
        Gio.SettingsBindFlags.DEFAULT,
    );
    layoutGroup.add(thumbnailsRow);
    page.add(layoutGroup);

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
        if (key === 'shellstyle-blur')
            styleGroup.add(
                blurLevelRow(settings, key, 'shellstyle-blur-radius', [5, 100, 24]),
            );
    }
    styleGroup.add(darkenRow(settings));
    styleGroup.add(
        blurLevelRow(
            settings,
            'shellstyle-glass-workspaces',
            'shellstyle-glass-blur-radius',
            [5, 150, 96],
        ),
    );
    const tintRow = new Adw.SwitchRow({
        title: _('Tint'),
        subtitle: _('Lighten the glass panels.'),
    });
    settings.bind(
        'shellstyle-glass-tint',
        tintRow,
        'active',
        Gio.SettingsBindFlags.DEFAULT,
    );
    settings.bind(
        'shellstyle-glass-workspaces',
        tintRow,
        'sensitive',
        Gio.SettingsBindFlags.GET,
    );
    styleGroup.add(tintRow);
    const foldersRow = new Adw.SwitchRow({
        title: _('Apply glass effect to App grid'),
        subtitle: _('App folders are glass panels too.'),
    });
    settings.bind(
        'shellstyle-glass-app-folders',
        foldersRow,
        'active',
        Gio.SettingsBindFlags.DEFAULT,
    );
    settings.bind(
        'shellstyle-glass-workspaces',
        foldersRow,
        'sensitive',
        Gio.SettingsBindFlags.GET,
    );
    styleGroup.add(foldersRow);
    const searchRow = new Adw.SwitchRow({
        title: _('Apply effects to Dash search'),
        subtitle: _(
            'The search bar, app results, hovered results and result cards are glass panels too. The search bar is darkened.',
        ),
    });
    settings.bind(
        'shellstyle-glass-search',
        searchRow,
        'active',
        Gio.SettingsBindFlags.DEFAULT,
    );
    settings.bind(
        'shellstyle-glass-workspaces',
        searchRow,
        'sensitive',
        Gio.SettingsBindFlags.GET,
    );
    styleGroup.add(searchRow);
    page.add(styleGroup);

    return page;
}

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.ActionRow}
 */
function darkenRow(settings) {
    const scale = new Gtk.Scale({
        adjustment: new Gtk.Adjustment({
            lower: 0,
            upper: 90,
            step_increment: 1,
            page_increment: 10,
        }),
        digits: 0,
        round_digits: 0,
        draw_value: true,
        value_pos: Gtk.PositionType.LEFT,
        hexpand: true,
        width_request: 220,
        valign: Gtk.Align.CENTER,
    });
    settings.bind(
        'shellstyle-darken',
        scale.adjustment,
        'value',
        Gio.SettingsBindFlags.DEFAULT,
    );
    const row = new Adw.ActionRow({
        title: _('Darken'),
        subtitle: _('Dim the wallpaper behind the overview.'),
    });
    row.add_suffix(scale);
    return row;
}

/**
 * @param {Gio.Settings} settings
 * @param {string} switchKey - the row is insensitive while this is off
 * @param {string} key - the radius key
 * @param {number[]} range - schema min, max and default (marked on the scale)
 * @returns {Adw.ActionRow}
 */
function blurLevelRow(settings, switchKey, key, [lower, upper, mark]) {
    const scale = new Gtk.Scale({
        adjustment: new Gtk.Adjustment({
            lower,
            upper,
            step_increment: 1,
            page_increment: 10,
        }),
        digits: 0,
        round_digits: 0,
        draw_value: true,
        value_pos: Gtk.PositionType.LEFT,
        hexpand: true,
        width_request: 220,
        valign: Gtk.Align.CENTER,
    });
    scale.add_mark(mark, Gtk.PositionType.BOTTOM, null);
    settings.bind(key, scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
    const row = new Adw.ActionRow({title: _('Blur level')});
    row.add_suffix(scale);
    settings.bind(switchKey, row, 'sensitive', Gio.SettingsBindFlags.GET);
    return row;
}
