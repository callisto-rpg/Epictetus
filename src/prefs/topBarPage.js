// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildShortcutRow} from './shortcutRow.js';
import {choiceRow} from './choiceRow.js';

Gio._promisify(Gtk.FileDialog.prototype, 'open');

/**
 * @param {Gio.Settings} settings
 * @param {string} key
 * @param {string} title
 * @param {string} [subtitle]
 * @returns {Adw.SwitchRow}
 */
function switchRow(settings, key, title, subtitle = '') {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

/**
 * @param {Gio.Settings} settings
 * @param {string} key
 * @param {object} params
 * @param {string} params.title
 * @param {string} params.subtitle
 * @param {number} params.lower
 * @param {number} params.upper
 * @param {number} params.step
 * @param {number} [params.digits]
 * @returns {Adw.SpinRow}
 */
function spinRow(settings, key, {title, subtitle, lower, upper, step, digits = 0}) {
    const row = new Adw.SpinRow({
        title,
        subtitle,
        digits,
        adjustment: new Gtk.Adjustment({
            lower,
            upper,
            step_increment: step,
            page_increment: step * 10,
        }),
    });
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesPage}
 */
export function buildTopBarPage(settings) {
    const page = new Adw.PreferencesPage({
        title: _('Top bar'),
        icon_name: 'go-top-symbolic',
    });
    const bindEnabled = (widget, key = 'topbar-enabled') =>
        settings.bind(key, widget, 'sensitive', Gio.SettingsBindFlags.GET);

    const revealGroup = new Adw.PreferencesGroup({
        title: _('Reveal on the Desktop'),
        description: _(
            'The top bar is hidden on the desktop and shown in the overview. ' +
                'Turn on “Top bar tweaks” in Main to use these settings.',
        ),
    });
    bindEnabled(revealGroup);

    revealGroup.add(
        switchRow(
            settings,
            'topbar-autohide',
            _('Autohide'),
            _('When off, the top bar stays visible and the other settings still apply.'),
        ),
    );

    revealGroup.add(
        switchRow(
            settings,
            'topbar-gesture-enabled',
            _('Touchpad swipe'),
            _('Swipe down with three fingers. Keep pulling to open a menu.'),
        ),
    );

    const swipeMenuRow = choiceRow(
        settings,
        'topbar-swipe-menu',
        _('On extended swipe, open:'),
        _('A swipe up closes any open menu, whatever is chosen here.'),
        [
            ['none', _('Disabled')],
            ['applications', _('Applications')],
            ['places', _('Places')],
            ['calendar', _('Calendar & Notifications')],
            ['system', _('System')],
        ],
    );
    bindEnabled(swipeMenuRow, 'topbar-gesture-enabled');
    revealGroup.add(swipeMenuRow);

    revealGroup.add(
        switchRow(settings, 'topbar-shortcut-enabled', _('Keyboard shortcut')),
    );
    const shortcutRow = buildShortcutRow(settings, 'topbar-shortcut', _('Shortcut'));
    bindEnabled(shortcutRow, 'topbar-shortcut-enabled');
    revealGroup.add(shortcutRow);

    revealGroup.add(
        switchRow(
            settings,
            'topbar-pressure-enabled',
            _('Push against the top edge'),
            _('Move the pointer up against the top of the screen.'),
        ),
    );
    const pressureRow = spinRow(settings, 'topbar-pressure-threshold', {
        title: _('Pressure'),
        subtitle: _('How hard to push, in pixels'),
        lower: 20,
        upper: 500,
        step: 10,
    });
    bindEnabled(pressureRow, 'topbar-pressure-enabled');
    revealGroup.add(pressureRow);
    page.add(revealGroup);

    const hideGroup = new Adw.PreferencesGroup({title: _('Hiding')});
    bindEnabled(hideGroup);
    hideGroup.add(
        spinRow(settings, 'topbar-hide-delay', {
            title: _('Hide after'),
            subtitle: _('Seconds the revealed top bar stays'),
            lower: 0.5,
            upper: 30,
            step: 0.5,
            digits: 1,
        }),
    );
    page.add(hideGroup);

    page.add(buildMenuGroup(settings));

    const buttonsGroup = new Adw.PreferencesGroup({title: _('Buttons')});
    bindEnabled(buttonsGroup);
    buttonsGroup.add(
        switchRow(
            settings,
            'topbar-hide-workspace-switcher',
            _('Hide Workspace Switcher'),
            _('The workspace dots at the left of the top bar.'),
        ),
    );
    page.add(buttonsGroup);

    // Shell styling owns the glass, so this follows it, not the top bar.
    const stylingGroup = new Adw.PreferencesGroup({title: _('Styling')});
    bindEnabled(stylingGroup, 'shellstyle-enabled');
    const menusRow = switchRow(
        settings,
        'shellstyle-glass-menus',
        _('Apply glass effect to Menus'),
        _(
            'Applications, Places, the calendar and notifications, the system menu and every other shell menu. Needs glass workspaces (Overview).',
        ),
    );
    bindEnabled(menusRow, 'shellstyle-glass-workspaces');
    stylingGroup.add(menusRow);
    const switchersRow = switchRow(
        settings,
        'shellstyle-glass-switchers',
        _('Apply glass effect to the Window Switcher'),
        _(
            'The Alt+Tab app and window switchers and their window thumbnails, and the other switchers. Needs glass workspaces (Overview).',
        ),
    );
    bindEnabled(switchersRow, 'shellstyle-glass-workspaces');
    stylingGroup.add(switchersRow);
    const darkGlassRow = switchRow(
        settings,
        'shellstyle-dark-glass',
        _('Dark glass'),
        _(
            'Hovered menu items and search results, the switchers’ selected items and the system menu’s buttons are glass at 70% black, with the same edge. Needs glass workspaces (Overview).',
        ),
    );
    bindEnabled(darkGlassRow, 'shellstyle-glass-workspaces');
    stylingGroup.add(darkGlassRow);
    stylingGroup.add(
        switchRow(
            settings,
            'shellstyle-dark',
            _('Dark style for the shell'),
            _(
                'Menus, the dock and the rest of the shell stay dark when the light style is chosen. Apps keep the light style.',
            ),
        ),
    );
    page.add(stylingGroup);

    return page;
}

/**
 * The Epictetus menu: logo, Applications and Places buttons.
 *
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesGroup}
 */
function buildMenuGroup(settings) {
    const group = new Adw.PreferencesGroup({
        title: _('Epictetus Menu'),
        description: _('Turn on “Epictetus menu” in Main to use these settings.'),
    });
    settings.bind('panelmenu-enabled', group, 'sensitive', Gio.SettingsBindFlags.GET);

    group.add(
        switchRow(
            settings,
            'panelmenu-overview-button',
            _('Show Overview Button'),
            _('A logo at the left of the top bar that opens the overview.'),
        ),
    );
    const logoRow = buildLogoRow(settings);
    settings.bind(
        'panelmenu-overview-button',
        logoRow,
        'sensitive',
        Gio.SettingsBindFlags.GET,
    );
    group.add(logoRow);

    group.add(switchRow(settings, 'panelmenu-applications', _('Show Applications Menu')));
    const appsRow = choiceRow(
        settings,
        'panelmenu-applications-action',
        _('Applications'),
        '',
        [
            ['menu', _('Shows the menu')],
            ['app-grid', _('Shows the app grid')],
        ],
    );
    settings.bind(
        'panelmenu-applications',
        appsRow,
        'sensitive',
        Gio.SettingsBindFlags.GET,
    );
    group.add(appsRow);

    group.add(switchRow(settings, 'panelmenu-places', _('Show Places Menu')));
    const placesRow = choiceRow(settings, 'panelmenu-places-action', _('Places'), '', [
        ['menu', _('Shows the menu')],
        ['file-manager', _('Opens the file manager')],
    ]);
    settings.bind('panelmenu-places', placesRow, 'sensitive', Gio.SettingsBindFlags.GET);
    group.add(placesRow);

    return group;
}

/**
 * The overview button's image: a file chooser and a reset to the logo.
 *
 * @param {Gio.Settings} settings
 * @returns {Adw.ActionRow}
 */
function buildLogoRow(settings) {
    const row = new Adw.ActionRow({title: _('Overview Button Image')});
    const sync = () => {
        const path = settings.get_string('panelmenu-logo');
        row.subtitle = path ? GLib.path_get_basename(path) : _('Epictetus logo');
        reset.visible = !!path;
    };

    const reset = new Gtk.Button({
        icon_name: 'edit-undo-symbolic',
        tooltip_text: _('Use the Epictetus logo'),
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
    });
    reset.connect('clicked', () => settings.reset('panelmenu-logo'));
    row.add_suffix(reset);

    const choose = new Gtk.Button({
        icon_name: 'document-open-symbolic',
        tooltip_text: _('Choose an image'),
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
    });
    choose.connect('clicked', async () => {
        const filter = new Gtk.FileFilter({name: _('Images')});
        filter.add_pixbuf_formats();
        const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
        filters.append(filter);
        const dialog = new Gtk.FileDialog({title: _('Choose an image'), filters});
        try {
            const file = await dialog.open(row.get_root(), null);
            if (file?.get_path()) settings.set_string('panelmenu-logo', file.get_path());
        } catch (e) {
            if (!e.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED)) throw e;
        }
    });
    row.add_suffix(choose);
    row.activatable_widget = choose;

    const id = settings.connect('changed::panelmenu-logo', sync);
    row.connect('destroy', () => settings.disconnect(id));
    sync();
    return row;
}
