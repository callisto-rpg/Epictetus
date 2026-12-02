// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {choiceRow} from './choiceRow.js';

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesPage}
 */
export function buildDockPage(settings) {
    const page = new Adw.PreferencesPage({
        title: _('Dock'),
        icon_name: 'go-bottom-symbolic',
    });
    const bindEnabled = widget =>
        settings.bind('dock-enabled', widget, 'sensitive', Gio.SettingsBindFlags.GET);

    const visibilityGroup = new Adw.PreferencesGroup({
        title: _('Visibility'),
        description: _(
            'The dock is always shown in the overview. ' +
                'Turn on “Dock” in Main to use these settings.',
        ),
    });
    bindEnabled(visibilityGroup);
    visibilityGroup.add(
        choiceRow(
            settings,
            'dock-visibility',
            _('Show the dock'),
            _('Push the pointer against the bottom edge to reveal a hidden dock.'),
            [
                ['always', _('Always')],
                ['autohide', _('Autohide')],
                ['dodge', _('Dodge windows')],
            ],
        ),
    );
    const switchRow = (key, title, subtitle) => {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    };
    visibilityGroup.add(
        switchRow(
            'dock-peek-minimized',
            _('Peek Minimized Apps'),
            _(
                'The top of a minimized app’s icon shows while the dock is hidden. ' +
                    'Click it to restore the app’s windows.',
            ),
        ),
    );
    visibilityGroup.add(sizeRow(settings));
    page.add(visibilityGroup);

    const workspacesGroup = new Adw.PreferencesGroup({title: _('Workspaces')});
    bindEnabled(workspacesGroup);
    workspacesGroup.add(
        switchRow(
            'dock-new-workspace-buttons',
            _('Show new workspace buttons'),
            _('A “+” at each end of the dock. Only with dynamic workspaces.'),
        ),
    );
    workspacesGroup.add(
        switchRow(
            'dock-app-grid-button',
            _('Show the app grid button on an empty workspace'),
            _('In place of the app icons while the workspace has no windows.'),
        ),
    );
    workspacesGroup.add(
        switchRow(
            'dock-follow-overview-theme',
            _('Follow overview theme'),
            _(
                'Workspace buttons and hovered icons are glass, like the overview’s Glass Workspaces. ' +
                    'Needs Shell styling with Glass Workspaces.',
            ),
        ),
    );
    page.add(workspacesGroup);

    const iconsGroup = new Adw.PreferencesGroup({title: _('App Icons')});
    bindEnabled(iconsGroup);
    iconsGroup.add(
        switchRow(
            'dock-click-minimize',
            _('Click to minimize'),
            _('Clicking the icon of the focused app minimizes its windows.'),
        ),
    );
    iconsGroup.add(
        switchRow(
            'dock-double-click-spread',
            _('Double-click to overview apps with multiple windows'),
            _('Spreads only that app’s windows. Click one to focus it.'),
        ),
    );
    iconsGroup.add(
        switchRow(
            'dock-super-tab',
            _('Super+Tab switches apps in the dock'),
            _(
                'Shows the apps of every workspace in the dock. Press Tab or the arrow keys to move between them, release Super to switch. Alt+Tab keeps the shell’s switcher.',
            ),
        ),
    );
    page.add(iconsGroup);

    const tooltipsGroup = new Adw.PreferencesGroup({title: _('Tooltips')});
    bindEnabled(tooltipsGroup);
    tooltipsGroup.add(
        switchRow(
            'dock-tooltips',
            _('Show tooltips'),
            _('The name of an app or workspace when the pointer is on it.'),
        ),
    );
    const namesRow = switchRow(
        'dock-workspace-names',
        _('Name workspaces'),
        _('Right-click a workspace to name it. Needs tooltips.'),
    );
    settings.bind('dock-tooltips', namesRow, 'sensitive', Gio.SettingsBindFlags.GET);
    tooltipsGroup.add(namesRow);
    page.add(tooltipsGroup);

    const animations = [
        ['none', _('None')],
        ['bounce', _('Bounce')],
        ['wiggle', _('Wiggle')],
    ];
    const attentionGroup = new Adw.PreferencesGroup({
        title: _('Windows Demanding Attention'),
        description: _('How the icon of an app that needs you moves.'),
    });
    bindEnabled(attentionGroup);
    attentionGroup.add(
        choiceRow(
            settings,
            'dock-attention-revealed',
            _('When the dock is shown'),
            '',
            animations,
        ),
    );
    attentionGroup.add(
        choiceRow(
            settings,
            'dock-attention-hidden',
            _('When the dock is hidden'),
            _('The icon pops out of the bottom edge.'),
            animations,
        ),
    );
    page.add(attentionGroup);

    return page;
}

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.ActionRow}
 */
function sizeRow(settings) {
    const scale = new Gtk.Scale({
        adjustment: new Gtk.Adjustment({
            lower: 50,
            upper: 150,
            step_increment: 5,
            page_increment: 10,
        }),
        digits: 0,
        round_digits: 0,
        draw_value: true,
        value_pos: Gtk.PositionType.LEFT,
        hexpand: true,
        width_request: 220,
        valign: Gtk.Align.CENTER,
    });
    scale.add_mark(100, Gtk.PositionType.BOTTOM, null);
    settings.bind('dock-size', scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
    const row = new Adw.ActionRow({
        title: _('Size'),
        subtitle: _('Make the dock smaller or larger, in percent.'),
    });
    row.add_suffix(scale);
    return row;
}
