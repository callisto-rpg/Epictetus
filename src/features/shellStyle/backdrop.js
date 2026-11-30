// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Inspired by Blur my Shell (blur-my-shell@aunetx), https://github.com/aunetx/blur-my-shell,
// GPL-3.0-or-later, components/overview.js: a wallpaper per monitor at the
// bottom of the overview group. No code copied.

/*
 * The overview backdrop: the wallpaper of each monitor, kept in place under
 * the overview, blurred and dimmed as the overview opens. With glass
 * workspaces, also a hidden, more blurred copy that the glass panels clone.
 */

import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

const BRIGHTNESS = Object.freeze({dark: 0.8, light: 0.9});

/**
 * @typedef {object} MonitorLayers
 * @property {Meta.BackgroundGroup} backdrop - shown under the overview
 * @property {Meta.BackgroundGroup | null} frost - hidden, cloned by glass panels
 * @property {Background.BackgroundManager[]} managers
 */

export class Backdrop {
    #signals = new SignalTracker();
    /** @type {MonitorLayers[]} */
    #monitors = [];
    #blur = /** @type {Shell.BlurEffect[]} */ ([]);
    #frost = /** @type {Shell.BlurEffect[]} */ ([]);
    #blurOn = false;
    #blurRadius = 0;
    #darken = 0;
    #adjustment = Main.overview._overview._controls._stateAdjustment;
    #brightness = BRIGHTNESS.dark;
    #root;

    /**
     * @param {object} params
     * @param {boolean} params.blur - blur the backdrop as the overview opens
     * @param {number} params.blurRadius - backdrop blur once the overview is open
     * @param {boolean} params.frost - make the copies the glass panels use
     * @param {number} params.frostRadius - blur of those copies
     * @param {number} params.darken - extra dimming of the backdrop, 0 to 1
     * @param {boolean} params.dark - dark colour scheme
     */
    constructor({blur, blurRadius, frost, frostRadius, darken, dark}) {
        this.#blurOn = blur;
        this.#blurRadius = blurRadius;
        this.#darken = darken;
        if (blur) this.#brightness = dark ? BRIGHTNESS.dark : BRIGHTNESS.light;
        else this.#brightness = 1;
        this.#root = new Clutter.Actor({name: 'epictetus-overview-backdrop'});
        Main.layoutManager.overviewGroup.insert_child_at_index(this.#root, 0);

        for (const monitor of Main.layoutManager.monitors) {
            const managers = [];
            const backdrop = this.#addLayer(monitor, managers);
            // Also carries the darkening, so it is there without blur too.
            const dim = new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR});
            backdrop.add_effect(dim);
            this.#blur.push(dim);
            let frostLayer = null;
            if (frost) {
                frostLayer = this.#addLayer(monitor, managers);
                const effect = new Shell.BlurEffect({
                    mode: Shell.BlurMode.ACTOR,
                    radius: frostRadius,
                });
                frostLayer.add_effect(effect);
                this.#frost.push(effect);
                frostLayer.hide();
            }
            this.#monitors.push({backdrop, frost: frostLayer, managers});
        }

        const adjustment = this.#adjustment;
        this.#signals.connect(adjustment, 'notify::value', () =>
            this.#setProgress(adjustment.value),
        );
        this.#setProgress(adjustment.value);
    }

    /** @param {number} radius */
    setBlurRadius(radius) {
        this.#blurRadius = radius;
        this.#setProgress(this.#adjustment.value);
    }

    /** @param {number} darken - 0 to 1 */
    setDarken(darken) {
        this.#darken = darken;
        this.#setProgress(this.#adjustment.value);
    }

    /** @param {number} radius */
    setFrostRadius(radius) {
        for (const effect of this.#frost) effect.radius = radius;
    }

    /**
     * @param {import('resource:///org/gnome/shell/ui/layout.js').Monitor} monitor
     * @param {Background.BackgroundManager[]} managers
     * @returns {Meta.BackgroundGroup}
     */
    #addLayer(monitor, managers) {
        const group = new Meta.BackgroundGroup({
            x: monitor.x,
            y: monitor.y,
            width: monitor.width,
            height: monitor.height,
        });
        this.#root.add_child(group);
        managers.push(
            new Background.BackgroundManager({
                container: group,
                monitorIndex: monitor.index,
                controlPosition: false,
            }),
        );
        return group;
    }

    /** @param {number} value - overview state, 0 (hidden) to 2 (app grid) */
    #setProgress(value) {
        const progress = Math.min(value, 1);
        const radius = this.#blurOn ? Math.round(this.#blurRadius * progress) : 0;
        const target = this.#brightness * (1 - this.#darken);
        const brightness = 1 - (1 - target) * progress;
        for (const effect of this.#blur) {
            if (effect.radius !== radius) effect.radius = radius;
            effect.brightness = brightness;
        }
    }

    /**
     * @param {number} monitorIndex
     * @returns {MonitorLayers | undefined}
     */
    layers(monitorIndex) {
        return this.#monitors[monitorIndex];
    }

    destroy() {
        this.#signals.disconnectAll();
        for (const {managers} of this.#monitors) for (const m of managers) m.destroy();
        this.#monitors = [];
        this.#blur = [];
        this.#frost = [];
        this.#root.destroy();
    }
}
