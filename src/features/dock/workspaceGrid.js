// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import St from 'gi://St';

/** At the dock's default size, as the dock's app icons are 48. */
const MINI_ICON_SIZE = 20;
const SPACING = 4;
const SLOTS = 4;

/**
 * A button showing up to four app icons of a workspace on a 2×2 grid; the
 * fourth slot becomes a "+" when there are more apps. An empty workspace is
 * a single "+", and so is the dock's "new workspace" button (no workspace).
 * A left click runs `onActivate`, a right click `onMenu`, if given.
 */
export class WorkspaceGrid {
    /** @type {import('gi://Shell').default.App[]} */
    #apps = [];
    /** @type {Map<import('gi://Shell').default.App, Clutter.Actor>} */
    #icons = new Map();
    /** @type {Clutter.Actor | null} */
    #more = null;
    #grid;
    #iconSize;

    /**
     * @param {import('gi://Meta').default.Workspace | null} workspace
     * @param {object} handlers
     * @param {() => void} handlers.onActivate
     * @param {() => void} [handlers.onMenu]
     * @param {number} [scale] - the dock's size, 1 by default
     */
    constructor(workspace, {onActivate, onMenu}, scale = 1) {
        this.workspace = workspace;
        this.#iconSize = Math.round(MINI_ICON_SIZE * scale);
        const gridSize = 2 * this.#iconSize + SPACING;
        // Fixed positions: a grid layout divides by a zero size while the
        // dock item grows from scale 0.
        this.#grid = new St.Widget({
            width: gridSize,
            height: gridSize,
        });
        this.actor = new St.Button({
            style_class: 'epictetus-dock-workspace',
            child: this.#grid,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            button_mask: St.ButtonMask.ONE | St.ButtonMask.THREE,
        });
        this.actor.connect('clicked', (_button, clicked) => {
            if (clicked === Clutter.BUTTON_SECONDARY) onMenu?.();
            else onActivate();
        });
        this.setApps([]);
    }

    /**
     * @param {import('gi://Shell').default.App[]} apps - in dock order
     */
    setApps(apps) {
        if (
            this.#grid.get_n_children() > 0 &&
            apps.length === this.#apps.length &&
            apps.every((app, i) => app === this.#apps[i])
        )
            return;
        this.#apps = [...apps];
        this.#grid.destroy_all_children();
        this.#icons.clear();
        this.#more = null;

        const size = this.#iconSize;
        if (!apps.length) {
            this.#more = moreIcon(size + SPACING);
            this.#add(this.#more, size / 2, 0);
            return;
        }
        const shown = apps.length > SLOTS ? apps.slice(0, SLOTS - 1) : apps;
        shown.forEach((app, i) => {
            const icon = app.create_icon_texture(size);
            this.#icons.set(app, icon);
            this.#add(icon, 0, i);
        });
        if (apps.length > SLOTS) {
            this.#more = moreIcon(size - SPACING);
            this.#add(this.#more, SPACING / 2, SLOTS - 1);
        }
    }

    /**
     * @param {Clutter.Actor} actor
     * @param {number} inset - from the slot's top left corner
     * @param {number} slot - 0..3, row by row
     */
    #add(actor, inset, slot) {
        const step = this.#iconSize + SPACING;
        actor.set_position(
            inset + (slot % 2) * step,
            inset + Math.floor(slot / 2) * step,
        );
        this.#grid.add_child(actor);
    }

    /**
     * Where `app` sits in the grid: its icon, or the "+" for the overflow.
     *
     * @param {import('gi://Shell').default.App} app
     * @returns {Clutter.Actor | null}
     */
    iconFor(app) {
        return this.#icons.get(app) ?? (this.#apps.includes(app) ? this.#more : null);
    }

    /** @returns {Clutter.Actor | null} the "+" (overflow or empty workspace) */
    get more() {
        return this.#more;
    }

    /** @param {number} opacity - of the grid's content (not its background) */
    setContentOpacity(opacity) {
        this.#grid.opacity = opacity;
    }
}

/**
 * @param {number} size
 * @returns {St.Icon}
 */
function moreIcon(size) {
    return new St.Icon({
        style_class: 'epictetus-dock-workspace-more',
        icon_name: 'list-add-symbolic',
        icon_size: size,
    });
}
