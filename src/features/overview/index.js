// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Overview tweaks: open the overview at login, and whenever the active
 * workspace changes to one without windows.
 */

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../../core/feature.js';

export default class OverviewFeature extends Feature {
    #laterId = 0;
    /** The shell's own start-in-overview choice, while we override it. */
    #startInOverview = /** @type {boolean | null} */ (null);

    enable() {
        if (
            Main.layoutManager._startingUp &&
            this.settings.get_boolean('overview-on-startup')
        )
            this.#showAtStartup();

        this.signals.connect(global.workspace_manager, 'active-workspace-changed', () =>
            this.#onWorkspaceChanged(),
        );
        this.debug('enabled');
    }

    disable() {
        if (this.#laterId) global.compositor.get_laters().remove(this.#laterId);
        this.#laterId = 0;
        // Only undo the override if the startup animation hasn't read it yet.
        if (this.#startInOverview !== null && !this.#startupPrepared())
            Main.layoutManager._startInOverview = this.#startInOverview;
        this.#startInOverview = null;
        this.debug('disabled');
    }

    /** @returns {boolean} whether the startup animation has picked desktop or overview */
    #startupPrepared() {
        const layout = Main.layoutManager;
        // The cover pane only exists between that choice and startup-complete.
        return !layout._startingUp || Boolean(layout._coverPane);
    }

    #showAtStartup() {
        const layout = Main.layoutManager;
        if (!layout._startInOverview && !this.#startupPrepared()) {
            // Let the shell run its own start-in-overview animation instead of
            // zooming into the desktop and then opening the overview.
            this.#startInOverview = false;
            layout._startInOverview = true;
            this.debug('startup: start in the overview');
            return;
        }
        if (layout._startInOverview) return;
        const id = this.signals.connect(layout, 'startup-complete', () => {
            this.signals.disconnect(id);
            this.debug('startup: show the overview');
            Main.overview.show();
        });
    }

    #onWorkspaceChanged() {
        if (!this.settings.get_boolean('overview-empty-workspace') || this.#laterId)
            return;
        // A touchpad switch activates the workspace from inside its animation's
        // completion; open the overview once that has finished.
        this.#laterId = global.compositor
            .get_laters()
            .add(Meta.LaterType.BEFORE_REDRAW, () => {
                this.#laterId = 0;
                if (this.#canShow() && this.#activeWorkspaceEmpty()) {
                    this.debug('empty workspace: show the overview');
                    Main.overview.show();
                }
                return GLib.SOURCE_REMOVE;
            });
    }

    /** @returns {boolean} */
    #canShow() {
        return (
            !Main.overview.visible &&
            !Main.layoutManager._startingUp &&
            Main.actionMode === Shell.ActionMode.NORMAL
        );
    }

    /**
     * Windows on every workspace (sticky, or on a secondary monitor when
     * workspaces are on the primary only) don't count.
     *
     * @returns {boolean}
     */
    #activeWorkspaceEmpty() {
        const workspace = global.workspace_manager.get_active_workspace();
        return !workspace
            .list_windows()
            .some(w => !w.skip_taskbar && !w.is_on_all_workspaces());
    }
}
