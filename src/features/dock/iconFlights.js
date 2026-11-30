// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import Graphene from 'gi://Graphene';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WINDOW_ANIMATION_TIME} from 'resource:///org/gnome/shell/ui/workspaceAnimation.js';

import {SignalTracker} from '../../core/signalTracker.js';

/**
 * @typedef {object} Rect
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/**
 * @typedef {object} Flight
 * @property {import('gi://Shell').default.App} app
 * @property {Rect} from - stage rectangle the icon starts from
 * @property {Clutter.Actor} to - actor whose place it flies to (followed
 *   every frame, so it may still be moving or growing)
 * @property {boolean} [fade] - fade out on the way (apps that end up behind
 *   a grid's "+")
 */

/**
 * @param {Clutter.Actor} actor
 * @returns {Rect}
 */
export function stageRect(actor) {
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    return {x, y, width, height};
}

/**
 * Under an ancestor at scale 0 (a dock item that just started growing) the
 * transform is degenerate and the rectangle comes out as NaN.
 *
 * @param {Rect} rect
 * @returns {boolean}
 */
function isValid(rect) {
    return [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite);
}

/**
 * Icons flying between the dock's places during a workspace switch, in step
 * with the shell's own switch animation. Each flight is a clone on top of
 * the shell; the target is hidden until the clone lands on it.
 */
export class IconFlights {
    #iconSize;
    /** @type {Array<{clone: Clutter.Actor, from: Rect, to: Clutter.Actor, fade: boolean}>} */
    #flights = [];
    /** @type {Set<Clutter.Actor>} */
    #targets = new Set();
    #targetSignals = new SignalTracker();
    /** @type {Clutter.Timeline | null} */
    #timeline = null;

    /** @param {number} iconSize - size the clones are drawn at */
    constructor(iconSize) {
        this.#iconSize = iconSize;
    }

    /**
     * @param {Clutter.Actor} timelineActor - its frame clock drives the flights
     * @param {Flight[]} flights
     */
    start(timelineActor, flights) {
        this.finish();
        flights = flights.filter(f => isValid(f.from));
        if (!flights.length) return;

        for (const {app, from, to, fade = false} of flights) {
            const clone = app.create_icon_texture(this.#iconSize);
            clone.set({
                width: this.#iconSize,
                height: this.#iconSize,
                pivot_point: new Graphene.Point({x: 0.5, y: 0.5}),
            });
            this.#place(
                clone,
                from.x + from.width / 2,
                from.y + from.height / 2,
                from.width,
            );
            Main.layoutManager.uiGroup.add_child(clone);
            const flight = {clone, from, to, fade};
            this.#flights.push(flight);
            if (!this.#targets.has(to)) {
                this.#targets.add(to);
                to.opacity = 0;
                this.#targetSignals.connect(to, 'destroy', () => this.#drop(to));
            }
        }

        this.#timeline = new Clutter.Timeline({
            actor: timelineActor,
            duration: WINDOW_ANIMATION_TIME,
            progress_mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });
        this.#timeline.connect('new-frame', () => this.#frame());
        this.#timeline.connect('completed', () => this.finish());
        this.#timeline.start();
        this.#frame();
    }

    #frame() {
        const t = this.#timeline.get_progress();
        for (const {clone, from, to, fade} of this.#flights) {
            const dest = stageRect(to);
            if (!isValid(dest)) continue;
            // Aim at the centre at the target's own size: a dock item that
            // is still growing squeezes its content sideways.
            const [, , width] = to.get_preferred_size();
            const lerp = (a, b) => a + (b - a) * t;
            this.#place(
                clone,
                lerp(from.x + from.width / 2, dest.x + dest.width / 2),
                lerp(from.y + from.height / 2, dest.y + dest.height / 2),
                lerp(from.width, width),
            );
            if (fade) clone.opacity = Math.round(255 * (1 - t));
        }
    }

    /**
     * @param {Clutter.Actor} clone
     * @param {number} centreX
     * @param {number} centreY
     * @param {number} size
     */
    #place(clone, centreX, centreY, size) {
        clone.set_position(centreX - this.#iconSize / 2, centreY - this.#iconSize / 2);
        clone.set_scale(size / this.#iconSize, size / this.#iconSize);
    }

    /** @param {Clutter.Actor} target - destroyed before its clones landed */
    #drop(target) {
        this.#targets.delete(target);
        this.#flights = this.#flights.filter(f => {
            if (f.to !== target) return true;
            f.clone.destroy();
            return false;
        });
    }

    /** Land every icon now. */
    finish() {
        this.#timeline?.stop();
        this.#timeline = null;
        this.#targetSignals.disconnectAll();
        for (const {clone} of this.#flights) clone.destroy();
        this.#flights = [];
        for (const target of this.#targets) target.opacity = 255;
        this.#targets.clear();
    }

    /** @returns {boolean} */
    get active() {
        return this.#timeline !== null;
    }
}
