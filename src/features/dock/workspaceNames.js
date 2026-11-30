// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Gio from 'gi://Gio';
import Meta from 'gi://Meta';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

const KEY = 'workspace-names';

/**
 * Workspace names, kept in GNOME's own `workspace-names` list (by position).
 *
 * Names follow their workspace when one is inserted before it (the shell's
 * `insertWorkspace`: the dock's left "+", Super+Shift+Page Up on the first
 * workspace, a window dropped before the first one in the overview) or when
 * one before it is removed (an emptied dynamic workspace).
 */
export class WorkspaceNames {
    #settings = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
    #signals = new SignalTracker();
    #injections = new InjectionManager();

    /** @param {() => void} onChange */
    constructor(onChange) {
        this.#signals.connect(this.#settings, `changed::${KEY}`, () => onChange());
        this.#signals.connect(
            global.workspace_manager,
            'workspace-removed',
            (_m, index) => this.#edit(names => names.splice(index, 1)),
        );
        // Main.wm is the only WindowManager, so patching its prototype is enough.
        this.#injections.overrideMethod(
            Object.getPrototypeOf(Main.wm),
            'insertWorkspace',
            original =>
                (pos, ...args) => {
                    // It does nothing with static workspaces.
                    if (Meta.prefs_get_dynamic_workspaces()) {
                        this.#edit(list => {
                            if (pos < list.length) list.splice(pos, 0, '');
                        });
                    }
                    return original.call(Main.wm, pos, ...args);
                },
        );
    }

    destroy() {
        this.#injections.clear();
        this.#signals.disconnectAll();
    }

    /**
     * @param {number} index
     * @returns {string} the name, or '' if it has none
     */
    get(index) {
        return this.#settings.get_strv(KEY)[index]?.trim() ?? '';
    }

    /**
     * @param {number} index
     * @param {string} name - '' removes it
     */
    set(index, name) {
        this.#edit(list => {
            while (list.length <= index) list.push('');
            list[index] = name.trim();
        });
    }

    /** @param {(names: string[]) => void} change - edits the list in place */
    #edit(change) {
        const names = this.#settings.get_strv(KEY);
        change(names);
        while (names.length && !names[names.length - 1]) names.pop();
        if (names.join('\n') !== this.#settings.get_strv(KEY).join('\n'))
            this.#settings.set_strv(KEY, names);
    }
}
