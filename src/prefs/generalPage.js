// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const LICENSE_URL = 'https://www.gnu.org/licenses/gpl-3.0.html';

/**
 * @param {import('@girs/gtk-4.0').default.Widget} widget - any widget in the window
 * @param {string} uri
 */
function launchUri(widget, uri) {
    new Gtk.UriLauncher({uri}).launch(widget.get_root(), null, null);
}

/**
 * A row that opens `uri` when activated.
 *
 * @param {string} title
 * @param {string} subtitle
 * @param {string} uri
 * @returns {Adw.ActionRow}
 */
function linkRow(title, subtitle, uri) {
    const row = new Adw.ActionRow({title, subtitle, activatable: true});
    row.add_suffix(new Gtk.Image({icon_name: 'adw-external-link-symbolic'}));
    row.connect('activated', () => launchUri(row, uri));
    return row;
}

/**
 * @param {import('resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js').ExtensionPreferences} prefs
 * @param {import('@girs/gio-2.0').default.Settings} settings
 * @returns {Adw.PreferencesPage}
 */
export function buildGeneralPage(prefs, settings) {
    const page = new Adw.PreferencesPage({
        title: _('General'),
        icon_name: 'preferences-system-symbolic',
    });

    const debugGroup = new Adw.PreferencesGroup({title: _('Troubleshooting')});
    const debugRow = new Adw.SwitchRow({
        title: _('Debug logging'),
        subtitle: _('Write diagnostic messages to the system journal.'),
    });
    settings.bind('debug-logging', debugRow, 'active', Gio.SettingsBindFlags.DEFAULT);
    debugGroup.add(debugRow);
    page.add(debugGroup);

    const {metadata} = prefs;
    const aboutGroup = new Adw.PreferencesGroup({title: _('About')});
    aboutGroup.add(
        new Adw.ActionRow({
            title: metadata.name,
            subtitle: metadata['version-name'] ?? String(metadata.version ?? ''),
        }),
    );
    if (metadata.url)
        aboutGroup.add(linkRow(_('Source code'), metadata.url, metadata.url));

    const credits = prefs.dir.get_child('CREDITS.md');
    if (credits.query_exists(null)) {
        aboutGroup.add(
            linkRow(
                _('Credits'),
                _('Code borrowed from other extensions'),
                credits.get_uri(),
            ),
        );
    }
    aboutGroup.add(linkRow(_('License'), 'GPL-3.0-or-later', LICENSE_URL));
    page.add(aboutGroup);

    return page;
}
