// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildFeaturePage} from './featurePage.js';

/**
 * @param {import('@girs/gio-2.0').default.Settings} settings
 * @returns {import('@girs/adw-1').default.PreferencesPage}
 */
export function buildTopBarPage(settings) {
    return buildFeaturePage({
        settings,
        key: 'topbar-enabled',
        title: _('Top Bar'),
        iconName: 'go-top-symbolic',
        description: _('Hide the top bar on the desktop and show it in the overview.'),
    }).page;
}
