// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import {SignalTracker} from './signalTracker.js';

/**
 * @typedef {object} FeatureParams
 * @property {string} name - short id used in log messages
 * @property {import('@girs/gio-2.0').default.Settings} settings
 * @property {import('./logger.js').Logger} logger
 */

/**
 * Base class for features. Subclasses override enable() and disable().
 *
 * FeatureManager calls enable() once after construction and destroy() once
 * when the feature is turned off or the extension is disabled. destroy()
 * runs disable() and then disconnects everything in `this.signals`, so
 * signals connected through the tracker never need manual cleanup.
 */
export class Feature {
    /** @param {FeatureParams} params */
    constructor({name, settings, logger}) {
        this.name = name;
        this.settings = settings;
        this.logger = logger;
        this.signals = new SignalTracker();
    }

    /** Set up the feature. Override in subclasses. */
    enable() {}

    /** Undo everything enable() did. Override in subclasses. */
    disable() {}

    /**
     * Call `handler` whenever one of `keys` changes.
     *
     * @param {string[]} keys
     * @param {() => void} handler
     */
    onSettingsChanged(keys, handler) {
        for (const key of keys)
            this.signals.connect(this.settings, `changed::${key}`, handler);
    }

    /**
     * Log a debug message prefixed with the feature name.
     *
     * @param {...any} args
     */
    debug(...args) {
        this.logger.debug(`${this.name}:`, ...args);
    }

    /** Called by FeatureManager. Do not override. */
    destroy() {
        try {
            this.disable();
        } finally {
            this.signals.disconnectAll();
        }
    }
}
