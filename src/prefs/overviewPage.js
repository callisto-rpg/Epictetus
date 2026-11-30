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
    const blur = expanderRow(settings, 'shellstyle-blur', {
        title: _('Shell background'),
        subtitle: _('The wallpaper stays in place and is blurred behind the overview.'),
    });
    blur.add_row(
        sliderRow(settings, 'shellstyle-blur-radius', {
            title: _('Blur'),
            lower: 5,
            upper: 100,
            mark: 40,
        }),
    );
    styleGroup.add(blur);

    const glass = expanderRow(settings, 'shellstyle-glass-workspaces', {
        title: _('Glass Workspaces'),
        subtitle: _('Workspaces are frosted glass panels over the wallpaper.'),
    });
    glass.add_row(
        sliderRow(settings, 'shellstyle-glass-blur-radius', {
            title: _('Blur'),
            lower: 10,
            upper: 150,
            mark: 90,
        }),
    );
    const tint = new Adw.SwitchRow({
        title: _('Tint'),
        subtitle: _('Lighten the glass.'),
    });
    settings.bind('shellstyle-glass-tint', tint, 'active', Gio.SettingsBindFlags.DEFAULT);
    glass.add_row(tint);
    const tintStrength = sliderRow(settings, 'shellstyle-glass-tint-strength', {
        title: _('Tint strength'),
        subtitle: _('100 is the default for the light or dark style.'),
        lower: 0,
        upper: 300,
        mark: 100,
    });
    settings.bind(
        'shellstyle-glass-tint',
        tintStrength,
        'sensitive',
        Gio.SettingsBindFlags.GET,
    );
    glass.add_row(tintStrength);
    styleGroup.add(glass);
    page.add(styleGroup);

    return page;
}

/**
 * An expander whose switch is bound to a boolean key; its rows are only
 * sensitive while the key is on.
 *
 * @param {Gio.Settings} settings
 * @param {string} key
 * @param {object} params
 * @param {string} params.title
 * @param {string} params.subtitle
 * @returns {Adw.ExpanderRow}
 */
function expanderRow(settings, key, {title, subtitle}) {
    const row = new Adw.ExpanderRow({
        title,
        subtitle,
        show_enable_switch: true,
        expanded: settings.get_boolean(key),
    });
    settings.bind(key, row, 'enable-expansion', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

/**
 * @param {Gio.Settings} settings
 * @param {string} key - an integer key
 * @param {object} params
 * @param {string} params.title
 * @param {string} [params.subtitle]
 * @param {number} params.lower
 * @param {number} params.upper
 * @param {number} params.mark - the default value
 * @returns {Adw.ActionRow}
 */
function sliderRow(settings, key, {title, subtitle, lower, upper, mark}) {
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
    const row = new Adw.ActionRow({title, subtitle});
    row.add_suffix(scale);
    return row;
}
