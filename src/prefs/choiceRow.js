// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

/**
 * A combo row for a string key with fixed choices.
 *
 * @param {import('@girs/gio-2.0').default.Settings} settings
 * @param {string} key
 * @param {string} title
 * @param {string} subtitle
 * @param {Array<[string, string]>} choices - [value, label]
 * @returns {Adw.ComboRow}
 */
export function choiceRow(settings, key, title, subtitle, choices) {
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
