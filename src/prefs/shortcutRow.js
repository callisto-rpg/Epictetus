// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

/**
 * A row showing the shortcut stored in an `as` key. Activating it asks for a
 * new key combination: Escape cancels, Backspace restores the default.
 *
 * @param {import('@girs/gio-2.0').default.Settings} settings
 * @param {string} key
 * @param {string} title
 * @returns {Adw.ActionRow}
 */
export function buildShortcutRow(settings, key, title) {
    const row = new Adw.ActionRow({title, activatable: true});
    const label = new Adw.ShortcutLabel({
        disabled_text: _('Disabled'),
        valign: Gtk.Align.CENTER,
    });
    row.add_suffix(label);

    const sync = () => {
        label.accelerator = settings.get_strv(key)[0] ?? '';
    };
    const changedId = settings.connect(`changed::${key}`, sync);
    row.connect('destroy', () => settings.disconnect(changedId));
    sync();

    row.connect('activated', () => askForShortcut(row, settings, key));
    return row;
}

/**
 * @param {Gtk.Widget} parent
 * @param {import('@girs/gio-2.0').default.Settings} settings
 * @param {string} key
 */
function askForShortcut(parent, settings, key) {
    const dialog = new Adw.AlertDialog({
        heading: _('Set Shortcut'),
        body: _(
            'Press a key combination with at least one modifier.\nEscape cancels, Backspace restores the default.',
        ),
    });
    dialog.add_response('cancel', _('Cancel'));

    const controller = new Gtk.EventControllerKey({
        propagation_phase: Gtk.PropagationPhase.CAPTURE,
    });
    controller.connect('key-pressed', (_controller, keyval, keycode, state) => {
        const mask = state & Gtk.accelerator_get_default_mod_mask();
        if (!mask && keyval === Gdk.KEY_Escape) {
            dialog.close();
        } else if (!mask && keyval === Gdk.KEY_BackSpace) {
            settings.reset(key);
            dialog.close();
        } else if (mask && Gtk.accelerator_valid(keyval, mask)) {
            const name = Gtk.accelerator_name_with_keycode(
                null,
                Gdk.keyval_to_lower(keyval),
                keycode,
                mask,
            );
            settings.set_strv(key, [name]);
            dialog.close();
        }
        return Gdk.EVENT_STOP;
    });
    dialog.add_controller(controller);
    dialog.present(parent);
}
