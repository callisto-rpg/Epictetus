// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * The Overview menu: every open window, by workspace, with its app's icon
 * and its title. Windows on all workspaces come last.
 */

import Shell from 'gi://Shell';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

/** @returns {Array<import('gi://Meta').default.Window[]>} non-empty groups, in order */
function windowGroups() {
    const windows = global.display
        .list_all_windows()
        .filter(w => !w.is_skip_taskbar() && !w.is_override_redirect())
        .sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());
    const manager = global.workspace_manager;
    const groups = [];
    for (let i = 0; i < manager.n_workspaces; i++) {
        const workspace = manager.get_workspace_by_index(i);
        groups.push(
            windows.filter(
                w => !w.is_on_all_workspaces() && w.get_workspace() === workspace,
            ),
        );
    }
    groups.push(windows.filter(w => w.is_on_all_workspaces()));
    return groups.filter(group => group.length > 0);
}

/**
 * Fills `menu` each time it opens, until destroy().
 */
export class WindowsMenu {
    #menu;
    #openId;

    /** @param {PopupMenu.PopupMenu} menu */
    constructor(menu) {
        this.#menu = menu;
        // An empty menu doesn't open, so it is filled ahead of the first open.
        this.#fill();
        this.#openId = menu.connect('open-state-changed', (_menu, open) => {
            if (open) this.#fill();
        });
    }

    destroy() {
        this.#menu.disconnect(this.#openId);
        this.#menu.removeAll();
    }

    #fill() {
        this.#menu.removeAll();
        const groups = windowGroups();
        if (groups.length === 0) {
            this.#menu.addMenuItem(
                new PopupMenu.PopupMenuItem(_('No Open Windows'), {reactive: false}),
            );
            return;
        }
        const tracker = Shell.WindowTracker.get_default();
        groups.forEach((group, i) => {
            if (i > 0) this.#menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            for (const window of group) {
                const app = tracker.get_window_app(window);
                const item = new PopupMenu.PopupImageMenuItem(
                    window.get_title() || app?.get_name() || '',
                    app?.get_icon() ?? 'application-x-executable-symbolic',
                );
                item.add_style_class_name('epictetus-window-item');
                item.connect('activate', (_item, event) =>
                    Main.activateWindow(window, event?.get_time()),
                );
                this.#menu.addMenuItem(item);
            }
        });
    }
}
