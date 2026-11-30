// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2023 Aryan20
// SPDX-FileCopyrightText: 2013 otto.allmendinger@gmail.com

/*
 * Force quit: click a window to kill its process.
 *
 * Copied from Logo Menu (logomenu@aryan_k) 45, selection.js,
 * https://github.com/Aryan20/Logomenu, MIT. Logo Menu took it from
 * https://github.com/meghprkh/force-quit (selection.js, 753a4e4). Here the
 * Capture and SelectionWindow classes are merged, the GNOME < 50 cursor path
 * is dropped, and the code is formatted for this project. See CREDITS.md.
 *
 * The MIT License (MIT)
 * Copyright (c) 2023 Aryan20
 * Copyright (c) 2013 otto.allmendinger@gmail.com
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
 * FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 * CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/** Windows that are part of the desktop rather than an app. */
const PROTECTED_WINDOW_TYPES = Object.freeze([
    Meta.WindowType.DESKTOP,
    Meta.WindowType.DOCK,
]);

/**
 * A modal, crosshair-cursor grab. A left click on an app window kills it;
 * a right click or Escape cancels.
 */
export class SelectionWindow {
    /** @type {St.Widget | null} */
    #area;
    /** @type {Clutter.Grab | null} */
    #grab;
    #shellPid = getShellPid();

    constructor() {
        this.#area = new St.Widget({
            name: 'area-selection',
            style_class: 'area-selection',
            reactive: true,
            x: -10,
            y: -10,
        });
        Main.uiGroup.add_child(this.#area);
        this.#grab = Main.pushModal(this.#area);

        // An error while holding the grab would leave the session unresponsive.
        try {
            this.#area.connect('captured-event', (_actor, event) => this.#onEvent(event));
            this.#area.set_cursor_type(Clutter.CursorType.CROSSHAIR);
        } catch (e) {
            this.stop();
            throw e;
        }
    }

    /** Release the grab. Safe to call more than once. */
    stop() {
        if (!this.#area) return;
        Main.popModal(this.#grab);
        this.#area.destroy();
        this.#area = null;
        this.#grab = null;
    }

    /**
     * @param {Clutter.Event} event
     * @returns {boolean}
     */
    #onEvent(event) {
        const type = event.type();
        if (type === Clutter.EventType.KEY_PRESS) {
            if (event.get_key_symbol() === Clutter.KEY_Escape) this.stop();
            return Clutter.EVENT_STOP;
        }
        if (type !== Clutter.EventType.BUTTON_PRESS) return Clutter.EVENT_PROPAGATE;

        if (event.get_button() === Clutter.BUTTON_SECONDARY) {
            this.stop();
            return Clutter.EVENT_STOP;
        }

        const [x, y] = event.get_coords();
        const metaWindow = windowActorAt(x, y)?.get_meta_window();
        // Shell UI, the desktop and protected windows keep the selection going.
        if (!isKillable(metaWindow, this.#shellPid)) return Clutter.EVENT_STOP;

        // Release the grab first so a failing kill can't leave the shell modal.
        this.stop();
        try {
            metaWindow.kill();
        } catch (e) {
            console.error(`Epictetus: failed to force quit window: ${e}`);
        }
        return Clutter.EVENT_STOP;
    }
}

/** @returns {number} the PID of GNOME Shell, or -1 if unknown */
function getShellPid() {
    try {
        return Gio.Credentials.new().get_unix_pid();
    } catch {
        return -1;
    }
}

/**
 * The window actually under the pointer, so shell UI covering a window
 * (panel, notifications) doesn't select the window behind it.
 *
 * @param {number} x
 * @param {number} y
 * @returns {Meta.WindowActor | null}
 */
function windowActorAt(x, y) {
    let actor = global.stage.get_actor_at_pos(Clutter.PickMode.ALL, x, y);
    while (actor && !(actor instanceof Meta.WindowActor)) actor = actor.get_parent();
    return actor;
}

/**
 * kill() SIGKILLs the process owning the window, so a window owned by the
 * shell, or one whose owner is unknown, would take the session down.
 *
 * @param {Meta.Window | undefined} metaWindow
 * @param {number} shellPid
 * @returns {boolean}
 */
function isKillable(metaWindow, shellPid) {
    if (!metaWindow || metaWindow.is_override_redirect()) return false;
    if (PROTECTED_WINDOW_TYPES.includes(metaWindow.get_window_type())) return false;
    const pid = metaWindow.get_pid();
    return shellPid > 0 && pid > 0 && pid !== shellPid;
}
