// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {choiceRow} from './choiceRow.js';

/** Extensions that also act on screen corners (docs/decisions.md §6). */
const CONFLICTS = Object.freeze({
    'custom-hot-corners-extended@G-dH.github.com': 'Custom Hot Corners - Extended',
    'tiling-assistant@ubuntu.com': 'Tiling Assistant',
});
/** ExtensionState.ACTIVE in the shell's misc/extensionUtils.js. */
const ACTIVE = 1;

/**
 * Ask the shell whether an extension is active.
 *
 * @param {string} uuid
 * @returns {Promise<boolean>}
 */
function isActive(uuid) {
    return new Promise(resolve => {
        Gio.DBus.session.call(
            'org.gnome.Shell.Extensions',
            '/org/gnome/Shell/Extensions',
            'org.gnome.Shell.Extensions',
            'GetExtensionInfo',
            new GLib.Variant('(s)', [uuid]),
            new GLib.VariantType('(a{sv})'),
            Gio.DBusCallFlags.NONE,
            -1,
            null,
            (connection, result) => {
                try {
                    const [info] = connection.call_finish(result).recursiveUnpack();
                    resolve(info.state === ACTIVE);
                } catch {
                    resolve(false);
                }
            },
        );
    });
}

/** @param {Adw.Banner} banner */
async function showConflicts(banner) {
    const entries = Object.entries(CONFLICTS);
    const states = await Promise.all(entries.map(([uuid]) => isActive(uuid)));
    const active = entries.filter((_entry, i) => states[i]).map(([, name]) => name);
    if (active.length === 0) return;
    banner.title = _(
        'Also acting on screen corners: %s. Corner actions may clash.',
    ).replace('%s', active.join(', '));
    banner.revealed = true;
}

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesPage}
 */
export function buildCornersPage(settings) {
    const banner = new Adw.Banner();
    const page = new Adw.PreferencesPage({
        title: _('Corners'),
        icon_name: 'view-fullscreen-symbolic',
        banner,
    });
    showConflicts(banner).catch(logError);

    const actions = [
        ['none', _('No effect')],
        ['overview', _('Show the overview')],
        ['app-grid', _('App grid')],
        ['system-menu', _('System menu')],
        ['workspace-prev', _('Previous workspace')],
        ['workspace-next', _('Next workspace')],
        ['window-workspace-prev', _('Move window to the previous workspace')],
        ['window-workspace-next', _('Move window to the next workspace')],
        ['app-workspace-prev', _('Move app to the previous workspace')],
        ['app-workspace-next', _('Move app to the next workspace')],
    ];
    const triggers = [
        ['push', _('No click'), _('Push the pointer into the corner.')],
        ['left-click', _('Left click'), ''],
        ['right-click', _('Right click'), ''],
        ['middle-click', _('Middle click'), ''],
    ];
    const corners = [
        ['top-left', _('Top Left')],
        ['top-right', _('Top Right')],
        ['bottom-left', _('Bottom Left')],
        ['bottom-right', _('Bottom Right')],
    ];

    for (const [corner, title] of corners) {
        const group = new Adw.PreferencesGroup({title});
        if (corner === 'top-left') {
            group.description = _(
                'Corners of the primary monitor. Turn on “Hot corners” in Main to use these settings.',
            );
        }
        settings.bind('corners-enabled', group, 'sensitive', Gio.SettingsBindFlags.GET);

        for (const [trigger, label, subtitle] of triggers) {
            if (corner === 'top-left' && trigger === 'push') {
                // GNOME's own hot corner, left as it is.
                group.add(
                    new Adw.ActionRow({
                        title: label,
                        subtitle: _(
                            'Show the overview: GNOME’s hot corner, set in Settings › Multitasking.',
                        ),
                    }),
                );
                continue;
            }
            group.add(
                choiceRow(
                    settings,
                    `corners-${corner}-${trigger}`,
                    label,
                    subtitle,
                    actions,
                ),
            );
        }
        page.add(group);
    }

    return page;
}
