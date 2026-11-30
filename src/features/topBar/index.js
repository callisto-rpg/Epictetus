// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Top bar feature (skeleton; nothing implemented yet).
 *
 * Planned v1 scope:
 * - Hide the top bar on the desktop.
 * - Show it in the overview.
 * - A gesture to peek at it without opening the overview.
 *
 * Relevant sources (see docs/sources.md):
 * - Hide Top Bar (hidetopbar@mathieu.bidon.ca), not installed locally.
 * - Just Perfection: panel hide / panel-in-overview code in lib/API.js.
 * - Peek Top Bar on Fullscreen (installed, not yet surveyed).
 */

import {Feature} from '../../core/feature.js';

export default class TopBarFeature extends Feature {
    enable() {
        this.debug('enable');
    }

    disable() {
        this.debug('disable');
    }
}
