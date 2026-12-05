// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';

/** Scroll distance (about a tenth of the touchpad units) before a swipe counts. */
const DECIDE_DISTANCE = 2;

const State = Object.freeze({
    NONE: 0,
    PENDING: 1,
    HANDLED: 2,
    IGNORED: 3,
});

/**
 * @typedef {object} MenuSwitchOptions
 * @property {() => boolean} canBegin - checked once at the start of a swipe
 * @property {() => boolean} naturalScroll - the touchpad natural-scroll setting
 * @property {(direction: -1 | 1) => void} onSwipe - fingers moved left (-1)
 *   or right (1); called once per swipe
 */

/**
 * Two-finger horizontal touchpad swipe, as one step left or right. Touchpads
 * send two-finger swipes as smooth scrolling, ended by a scroll of 0, 0
 * (like ScrollGesture in ui/swipeTracker.js). Feed it the open menu's scroll
 * events; handleEvent() returns whether the event was consumed.
 */
export class MenuSwitchGesture {
    /** @type {MenuSwitchOptions} */
    #options;
    #state = State.NONE;
    #dx = 0;
    #dy = 0;

    /** @param {MenuSwitchOptions} options */
    constructor(options) {
        this.#options = options;
    }

    /**
     * @param {Clutter.Event} event
     * @returns {boolean} Clutter.EVENT_STOP or Clutter.EVENT_PROPAGATE
     */
    handleEvent(event) {
        if (
            event.type() !== Clutter.EventType.SCROLL ||
            event.get_scroll_direction() !== Clutter.ScrollDirection.SMOOTH ||
            event.get_scroll_source() !== Clutter.ScrollSource.FINGER
        )
            return Clutter.EVENT_PROPAGATE;

        const [dx, dy] = event.get_scroll_delta();
        const handled = this.#state === State.HANDLED;
        if (dx === 0 && dy === 0) {
            this.#state = State.NONE;
            return handled ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        }
        if (this.#state === State.NONE) {
            this.#dx = this.#dy = 0;
            this.#state = this.#options.canBegin() ? State.PENDING : State.IGNORED;
        }
        if (this.#state !== State.PENDING)
            return handled ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;

        this.#dx += dx;
        this.#dy += dy;
        if (Math.hypot(this.#dx, this.#dy) < DECIDE_DISTANCE)
            return Clutter.EVENT_PROPAGATE;
        if (Math.abs(this.#dx) <= Math.abs(this.#dy)) {
            this.#state = State.IGNORED;
            return Clutter.EVENT_PROPAGATE;
        }
        this.#state = State.HANDLED;
        // Natural scrolling turns the fingers' direction around.
        const right = this.#dx > 0 !== this.#options.naturalScroll();
        this.#options.onSwipe(right ? 1 : -1);
        return Clutter.EVENT_STOP;
    }
}
