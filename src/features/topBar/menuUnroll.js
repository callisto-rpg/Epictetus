// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';

import {SignalTracker} from '../../core/signalTracker.js';

/** Duration of a full unroll or roll-up after release, in ms. */
const ROLL_TIME = 250;
const MIN_ROLL_TIME = 80;
/** Thickness of the paper roll, rolled up and nearly unrolled, in px. */
const ROLL_THICK = 18;
const ROLL_THIN = 8;
/** The roll fades out over the last part of the unroll. */
const ROLL_FADE = 0.15;

/**
 * Opens a panel menu rolled up and unrolls it downwards as a gesture pulls,
 * or rolls an open menu up: the menu is clipped below a moving edge that
 * carries a paper roll.
 *
 * The menu opens without the shell's own animation; the clip and the roll go
 * away once the menu is fully unrolled, or when it closes.
 */
export class MenuUnroll {
    /** @type {import('resource:///org/gnome/shell/ui/popupMenu.js').PopupMenu} */
    #menu;
    #signals = new SignalTracker();
    #timelineSignals = new SignalTracker();
    /** @type {St.Bin | null} */
    #roll = null;
    /** @type {Clutter.Timeline | null} */
    #timeline = null;
    #laterId = 0;
    #progress = 0;
    #closing = false;
    #active = false;

    /** @param {import('resource:///org/gnome/shell/ui/popupMenu.js').PopupMenu} menu */
    constructor(menu) {
        this.#menu = menu;
    }

    /**
     * Open the menu fully rolled up.
     *
     * @returns {boolean} whether the menu opened
     */
    open() {
        const menu = this.#menu;
        if (menu.isOpen) return false;
        menu.open(BoxPointer.PopupAnimation.NONE);
        if (!menu.isOpen) return false;
        this.#start(0);
        return true;
    }

    /**
     * Take hold of the open menu, fully unrolled, to roll it up.
     *
     * @returns {boolean} whether the menu is open
     */
    hold() {
        if (!this.#menu.isOpen || this.#active) return false;
        this.#start(1);
        return true;
    }

    /** @param {number} progress */
    #start(progress) {
        const menu = this.#menu;
        this.#active = true;
        this.#progress = progress;

        this.#roll = new St.Bin({
            style_class: 'popup-menu-content epictetus-menu-roll',
            child: new St.Widget({
                style_class: 'epictetus-menu-roll-shade',
                x_expand: true,
                y_expand: true,
            }),
        });
        const parent = menu.actor.get_parent();
        parent.insert_child_above(this.#roll, menu.actor);

        // Allocation changes move the menu content; the roll follows on the
        // next frame (resizing it from inside an allocation would relayout).
        for (let a = menu.box; a && a !== parent; a = a.get_parent())
            this.#signals.connect(a, 'notify::allocation', () => this.#queueUpdate());
        this.#signals.connect(menu, 'open-state-changed', (_menu, open) => {
            if (open) return;
            this.#closing = false;
            this.destroy();
        });
        this.#update();
    }

    /** Whether the menu is open and still being unrolled. */
    get active() {
        return this.#active;
    }

    /** 0 rolled up to 1 unrolled. */
    get progress() {
        return this.#progress;
    }

    /** @param {number} progress - follows the finger */
    set progress(progress) {
        this.#stopTimeline();
        this.#setProgress(Math.clamp(progress, 0, 1));
    }

    /** Finish unrolling; the menu then stays open as usual. */
    unroll() {
        this.#animateTo(1, () => this.destroy());
    }

    /** Roll the menu back up, then close it. */
    rollUp() {
        this.#closing = true;
        this.#animateTo(0, () => this.destroy());
    }

    /** Drop the clip and the roll. A menu rolling up is closed. */
    destroy() {
        this.#stopTimeline();
        if (this.#laterId) global.compositor.get_laters().remove(this.#laterId);
        this.#laterId = 0;
        this.#signals.disconnectAll();
        this.#roll?.destroy();
        this.#roll = null;
        if (!this.#active) return;
        this.#active = false;
        this.#menu.actor.remove_clip();
        if (this.#closing) this.#menu.close(BoxPointer.PopupAnimation.NONE);
    }

    /**
     * @param {number} target
     * @param {() => void} onComplete
     */
    #animateTo(target, onComplete) {
        this.#stopTimeline();
        if (!this.#active) return;
        const from = this.#progress;
        const timeline = new Clutter.Timeline({
            actor: this.#menu.actor,
            duration: Math.max(MIN_ROLL_TIME, ROLL_TIME * Math.abs(target - from)),
            progress_mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        this.#timelineSignals.connect(timeline, 'new-frame', () =>
            this.#setProgress(from + (target - from) * timeline.get_progress()),
        );
        this.#timelineSignals.connect(timeline, 'completed', () => {
            this.#stopTimeline();
            this.#setProgress(target);
            onComplete();
        });
        this.#timeline = timeline;
        timeline.start();
    }

    #stopTimeline() {
        this.#timelineSignals.disconnectAll();
        this.#timeline?.stop();
        this.#timeline = null;
    }

    /** @param {number} progress */
    #setProgress(progress) {
        this.#progress = progress;
        this.#update();
    }

    #queueUpdate() {
        if (this.#laterId) return;
        this.#laterId = global.compositor
            .get_laters()
            .add(Meta.LaterType.BEFORE_REDRAW, () => {
                this.#laterId = 0;
                this.#update();
                return GLib.SOURCE_REMOVE;
            });
    }

    /** Clip the menu below the edge and put the roll on it. */
    #update() {
        if (!this.#active) return;
        const {actor, box} = this.#menu;
        const parent = actor.get_parent();
        const t = this.#progress;

        // The content's last allocation is good enough, even with a relayout
        // queued, but right after opening there is none yet.
        const [width, height] = box.get_allocation_box().get_size();
        if (width === 0) {
            actor.set_clip(0, 0, 0, 0);
            this.#roll.hide();
            return;
        }

        // Content rectangle in the menu actor's and in the roll's coordinates.
        const origin = new Graphene.Point3D();
        const inMenu = box.apply_relative_transform_to_point(actor, origin);
        const inParent = box.apply_relative_transform_to_point(parent, origin);
        const edge = height * t;

        // Keep everything above the edge, wherever the box pointer sits.
        const huge = 1e5;
        actor.set_clip(-huge, -huge, 2 * huge, huge + inMenu.y + edge);

        const thickness = ROLL_THICK + (ROLL_THIN - ROLL_THICK) * t;
        const roll = this.#roll;
        roll.visible = t < 1;
        roll.opacity = Math.round(255 * Math.clamp((1 - t) / ROLL_FADE, 0, 1));
        roll.set_size(width, thickness);
        roll.set_position(inParent.x, inParent.y + edge - thickness / 2);
    }
}
