// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Run with `make test-unit` (needs the mutter typelib path for Clutter).

import {bounceCurve, wiggleCurve} from '../../src/features/dock/attention.js';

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

const near = (a, b) => Math.abs(a - b) < 1e-9;

check(near(bounceCurve(0), 0), 'bounce starts on the dock');
check(near(bounceCurve(0.125), 1), 'first hop is full height');
check(near(bounceCurve(0.375), 0.4), 'second hop is lower');
check(bounceCurve(0.25) < 1e-9, 'lands between hops');
check(bounceCurve(0.5) === 0 && bounceCurve(0.9) === 0, 'rests after the hops');
for (let p = 0; p < 1; p += 0.01) {
    const h = bounceCurve(p);
    check(h >= 0 && h <= 1, `bounce height in range at ${p}`);
}

check(near(wiggleCurve(0), 0), 'wiggle starts upright');
check(wiggleCurve(0.4) === 0 && wiggleCurve(0.99) === 0, 'rests after the wiggle');
const swings = [];
for (let p = 0; p < 0.4; p += 0.001) swings.push(wiggleCurve(p));
const max = Math.max(...swings.map(Math.abs));
check(max > 5 && max <= 14, `wiggle angle in range (${max})`);
check(swings.some(a => a > 1) && swings.some(a => a < -1), 'wiggle swings both ways');

if (failures) {
    printerr(`${failures} failure(s)`);
    imports.system.exit(1);
}
print('attention: all passed');
