// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * The desktop as seen under the dock and menus: the wallpaper and a clone of
 * each window, in stacking order and in place, in a hidden actor that glass
 * panels clone. The window group itself can't be cloned: Mutter culls what
 * it paints against the stage, so a clone of it paints nothing.
 */

import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

export class WindowScene {
    #signals = new SignalTracker();
    /** @type {Map<import('gi://Meta').default.WindowActor, Clutter.Clone>} */
    #clones = new Map();
    #windows = new Clutter.Actor();
    actor = new Clutter.Actor({name: 'epictetus-window-scene', visible: false});

    /** @param {import('./backdrop.js').Backdrop} backdrop */
    constructor(backdrop) {
        for (const monitor of Main.layoutManager.monitors) {
            const wallpaper = backdrop.layers(monitor.index)?.backdrop;
            if (!wallpaper) continue;
            this.actor.add_child(
                new Clutter.Clone({source: wallpaper, x: monitor.x, y: monitor.y}),
            );
        }
        this.actor.add_child(this.#windows);
        Main.layoutManager.uiGroup.insert_child_at_index(this.actor, 0);

        this.#signals.connect(global.window_group, 'child-added', () => this.#sync());
        this.#signals.connect(global.window_group, 'child-removed', () => this.#sync());
        this.#signals.connect(global.display, 'restacked', () => this.#sync());
        this.#sync();
    }

    #sync() {
        const actors = global.get_window_actors();
        for (const [actor, clone] of this.#clones) {
            if (actors.includes(actor)) continue;
            clone.destroy();
            this.#clones.delete(actor);
        }
        /** @type {Clutter.Actor | null} */
        let below = null;
        for (const actor of actors) {
            const clone = this.#clones.get(actor) ?? this.#add(actor);
            this.#windows.set_child_above_sibling(clone, below);
            below = clone;
        }
    }

    /**
     * @param {import('gi://Meta').default.WindowActor} actor
     * @returns {Clutter.Clone}
     */
    #add(actor) {
        const clone = new Clutter.Clone({source: actor});
        const follow = () => {
            clone.set_position(actor.x, actor.y);
            // Hidden on other workspaces and once minimized.
            clone.visible = actor.visible;
            clone.opacity = actor.opacity;
        };
        actor.connectObject(
            'notify::allocation',
            follow,
            'notify::visible',
            follow,
            'notify::opacity',
            follow,
            clone,
        );
        follow();
        this.#windows.add_child(clone);
        this.#clones.set(actor, clone);
        return clone;
    }

    destroy() {
        this.#signals.disconnectAll();
        this.#clones.clear();
        this.actor.destroy();
    }
}
