// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Parallax (shellstyle-parallax): the wallpaper is drawn slightly larger than
 * the monitor and pans across that margin as workspaces switch, on the
 * desktop and in the overview, and as app grid pages turn. The pan spans the
 * first to the last workspace (or page), so it stays within the margin
 * however many there are.
 */

import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

const SCALE = 1.06;
const MARGIN = (SCALE - 1) / 2;

/**
 * @param {number} value
 * @returns {number}
 */
const clamp01 = value => Math.min(Math.max(value, 0), 1);

export class Parallax {
    #signals = new SignalTracker();
    /** @type {Map<Clutter.Actor, number[]>} wallpaper groups and their handler ids */
    #groups = new Map();
    // Keeps the workspaces adjustment alive: the shell only holds it weakly.
    #anchor = new Clutter.Actor();
    #workspaces = Main.createWorkspacesAdjustment(this.#anchor);
    #state = Main.overview._overview._controls._stateAdjustment;
    #pages = Main.overview._overview._controls._appDisplay._adjustment;
    #x = 0;
    #y = 0;

    constructor() {
        const update = () => this.#update();
        for (const adjustment of [this.#workspaces, this.#pages]) {
            this.#signals.connect(adjustment, 'notify::value', update);
            this.#signals.connect(adjustment, 'notify::upper', update);
        }
        this.#signals.connect(this.#pages, 'notify::page-size', update);
        this.#signals.connect(this.#state, 'notify::value', update);
        this.#update();
        this.track(Main.layoutManager._backgroundGroup);
    }

    /**
     * Pan the wallpapers in this group, including ones added to it later.
     *
     * @param {Clutter.Actor} group - holds one background actor per monitor
     */
    track(group) {
        if (this.#groups.has(group)) return;
        this.#groups.set(group, [
            group.connect('child-added', (_group, actor) => this.#apply(actor)),
            group.connect('destroy', () => this.#groups.delete(group)),
        ]);
        for (const actor of group.get_children()) this.#apply(actor);
    }

    #update() {
        const workspaces = this.#workspaces;
        const count = workspaces.upper - workspaces.lower;
        const workspace =
            count > 1 ? (workspaces.value - workspaces.lower) / (count - 1) : 0.5;
        const pageSpan = this.#pages.upper - this.#pages.page_size;
        const page = pageSpan > 0 ? this.#pages.value / pageSpan : null;
        const toGrid = clamp01(this.#state.value - 1);
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        // 1 shows the wallpaper's left (top) edge, -1 its right (bottom) edge.
        const edge = (/** @type {number} */ t) => 1 - 2 * clamp01(t);
        const pan = (/** @type {number} */ t) => (rtl ? -edge(t) : edge(t));

        if (global.workspace_manager.layout_rows === -1) {
            this.#x = page === null ? 0 : pan(page) * toGrid;
            this.#y = edge(workspace) * (1 - toGrid);
        } else {
            const from = pan(workspace);
            this.#x = from + ((page === null ? from : pan(page)) - from) * toGrid;
            this.#y = 0;
        }
        for (const group of this.#groups.keys())
            for (const actor of group.get_children()) this.#apply(actor);
    }

    /** @param {Clutter.Actor} actor */
    #apply(actor) {
        actor.set_pivot_point(0.5, 0.5);
        actor.set_scale(SCALE, SCALE);
        actor.translation_x = Math.round(this.#x * MARGIN * actor.width);
        actor.translation_y = Math.round(this.#y * MARGIN * actor.height);
    }

    destroy() {
        this.#signals.disconnectAll();
        for (const [group, ids] of this.#groups) {
            for (const id of ids) group.disconnect(id);
            for (const actor of group.get_children()) {
                actor.set_pivot_point(0, 0);
                actor.set_scale(1, 1);
                actor.translation_x = 0;
                actor.translation_y = 0;
            }
        }
        this.#groups.clear();
        this.#anchor.destroy();
    }
}
