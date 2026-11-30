// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Glass workspaces: each overview workspace shows the wallpaper behind it,
 * in place and frosted, instead of its own shrinking copy. The workspace's
 * shape and shadow stay.
 *
 * A panel sits in the workspace background, above its (hidden) wallpaper.
 * It clones the monitor's backdrop and frost layers and counters the
 * workspace's transform, so they stay put on screen. A shader cuts the
 * workspace's rounded shape and adds the tint and edge. The geometry is read
 * after layout on every overview frame, since the workspaces view moves and
 * scales its workspaces without reallocating them.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WorkspaceBackground} from 'resource:///org/gnome/shell/ui/workspace.js';

import {SignalTracker} from '../../core/signalTracker.js';

const TINT = Object.freeze({
    dark: Object.freeze({tint: 0.06, edge: 0.18}),
    light: Object.freeze({tint: 0.22, edge: 0.4}),
});

/** workspace.js BACKGROUND_CORNER_RADIUS_PIXELS, in work area pixels */
const CORNER_RADIUS = 30;

const SHADER = `
uniform sampler2D tex;
uniform float width;
uniform float height;
uniform float radius;
uniform float tint;
uniform float edge;

void main() {
    vec2 uv = cogl_tex_coord_in[0].xy;
    vec2 halfSize = 0.5 * vec2(width, height);
    vec2 q = abs(uv * 2.0 * halfSize - halfSize) - halfSize + radius;
    float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;

    vec4 color = texture2D(tex, uv);
    float light = tint + edge * clamp(1.0 - abs(dist + 1.0), 0.0, 1.0);
    color.rgb = mix(color.rgb, vec3(color.a), light);
    cogl_color_out = color * clamp(0.5 - dist, 0.0, 1.0);
}`;

const GlassEffect = GObject.registerClass(
    class EpictetusGlassEffect extends Clutter.ShaderEffect {
        constructor() {
            super();
            this.set_shader_source(SHADER);
            const unit = new GObject.Value();
            unit.init(GObject.TYPE_INT);
            unit.set_int(0);
            this.set_uniform_value('tex', unit);
        }

        /** @param {Record<string, number>} uniforms */
        setFloats(uniforms) {
            for (const [name, v] of Object.entries(uniforms)) {
                const value = new GObject.Value();
                value.init(GObject.TYPE_FLOAT);
                value.set_float(v);
                this.set_uniform_value(name, value);
            }
        }
    },
);

/**
 * @typedef {object} Panel
 * @property {any} background - the shell's WorkspaceBackground
 * @property {Clutter.Actor} actor
 * @property {Clutter.Clone[]} layers - backdrop and frost clones
 * @property {Clutter.Clone} frost
 * @property {GlassEffect} effect
 * @property {string} state - last applied geometry, to skip unchanged frames
 */

export class Glass {
    #injections = new InjectionManager();
    #signals = new SignalTracker();
    /** @type {Set<Panel>} */
    #panels = new Set();
    #frameId = 0;
    #backdrop;
    #tint;
    #tintScale;
    #overview = Main.overview._overview._controls._stateAdjustment;

    /**
     * @param {import('./backdrop.js').Backdrop} backdrop
     * @param {object} params
     * @param {boolean} params.dark - dark colour scheme
     * @param {number} params.tint - tint strength, 1 for the scheme's own
     */
    constructor(backdrop, {dark, tint}) {
        this.#backdrop = backdrop;
        this.#tint = dark ? TINT.dark : TINT.light;
        this.#tintScale = tint;

        const glass = this;
        this.#injections.overrideMethod(
            WorkspaceBackground.prototype,
            '_init',
            init =>
                /**
                 * @this {any} the new WorkspaceBackground
                 * @param {...any} args
                 */
                function (...args) {
                    init.call(this, ...args);
                    glass.#attach(this);
                },
        );
        for (const background of findBackgrounds(Main.layoutManager.overviewGroup))
            this.#attach(background);

