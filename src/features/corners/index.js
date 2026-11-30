// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Hot corners: an action for each corner of the primary monitor, run by
 * pushing the pointer into it or by a left, middle or right click there.
 *
 * GNOME's own top-left hot corner is never touched: pushing into the top-left
 * corner stays GNOME's (Settings › Multitasking), and only its clicks are
 * configurable here.
 *
 * Sources: Custom Hot Corners - Extended (see corner.js, actions.js and
 * CREDITS.md).
 */

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../../core/feature.js';
import {NONE, runAction} from './actions.js';
import {Corner} from './corner.js';

const CORNERS = Object.freeze(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
const TRIGGERS = Object.freeze({
    push: 'push',
    leftClick: 'left-click',
    middleClick: 'middle-click',
    rightClick: 'right-click',
});
/** GNOME's hot corner owns pushes into this one. */
const GNOME_CORNER = 'top-left';

/**
 * @param {string} corner
 * @param {string} trigger
 * @returns {string}
 */
const settingsKey = (corner, trigger) => `corners-${corner}-${trigger}`;

export default class CornersFeature extends Feature {
    /** @type {Corner[]} */
    _corners = [];

    enable() {
        const keys = [];
        for (const corner of CORNERS) {
            for (const trigger of Object.values(TRIGGERS)) {
                if (corner !== GNOME_CORNER || trigger !== TRIGGERS.push)
                    keys.push(settingsKey(corner, trigger));
            }
        }
        this.onSettingsChanged(keys, () => this._rebuild());
        this.signals.connect(Main.layoutManager, 'monitors-changed', () =>
            this._rebuild(),
        );
        this.signals.connect(Main.layoutManager.panelBox, 'notify::height', () =>
            this._rebuild(),
        );
        this._rebuild();
        this.debug('enabled');
    }

    disable() {
        this._destroyCorners();
        this.debug('disabled');
    }

    _destroyCorners() {
        for (const corner of this._corners) corner.destroy();
        this._corners = [];
    }

    _rebuild() {
        this._destroyCorners();
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) return;
        // Same barrier length as GNOME's hot corner; the top bar and dock
        // pressure edges stop this far from each corner.
        const barrierSize = Main.layoutManager.panelBox.height;

        for (const name of CORNERS) {
            const top = name.startsWith('top');
            const left = name.endsWith('left');
            const x = left ? monitor.x : monitor.x + monitor.width;
            const y = top ? monitor.y : monitor.y + monitor.height;
            if (hasNeighbour(monitor, x, y, top, left)) continue;

            const actions = {};
            for (const [trigger, suffix] of Object.entries(TRIGGERS)) {
                actions[trigger] =
                    name === GNOME_CORNER && trigger === 'push'
                        ? NONE
                        : this.settings.get_string(settingsKey(name, suffix));
            }
            this._corners.push(
                new Corner({
                    x,
                    y,
                    top,
                    left,
                    barrierSize,
                    actions,
                    onAction: action => {
                        this.debug(`${name}: ${action}`);
                        runAction(action);
                    },
                }),
            );
        }
    }
}

/**
 * Whether another monitor continues past this corner, sideways or
 * vertically; the pointer goes through such a corner, so it has no actions
 * (as GNOME does for its hot corners).
 *
 * @param {import('resource:///org/gnome/shell/ui/layout.js').Monitor} monitor
 * @param {number} x
 * @param {number} y
 * @param {boolean} top
 * @param {boolean} left
 * @returns {boolean}
 */
function hasNeighbour(monitor, x, y, top, left) {
    // Pixels just beyond the corner, beside it and above/below it.
    const inside = [left ? x : x - 1, top ? y : y - 1];
    const outside = [left ? x - 1 : x, top ? y - 1 : y];
    const points = [
        [outside[0], inside[1]],
        [inside[0], outside[1]],
    ];
    return Main.layoutManager.monitors.some(
        m =>
            m !== monitor &&
            points.some(
                ([px, py]) =>
                    px >= m.x && px < m.x + m.width && py >= m.y && py < m.y + m.height,
            ),
    );
}
