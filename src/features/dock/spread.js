// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

const FADE_TIME = 150;
/** Space around and between the windows, in pixels. */
const GAP = 16;
/** Each preview is at most this share of the monitor's width. */
const MAX_WIDTH = 0.25;
const BRIGHTNESS = 0.5;

/**
 * Small previews of some windows (an app's) in a centred row just above the
 * dock, over the blurred and darkened desktop. Click one to focus it; click
 * elsewhere or press Escape to leave.
 */
export class WindowSpread {
    #signals = new SignalTracker();
    /** @type {object | null} */
    #grab = null;
    #closed = false;
    /** @type {() => void} */
    #onClose;

    /**
     * @param {import('gi://Meta').default.Window[]} windows
     * @param {object} params
     * @param {number} params.bottom - stage y the row stays above (the dock's top)
     * @param {number} params.blurRadius - blur of the desktop behind
     * @param {() => void} params.onClose
     */
    constructor(windows, {bottom, blurRadius, onClose}) {
        this.#onClose = onClose;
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
        this.actor.add_effect(
            new Shell.BlurEffect({
                mode: Shell.BlurMode.BACKGROUND,
                radius: blurRadius,
                brightness: BRIGHTNESS,
            }),
        );
        Main.layoutManager.addTopChrome(this.actor);

        // One height for all, so the row is even: no preview wider than
        // MAX_WIDTH, and the row within the monitor and above the dock.
        const frames = windows.map(w => w.get_frame_rect());
        const ratios = frames.map(f => f.width / f.height);
        const space = Math.min(bottom - monitor.y, monitor.height) - 2 * GAP;
        const height = Math.min(
            (monitor.width * MAX_WIDTH) / Math.max(...ratios),
            (monitor.width - GAP * (windows.length + 1)) /
                ratios.reduce((a, b) => a + b, 0),
            Math.max(...frames.map(f => f.height)),
            space,
        );
        const totalWidth =
            ratios.reduce((sum, r) => sum + r * height, 0) + GAP * (windows.length - 1);
        let x = (monitor.width - totalWidth) / 2;
        const y = Math.min(bottom - monitor.y, monitor.height) - GAP - height;
        windows.forEach((window, i) => {
            const source = window.get_compositor_private();
            const frame = frames[i];
            const scale = height / frame.height;
            const width = frame.width * scale;
            const button = new St.Button({
                style_class: 'epictetus-window-spread-window',
                x,
                y,
                width,
                height,
            });
            x += width + GAP;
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
        this.#onClose();
    }
}
