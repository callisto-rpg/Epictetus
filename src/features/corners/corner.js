// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2021-2024 GdH <G-dH@github.com>
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Adapted from Custom Hot Corners - Extended
// (custom-hot-corners-extended@G-dH.github.com) 50.0, GPL-3.0,
// https://github.com/G-dH/custom-hot-corners-extended ,
// src/extension/hotCorners.js: the pair of pointer barriers for any of the
// four corners (setBarrierSize), the 3 px clickable corner actor
// (_setupCornerActorsIfNeeded), mapping mouse buttons to triggers
// (_onCornerClicked) and rotating the ripples to the corner. Unlike CHC-E it
// does not subclass or replace GNOME's HotCorner. See CREDITS.md.

import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Ripples from 'resource:///org/gnome/shell/ui/ripples.js';

import {NONE} from './actions.js';

/** GNOME's hot corner values (layout.js). */
const PRESSURE_THRESHOLD = 100;
const PRESSURE_TIMEOUT = 1000;
const ACTOR_SIZE = 3;

const BUTTON_TRIGGERS = Object.freeze({
    [Clutter.BUTTON_PRIMARY]: 'leftClick',
    [Clutter.BUTTON_MIDDLE]: 'middleClick',
    [Clutter.BUTTON_SECONDARY]: 'rightClick',
});

/**
 * @typedef {object} CornerActions
 * @property {string} push - pushing the pointer into the corner ("no click")
 * @property {string} leftClick
 * @property {string} middleClick
 * @property {string} rightClick
 */

/**
 * @typedef {object} CornerParams
 * @property {number} x - the corner point: the monitor's left or right edge
 * @property {number} y - the monitor's top or bottom edge
 * @property {boolean} top
 * @property {boolean} left
 * @property {number} barrierSize - length of each pointer barrier, in px
 * @property {CornerActions} actions
 * @property {(action: string) => void} onAction
 */

/** One screen corner: pointer barriers for pushes, a small actor for clicks. */
export class Corner {
    /** @type {CornerParams} */
    #params;
    /** @type {Layout.PressureBarrier | null} */
    #pressure = null;
    /** @type {Meta.Barrier[]} */
    #barriers = [];
    /** @type {Clutter.Actor | null} */
    #actor = null;
    /** @type {Ripples.Ripples} */
    #ripples;

    /** @param {CornerParams} params */
    constructor(params) {
        this.#params = params;
        const {top, left, actions} = params;

        this.#ripples = new Ripples.Ripples(0, 0, 'ripple-box');
        this.#ripples.addTo(Main.layoutManager.uiGroup);
        // The ripple is a quarter disc for the top-left corner; turn it.
        const angle = (top ? [0, 90] : [270, 180])[left ? 0 : 1];
        for (const ripple of [
            this.#ripples._ripple1,
            this.#ripples._ripple2,
            this.#ripples._ripple3,
        ])
            ripple.rotation_angle_z = angle;

        if (actions.push !== NONE) this.#createBarriers();
        if (
            [actions.leftClick, actions.middleClick, actions.rightClick].some(
                a => a !== NONE,
            )
        )
            this.#createActor();
    }

    destroy() {
        if (this.#pressure) {
            for (const barrier of this.#barriers) {
                this.#pressure.removeBarrier(barrier);
                barrier.destroy();
            }
            this.#pressure.destroy();
        }
        this.#barriers = [];
        this.#pressure = null;
        if (this.#actor) {
            Main.layoutManager.removeChrome(this.#actor);
            this.#actor.destroy();
        }
        this.#actor = null;
        this.#ripples.destroy();
    }

    #createBarriers() {
        const {x, y, top, left, barrierSize: size} = this.#params;
        const BD = Meta.BarrierDirection;
        this.#pressure = new Layout.PressureBarrier(
            PRESSURE_THRESHOLD,
            PRESSURE_TIMEOUT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
        );
        this.#pressure.connect('trigger', () => this.#onPush());
        this.#barriers = [
            new Meta.Barrier({
                backend: global.backend,
                x1: x,
                x2: x,
                y1: y,
                y2: top ? y + size : y - size,
                directions: left ? BD.POSITIVE_X : BD.NEGATIVE_X,
            }),
            new Meta.Barrier({
                backend: global.backend,
                x1: x,
                x2: left ? x + size : x - size,
                y1: y,
                y2: y,
                directions: top ? BD.POSITIVE_Y : BD.NEGATIVE_Y,
            }),
        ];
        for (const barrier of this.#barriers) this.#pressure.addBarrier(barrier);
    }

    #createActor() {
        const {x, y, top, left} = this.#params;
        this.#actor = new Clutter.Actor({
            name: 'epictetus-corner',
            x: left ? x : x - ACTOR_SIZE,
            y: top ? y : y - ACTOR_SIZE,
            width: ACTOR_SIZE,
            height: ACTOR_SIZE,
            reactive: true,
        });
        this.#actor.connect('button-press-event', (_actor, event) =>
            this.#onClick(event),
        );
        Main.layoutManager.addTopChrome(this.#actor, {trackFullscreen: true});
    }

    #onPush() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (monitor?.inFullscreen && !Main.overview.visible) return;
        this.#run(this.#params.actions.push);
    }

    /**
     * @param {Clutter.Event} event
     * @returns {boolean}
     */
    #onClick(event) {
        const trigger = BUTTON_TRIGGERS[event.get_button()];
        const action = trigger ? this.#params.actions[trigger] : NONE;
        if (action === NONE) return Clutter.EVENT_PROPAGATE;
        this.#run(action);
        return Clutter.EVENT_STOP;
    }

    /** @param {string} action */
    #run(action) {
        const {x, y} = this.#params;
        this.#ripples.playAnimation(x, y);
        this.#params.onAction(action);
    }
}
