// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildDockPage} from './prefs/dockPage.js';
import {buildMainPage} from './prefs/mainPage.js';
import {buildTopBarPage} from './prefs/topBarPage.js';

export default class EpictetusPreferences extends ExtensionPreferences {
    /**
     * @param {import('@girs/adw-1').default.PreferencesWindow} window
     */
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // Keep the settings object alive as long as the window.
        window._settings = settings;

        window.add(buildMainPage(this, settings));
        window.add(buildTopBarPage(settings));
        window.add(buildDockPage(settings));
    }
}
