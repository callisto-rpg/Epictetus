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
 * A combo row choosing an installed app, stored as its desktop file ID.
 *
 * @param {Gio.Settings} settings
 * @param {string} key
 * @param {string} title
 * @returns {Adw.ComboRow}
 */
function appRow(settings, key, title) {
    const apps = Gio.AppInfo.get_all()
        .filter(app => app.should_show() && app.get_id())
        .sort((a, b) => a.get_display_name().localeCompare(b.get_display_name()));
    const ids = ['', ...apps.map(app => app.get_id())];
    const row = new Adw.ComboRow({
        title,
        enable_search: true,
        expression: new Gtk.PropertyExpression(Gtk.StringObject, null, 'string'),
        model: Gtk.StringList.new([
            _('None'),
            ...apps.map(app => app.get_display_name()),
        ]),
    });
    const load = () => {
        row.selected = Math.max(0, ids.indexOf(settings.get_string(key)));
    };
    load();
    const id = settings.connect(`changed::${key}`, load);
    row.connect('notify::selected', () => {
        const value = ids[row.selected] ?? '';
        if (value !== settings.get_string(key)) settings.set_string(key, value);
    });
    row.connect('destroy', () => settings.disconnect(id));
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
        title: _('Panel'),
        icon_name: 'go-top-symbolic',
    });
    const bindEnabled = (widget, key = 'topbar-enabled') =>
        settings.bind(key, widget, 'sensitive', Gio.SettingsBindFlags.GET);

    const revealGroup = new Adw.PreferencesGroup({
        title: _('Reveal on the Desktop'),
        description: _(
            'The panel is hidden on the desktop and shown in the overview. ' +
                'Turn on “Panel tweaks” in Main to use these settings.',
        ),
    });
    bindEnabled(revealGroup);

    revealGroup.add(
        switchRow(
            settings,
            'topbar-autohide',
            _('Autohide'),
            _('When off, the panel stays visible and the other settings still apply.'),
        ),
    );

    revealGroup.add(
        switchRow(
            settings,
            'topbar-gesture-enabled',
            _('Touchpad swipe'),
            _(
                'Swipe down with three fingers. Keep pulling to open a menu, two-finger swipe left or right to switch menus.',
            ),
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
            subtitle: _('Seconds the revealed panel stays'),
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
    buttonsGroup.add(heightRow(settings));
    buttonsGroup.add(
        switchRow(
            settings,
            'topbar-hover-menus',
            _('Open Menus on Hover'),
            _('Panel menus, including those of other extensions, open when hovered.'),
        ),
    );
    const clockRow = choiceRow(
        settings,
        'topbar-clock-click',
        _('Clicking the Clock'),
        _('The calendar already opens on hover.'),
        [
            ['nothing', _('Nothing')],
            ['overview', _('Overview')],
            ['calendar', _('Open Calendar')],
            ['app', _('Open an App')],
        ],
    );
    bindEnabled(clockRow, 'topbar-hover-menus');
    buttonsGroup.add(clockRow);
    const clockAppRow = appRow(settings, 'topbar-clock-app', _('App'));
    bindEnabled(clockAppRow, 'topbar-hover-menus');
    const syncAppRow = () =>
        (clockAppRow.visible = settings.get_string('topbar-clock-click') === 'app');
    const clockId = settings.connect('changed::topbar-clock-click', syncAppRow);
    clockAppRow.connect('destroy', () => settings.disconnect(clockId));
    syncAppRow();
    buttonsGroup.add(clockAppRow);
    buttonsGroup.add(
        switchRow(
            settings,
            'topbar-hide-workspace-switcher',
            _('Hide Workspace Switcher'),
            _('The workspace dots at the left of the panel.'),
        ),
    );
    page.add(buttonsGroup);

    return page;
}

/**
 * The Epictetus menu: logo, Applications and Places buttons and their menus.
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
            _('A logo at the left of the panel. Click for the overview.'),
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
    addMenuRow(
        group,
        settings,
        'panelmenu-overview-button',
        'panelmenu-overview-menu',
        _('Show Overview Menu'),
        _('Hover for the open windows, by workspace.'),
    );

    group.add(
        switchRow(
            settings,
            'panelmenu-applications',
            _('Show Applications Button'),
            _('Click for the app grid.'),
        ),
    );
    addMenuRow(
        group,
        settings,
        'panelmenu-applications',
        'panelmenu-applications-menu',
        _('Show Applications Menu'),
        _('Hover for favourites and app tools.'),
    );
    group.add(
        switchRow(
            settings,
            'panelmenu-super-force-quit',
            _('Activate “force quit” on Super+0'),
            _(
                'Hold Super to see the Applications menu with Super+1 to Super+9 on the favourites, and Super+0 on Force Quit.',
            ),
        ),
    );

    group.add(
        switchRow(
            settings,
            'panelmenu-places',
            _('Show Places Button'),
            _('Click for the file manager.'),
        ),
    );
    addMenuRow(
        group,
        settings,
        'panelmenu-places',
        'panelmenu-places-menu',
        _('Show Places Menu'),
        _('Hover for bookmarks, devices and quick links.'),
    );
    const linksRow = choiceRow(
        settings,
        'panelmenu-places-links',
        _('Places Quick Links'),
        _('The second column of the Places menu.'),
        [
            ['recent', _('Recent Files')],
            ['starred', _('Starred Files')],
        ],
    );
    const syncLinks = () => {
        linksRow.sensitive =
            settings.get_boolean('panelmenu-places') &&
            settings.get_boolean('panelmenu-places-menu');
    };
    const ids = ['panelmenu-places', 'panelmenu-places-menu'].map(key =>
        settings.connect(`changed::${key}`, syncLinks),
    );
    linksRow.connect('destroy', () => ids.forEach(id => settings.disconnect(id)));
    syncLinks();
    group.add(linksRow);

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

/**
 * A button's hover menu switch, insensitive while the button is hidden.
 *
 * @param {Adw.PreferencesGroup} group
 * @param {Gio.Settings} settings
 * @param {string} buttonKey
 * @param {string} menuKey
 * @param {string} title
 * @param {string} subtitle
 */
function addMenuRow(group, settings, buttonKey, menuKey, title, subtitle) {
    const row = switchRow(settings, menuKey, title, subtitle);
    settings.bind(buttonKey, row, 'sensitive', Gio.SettingsBindFlags.GET);
    group.add(row);
}

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.ActionRow}
 */
function heightRow(settings) {
    const scale = new Gtk.Scale({
        adjustment: new Gtk.Adjustment({
            lower: 100,
            upper: 250,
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
    settings.bind(
        'topbar-height',
        scale.adjustment,
        'value',
        Gio.SettingsBindFlags.DEFAULT,
    );
    const row = new Adw.ActionRow({
        title: _('Increase panel height'),
        subtitle: _('In percent of the default height. Icons and text grow with it.'),
    });
    row.add_suffix(scale);
    return row;
}
