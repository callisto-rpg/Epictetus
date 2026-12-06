// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Lock Wallpaper (shellstyle-lock-wallpaper): while switching workspaces only
 * the windows slide, the wallpaper stays in place. The switch animation gives
 * each workspace its own wallpaper; they are left out and one is drawn under
 * all of them instead.
 */

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {
    MonitorGroup,
    WorkspaceBackground,
    WorkspaceGroup,
} from 'resource:///org/gnome/shell/ui/workspaceAnimation.js';

export class LockedWallpaper {
    #injections = new InjectionManager();
    /** @type {import('./parallax.js').Parallax | null} pans the wallpaper drawn here */
    parallax = null;

    constructor() {
        const owner = this;
        this.#injections.overrideMethod(
            WorkspaceGroup.prototype,
            '_createBackground',
            () => function () {},
        );
        this.#injections.overrideMethod(
            MonitorGroup.prototype,
            '_init',
            original =>
                /**
                 * @this {any} the new MonitorGroup
                 * @param {any} monitor
                 * @param {...any} args
                 */
                function (monitor, ...args) {
                    original.call(this, monitor, ...args);
                    // Below the sliding workspaces, and destroyed with them.
                    const workspace = global.workspace_manager.get_active_workspace();
                    const background = new WorkspaceBackground(workspace, monitor);
                    this.insert_child_below(background, null);
                    owner.parallax?.track(background.get_first_child());
                },
        );
    }

    destroy() {
        this.#injections.clear();
    }
}
