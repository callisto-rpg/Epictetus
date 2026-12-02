// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Dark shell: the shell uses its dark stylesheet (menus, dock, top bar,
 * notifications) while apps keep the system's light style. An St theme holds
 * one variant, so this theme replaces the shell's, with the same extension
 * and user theme stylesheets. The shell builds a new theme on each colour
 * scheme, high contrast or user theme change: the dark one is put back.
 */

import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

export class DarkTheme {
    #signals = new SignalTracker();
    #replaced = false;
    #file;

    /** @param {Gio.File} file - the dark stylesheet */
    constructor(file) {
        this.#file = file;
        this.#signals.connect(
            St.ThemeContext.get_for_stage(global.stage),
            'changed',
            () => this.#apply(),
        );
        this.#apply();
    }

    #apply() {
        const context = St.ThemeContext.get_for_stage(global.stage);
        const theme = context.get_theme();
        if (!theme || theme.default_stylesheet?.equal(this.#file)) return;
        // The shell's dark variant, or high contrast, is left as it is.
        if (St.Settings.get().high_contrast || Main.getStyleVariant() !== 'light') return;

        const dark = new St.Theme({
            application_stylesheet: theme.application_stylesheet,
            theme_stylesheet: theme.theme_stylesheet,
            default_stylesheet: this.#file,
        });
        for (const sheet of theme.get_custom_stylesheets()) dark.load_stylesheet(sheet);
        this.#replaced = true;
        context.set_theme(dark);
    }

    destroy() {
        this.#signals.disconnectAll();
        if (this.#replaced) Main.loadTheme();
    }
}

/**
 * The session's dark stylesheet, looked up where the shell looks first.
 *
 * @returns {Gio.File | null}
 */
export function darkStylesheet() {
    const name = Main.sessionMode.stylesheetName.replace('.css', '-dark.css');
    for (const file of [
        Gio.File.new_for_uri(`resource:///org/gnome/shell/theme/${name}`),
        Gio.File.new_for_path(`${global.datadir}/theme/${name}`),
    ]) {
        if (file.query_exists(null)) return file;
    }
    return null;
}
