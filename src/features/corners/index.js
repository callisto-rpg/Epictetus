// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Corners feature (skeleton; nothing implemented yet).
 *
 * Planned v1 scope:
 * - An action for each of the four screen corners.
 * - Triggered by touching the corner, by pressure (a pointer barrier), and
 *   by left / middle / right click, each configurable on its own.
 *
 * Relevant sources (see docs/sources.md):
 * - Custom Hot Corners - Extended: src/extension/hotCorners.js (barriers,
 *   click handling), src/extension/actionTrigger.js, src/extension/actions.js.
 * - GNOME Shell ui/layout.js: HotCorner and PressureBarrier.
 */

import {Feature} from '../../core/feature.js';

export default class CornersFeature extends Feature {
    enable() {
        this.debug('enable');
    }

    disable() {
        this.debug('disable');
    }
}
