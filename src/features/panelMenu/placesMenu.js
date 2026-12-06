// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * The Places menu, in two columns: GTK bookmarks and mounted removable
 * devices with an eject button, then the quick links (recent or starred
 * files) with a More… item opening their view in the file manager.
 *
 * Adapted from GNOME Shell Extensions 50.4 (GPL-2.0-or-later):
 * - Places Status Indicator, placeDisplay.js: reading the bookmarks file,
 *   and mounting a bookmark's volume when it isn't mounted yet;
 * - Removable Drive Menu, extension.js: MountMenuItem (which mounts to list,
 *   eject or unmount, error notification) and following the VolumeMonitor.
 * https://gitlab.gnome.org/GNOME/gnome-shell-extensions. See CREDITS.md.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as ShellMountOperation from 'resource:///org/gnome/shell/ui/shellMountOperation.js';

import {LINK_SOURCES, existingFiles, openView} from './placesLinks.js';
import {SignalTracker} from '../../core/signalTracker.js';

Gio._promisify(Gio.AppInfo, 'launch_default_for_uri_async');
Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'mount_enclosing_volume');
Gio._promisify(Gio.File.prototype, 'query_filesystem_info_async');
Gio._promisify(Gio.Mount.prototype, 'eject_with_operation');
Gio._promisify(Gio.Mount.prototype, 'unmount_with_operation');

/**
 * Open `file` with its default app, mounting its volume first if needed.
 *
 * @param {Gio.File} file
 * @param {string} name - for error messages
 * @param {number} timestamp
 * @param {boolean} [tryMount]
 */
async function launch(file, name, timestamp, tryMount = true) {
    const context = global.create_app_launch_context(timestamp, -1);
    try {
        await Gio.AppInfo.launch_default_for_uri_async(file.get_uri(), context, null);
    } catch (err) {
        if (!tryMount || !err.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_MOUNTED)) {
            Main.notifyError(_('Failed to launch “%s”').format(name), err.message);
            return;
        }
        const op = new ShellMountOperation.ShellMountOperation({get_drive: () => null});
        try {
            await file.mount_enclosing_volume(0, op.mountOp, null);
            await launch(file, name, timestamp, false);
        } catch (e) {
            if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.FAILED_HANDLED))
                Main.notifyError(
                    _('Failed to mount volume for “%s”').format(name),
                    e.message,
                );
        } finally {
            op.close();
        }
    }
}

/** @returns {Promise<Array<{file: Gio.File, name: string}>>} */
async function readBookmarks() {
    const path = GLib.build_filenamev([
        GLib.get_user_config_dir(),
        'gtk-3.0',
        'bookmarks',
    ]);
    let contents;
    try {
        [contents] = await Gio.File.new_for_path(path).load_contents_async(null);
    } catch {
        return [];
    }
    const bookmarks = [];
    for (const line of new TextDecoder().decode(contents).split('\n')) {
        const [uri, ...label] = line.split(' ');
        if (!uri) continue;
        const file = Gio.File.new_for_uri(uri);
        if (bookmarks.some(b => b.file.equal(file))) continue;
        const name = label.join(' ') || file.get_basename() || uri;
        bookmarks.push({file, name});
    }
    return bookmarks;
}

/** A mounted device; hidden unless it can be ejected and isn't a network share. */
class MountMenuItem extends PopupMenu.PopupBaseMenuItem {
    static {
        GObject.registerClass(this);
    }

    /** @param {Gio.Mount} mount */
    constructor(mount) {
        super({style_class: 'epictetus-mount-item'});
        this.mount = mount;

        this.add_child(
            new St.Icon({
                gicon: mount.get_symbolic_icon(),
                style_class: 'popup-menu-icon',
            }),
        );
        const label = new St.Label({
            text: mount.get_name(),
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(label);
        this.label_actor = label;

        const eject = new St.Button({
            child: new St.Icon({
                icon_name: 'media-eject-symbolic',
                style_class: 'popup-menu-icon',
            }),
            style_class: 'button',
            accessible_name: _('Eject'),
        });
        eject.connect('clicked', () => this.#eject());
        this.add_child(eject);

        this.hide();
        this.#syncVisibility();
    }

    async #isInteresting() {
        const mount = this.mount;
        if ((!mount.can_eject() && !mount.can_unmount()) || mount.is_shadowed())
            return false;
        const volume = mount.get_volume();
        if (volume) return volume.get_identifier('class') !== 'network';
        try {
            const attr = Gio.FILE_ATTRIBUTE_FILESYSTEM_REMOTE;
            const info = await mount
                .get_root()
                .query_filesystem_info_async(attr, GLib.PRIORITY_DEFAULT, null);
            return !info.get_attribute_boolean(attr);
        } catch {
            return false;
        }
    }

    async #syncVisibility() {
        const visible = await this.#isInteresting();
        // The item may have been destroyed while the query ran.
        if (this.mount) this.visible = visible;
    }

    async #eject() {
        const op = new ShellMountOperation.ShellMountOperation(this.mount).mountOp;
        try {
            if (this.mount.can_eject())
                await this.mount.eject_with_operation(
                    Gio.MountUnmountFlags.NONE,
                    op,
                    null,
                );
            else
                await this.mount.unmount_with_operation(
                    Gio.MountUnmountFlags.NONE,
                    op,
                    null,
                );
        } catch (e) {
            if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.FAILED_HANDLED)) {
                const msg = _('Ejecting drive “%s” failed:').format(
                    this.mount.get_name(),
                );
                Main.notifyError(msg, e.message);
            }
        }
    }

    /** @param {Clutter.Event} event */
    activate(event) {
        launch(this.mount.get_root(), this.mount.get_name(), event.get_time());
        super.activate(event);
    }

    destroy() {
        this.mount = null;
        super.destroy();
    }
}

