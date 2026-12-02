// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/** How much of a peeking icon shows above the bottom edge. */
const PEEK_FRACTION = 0.4;

/**
 * Keeps the top of some icons above the bottom edge while the dock slides
 * away, as offsets relative to the dock's slide (`dock.translation_y`).
 */
export class PeekingIcons {
    /** @type {import('gi://Clutter').default.Actor} */
    #dock;
    /** @type {Set<import('gi://St').default.Widget>} */
    #icons = new Set();
    #slideId = 0;

    /** @param {import('gi://Clutter').default.Actor} dock - the actor that slides */
    constructor(dock) {
        this.#dock = dock;
        this.#slideId = dock.connect('notify::translation-y', () => this.update());
    }

    /** @returns {boolean} whether an icon shows above the edge */
    get active() {
        return this.#icons.size > 0 && this.#dock.translation_y > 0;
    }

    /**
     * Icons must be removed from here before they are destroyed.
     *
     * @param {import('gi://St').default.Widget[]} icons - AppIcons
     */
    setIcons(icons) {
        const next = new Set(icons);
        for (const icon of this.#icons) if (!next.has(icon)) icon.translation_y = 0;
        this.#icons = next;
        this.update();
    }

    /** @param {import('gi://St').default.Widget} icon */
    has(icon) {
        return this.#icons.has(icon);
    }

    update() {
        const slide = this.#dock.translation_y;
        const [, dockY] = this.#dock.get_transformed_position();
        for (const icon of this.#icons) {
            const image = icon.icon._iconBin ?? icon.icon;
            const [, y] = image.get_transformed_position();
            const top = y - icon.translation_y - dockY;
            const limit = this.#dock.height - top - PEEK_FRACTION * image.height;
            icon.translation_y = -Math.max(0, slide - limit);
        }
    }

    destroy() {
        this.setIcons([]);
        this.#dock.disconnect(this.#slideId);
    }
}
