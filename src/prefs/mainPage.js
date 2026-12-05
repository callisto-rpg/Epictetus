// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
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
 * Each preset starts from the defaults and sets these keys on top, as
 * [GVariant type, value].
 *
 * @type {Readonly<Record<string, Readonly<Record<string, [string, unknown]>>>>}
 */
const PRESETS = Object.freeze({
    laptop: Object.freeze({}),
    desktop: Object.freeze({
        'topbar-gesture-enabled': ['b', false],
        'dock-new-workspace-buttons': ['b', true],
        'dock-tooltips': ['b', true],
    }),
    television: Object.freeze({
        'topbar-autohide': ['b', false],
        'topbar-height': ['i', 200],
        'topbar-gesture-enabled': ['b', false],
        'topbar-hover-menus': ['b', false],
        'dock-new-workspace-buttons': ['b', true],
        'dock-visibility': ['s', 'always'],
        'dock-size': ['i', 200],
        'dock-tooltips': ['b', true],
        'dock-workspace-names': ['b', true],
    }),
});

/**
 * A button that applies a preset, after confirmation.
 *
 * @param {Gio.Settings} settings
 * @param {keyof typeof PRESETS} preset
 * @param {string} label
 * @param {string} tooltip
 * @returns {Gtk.Button}
 */
function presetButton(settings, preset, label, tooltip) {
    const button = new Gtk.Button({label, tooltip_text: tooltip, hexpand: true});
    button.connect('clicked', () => {
        const dialog = new Adw.AlertDialog({
            heading: _('Apply the “%s” preset?').format(label),
            body: _('Every Epictetus setting is replaced by the preset’s.'),
            close_response: 'cancel',
            default_response: 'cancel',
        });
        dialog.add_response('cancel', _('Cancel'));
        dialog.add_response('apply', _('Apply'));
        dialog.set_response_appearance('apply', Adw.ResponseAppearance.DESTRUCTIVE);
        dialog.connect('response', (_dialog, response) => {
            if (response !== 'apply') return;
            settings.delay();
            for (const key of settings.settings_schema.list_keys()) settings.reset(key);
            for (const [key, [type, value]] of Object.entries(PRESETS[preset]))
                settings.set_value(key, new GLib.Variant(type, value));
            settings.apply();
        });
        dialog.present(button);
    });
    return button;
}

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesGroup}
 */
function buildPresetsGroup(settings) {
    const group = new Adw.PreferencesGroup({title: _('Apply Presets')});
    const box = new Gtk.Box({spacing: 12, homogeneous: true});
    box.append(
        presetButton(
            settings,
            'laptop',
            _('Laptop'),
            _('For devices with multitouch touchpad & keyboard input.'),
        ),
    );
    box.append(
        presetButton(
            settings,
            'desktop',
            _('Desktop'),
            _('For devices with mouse & keyboard input.'),
        ),
    );
    box.append(
        presetButton(
            settings,
            'television',
            _('Television'),
            _('For large screen living room devices.'),
        ),
    );
    group.add(box);
    return group;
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
    page.add(buildPresetsGroup(settings));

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
    page.add(featuresGroup);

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
