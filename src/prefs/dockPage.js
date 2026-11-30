// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

/**
 * A combo row for a string key with fixed choices.
 *
 * @param {Gio.Settings} settings
 * @param {string} key
 * @param {string} title
 * @param {string} subtitle
 * @param {Array<[string, string]>} choices - [value, label]
 * @returns {Adw.ComboRow}
 */
function choiceRow(settings, key, title, subtitle, choices) {
    const row = new Adw.ComboRow({
        title,
        subtitle,
        model: Gtk.StringList.new(choices.map(([, label]) => label)),
    });
    const values = choices.map(([value]) => value);
    const load = () => {
        row.selected = Math.max(0, values.indexOf(settings.get_string(key)));
    };
    load();
    const id = settings.connect(`changed::${key}`, load);
    row.connect('notify::selected', () => {
        const value = values[row.selected];
        if (value && value !== settings.get_string(key)) settings.set_string(key, value);
    });
    row.connect('destroy', () => settings.disconnect(id));
    return row;
}

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesPage}
 */
export function buildDockPage(settings) {
    const page = new Adw.PreferencesPage({
        title: _('Dock'),
        icon_name: 'go-bottom-symbolic',
    });
    const bindEnabled = widget =>
        settings.bind('dock-enabled', widget, 'sensitive', Gio.SettingsBindFlags.GET);

    const visibilityGroup = new Adw.PreferencesGroup({
        title: _('Visibility'),
        description: _(
            'The dock is always shown in the overview. ' +
                'Turn on “Dock” in Main to use these settings.',
        ),
    });
    bindEnabled(visibilityGroup);
    visibilityGroup.add(
        choiceRow(
            settings,
            'dock-visibility',
            _('Show the dock'),
            _('Push the pointer against the bottom edge to reveal a hidden dock.'),
            [
                ['always', _('Always')],
                ['autohide', _('Autohide')],
                ['dodge', _('Dodge windows')],
            ],
        ),
    );
    page.add(visibilityGroup);

    const animations = [
        ['none', _('None')],
        ['bounce', _('Bounce')],
        ['wiggle', _('Wiggle')],
    ];
    const attentionGroup = new Adw.PreferencesGroup({
        title: _('Windows Demanding Attention'),
        description: _('How the icon of an app that needs you moves.'),
    });
    bindEnabled(attentionGroup);
    attentionGroup.add(
        choiceRow(
            settings,
            'dock-attention-revealed',
            _('When the dock is shown'),
            '',
            animations,
        ),
    );
    attentionGroup.add(
        choiceRow(
            settings,
            'dock-attention-hidden',
            _('When the dock is hidden'),
            _('The icon pops out of the bottom edge.'),
            animations,
        ),
    );
    page.add(attentionGroup);

    return page;
}
