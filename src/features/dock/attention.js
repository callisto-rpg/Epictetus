// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import Graphene from 'gi://Graphene';

/** @typedef {'none' | 'bounce' | 'wiggle'} AttentionStyle */

/** One cycle: the movement, then a rest until the next one. */
const PERIOD = {bounce: 1400, wiggle: 1600};
/** Fraction of the period that moves. */
const ACTIVE = {bounce: 0.5, wiggle: 0.4};
const BOUNCE_HEIGHT = 20;
const WIGGLE_ANGLE = 14;

/**
 * Height of a bounce, 0..1: a full hop, then a lower one.
 *
 * @param {number} progress - 0..1 through the cycle
 * @returns {number}
 */
export function bounceCurve(progress) {
    const t = progress / ACTIVE.bounce;
    if (t >= 1) return 0;
    return Math.abs(Math.sin(2 * Math.PI * t)) * (t < 0.5 ? 1 : 0.4);
}

/**
 * Rotation of a wiggle in degrees: four swings that die down.
 *
 * @param {number} progress - 0..1 through the cycle
 * @returns {number}
 */
export function wiggleCurve(progress) {
    const t = progress / ACTIVE.wiggle;
    if (t >= 1) return 0;
    return WIGGLE_ANGLE * Math.sin(8 * Math.PI * t) * (1 - t);
}

/**
 * Animates the icons of apps that demand attention.
 *
 * Offsets are relative to the dock's slide (`dock.translation_y`), so an icon
 * keeps moving where it would be on a shown dock while the dock itself is
 * hidden: a bounce pops out of the bottom edge, a wiggle stays up.
 */
export class AttentionAnimator {
    /** @type {Clutter.Actor} */
    #dock;
    /** @type {Set<Clutter.Actor>} */
    #icons = new Set();
    /** @type {AttentionStyle} */
    #style = 'none';
    /** @type {Clutter.Timeline | null} */
    #timeline = null;

    /** @param {Clutter.Actor} dock - the actor that slides */
    constructor(dock) {
        this.#dock = dock;
    }

    /** @returns {boolean} whether an icon is moving or held up */
    get active() {
        return this.#timeline !== null;
    }

    /** @param {AttentionStyle} style */
    setStyle(style) {
        if (style === this.#style) return;
        this.#style = style;
        this.#restart();
    }

    /**
     * Icons must be removed from here before they are destroyed.
     *
     * @param {Clutter.Actor[]} icons
     */
    setIcons(icons) {
        const next = new Set(icons);
        for (const icon of this.#icons) if (!next.has(icon)) reset(icon);
        const changed =
            next.size !== this.#icons.size || icons.some(i => !this.#icons.has(i));
        this.#icons = next;
        if (changed) this.#restart();
    }

    #restart() {
        this.#stop();
        if (this.#style === 'none' || !this.#icons.size) return;

        for (const icon of this.#icons)
            icon.pivot_point = new Graphene.Point({x: 0.5, y: 0.5});
        this.#timeline = new Clutter.Timeline({
            actor: this.#dock,
            duration: PERIOD[this.#style],
            repeat_count: -1,
        });
        this.#timeline.connect('new-frame', () => this.#frame());
        this.#timeline.start();
        this.#frame();
    }

    #frame() {
        const progress = this.#timeline.get_progress();
        const slide = this.#dock.translation_y;
        for (const icon of this.#icons) {
            if (this.#style === 'bounce') {
                icon.translation_y = -(slide + BOUNCE_HEIGHT) * bounceCurve(progress);
            } else {
                icon.translation_y = -slide;
                icon.rotation_angle_z = wiggleCurve(progress);
            }
        }
    }

    #stop() {
        this.#timeline?.stop();
        this.#timeline = null;
        for (const icon of this.#icons) reset(icon);
    }

    destroy() {
        this.#stop();
        this.#icons.clear();
    }
}

/** @param {Clutter.Actor} icon */
function reset(icon) {
    icon.translation_y = 0;
    icon.rotation_angle_z = 0;
}
