// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/**
 * Records GObject signal connections so they can all be disconnected at once.
 */
export class SignalTracker {
    /** @type {Array<{object: import('@girs/gobject-2.0').default.Object, id: number}>} */
    #connections = [];

    /**
     * Connect a handler and remember the connection.
     *
     * @param {import('@girs/gobject-2.0').default.Object} object
     * @param {string} signal
     * @param {(...args: any[]) => any} handler
     * @returns {number} the handler id
     */
    connect(object, signal, handler) {
        const id = object.connect(signal, handler);
        this.#connections.push({object, id});
        return id;
    }

    /**
     * Like connect(), but the handler runs after the default handler.
     *
     * @param {import('@girs/gobject-2.0').default.Object} object
     * @param {string} signal
     * @param {(...args: any[]) => any} handler
     * @returns {number} the handler id
     */
    connectAfter(object, signal, handler) {
        const id = object.connect_after(signal, handler);
        this.#connections.push({object, id});
        return id;
    }

    /**
     * Disconnect one tracked handler.
     *
     * @param {number} id
     */
    disconnect(id) {
        const index = this.#connections.findIndex(c => c.id === id);
        if (index === -1) return;
        const [{object}] = this.#connections.splice(index, 1);
        object.disconnect(id);
    }

    /** Disconnect every tracked handler, newest first. */
    disconnectAll() {
        for (const {object, id} of this.#connections.reverse()) object.disconnect(id);
        this.#connections = [];
    }
}