/**
 * Fills `menu` and keeps it up to date until destroy(). Bookmarks and quick
 * links are read each time the menu opens.
 */
export class PlacesMenu {
    #signals = new SignalTracker();
    #menu;
    #bookmarks = new PopupMenu.PopupMenuSection();
    #devices = new PopupMenu.PopupMenuSection();
    #separator = new PopupMenu.PopupSeparatorMenuItem();
    #links = new PopupMenu.PopupMenuSection();
    #linkSource;
    #reading = 0;

    /**
     * @param {PopupMenu.PopupMenu} menu
     * @param {keyof typeof LINK_SOURCES} links - the second column
     */
    constructor(menu, links) {
        this.#menu = menu;
        this.#linkSource = LINK_SOURCES[links] ?? LINK_SOURCES.recent;
        menu.box.add_style_class_name('epictetus-places-menu');

        const columns = new PopupMenu.PopupMenuSection();
        columns.box.orientation = Clutter.Orientation.HORIZONTAL;
        columns.box.layout_manager.homogeneous = true;
        menu.addMenuItem(columns);

        const places = new PopupMenu.PopupMenuSection();
        columns.addMenuItem(places);
        places.addMenuItem(this.#bookmarks);
        places.addMenuItem(this.#separator);
        places.addMenuItem(this.#devices);

        // The theme's separator, standing up, so it takes the theme's colour.
        const secondColumn = new PopupMenu.PopupMenuSection();
        secondColumn.box.orientation = Clutter.Orientation.HORIZONTAL;
        secondColumn.box.add_child(
            new St.Bin({
                style_class: 'popup-separator-menu-item epictetus-column-separator',
                child: new St.Widget({
                    style_class: 'popup-separator-menu-item-separator',
                    y_expand: true,
                }),
            }),
        );
        columns.addMenuItem(secondColumn);
        const quickLinks = new PopupMenu.PopupMenuSection();
        quickLinks.box.x_expand = true;
        secondColumn.addMenuItem(quickLinks);
        quickLinks.addMenuItem(this.#links);
        quickLinks.addAction(_('More…'), event => this.#openView(event.get_time()));

        this.#signals.connect(menu, 'open-state-changed', (_menu, open) => {
            if (open) this.#sync();
        });
        this.#addNoBookmarks();
        this.#sync();

        const monitor = Gio.VolumeMonitor.get();
        this.#signals.connect(monitor, 'mount-added', (_monitor, mount) =>
            this.#addMount(mount),
        );
        this.#signals.connect(monitor, 'mount-removed', (_monitor, mount) => {
            this.#deviceItems()
                .find(item => item.mount === mount)
                ?.destroy();
            this.#syncSeparator();
        });
        for (const mount of monitor.get_mounts()) this.#addMount(mount);
    }

    destroy() {
        this.#signals.disconnectAll();
        this.#reading++;
        this.#menu.removeAll();
    }

    async #sync() {
        const reading = ++this.#reading;
        const [bookmarks, links] = await Promise.all([
            readBookmarks(),
            this.#linkSource.read().then(existingFiles),
        ]);
        if (reading !== this.#reading) return;

        this.#bookmarks.removeAll();
        for (const {file, name} of bookmarks) {
            const icon = file.is_native() ? 'folder-symbolic' : 'folder-remote-symbolic';
            this.#bookmarks.addAction(
                name,
                event => launch(file, name, event.get_time()),
                icon,
            );
        }
        if (!bookmarks.length) this.#addNoBookmarks();

        this.#links.removeAll();
        for (const {file, name, icon} of links)
            this.#links.addAction(
                name,
                event => launch(file, name, event.get_time()),
                icon,
            );
        if (!links.length) {
            const empty =
                this.#linkSource === LINK_SOURCES.starred
                    ? _('No Starred Files')
                    : _('No Recent Files');
            this.#links.addMenuItem(
                new PopupMenu.PopupMenuItem(empty, {reactive: false}),
            );
        }
    }

    /** @param {number} timestamp */
    #openView(timestamp) {
        Main.overview.hide();
        try {
            openView(this.#linkSource.viewUri, timestamp);
        } catch (e) {
            Main.notifyError(_('Failed to open the file manager'), e.message);
        }
    }

    /** Also the first content: an empty menu doesn't open. */
    #addNoBookmarks() {
        this.#bookmarks.addMenuItem(
            new PopupMenu.PopupMenuItem(_('No Bookmarks'), {reactive: false}),
        );
    }

    /** @returns {MountMenuItem[]} */
    #deviceItems() {
        return /** @type {MountMenuItem[]} */ (this.#devices._getMenuItems());
    }

    /** @param {Gio.Mount} mount */
    #addMount(mount) {
        const item = new MountMenuItem(mount);
        this.#devices.addMenuItem(item);
        item.connect('notify::visible', () => this.#syncSeparator());
        this.#syncSeparator();
    }

    #syncSeparator() {
        this.#separator.visible = this.#deviceItems().some(item => item.visible);
    }
}
