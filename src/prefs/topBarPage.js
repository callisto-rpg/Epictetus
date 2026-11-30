// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildShortcutRow} from './shortcutRow.js';

/**
 * @param {Gio.Settings} settings
 * @param {string} key
 * @param {string} title
 * @param {string} [subtitle]
 * @returns {Adw.SwitchRow}
 */
function switchRow(settings, key, title, subtitle = '') {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

/**
 * @param {Gio.Settings} settings
 * @param {string} key
 * @param {object} params
 * @param {string} params.title
 * @param {string} params.subtitle
 * @param {number} params.lower
 * @param {number} params.upper
 * @param {number} params.step
 * @param {number} [params.digits]
 * @returns {Adw.SpinRow}
 */
function spinRow(settings, key, {title, subtitle, lower, upper, step, digits = 0}) {
    const row = new Adw.SpinRow({
        title,
        subtitle,
        digits,
        adjustment: new Gtk.Adjustment({
            lower,
            upper,
            step_increment: step,
            page_increment: step * 10,
        }),
    });
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesPage}
 */
export function buildTopBarPage(settings) {
    const page = new Adw.PreferencesPage({
        title: _('Top bar'),
        icon_name: 'go-top-symbolic',
    });
    const bindEnabled = (widget, key = 'topbar-enabled') =>
        settings.bind(key, widget, 'sensitive', Gio.SettingsBindFlags.GET);

    const revealGroup = new Adw.PreferencesGroup({
        title: _('Reveal on the Desktop'),
        description: _(
            'The top bar is hidden on the desktop and shown in the overview. ' +
                'Turn on “Top bar tweaks” in Main to use these settings.',
        ),
    });
    bindEnabled(revealGroup);

    revealGroup.add(
        switchRow(
            settings,
            'topbar-gesture-enabled',
            _('Touchpad swipe'),
            _('Swipe down with three fingers. Keep pulling to open the system menu.'),
        ),
    );

    revealGroup.add(
        switchRow(settings, 'topbar-shortcut-enabled', _('Keyboard shortcut')),
    );
    const shortcutRow = buildShortcutRow(settings, 'topbar-shortcut', _('Shortcut'));
    bindEnabled(shortcutRow, 'topbar-shortcut-enabled');
    revealGroup.add(shortcutRow);

    revealGroup.add(
        switchRow(
            settings,
            'topbar-pressure-enabled',
            _('Push against the top edge'),
            _('Move the pointer up against the top of the screen.'),
        ),
    );
    const pressureRow = spinRow(settings, 'topbar-pressure-threshold', {
        title: _('Pressure'),
        subtitle: _('How hard to push, in pixels'),
        lower: 20,
        upper: 500,
        step: 10,
    });
    bindEnabled(pressureRow, 'topbar-pressure-enabled');
    revealGroup.add(pressureRow);
    page.add(revealGroup);

    const hideGroup = new Adw.PreferencesGroup({title: _('Hiding')});
    bindEnabled(hideGroup);
    hideGroup.add(
        spinRow(settings, 'topbar-hide-delay', {
            title: _('Hide after'),
            subtitle: _('Seconds the revealed top bar stays'),
            lower: 0.5,
            upper: 30,
            step: 0.5,
            digits: 1,
        }),
    );
    page.add(hideGroup);

    return page;
}
