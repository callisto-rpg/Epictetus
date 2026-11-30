// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import St from 'gi://St';

export const MINI_ICON_SIZE = 20;
const SPACING = 4;
const SLOTS = 4;
const GRID_SIZE = 2 * MINI_ICON_SIZE + SPACING;

/**
 * A button showing up to four app icons of a workspace on a 2×2 grid; the
 * fourth slot becomes a "+" when there are more apps. An empty workspace is
 * a single "+". Clicking it activates the workspace.
 */
export class WorkspaceGrid {
    /** @type {import('gi://Shell').default.App[]} */
    #apps = [];
    /** @type {Map<import('gi://Shell').default.App, Clutter.Actor>} */
    #icons = new Map();
    /** @type {Clutter.Actor | null} */
    #more = null;
    #grid;

    /** @param {import('gi://Meta').default.Workspace} workspace */
    constructor(workspace) {
        this.workspace = workspace;
        // Fixed positions: a grid layout divides by a zero size while the
        // dock item grows from scale 0.
        this.#grid = new St.Widget({
            width: GRID_SIZE,
            height: GRID_SIZE,
        });
        this.actor = new St.Button({
            style_class: 'epictetus-dock-workspace',
            child: this.#grid,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.actor.connect('clicked', () =>
            this.workspace.activate(global.get_current_time()),
        );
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

        if (!apps.length) {
            this.#more = moreIcon(MINI_ICON_SIZE + SPACING);
            this.#add(this.#more, (GRID_SIZE - MINI_ICON_SIZE - SPACING) / 2, 0);
            return;
        }
        const shown = apps.length > SLOTS ? apps.slice(0, SLOTS - 1) : apps;
        shown.forEach((app, i) => {
            const icon = app.create_icon_texture(MINI_ICON_SIZE);
            this.#icons.set(app, icon);
            this.#add(icon, 0, i);
        });
        if (apps.length > SLOTS) {
            this.#more = moreIcon(MINI_ICON_SIZE - SPACING);
            this.#add(this.#more, SPACING / 2, SLOTS - 1);
        }
    }

    /**
     * @param {Clutter.Actor} actor
     * @param {number} inset - from the slot's top left corner
     * @param {number} slot - 0..3, row by row
     */
    #add(actor, inset, slot) {
        const step = MINI_ICON_SIZE + SPACING;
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
