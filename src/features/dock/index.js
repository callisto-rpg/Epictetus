// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Dock feature (skeleton; nothing implemented yet).
 *
 * Planned v1 scope:
 * - Turn the dash into a dock that autohides.
 * - Optional "smart autohide": hide only when a window overlaps the dock.
 * - The middle shows the open apps of the current workspace.
 * - On the left or right side, a 2x2 icon grid for each workspace.
 * - No favourites.
 *
 * Relevant sources (see docs/sources.md):
 * - Dash to Dock: docking.js (DockedDash, autohide, pressure barrier),
 *   intellihide.js (window overlap), dash.js, appIcons.js.
 * - Blur my Shell: components/dock (styling the dash/dock).
 */

import {Feature} from '../../core/feature.js';

export default class DockFeature extends Feature {
    enable() {
        this.debug('enable');
    }

    disable() {
        this.debug('disable');
    }
}
