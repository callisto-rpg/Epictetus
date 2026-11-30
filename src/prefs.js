// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildGeneralPage} from './prefs/generalPage.js';
import {buildTopBarPage} from './prefs/topBarPage.js';
import {buildCornersPage} from './prefs/cornersPage.js';
import {buildDockPage} from './prefs/dockPage.js';

export default class EpictetusPreferences extends ExtensionPreferences {
    /**
     * @param {import('@girs/adw-1').default.PreferencesWindow} window
     */
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // Keep the settings object alive as long as the window.
        window._settings = settings;

        window.add(buildGeneralPage(this, settings));
        window.add(buildTopBarPage(settings));
        window.add(buildCornersPage(settings));
        window.add(buildDockPage(settings));
    }
}
