// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildFeaturePage} from './featurePage.js';

/**
 * @param {import('@girs/gio-2.0').default.Settings} settings
 * @returns {import('@girs/adw-1').default.PreferencesPage}
 */
export function buildDockPage(settings) {
    return buildFeaturePage({
        settings,
        key: 'dock-enabled',
        title: _('Dock'),
        iconName: 'view-grid-symbolic',
        description: _('Turn the dash into an autohiding dock with per-workspace apps.'),
    }).page;
}
