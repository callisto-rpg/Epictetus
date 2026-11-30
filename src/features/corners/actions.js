// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2021-2024 GdH <G-dH@github.com>
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Adapted from Custom Hot Corners - Extended
// (custom-hot-corners-extended@G-dH.github.com) 50.0, GPL-3.0,
// https://github.com/G-dH/custom-hot-corners-extended ,
// src/extension/actions.js: toggling the app grid (showApplications), and
// moving the focused window or all windows of its app to the adjacent
// workspace, prepending a new workspace before the first one
// (moveWinToAdjacentWs, moveWinToNewWs). See CREDITS.md.

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/** Action ids, as stored in the `corners-*` keys. */
export const NONE = 'none';

/** @param {string} action */
export function runAction(action) {
    switch (action) {
        case 'overview':
            if (Main.overview.shouldToggleByCornerOrButton()) Main.overview.toggle();
            break;
        case 'app-grid':
            toggleAppGrid();
            break;
        case 'system-menu':
            Main.panel.toggleQuickSettings();
            break;
        case 'workspace-prev':
            switchWorkspace(-1);
            break;
        case 'workspace-next':
            switchWorkspace(1);
            break;
        case 'window-workspace-prev':
            moveWindows(-1, false);
            break;
        case 'window-workspace-next':
            moveWindows(1, false);
            break;
        case 'app-workspace-prev':
            moveWindows(-1, true);
            break;
        case 'app-workspace-next':
            moveWindows(1, true);
            break;
    }
}

function toggleAppGrid() {
    const {overview} = Main;
    const button = overview.dash.showAppsButton;
    if (!overview.visibleTarget) overview.showApps();
    else if (button.checked) overview.hide();
    else button.checked = true;
}

/**
 * @param {number} offset - -1 previous, 1 next
 * @returns {Meta.Workspace | null}
 */
function neighbour(offset) {
    const manager = global.workspace_manager;
    const index = manager.get_active_workspace_index() + offset;
    return index >= 0 && index < manager.n_workspaces
        ? manager.get_workspace_by_index(index)
        : null;
}

/** @param {number} offset */
function switchWorkspace(offset) {
    const workspace = neighbour(offset);
    if (workspace) Main.wm.actionMoveWorkspace(workspace);
}

/**
 * Move the focused window (or every window of its app on this workspace) to
 * the adjacent workspace, and follow it there.
 *
 * @param {number} offset - -1 previous, 1 next
 * @param {boolean} wholeApp
 */
function moveWindows(offset, wholeApp) {
    const manager = global.workspace_manager;
    const focus = global.display.focus_window;
    if (
        !focus ||
        focus.is_on_all_workspaces() ||
        focus.get_workspace() !== manager.get_active_workspace()
    )
        return;

    let windows = [focus];
    if (wholeApp) {
        const tracker = Shell.WindowTracker.get_default();
        const app = tracker.get_window_app(focus);
        windows = manager
            .get_active_workspace()
            .list_windows()
            .filter(w => !w.is_on_all_workspaces() && tracker.get_window_app(w) === app);
    }

    let target = neighbour(offset);
    // Before the first workspace: make a new one, as the shell does for
    // Super+Shift+Page Up.
    if (!target && offset < 0 && Meta.prefs_get_dynamic_workspaces()) {
        Main.wm.insertWorkspace(0);
        target = neighbour(offset);
    }
    if (!target) return;

    for (const window of windows) if (window !== focus) window.change_workspace(target);
    Main.wm.actionMoveWindow(focus, target);
}
