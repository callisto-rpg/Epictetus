// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Shell styling: in the overview the wallpaper stays in place, blurred
 * (shellstyle-blur), and workspaces become glass panels over it
 * (shellstyle-glass-workspaces).
 */

import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../../core/feature.js';
import {Backdrop} from './backdrop.js';
import {Glass} from './glass.js';

export default class ShellStyleFeature extends Feature {
    /** @type {Backdrop | null} */
    #backdrop = null;
    /** @type {Glass | null} */
    #glass = null;

    enable() {
        this.onSettingsChanged(['shellstyle-blur', 'shellstyle-glass-workspaces'], () =>
            this.#rebuild(),
        );
        this.signals.connect(Main.layoutManager, 'monitors-changed', () =>
            this.#rebuild(),
        );
        this.signals.connect(St.Settings.get(), 'notify::color-scheme', () =>
            this.#rebuild(),
        );
        this.#rebuild();
        this.debug('enabled');
    }

    disable() {
        this.#teardown();
        this.debug('disabled');
    }

    #rebuild() {
        this.#teardown();
        const blur = this.settings.get_boolean('shellstyle-blur');
        const glass = this.settings.get_boolean('shellstyle-glass-workspaces');
        if (!blur && !glass) return;

        const dark = St.Settings.get().color_scheme === St.SystemColorScheme.PREFER_DARK;
        this.#backdrop = new Backdrop({blur, frost: glass, dark});
        if (glass) this.#glass = new Glass(this.#backdrop, {dark});
        this.debug(`blur ${blur}, glass ${glass}`);
    }

    #teardown() {
        this.#glass?.destroy();
        this.#glass = null;
        this.#backdrop?.destroy();
        this.#backdrop = null;
    }
}
