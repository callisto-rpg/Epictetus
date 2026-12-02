// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const LICENSE_URL = 'https://www.gnu.org/licenses/gpl-3.0.html';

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
    row.connect('activated', () =>
        new Gtk.UriLauncher({uri}).launch(row.get_root(), null, null),
    );
    return row;
}

/**
 * A row that resets every setting to its default, after confirmation.
 *
 * @param {Gio.Settings} settings
 * @returns {Adw.ButtonRow}
 */
function resetRow(settings) {
    const row = new Adw.ButtonRow({title: _('Reset to default')});
    row.add_css_class('destructive-action');
    row.connect('activated', () => {
        const dialog = new Adw.AlertDialog({
            heading: _('Reset all settings?'),
            body: _('Every Epictetus setting goes back to its default.'),
            close_response: 'cancel',
            default_response: 'cancel',
        });
        dialog.add_response('cancel', _('Cancel'));
        dialog.add_response('reset', _('Reset'));
        dialog.set_response_appearance('reset', Adw.ResponseAppearance.DESTRUCTIVE);
        dialog.connect('response', (_dialog, response) => {
            if (response !== 'reset') return;
            for (const key of settings.settings_schema.list_keys()) settings.reset(key);
        });
        dialog.present(row);
    });
    return row;
}

/**
 * @param {import('resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js').ExtensionPreferences} prefs
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesPage}
 */
export function buildMainPage(prefs, settings) {
    const page = new Adw.PreferencesPage({
        title: _('Main'),
        icon_name: 'preferences-system-symbolic',
    });

    const featuresGroup = new Adw.PreferencesGroup({title: _('Features')});
    const features = [
        [
            'topbar-enabled',
            _('Top bar tweaks'),
            _('Hide the top bar on the desktop and reveal it on demand.'),
        ],
        [
            'panelmenu-enabled',
            _('Epictetus menu'),
            _('Overview, Applications and Places buttons at the left of the top bar.'),
        ],
        [
            'dock-enabled',
            _('Dock'),
            _(
                'The apps of the current workspace at the bottom of the screen, with the other workspaces beside them.',
            ),
        ],
        [
            'corners-enabled',
            _('Hot corners'),
            _(
                'Actions for the corners of the screen, by pushing the pointer or clicking.',
            ),
        ],
        [
            'overview-enabled',
            _('Overview tweaks'),
            _('Open the overview at login and on empty workspaces.'),
        ],
        [
            'shellstyle-enabled',
            _('Shell styling'),
            _('A blurred overview background and glass workspaces.'),
        ],
    ];
    for (const [key, title, subtitle] of features) {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        featuresGroup.add(row);
    }
    featuresGroup.add(resetRow(settings));
    page.add(featuresGroup);

    const performanceGroup = new Adw.PreferencesGroup({title: _('Performance')});
    const windowsRow = new Adw.SwitchRow({
        title: _('Windows behind the glass'),
        subtitle: _(
            'The glass dock, menus and window switchers blur the windows under them, not only the wallpaper. Uses more graphics power while a window under them changes.',
        ),
    });
    settings.bind(
        'shellstyle-glass-windows',
        windowsRow,
        'active',
        Gio.SettingsBindFlags.DEFAULT,
    );
    settings.bind(
        'shellstyle-enabled',
        windowsRow,
        'sensitive',
        Gio.SettingsBindFlags.GET,
    );
    performanceGroup.add(windowsRow);
    page.add(performanceGroup);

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
