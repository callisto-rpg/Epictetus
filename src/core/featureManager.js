// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import {SignalTracker} from './signalTracker.js';

/**
 * @typedef {object} FeatureDef
 * @property {string} name - also the directory under features/
 * @property {string} key - boolean GSettings key that turns the feature on
 */

/** @type {readonly FeatureDef[]} */
const FEATURES = Object.freeze([
    {name: 'topBar', key: 'topbar-enabled'},
    {name: 'corners', key: 'corners-enabled'},
    {name: 'dock', key: 'dock-enabled'},
    {name: 'overview', key: 'overview-enabled'},
    {name: 'panelMenu', key: 'panelmenu-enabled'},
    {name: 'shellStyle', key: 'shellstyle-enabled'},
]);

/**
 * Loads a feature module with dynamic import() only while its `*-enabled`
 * key is true, and destroys it and drops every reference when the key turns
 * false. Changes apply live.
 */
export class FeatureManager {
    /** @type {import('@girs/gio-2.0').default.Settings} */
    #settings;
    /** @type {import('./logger.js').Logger} */
    #logger;
    #signals = new SignalTracker();
    /** @type {Map<string, import('./feature.js').Feature>} */
    #active = new Map();
    /**
     * Imports in flight, keyed by feature name. A load only finishes if its
     * token is still the current one, so turning a feature off (or
     * destroying the manager) while it loads cancels it.
     *
     * @type {Map<string, object>}
     */
    #pending = new Map();

    /**
     * @param {import('@girs/gio-2.0').default.Settings} settings
     * @param {import('./logger.js').Logger} logger
     */
    constructor(settings, logger) {
        this.#settings = settings;
        this.#logger = logger;
    }

    /** Connect to the settings and load every enabled feature. */
    start() {
        for (const def of FEATURES) {
            this.#signals.connect(this.#settings, `changed::${def.key}`, () =>
                this.#sync(def),
            );
            this.#sync(def);
        }
    }

    /** Destroy every feature and cancel pending loads. */
    destroy() {
        this.#signals.disconnectAll();
        this.#pending.clear();
        for (const name of [...this.#active.keys()].reverse()) this.#unload(name);
    }

    /** @param {FeatureDef} def */
    #sync(def) {
        const wanted = this.#settings.get_boolean(def.key);
        if (!wanted) {
            this.#pending.delete(def.name);
            this.#unload(def.name);
            return;
        }
        if (this.#active.has(def.name) || this.#pending.has(def.name)) return;

        const token = {};
        this.#pending.set(def.name, token);
        this.#load(def, token).catch(e =>
            this.#logger.error(`Failed to load feature ${def.name}:`, e),
        );
    }

    /**
     * @param {FeatureDef} def
     * @param {object} token
     */
    async #load(def, token) {
        const module = await import(`../features/${def.name}/index.js`);
        if (this.#pending.get(def.name) !== token) return;
        this.#pending.delete(def.name);

        const feature = new module.default({
            name: def.name,
            settings: this.#settings,
            logger: this.#logger,
        });
        try {
            feature.enable();
        } catch (e) {
            this.#logger.error(`Failed to enable feature ${def.name}:`, e);
            this.#destroyFeature(feature);
            return;
        }
        this.#active.set(def.name, feature);
    }

    /** @param {string} name */
    #unload(name) {
        const feature = this.#active.get(name);
        if (!feature) return;
        this.#active.delete(name);
        this.#destroyFeature(feature);
    }

    /** @param {import('./feature.js').Feature} feature */
    #destroyFeature(feature) {
        try {
            feature.destroy();
        } catch (e) {
            this.#logger.error(`Failed to disable feature ${feature.name}:`, e);
        }
    }
}
