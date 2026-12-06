// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Shell styling: in the overview the wallpaper stays in place, blurred
 * (shellstyle-blur), and workspaces become glass panels over it
 * (shellstyle-glass-workspaces), as can the app folders and the search
 * (shellstyle-glass-app-folders, shellstyle-glass-search) and the shell's
 * menus (shellstyle-glass-menus). The dock's workspace buttons can be glass
 * too (dock-follow-overview-theme). The shell can stay dark while apps are
 * light (shellstyle-dark). The wallpaper can stay in place while switching
 * workspaces (shellstyle-lock-wallpaper), panning slightly with them
 * (shellstyle-parallax).
 */

import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../../core/feature.js';
import {Backdrop} from './backdrop.js';
import {DarkTheme, darkStylesheet} from './darkTheme.js';
import {Glass} from './glass.js';
import {LockedWallpaper} from './lockedWallpaper.js';
import {Parallax} from './parallax.js';

export default class ShellStyleFeature extends Feature {
    /** @type {Backdrop | null} */
    #backdrop = null;
    /** @type {Glass | null} */
    #glass = null;
    /** @type {DarkTheme | null} */
    #darkTheme = null;
    /** @type {LockedWallpaper | null} */
    #lockedWallpaper = null;
    /** @type {Parallax | null} */
    #parallax = null;

    enable() {
        this.onSettingsChanged(
            ['shellstyle-blur', 'shellstyle-glass-workspaces', 'shellstyle-dark-glass'],
            () => this.#rebuild(),
        );
        this.onSettingsChanged(['shellstyle-dark'], () => {
            this.#syncDark();
            this.#rebuild();
        });
        this.onSettingsChanged(['shellstyle-blur-radius'], () =>
            this.#backdrop?.setBlurRadius(
                this.settings.get_int('shellstyle-blur-radius'),
            ),
        );
        this.onSettingsChanged(['shellstyle-darken'], () =>
            this.#backdrop?.setDarken(this.settings.get_int('shellstyle-darken') / 100),
        );
        this.onSettingsChanged(['shellstyle-glass-blur-radius'], () => {
            const radius = this.settings.get_int('shellstyle-glass-blur-radius');
            this.#backdrop?.setFrostRadius(radius);
            this.#glass?.setWindowsRadius(radius);
        });
        this.onSettingsChanged(['shellstyle-glass-windows'], () =>
            this.#glass?.setWindows(
                this.settings.get_boolean('shellstyle-glass-windows'),
            ),
        );
        this.onSettingsChanged(['shellstyle-glass-app-folders'], () =>
            this.#glass?.setFolders(
                this.settings.get_boolean('shellstyle-glass-app-folders'),
            ),
        );
        this.onSettingsChanged(['shellstyle-glass-search'], () =>
            this.#glass?.setSearch(this.settings.get_boolean('shellstyle-glass-search')),
        );
        this.onSettingsChanged(['dock-follow-overview-theme'], () =>
            this.#glass?.setDock(this.settings.get_boolean('dock-follow-overview-theme')),
        );
        this.onSettingsChanged(['shellstyle-glass-menus'], () =>
            this.#glass?.setMenus(this.settings.get_boolean('shellstyle-glass-menus')),
        );
        this.onSettingsChanged(['shellstyle-glass-tint'], () =>
            this.#glass?.setTinted(this.settings.get_boolean('shellstyle-glass-tint')),
        );
        this.signals.connect(Main.layoutManager, 'monitors-changed', () =>
            this.#rebuild(),
        );
        this.signals.connect(St.Settings.get(), 'notify::color-scheme', () =>
            this.#rebuild(),
        );
        this.onSettingsChanged(['shellstyle-lock-wallpaper', 'shellstyle-parallax'], () =>
            this.#syncLockedWallpaper(),
        );
        this.#syncLockedWallpaper();
        this.#syncDark();
        this.#rebuild();
        this.debug('enabled');
    }

    disable() {
        this.#parallax?.destroy();
        this.#parallax = null;
        this.#lockedWallpaper?.destroy();
        this.#lockedWallpaper = null;
        this.#teardown();
        this.#darkTheme?.destroy();
        this.#darkTheme = null;
        this.debug('disabled');
    }

    #rebuild() {
        this.#teardown();
        const blur = this.settings.get_boolean('shellstyle-blur');
        const glass = this.settings.get_boolean('shellstyle-glass-workspaces');
        if (!blur && !glass) return;

        const dark =
            !!this.#darkTheme ||
            St.Settings.get().color_scheme === St.SystemColorScheme.PREFER_DARK;
        this.#backdrop = new Backdrop({
            blur,
            blurRadius: this.settings.get_int('shellstyle-blur-radius'),
            frost: glass,
            frostRadius: this.settings.get_int('shellstyle-glass-blur-radius'),
            darken: this.settings.get_int('shellstyle-darken') / 100,
            dark,
        });
        if (glass) {
            this.#glass = new Glass(this.#backdrop, {
                dark,
                tinted: this.settings.get_boolean('shellstyle-glass-tint'),
                folders: this.settings.get_boolean('shellstyle-glass-app-folders'),
                search: this.settings.get_boolean('shellstyle-glass-search'),
                menus: this.settings.get_boolean('shellstyle-glass-menus'),
                dock: this.settings.get_boolean('dock-follow-overview-theme'),
                windows: this.settings.get_boolean('shellstyle-glass-windows'),
                windowsRadius: this.settings.get_int('shellstyle-glass-blur-radius'),
                darkGlass: this.settings.get_boolean('shellstyle-dark-glass'),
            });
        }
        this.#trackBackdrop();
        this.debug(`blur ${blur}, glass ${glass}`);
    }

    #teardown() {
        this.#glass?.destroy();
        this.#glass = null;
        this.#backdrop?.destroy();
        this.#backdrop = null;
    }

    #syncLockedWallpaper() {
        const lock = this.settings.get_boolean('shellstyle-lock-wallpaper');
        if (lock && !this.#lockedWallpaper) {
            this.#lockedWallpaper = new LockedWallpaper();
        } else if (!lock && this.#lockedWallpaper) {
            this.#lockedWallpaper.destroy();
            this.#lockedWallpaper = null;
        }
        const parallax = lock && this.settings.get_boolean('shellstyle-parallax');
        if (parallax && !this.#parallax) {
            this.#parallax = new Parallax();
            this.#trackBackdrop();
        } else if (!parallax && this.#parallax) {
            this.#parallax.destroy();
            this.#parallax = null;
        }
        if (this.#lockedWallpaper) this.#lockedWallpaper.parallax = this.#parallax;
    }

    #trackBackdrop() {
        if (!this.#parallax || !this.#backdrop) return;
        for (const monitor of Main.layoutManager.monitors) {
            const layers = this.#backdrop.layers(monitor.index);
            if (layers) this.#parallax.track(layers.backdrop);
            if (layers?.frost) this.#parallax.track(layers.frost);
        }
    }

    #syncDark() {
        this.#darkTheme?.destroy();
        this.#darkTheme = null;
        if (!this.settings.get_boolean('shellstyle-dark')) return;
        const file = darkStylesheet();
        if (file) this.#darkTheme = new DarkTheme(file);
        else this.logger.warn(`${this.name}: no dark stylesheet for this session`);
    }
}