        this.#signals.connect(Main.overview, 'showing', () => this.#trackFrames(true));
        this.#signals.connect(Main.overview, 'hidden', () => this.#trackFrames(false));
        if (Main.overview.visible) this.#trackFrames(true);
    }

    /** @param {any} background - a WorkspaceBackground */
    #attach(background) {
        const layers = this.#backdrop.layers(background.monitor_index);
        if (!layers?.frost) return;

        const actor = new Clutter.Actor({
            name: 'epictetus-glass',
            clip_to_allocation: true,
            x_expand: true,
            y_expand: true,
            // The full-monitor clones must not size the workspace.
            min_width: 0,
            min_height: 0,
            natural_width: 0,
            natural_height: 0,
        });
        const base = new Clutter.Clone({source: layers.backdrop});
        const frost = new Clutter.Clone({source: layers.frost, opacity: 0});
        actor.add_child(base);
        actor.add_child(frost);
        const effect = new GlassEffect();
        actor.add_effect(effect);

        background._bin.insert_child_above(actor, background._backgroundGroup);
        background._backgroundGroup.hide();

        /** @type {Panel} */
        const panel = {
            background,
            actor,
            layers: [base, frost],
            frost,
            effect,
            state: '',
        };
        this.#panels.add(panel);
        actor.connect('destroy', () => this.#panels.delete(panel));
    }

    /** @param {number} tint - tint strength, 1 for the scheme's own */
    setTint(tint) {
        this.#tintScale = tint;
        for (const panel of this.#panels) {
            panel.state = '';
            panel.actor.queue_redraw();
        }
    }

    /** @param {boolean} track */
    #trackFrames(track) {
        if (track && !this.#frameId) {
            this.#frameId = this.#signals.connect(global.stage, 'prepare-frame', () => {
                for (const panel of this.#panels) this.#update(panel);
            });
        } else if (!track && this.#frameId) {
            this.#signals.disconnect(this.#frameId);
            this.#frameId = 0;
        }
    }

    /** @param {Panel} panel */
    #update(panel) {
        const {background, actor} = panel;
        const [width, height] = actor.get_size();
        const monitor = Main.layoutManager.monitors[background.monitor_index];
        if (!width || !height || !monitor || !actor.mapped) return;

        const box = actor.get_transformed_extents();
        const bx = box.get_x(),
            by = box.get_y();
        const sx = box.get_width() / width,
            sy = box.get_height() / height;
        // Glass follows the overview, also in the app grid where the shell
        // shows its workspaces square and flat.
        const progress = Math.min(this.#overview.value, 1);
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        const radius =
            (CORNER_RADIUS * scaleFactor * progress * width * sx) /
            background._workarea.width;

        const state = [bx, by, sx, sy, radius, progress].join();
        if (state === panel.state) return;
        panel.state = state;

        for (const layer of panel.layers) {
            layer.set_scale(1 / sx, 1 / sy);
            layer.set_translation((monitor.x - bx) / sx, (monitor.y - by) / sy, 0);
        }
        panel.frost.opacity = Math.round(255 * progress);
        panel.effect.setFloats({
            width: width * sx,
            height: height * sy,
            radius: Math.min(radius, (width * sx) / 2, (height * sy) / 2),
            tint: this.#tint.tint * this.#tintScale * progress,
            edge: this.#tint.edge * progress,
        });
    }

    destroy() {
        this.#signals.disconnectAll();
        this.#frameId = 0;
        this.#injections.clear();
        for (const {background, actor} of [...this.#panels]) {
            actor.destroy();
            background._backgroundGroup.show();
        }
        this.#panels.clear();
    }
}

/**
 * @param {Clutter.Actor} actor
 * @returns {any[]} the WorkspaceBackgrounds under actor
 */
function findBackgrounds(actor) {
    if (actor instanceof WorkspaceBackground) return [actor];
    return actor.get_children().flatMap(findBackgrounds);
}
