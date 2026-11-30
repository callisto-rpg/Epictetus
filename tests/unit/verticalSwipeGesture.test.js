// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Run with `make test-unit` (needs the mutter typelib path for Clutter).

import Clutter from 'gi://Clutter';

import {VerticalSwipeGesture} from '../../src/features/topBar/verticalSwipeGesture.js';

const {BEGIN, UPDATE, END} = Clutter.TouchpadGesturePhase;
let failures = 0;

/**
 * @param {boolean} condition
 * @param {string} message
 */
function check(condition, message) {
    if (condition) return;
    failures++;
    printerr(`FAIL: ${message}`);
}

/**
 * @param {number} phase
 * @param {number} dx
 * @param {number} dy
 * @param {number} [fingers]
 * @returns {object} enough of a Clutter.Event for the gesture
 */
function swipe(phase, dx, dy, fingers = 3) {
    return {
        type: () => Clutter.EventType.TOUCHPAD_SWIPE,
        get_gesture_phase: () => phase,
        get_touchpad_gesture_finger_count: () => fingers,
        get_gesture_motion_delta_unaccelerated: () => [dx, dy],
    };
}

/**
 * @param {object} [options]
 * @param {boolean} [options.natural]
 * @param {boolean} [options.allowed]
 * @param {boolean} [options.up]
 * @returns {{gesture: VerticalSwipeGesture, log: string[], distances: number[]}}
 */
function setup({natural = true, allowed = true, up = false} = {}) {
    const log = [];
    const distances = [];
    const gesture = new VerticalSwipeGesture({
        up,
        canBegin: () => allowed,
        naturalScroll: () => natural,
        onBegin: () => log.push('begin'),
        onUpdate: d => distances.push(d),
        onEnd: () => log.push('end'),
    });
    return {gesture, log, distances};
}

/**
 * Feed a gesture and return what handleEvent() answered for each event.
 *
 * @param {VerticalSwipeGesture} gesture
 * @param {Array<[number, number, number]>} events - [phase, dx, dy]
 * @param {number} [fingers]
 * @returns {boolean[]}
 */
function feed(gesture, events, fingers) {
    return events.map(([phase, dx, dy]) =>
        gesture.handleEvent(swipe(phase, dx, dy, fingers)),
    );
}

const STOP = Clutter.EVENT_STOP;
const PROPAGATE = Clutter.EVENT_PROPAGATE;

// Down swipe with natural scrolling: claimed once past 8 units.
{
    const {gesture, log, distances} = setup();
    const r = feed(gesture, [
        [BEGIN, 0, 0],
        [UPDATE, 0, 5],
        [UPDATE, 0, 5],
        [UPDATE, 0, 20],
        [UPDATE, 0, -50],
        [END, 0, 0],
    ]);
    check(r[0] === PROPAGATE && r[1] === PROPAGATE, 'pending events propagate');
    check(r[2] === STOP && r[3] === STOP && r[5] === STOP, 'claimed events stop');
    check(log.join() === 'begin,end', `begin/end once, got ${log}`);
    check(
        distances.join() === '10,30,-20',
        `distances follow the finger, got ${distances}`,
    );
}

// Up swipe (opens the overview) is never touched.
{
    const {gesture, log} = setup();
    const r = feed(gesture, [
        [BEGIN, 0, 0],
        [UPDATE, 0, -10],
        [UPDATE, 0, -40],
        [END, 0, 0],
    ]);
    check(
        r.every(x => x === PROPAGATE),
        'up swipe propagates',
    );
    check(log.length === 0, 'up swipe does not begin');
}

// An up gesture follows the fingers up and ignores down swipes.
{
    const {gesture, log, distances} = setup({up: true});
    feed(gesture, [
        [BEGIN, 0, 0],
        [UPDATE, 0, 20],
        [END, 0, 0],
    ]);
    check(log.length === 0, 'up gesture: down swipe ignored');
    feed(gesture, [
        [BEGIN, 0, 0],
        [UPDATE, 0, -12],
        [UPDATE, 0, -30],
        [END, 0, 0],
    ]);
    check(log.join() === 'begin,end', `up gesture: up swipe handled, got ${log}`);
    check(distances.join() === '12,42', `up gesture: distances, got ${distances}`);
}

// Without natural scrolling the physical directions swap, like the overview's.
{
    const {gesture, log} = setup({natural: false});
    feed(gesture, [
        [BEGIN, 0, 0],
        [UPDATE, 0, -12],
        [END, 0, 0],
    ]);
    check(log.join() === 'begin,end', 'fingers up is "down" without natural scrolling');
}

// Horizontal swipes (workspace switching) and other finger counts pass through.
{
    const {gesture, log} = setup();
    const horizontal = feed(gesture, [
        [BEGIN, 0, 0],
        [UPDATE, 10, 4],
        [UPDATE, 30, 30],
        [END, 0, 0],
    ]);
    check(
        horizontal.every(x => x === PROPAGATE),
        'horizontal swipe propagates',
    );
    const fourFingers = feed(
        gesture,
        [
            [BEGIN, 0, 0],
            [UPDATE, 0, 20],
            [END, 0, 0],
        ],
        4,
    );
    check(
        fourFingers.every(x => x === PROPAGATE),
        'four-finger swipe propagates',
    );
    check(log.length === 0, 'no begin for ignored swipes');
}

// canBegin() false: the whole swipe is ignored.
{
    const {gesture, log} = setup({allowed: false});
    const r = feed(gesture, [
        [BEGIN, 0, 0],
        [UPDATE, 0, 20],
        [END, 0, 0],
    ]);
    check(r.every(x => x === PROPAGATE) && log.length === 0, 'not allowed: ignored');
}

// A new swipe starting while one is still handled ends the old one first.
{
    const {gesture, log} = setup();
    feed(gesture, [
        [BEGIN, 0, 0],
        [UPDATE, 0, 20],
        [BEGIN, 0, 0],
        [UPDATE, 0, 20],
        [END, 0, 0],
    ]);
    check(log.join() === 'begin,end,begin,end', `lost end is recovered, got ${log}`);
}

// A short swipe that never decides leaves nothing behind.
{
    const {gesture, log} = setup();
    const r = feed(gesture, [
        [BEGIN, 0, 0],
        [UPDATE, 0, 3],
        [END, 0, 0],
    ]);
    check(r.every(x => x === PROPAGATE) && log.length === 0, 'tiny swipe ignored');
}

if (failures) {
    printerr(`${failures} check(s) failed`);
    imports.system.exit(1);
}
print('verticalSwipeGesture: all checks passed');
