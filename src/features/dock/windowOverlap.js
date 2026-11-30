// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Approach inspired by Dash to Dock's intellihide.js
// (https://github.com/micheleg/dash-to-dock, GPL-2.0-or-later); no code copied.
// See CREDITS.md.

import Meta from 'gi://Meta';

import {SignalTracker} from '../../core/signalTracker.js';

/** Window types that can cover the dock (not the desktop, docks or menus). */
const COVERING_TYPES = new Set([
    Meta.WindowType.NORMAL,
    Meta.WindowType.DIALOG,
    Meta.WindowType.MODAL_DIALOG,
    Meta.WindowType.UTILITY,
    Meta.WindowType.TOOLBAR,
    Meta.WindowType.SPLASHSCREEN,
]);

const WINDOW_SIGNALS = ['position-changed', 'size-changed', 'notify::minimized'];

/**
 * @typedef {object} Rect
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/**
 * Tells whether a window of the active workspace overlaps a rectangle (the
 * dock's shown area). Calls `onChange` when the answer changes.
 */
export class WindowOverlap {
    #signals = new SignalTracker();
    #workspaceSignals = new SignalTracker();
    #windowSignals = new SignalTracker();
    /** @type {() => Rect | null} */
    #getRect;
    /** @type {(overlaps: boolean) => void} */
    #onChange;
    #laterId = 0;
    overlaps = false;

    /**
     * @param {() => Rect | null} getRect
     * @param {(overlaps: boolean) => void} onChange
     */
    constructor(getRect, onChange) {
        this.#getRect = getRect;
        this.#onChange = onChange;
        this.#signals.connect(global.workspace_manager, 'active-workspace-changed', () =>
            this.#watchWorkspace(),
        );
        this.#watchWorkspace();
    }

    #watchWorkspace() {
        this.#workspaceSignals.disconnectAll();
        const workspace = global.workspace_manager.get_active_workspace();
        for (const signal of ['window-added', 'window-removed']) {
            this.#workspaceSignals.connect(workspace, signal, () => this.#watchWindows());
        }
        this.#watchWindows();
    }

    #watchWindows() {
        this.#windowSignals.disconnectAll();
        const workspace = global.workspace_manager.get_active_workspace();
        for (const window of workspace.list_windows()) {
            for (const signal of WINDOW_SIGNALS)
                this.#windowSignals.connect(window, signal, () => this.check());
        }
        this.check();
    }

    /** Recompute before the next frame (moves fire many signals per frame). */
    check() {
        if (this.#laterId) return;
        this.#laterId = global.compositor
            .get_laters()
            .add(Meta.LaterType.BEFORE_REDRAW, () => {
                this.#laterId = 0;
                this.#update();
                return false;
            });
    }

    #update() {
        const rect = this.#getRect();
        const overlaps =
            !!rect &&
            global.workspace_manager
                .get_active_workspace()
                .list_windows()
                .some(w => covers(w, rect));
        if (overlaps === this.overlaps) return;
        this.overlaps = overlaps;
        this.#onChange(overlaps);
    }

    destroy() {
        if (this.#laterId) global.compositor.get_laters().remove(this.#laterId);
        this.#laterId = 0;
        this.#windowSignals.disconnectAll();
        this.#workspaceSignals.disconnectAll();
        this.#signals.disconnectAll();
    }
}

/**
 * @param {Meta.Window} window
 * @param {Rect} rect
 * @returns {boolean}
 */
function covers(window, rect) {
    if (!COVERING_TYPES.has(window.get_window_type())) return false;
    if (!window.showing_on_its_workspace()) return false;
    const f = window.get_frame_rect();
    return (
        f.x < rect.x + rect.width &&
        f.x + f.width > rect.x &&
        f.y < rect.y + rect.height &&
        f.y + f.height > rect.y
    );
}
