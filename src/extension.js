// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {FeatureManager} from './core/featureManager.js';
import {Logger} from './core/logger.js';

export default class EpictetusExtension extends Extension {
    /** @type {import('@girs/gio-2.0').default.Settings | null} */
    #settings = null;
    /** @type {Logger | null} */
    #logger = null;
    /** @type {FeatureManager | null} */
    #featureManager = null;

    enable() {
        this.#settings = this.getSettings();
        this.#logger = new Logger(this.getLogger(), this.#settings);
        this.#featureManager = new FeatureManager(this.#settings, this.#logger);
        this.#featureManager.start();
        this.#logger.debug('enabled');
    }

    disable() {
        this.#featureManager?.destroy();
        this.#featureManager = null;
        this.#logger?.debug('disabled');
        this.#logger?.destroy();
        this.#logger = null;
        this.#settings = null;
    }
}
