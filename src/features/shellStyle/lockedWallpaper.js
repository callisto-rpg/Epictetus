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

    constructor() {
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
                    this.insert_child_below(
                        new WorkspaceBackground(workspace, monitor),
                        null,
                    );
                },
        );
    }

    destroy() {
        this.#injections.clear();
    }
}
