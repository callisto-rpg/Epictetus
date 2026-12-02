// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

const FADE_TIME = 150;
/** Space around and between the windows, in pixels. */
const GAP = 32;

/**
 * Spreads some windows (an app's) in a grid over the primary monitor, like
 * the overview with only them. Click one to focus it; click elsewhere or
 * press Escape to leave.
 */
export class WindowSpread {
    #signals = new SignalTracker();
    /** @type {object | null} */
    #grab = null;
    #closed = false;

    /** @param {import('gi://Meta').default.Window[]} windows */
    constructor(windows) {
        const monitor = Main.layoutManager.primaryMonitor;
        this.actor = new St.Widget({
            style_class: 'epictetus-window-spread',
            reactive: true,
            x: monitor.x,
            y: monitor.y,
            width: monitor.width,
            height: monitor.height,
            opacity: 0,
        });
        Main.layoutManager.addTopChrome(this.actor);

        const columns = Math.ceil(Math.sqrt(windows.length));
        const rows = Math.ceil(windows.length / columns);
        const cellWidth = (monitor.width - GAP) / columns - GAP;
        const cellHeight = (monitor.height - GAP) / rows - GAP;
        windows.forEach((window, i) => {
            const source = window.get_compositor_private();
            const frame = window.get_frame_rect();
            const scale = Math.min(1, cellWidth / frame.width, cellHeight / frame.height);
            const width = frame.width * scale;
            const height = frame.height * scale;
            const button = new St.Button({
                style_class: 'epictetus-window-spread-window',
                x: GAP + (i % columns) * (cellWidth + GAP) + (cellWidth - width) / 2,
                y:
                    GAP +
                    Math.floor(i / columns) * (cellHeight + GAP) +
                    (cellHeight - height) / 2,
                width,
                height,
            });
            // The actor's buffer is larger than the frame (shadows, borders).
            const [bx, by] = [source.x - frame.x, source.y - frame.y];
            const clone = new Clutter.Clone({
                source,
                x: bx * scale,
                y: by * scale,
                scale_x: scale,
                scale_y: scale,
            });
            const bin = new Clutter.Actor({clip_to_allocation: true});
            bin.add_child(clone);
            button.set_child(bin);
            button.connect('clicked', () => {
                this.close();
                Main.activateWindow(window);
            });
            this.actor.add_child(button);
            this.#signals.connect(window, 'unmanaged', () => this.close());
        });

        this.actor.connect('button-release-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            this.close();
            return Clutter.EVENT_STOP;
        });
        this.#grab = Main.pushModal(this.actor);
        this.actor.grab_key_focus();
        this.actor.ease({opacity: 255, duration: FADE_TIME});
    }

    /** @returns {boolean} */
    get closed() {
        return this.#closed;
    }

    close() {
        if (this.#closed) return;
        this.#closed = true;
        this.#signals.disconnectAll();
        Main.popModal(this.#grab);
        this.#grab = null;
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
    }
}
