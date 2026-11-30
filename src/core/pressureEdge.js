// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/** Same window as GNOME's hot corner (HOT_CORNER_PRESSURE_TIMEOUT). */
const PRESSURE_TIMEOUT = 1000;

/**
 * A pressure barrier along the top or bottom edge of the primary monitor.
 *
 * The barrier stops one panel height short of each corner, so it never
 * overlaps the corners (the built-in hot corner, the corners feature). It is
 * not created when another monitor touches that edge, where it would block
 * the pointer from crossing over.
 */
export class PressureEdge {
    /** @type {St.Side} */
    #side;
    /** @type {() => void} */
    #onTrigger;
    /** @type {Layout.PressureBarrier | null} */
    #pressure = null;
    /** @type {Meta.Barrier | null} */
    #barrier = null;
    #triggerId = 0;

    /**
     * @param {St.Side} side - St.Side.TOP or St.Side.BOTTOM
     * @param {() => void} onTrigger
     */
    constructor(side, onTrigger) {
        this.#side = side;
        this.#onTrigger = onTrigger;
    }

    /**
     * (Re)create the barrier for the current monitor layout.
     *
     * @param {number} threshold - pressure in pixels
     */
    update(threshold) {
        this.destroy();

        const monitor = Main.layoutManager.primaryMonitor;
        const top = this.#side === St.Side.TOP;
        if (!monitor || hasNeighbour(monitor, top)) return;

        const inset = Main.layoutManager.panelBox.height;
        const y = top ? monitor.y : monitor.y + monitor.height;
        this.#pressure = new Layout.PressureBarrier(
            threshold,
            PRESSURE_TIMEOUT,
            Shell.ActionMode.NORMAL,
        );
        this.#triggerId = this.#pressure.connect('trigger', () => this.#onTrigger());
        this.#barrier = new Meta.Barrier({
            backend: global.backend,
            x1: monitor.x + inset,
            x2: monitor.x + monitor.width - inset,
            y1: y,
            y2: y,
            directions: top
                ? Meta.BarrierDirection.POSITIVE_Y
                : Meta.BarrierDirection.NEGATIVE_Y,
        });
        this.#pressure.addBarrier(this.#barrier);
    }

    destroy() {
        if (this.#pressure) {
            this.#pressure.disconnect(this.#triggerId);
            this.#pressure.destroy();
            this.#pressure = null;
        }
        this.#barrier?.destroy();
        this.#barrier = null;
    }
}

/**
 * @param {Layout.Monitor} monitor
 * @param {boolean} above - look above the monitor, else below
 * @returns {boolean}
 */
function hasNeighbour(monitor, above) {
    return Main.layoutManager.monitors.some(
        m =>
            m !== monitor &&
            (above ? m.y + m.height === monitor.y : m.y === monitor.y + monitor.height) &&
            m.x < monitor.x + monitor.width &&
            m.x + m.width > monitor.x,
    );
}
