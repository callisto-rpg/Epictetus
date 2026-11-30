// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';

const FINGER_COUNT = 3;

/**
 * Touchpad distance for a progress of 1. Same base as the shell's own
 * vertical swipes (TOUCHPAD_BASE_HEIGHT in ui/swipeTracker.js).
 */
export const SWIPE_DISTANCE = 300;

/**
 * The shell's touchpad trackers pick a direction after 16 units. Deciding
 * earlier lets a swipe be consumed before the overview tracker begins,
 * while every other swipe reaches the shell untouched.
 */
const DECIDE_DISTANCE = 8;

const State = Object.freeze({
    NONE: 0,
    PENDING: 1,
    HANDLING: 2,
    IGNORED: 3,
});

/**
 * @typedef {object} VerticalSwipeOptions
 * @property {boolean} [up] - follow a swipe up instead of down
 * @property {() => boolean} canBegin - checked once at the start of a swipe
 * @property {() => boolean} naturalScroll - the touchpad natural-scroll setting
 * @property {() => void} onBegin
 * @property {(distance: number) => void} onUpdate - distance swiped so far
 *   (negative after going back past the start)
 * @property {() => void} onEnd
 */

/**
 * Three-finger vertical touchpad swipe. Down is the direction opposite to
 * opening the overview (fingers moving down with natural scrolling).
 *
 * Feed it touchpad events from a `captured-event::touchpad` handler on the
 * stage; handleEvent() returns whether the event was consumed.
 */
export class VerticalSwipeGesture {
    /** @type {VerticalSwipeOptions} */
    #callbacks;
    #state = State.NONE;
    #sign = 1;
    #crossAxis = 0;
    #distance = 0;

    /** @param {VerticalSwipeOptions} callbacks */
    constructor(callbacks) {
        this.#callbacks = callbacks;
    }

    /**
     * @param {Clutter.Event} event
     * @returns {boolean} Clutter.EVENT_STOP or Clutter.EVENT_PROPAGATE
     */
    handleEvent(event) {
        if (event.type() !== Clutter.EventType.TOUCHPAD_SWIPE)
            return Clutter.EVENT_PROPAGATE;

        const phase = event.get_gesture_phase();
        const ending =
            phase === Clutter.TouchpadGesturePhase.END ||
            phase === Clutter.TouchpadGesturePhase.CANCEL;

        if (phase === Clutter.TouchpadGesturePhase.BEGIN) {
            // A previous swipe whose end we never saw (e.g. a grab took it).
            if (this.#state === State.HANDLING) this.#callbacks.onEnd();
            this.#state = State.NONE;
        }

        if (this.#state === State.IGNORED) {
            if (ending) this.#state = State.NONE;
            return Clutter.EVENT_PROPAGATE;
        }

        if (this.#state === State.NONE) {
            if (ending) return Clutter.EVENT_PROPAGATE;
            if (
                event.get_touchpad_gesture_finger_count() !== FINGER_COUNT ||
                !this.#callbacks.canBegin()
            ) {
                this.#state = State.IGNORED;
                return Clutter.EVENT_PROPAGATE;
            }
            this.#state = State.PENDING;
            this.#crossAxis = 0;
            this.#distance = 0;
            // The overview opens for positive (natural-scroll adjusted) dy;
            // pulling down is the other direction.
            this.#sign =
                (this.#callbacks.naturalScroll() ? 1 : -1) *
                (this.#callbacks.up ? -1 : 1);
        }

        const [dx, dy] = event.get_gesture_motion_delta_unaccelerated();
        const pull = this.#sign * dy;

        if (this.#state === State.PENDING) {
            if (ending) {
                this.#state = State.NONE;
                return Clutter.EVENT_PROPAGATE;
            }
            this.#crossAxis += dx;
            this.#distance += pull;
            if (Math.hypot(this.#crossAxis, this.#distance) < DECIDE_DISTANCE)
                return Clutter.EVENT_PROPAGATE;

            if (
                this.#distance <= 0 ||
                Math.abs(this.#crossAxis) >= Math.abs(this.#distance)
            ) {
                this.#state = State.IGNORED;
                return Clutter.EVENT_PROPAGATE;
            }
            this.#state = State.HANDLING;
            this.#callbacks.onBegin();
            this.#callbacks.onUpdate(this.#distance);
            return Clutter.EVENT_STOP;
        }

        // HANDLING
        if (ending) {
            this.#state = State.NONE;
            this.#callbacks.onEnd();
        } else {
            this.#distance += pull;
            this.#callbacks.onUpdate(this.#distance);
        }
        return Clutter.EVENT_STOP;
    }
}
