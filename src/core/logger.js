// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/**
 * @typedef {object} BaseConsole
 * @property {(...args: any[]) => void} log
 * @property {(...args: any[]) => void} warn
 * @property {(...args: any[]) => void} error
 */

/**
 * Prefixed logger. debug() is silent unless the `debug-logging` key is on;
 * warn() and error() always print.
 *
 * The prefix ("[Epictetus]") comes from the console returned by
 * ExtensionBase.getLogger(), which both the shell and prefs base classes provide.
 */
export class Logger {
    /** @type {BaseConsole} */
    #console;
    /** @type {import('@girs/gio-2.0').default.Settings} */
    #settings;
    #debug = false;
    /** @type {number} */
    #settingsId;

    /**
     * @param {BaseConsole} baseConsole - from extension.getLogger()
     * @param {import('@girs/gio-2.0').default.Settings} settings
     */
    constructor(baseConsole, settings) {
        this.#console = baseConsole;
        this.#settings = settings;
        this.#debug = settings.get_boolean('debug-logging');
        this.#settingsId = settings.connect('changed::debug-logging', () => {
            this.#debug = settings.get_boolean('debug-logging');
        });
    }

    /** @param {...any} args */
    debug(...args) {
        if (this.#debug) this.#console.log(...args);
    }

    /** @param {...any} args */
    warn(...args) {
        this.#console.warn(...args);
    }

    /** @param {...any} args */
    error(...args) {
        this.#console.error(...args);
    }

    destroy() {
        this.#settings.disconnect(this.#settingsId);
    }
}
