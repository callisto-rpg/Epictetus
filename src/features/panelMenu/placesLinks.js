// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * The Places menu's quick links: recent files from the GTK recent list, or
 * the files starred in Files (Nautilus). Files keeps its stars in a private
 * TinySPARQL database that only Files exports, so it is read with the
 * tinysparql command, which comes with LocalSearch.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'query_info_async');
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

/** The most links shown; the file manager's view has the rest. */
export const MAX_LINKS = 7;
/** Files that are gone are skipped, but only this many are checked. */
const MAX_CHECKED = 30;

export const LINK_SOURCES = Object.freeze({
    recent: Object.freeze({read: readRecent, viewUri: 'recent:///'}),
    starred: Object.freeze({read: readStarred, viewUri: 'starred:///'}),
});

const STARRED_QUERY =
    'SELECT ?file { ?file a nautilus:File ; nautilus:starred true ; nrl:modified ?m } ' +
    `ORDER BY DESC(?m) LIMIT ${MAX_CHECKED}`;

/** @returns {Promise<string[]>} URIs, most recently used first */
async function readRecent() {
    const path = GLib.build_filenamev([GLib.get_user_data_dir(), 'recently-used.xbel']);
    const recent = new GLib.BookmarkFile();
    try {
        const [contents] = await Gio.File.new_for_path(path).load_contents_async(null);
        recent.load_from_data(contents);
    } catch {
        return [];
    }
    const time = uri => recent.get_modified_date_time(uri).to_unix();
    return recent
        .get_uris()
        .map(uri => ({uri, time: time(uri)}))
        .sort((a, b) => b.time - a.time)
        .slice(0, MAX_CHECKED)
        .map(({uri}) => uri);
}

/** @returns {Promise<string[]>} URIs, most recently starred first */
async function readStarred() {
    const database = GLib.build_filenamev([GLib.get_user_data_dir(), 'nautilus', 'tags']);
    // Without the database (nothing starred yet) the query fails.
    if (!GLib.find_program_in_path('tinysparql')) return [];
    try {
        const proc = Gio.Subprocess.new(
            ['tinysparql', 'query', '--database', database, '--query', STARRED_QUERY],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
        );
        const [stdout] = await proc.communicate_utf8_async(null, null);
        if (!proc.get_successful()) return [];
        // Results come one per line, indented, after a (translated) heading.
        return stdout
            .split('\n')
            .filter(line => line.startsWith('  '))
            .map(line => line.trim())
            .filter(uri => GLib.Uri.peek_scheme(uri));
    } catch {
        return [];
    }
}

/**
 * The first MAX_LINKS files that still exist.
 *
 * @param {string[]} uris
 * @returns {Promise<Array<{file: Gio.File, name: string, icon: Gio.Icon}>>}
 */
export async function existingFiles(uris) {
    const links = await Promise.all(
        uris.map(async uri => {
            const file = Gio.File.new_for_uri(uri);
            // Remote files could block on the network: listed as they are.
            if (!file.is_native()) {
                const icon = Gio.ThemedIcon.new('text-x-generic-symbolic');
                return {file, name: file.get_basename() ?? uri, icon};
            }
            try {
                const info = await file.query_info_async(
                    'standard::display-name,standard::symbolic-icon',
                    Gio.FileQueryInfoFlags.NONE,
                    GLib.PRIORITY_DEFAULT,
                    null,
                );
                return {
                    file,
                    name: info.get_display_name(),
                    icon: info.get_symbolic_icon(),
                };
            } catch {
                return null;
            }
        }),
    );
    return links.filter(link => link).slice(0, MAX_LINKS);
}

/**
 * Opens the file manager on a view of its own, such as recent:///.
 *
 * @param {string} uri
 * @param {number} timestamp
 */
export function openView(uri, timestamp) {
    const fileManager = Gio.AppInfo.get_default_for_type('inode/directory', false);
    if (!fileManager) throw new Error('No file manager installed');
    fileManager.launch_uris([uri], global.create_app_launch_context(timestamp, -1));
}
