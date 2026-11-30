// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

const MAX_DOTS = 4;
/** Between two dots, in logical pixels. */
const GAP = 3;
/** Used when the theme doesn't size its running dot. */
const FALLBACK_SIZE = 5;

/**
 * The running dots under a dock icon: one per window, up to four. Each dot
 * is the theme's own running dot (`app-grid-running-dot`).
 *
 * With fractional scaling an actor at a fractional device position is
 * smeared over the pixels around it, differently under each icon. So the
 * dots are sized and spaced in whole device pixels, and the row is moved to
 * a whole device pixel when painted: only then is its place on screen sure,
 * as an ancestor moving doesn't reallocate it.
 */
export const RunningDots = GObject.registerClass(
    class EpictetusRunningDots extends St.Widget {
        constructor() {
            super({
                style_class: 'epictetus-dock-dots',
                x_expand: true,
                y_expand: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.END,
            });
            this.connect('resource-scale-changed', () => this.queue_relayout());
        }

        /** @param {number} windows */
        setCount(windows) {
            const count = Math.min(windows, MAX_DOTS);
            while (this.get_n_children() < count)
                this.add_child(new St.Widget({style_class: 'app-grid-running-dot'}));
            while (this.get_n_children() > count) this.get_last_child().destroy();
        }

        /** @returns {{scale: number, size: number, gap: number}} in device pixels */
        #metrics() {
            const scale = this.get_resource_scale();
            const node = this.get_first_child()?.get_theme_node();
            const width = node?.get_width() ?? -1;
            const size = width > 0 ? width : FALLBACK_SIZE;
            return {
                scale,
                size: Math.max(1, Math.round(size * scale)),
                gap: Math.round(GAP * scale),
            };
        }

        vfunc_get_preferred_width(_forHeight) {
            const n = this.get_n_children();
            if (!n) return [0, 0];
            const {scale, size, gap} = this.#metrics();
            const width = (n * size + (n - 1) * gap) / scale;
            return [width, width];
        }

        vfunc_get_preferred_height(_forWidth) {
            if (!this.get_n_children()) return [0, 0];
            const {scale, size} = this.#metrics();
            return [size / scale, size / scale];
        }

        vfunc_allocate(box) {
            this.set_allocation(box);
            // Where the theme puts its own dot, as AppIcon does.
            const offset = this.get_first_child()
                ?.get_theme_node()
                .get_length('offset-y');
            if (offset !== undefined && offset !== this.translation_y)
                this.translation_y = offset;
            const {scale, size, gap} = this.#metrics();
            let x = 0;
            for (const dot of this.get_children()) {
                const dotBox = new Clutter.ActorBox();
                dotBox.set_origin(x / scale, 0);
                dotBox.set_size(size / scale, size / scale);
                dot.allocate(dotBox);
                x += size + gap;
            }
        }

        vfunc_paint(context) {
            const scale = this.get_resource_scale();
            const [x, y] = this.get_transformed_position();
            // Floor keeps the dots inside the device pixels of their paint volume.
            const dx = Math.floor(x * scale) / scale - x;
            const dy = Math.floor(y * scale) / scale - y;
            const framebuffer = context.get_framebuffer();
            framebuffer.push_matrix();
            framebuffer.translate(dx, dy, 0);
            super.vfunc_paint(context);
            framebuffer.pop_matrix();
        }
    },
);
