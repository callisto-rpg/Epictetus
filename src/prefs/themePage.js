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
export function buildThemePage(settings) {
    const page = new Adw.PreferencesPage({
        title: _('Theme'),
        icon_name: 'applications-graphics-symbolic',
    });
    const bind = (key, widget, property = 'sensitive') =>
        settings.bind(
            key,
            widget,
            property,
            property === 'sensitive'
                ? Gio.SettingsBindFlags.GET
                : Gio.SettingsBindFlags.DEFAULT,
        );
    const switchRow = (key, title, subtitle = '', needs = null) => {
        const row = new Adw.SwitchRow({title, subtitle});
        bind(key, row, 'active');
        if (needs) bind(needs, row);
        return row;
    };
    const styleGroup = (title, description = null) => {
        const group = new Adw.PreferencesGroup({title, description});
        bind('shellstyle-enabled', group);
        page.add(group);
        return group;
    };
    const mainHint = _('Turn on “Shell styling” in Main to use these settings.');

    const backgroundGroup = styleGroup(_('Overview Background'), mainHint);
    backgroundGroup.add(
        switchRow(
            'shellstyle-blur',
            _('Blur Shell'),
            _('The wallpaper stays in place and is blurred behind the overview.'),
        ),
    );
    backgroundGroup.add(
        blurLevelRow(settings, 'shellstyle-blur', 'shellstyle-blur-radius', [5, 100, 24]),
    );
    backgroundGroup.add(darkenRow(settings));

    const glass = 'shellstyle-glass-workspaces';
    const glassGroup = styleGroup(_('Glass'));
    glassGroup.add(
        switchRow(
            'shellstyle-lock-wallpaper',
            _('Lock Wallpaper'),
            _('The wallpaper stays in place while switching workspaces.'),
        ),
    );
    glassGroup.add(
        switchRow(
            'shellstyle-parallax',
            _('Parallax'),
            _(
                'The wallpaper pans slightly when switching workspaces and app grid pages.',
            ),
            'shellstyle-lock-wallpaper',
        ),
    );
    glassGroup.add(
        switchRow(
            glass,
            _('Glass Workspaces'),
            _('Workspaces are frosted glass panels over the wallpaper.'),
        ),
    );
    glassGroup.add(
        blurLevelRow(settings, glass, 'shellstyle-glass-blur-radius', [5, 150, 96]),
    );
    glassGroup.add(
        switchRow(
            'shellstyle-glass-tint',
            _('Tint'),
            _('Lighten the glass panels.'),
            glass,
        ),
    );
    glassGroup.add(
        switchRow(
            'shellstyle-glass-app-folders',
            _('Apply glass effect to App grid'),
            _('App folders are glass panels too.'),
            glass,
        ),
    );
    glassGroup.add(
        switchRow(
            'shellstyle-glass-search',
            _('Apply effects to Dash search'),
            _(
                'The search bar, app results, hovered results and result cards are glass panels too. The search bar is darkened.',
            ),
            glass,
        ),
    );
    glassGroup.add(
        switchRow(
            'shellstyle-glass-menus',
            _('Apply glass effect to Menus'),
            _(
                'Applications, Places, the calendar and notifications, the system menu and every other shell menu.',
            ),
            glass,
        ),
    );
    glassGroup.add(
        switchRow(
            'shellstyle-dark-glass',
            _('Dark glass'),
            _(
                'Hovered menu items and search results, and the system menu’s buttons, are glass at 70% black, with the same edge.',
            ),
            glass,
        ),
    );

    // A dock- key: the dock reads it, so the group follows the dock too.
    const dockGroup = new Adw.PreferencesGroup({
        title: _('Dock'),
        description: _('Turn on “Dock” in Main to use this setting.'),
    });
    bind('dock-enabled', dockGroup);
    dockGroup.add(
        switchRow(
            'dock-follow-overview-theme',
            _('Follow overview theme'),
            _(
                'Workspace buttons and hovered icons are glass. Needs Shell styling with Glass Workspaces.',
            ),
        ),
    );
    page.add(dockGroup);

    const shellGroup = styleGroup(_('Shell'));
    shellGroup.add(
        switchRow(
            'shellstyle-dark',
            _('Dark style for the shell'),
            _(
                'Menus, the dock and the rest of the shell stay dark when the light style is chosen. Apps keep the light style.',
            ),
        ),
    );
    shellGroup.add(
        switchRow(
            'shellstyle-glass-windows',
            _('Windows behind the glass'),
            _(
                'The glass dock and menus blur the windows under them, not only the wallpaper. Uses more graphics power while a window under them changes.',
            ),
        ),
    );

    return page;
}

/**
 * @param {object} range
 * @param {number} range.lower
 * @param {number} range.upper
 * @returns {Gtk.Scale}
 */
function scale({lower, upper}) {
    return new Gtk.Scale({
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
}

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.ActionRow}
 */
function darkenRow(settings) {
    const darken = scale({lower: 0, upper: 90});
    settings.bind(
        'shellstyle-darken',
        darken.adjustment,
        'value',
        Gio.SettingsBindFlags.DEFAULT,
    );
    const row = new Adw.ActionRow({
        title: _('Darken'),
        subtitle: _('Dim the wallpaper behind the overview.'),
    });
    row.add_suffix(darken);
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
    const level = scale({lower, upper});
    level.add_mark(mark, Gtk.PositionType.BOTTOM, null);
    settings.bind(key, level.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
    const row = new Adw.ActionRow({title: _('Blur level')});
    row.add_suffix(level);
    settings.bind(switchKey, row, 'sensitive', Gio.SettingsBindFlags.GET);
    return row;
}
