// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Dock: the open apps of the current workspace, centred at the bottom of the
 * primary monitor on a transparent background, with a 2×2 grid for each
 * other workspace on its side (see dock.js).
 *
 * Visibility (dock-visibility): always shown (reserves its space), autohide
 * (revealed by pressure on the bottom edge) or dodge (hidden while a window
 * overlaps it, revealed by pressure too). Always shown in the overview, where
 * it replaces the overview's own dash. Icons of apps whose windows demand
 * attention bounce or wiggle, with one choice for a shown dock and one for a
 * hidden dock.
 *
 * With dock-super-tab, Super+Tab (the shell's switch-applications binding
 * held with Super) switches apps in the dock instead of the shell's
 * switcher (see switcher.js). Other bindings, such as Alt+Tab, keep it.
 *
 * Replacing the overview's dash: approach inspired by Dash to Dock's
 * docking.js (https://github.com/micheleg/dash-to-dock, GPL-2.0-or-later);
 * no code copied. See CREDITS.md.
 */

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {
    gettext as _,
    InjectionManager,
} from 'resource:///org/gnome/shell/extensions/extension.js';
import {AppMenu} from 'resource:///org/gnome/shell/ui/appMenu.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../../core/feature.js';
import {PressureEdge} from '../../core/pressureEdge.js';
import {Dock} from './dock.js';
import {DockSwitcher} from './switcher.js';
import {WindowOverlap} from './windowOverlap.js';
import {WorkspaceNames} from './workspaceNames.js';

const SLIDE_TIME = 200;
/** How long a revealed dock stays once the pointer is off it. */
const HIDE_DELAY = 1000;
/** Pointer pressure on the bottom edge, in pixels (as the top bar's default). */
const PRESSURE_THRESHOLD = 100;

const SWITCH_BINDINGS = Object.freeze([
    'switch-applications',
    'switch-applications-backward',
]);
const SUPER_MASK = Clutter.ModifierType.MOD4_MASK | Clutter.ModifierType.SUPER_MASK;

export default class DockFeature extends Feature {
    /** @type {Dock | null} */
    _dock = null;
    /** @type {WindowOverlap | null} */
    _overlap = null;
    /** @type {PressureEdge | null} */
    _pressureEdge = null;
    /** @type {InjectionManager | null} */
    _injections = null;
    /** @type {WorkspaceNames | null} */
    _names = null;
    _inOverview = false;
    /** Revealed by pressure or by the pointer, until the hide delay ends. */
    _pinned = false;
    _hideTimeoutId = 0;
    _shown = true;
    _unredirectDisabled = false;
    /** @type {DockSwitcher | null} */
    _switcher = null;
    _switchBindings = false;

    enable() {
        this.debug('enable');
        this._dock = new Dock({
            onChange: () => this._onDockChanged(),
            onResize: () => {
                this._overlap?.check();
                // A hidden dock follows its new height (not mid-slide).
                if (!this._dock?.actor.get_transition('translation-y')) this._sync(false);
            },
        });
        this._overlap = new WindowOverlap(
            () => this._dock.shownRect,
            () => this._sync(),
        );

        this._pressureEdge = new PressureEdge(St.Side.BOTTOM, () => this._onPressure());
        this.signals.connect(Main.layoutManager, 'monitors-changed', () =>
            this._pressureEdge.update(PRESSURE_THRESHOLD),
        );
        this._pressureEdge.update(PRESSURE_THRESHOLD);

        const {overview} = Main;
        this.signals.connect(overview, 'showing', () => {
            this._inOverview = true;
            this._sync();
        });
        this.signals.connect(overview, 'hiding', () => {
            this._inOverview = false;
            this._sync();
        });
        this._inOverview = overview.visible;
        this._replaceOverviewDash();
        this._renameFavoriteItem();

        this.onSettingsChanged(
            ['dock-visibility', 'dock-attention-revealed', 'dock-attention-hidden'],
            () => this._sync(),
        );
        this.onSettingsChanged(
            [
                'dock-new-workspace-buttons',
                'dock-app-grid-button',
                'dock-click-minimize',
                'dock-peek-minimized',
                'dock-double-click-spread',
                'dock-tooltips',
                'dock-workspace-names',
                'dock-size',
                'shellstyle-glass-blur-radius',
            ],
            () => this._syncOptions(),
        );
        this.onSettingsChanged(['dock-super-tab'], () => this._syncSwitchBindings());
        this._syncOptions();
        this._syncSwitchBindings();
        this._sync(false);
    }

    disable() {
        this.debug('disable');
        this._cancelHide();
        this._switcher?.destroy();
        this._switcher = null;
        this._setSwitchBindings(false);
        this._setUnredirect(true);
        this._injections?.clear();
        this._injections = null;
        // Menus made while enabled get the shell's own label back.
        AppFavorites.getAppFavorites().emit('changed');
        const {dash} = Main.overview;
        dash.show();
        dash.queue_relayout();
        dash._queueRedisplay();
        this._pressureEdge?.destroy();
        this._pressureEdge = null;
        this._overlap?.destroy();
        this._overlap = null;
        this._names?.destroy();
        this._names = null;
        this._dock?.destroy();
        this._dock = null;
        this._pinned = false;
        this._shown = true;
    }

    /**
     * The overview keeps a slot at the bottom for its dash; the dock sits in
     * it instead, so the slot takes the dock's height.
     */
    _replaceOverviewDash() {
        const {dash} = Main.overview;
        this._injections = new InjectionManager();
        this._injections.overrideMethod(dash, 'get_preferred_height', () => () => {
            const height = this._dock?.actor.height ?? 0;
            return [height, height];
        });
        // Hidden, its icons are never styled and sizing them throws on each
        // redisplay; that throw also breaks the shell's deferred-work timer.
        this._injections.overrideMethod(dash, '_adjustIconSize', () => () => {});
        dash.hide();
        dash.queue_relayout();
    }

    /**
     * App menus (app grid and dock) say "Add to favorites" instead of "Pin to
     * Dash": the dock replaces the dash.
     */
    _renameFavoriteItem() {
        this._injections.overrideMethod(
            AppMenu.prototype,
            '_updateFavoriteItem',
            original =>
                /** @this {AppMenu} */
                function () {
                    original.call(this);
                    const item = this._toggleFavoriteItem;
                    if (item.visible && !this._appFavorites.isFavorite(this._app.id))
                        item.label.text = _('Add to favorites');
                },
        );
        // Existing menus update on this.
        AppFavorites.getAppFavorites().emit('changed');
    }

    _syncSwitchBindings() {
        this._setSwitchBindings(this.settings.get_boolean('dock-super-tab'));
    }

    /**
     * The shell's handler is a bound _startSwitcher, allowed in NORMAL only:
     * putting one back restores it. Ours is also allowed in the overview.
     *
     * @param {boolean} on
     */
    _setSwitchBindings(on) {
        if (on === this._switchBindings) return;
        this._switchBindings = on;
        const shell = Main.wm._startSwitcher.bind(Main.wm);
        for (const name of SWITCH_BINDINGS) {
            Main.wm.setCustomKeybindingHandler(
                name,
                on
                    ? Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW
                    : Shell.ActionMode.NORMAL,
                on
                    ? (display, window, event, binding) =>
                          this._onSwitchBinding(display, window, event, binding)
                    : shell,
            );
        }
    }

    /**
     * @param {any} display
     * @param {any} window
     * @param {any} event
     * @param {any} binding - a Meta.KeyBinding
     */
    _onSwitchBinding(display, window, event, binding) {
        // A fullscreen monitor hides the dock, but not in the overview.
        if (
            !(binding.get_mask() & SUPER_MASK) ||
            this._switcher ||
            !this._dock ||
            (!this._inOverview && Main.layoutManager.primaryMonitor?.inFullscreen)
        ) {
            // The shell has no switcher in the overview.
            if (!this._inOverview)
                Main.wm._startSwitcher(display, window, event, binding);
            return;
        }
        this.debug('switch apps in the dock');
        const switcher = new DockSwitcher(this._dock, {
            backward: binding.is_reversed(),
            mask: binding.get_mask(),
            onEnd: () => {
                if (this._switcher !== switcher) return;
                this._switcher = null;
                this._sync();
            },
        });
        if (switcher.ended) return;
        this._switcher = switcher;
        this._sync();
    }

    _syncOptions() {
        const tooltips = this.settings.get_boolean('dock-tooltips');
        // Names show in the tooltips, so naming needs them.
        const naming = tooltips && this.settings.get_boolean('dock-workspace-names');
        if (naming && !this._names)
            this._names = new WorkspaceNames(() =>
                this._dock?.setOptions(this._options()),
            );
        else if (!naming && this._names) {
            this._names.destroy();
            this._names = null;
        }
        this._dock.setOptions(this._options());
    }

    _options() {
        return {
            newWorkspaceButtons: this.settings.get_boolean('dock-new-workspace-buttons'),
            appGridButton: this.settings.get_boolean('dock-app-grid-button'),
            clickMinimize: this.settings.get_boolean('dock-click-minimize'),
            peekMinimized: this.settings.get_boolean('dock-peek-minimized'),
            doubleClickSpread: this.settings.get_boolean('dock-double-click-spread'),
            spreadBlurRadius: this.settings.get_int('shellstyle-glass-blur-radius'),
            tooltips: this.settings.get_boolean('dock-tooltips'),
            names: this._names,
            size: this.settings.get_int('dock-size'),
        };
    }

    /** @returns {string} 'always', 'autohide' or 'dodge' */
    get _visibility() {
        return this.settings.get_string('dock-visibility');
    }

    _onPressure() {
        if (
            this._shown ||
            Main.actionMode !== Shell.ActionMode.NORMAL ||
            Main.layoutManager.primaryMonitor?.inFullscreen
        )
            return;
        this.debug('reveal (pressure)');
        this._pinned = true;
        this._scheduleHide();
        this._sync();
    }

    _onDockChanged() {
        if (this._dock.held) {
            this._cancelHide();
            this._pinned = true;
        } else if (this._pinned && !this._hideTimeoutId) {
            this._scheduleHide();
        }
        this._sync();
    }

    _scheduleHide() {
        this._cancelHide();
        this._hideTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HIDE_DELAY, () => {
            this._hideTimeoutId = 0;
            // Still held: leaving the dock or closing the menu schedules again.
            if (!this._dock.held) {
                this._pinned = false;
                this._sync();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelHide() {
        if (this._hideTimeoutId) GLib.Source.remove(this._hideTimeoutId);
        this._hideTimeoutId = 0;
    }

    /** @returns {boolean} */
    _shouldShow() {
        const visibility = this._visibility;
        return (
            visibility === 'always' ||
            this._inOverview ||
            this._pinned ||
            this._switcher !== null ||
            this._dock.held ||
            (visibility === 'dodge' && !this._overlap.overlaps)
        );
    }

    /** @param {boolean} [animate] */
    _sync(animate = true) {
        const dock = this._dock;
        if (!dock || dock.destroyed || !this._overlap) return;
        const always = this._visibility === 'always';
        dock.setStrut(always);

        const shown = this._shouldShow();
        const {actor} = dock;
        const target = shown ? 0 : actor.height;
        if (shown !== this._shown || (!animate && actor.translation_y !== target)) {
            this._shown = shown;
            this.debug(shown ? 'show' : 'hide');
            actor.remove_transition('translation-y');
            if (animate) {
                actor.ease({
                    translation_y: target,
                    duration: SLIDE_TIME,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    onComplete: () => Main.layoutManager._queueUpdateRegions(),
                });
            } else {
                actor.translation_y = target;
                Main.layoutManager._queueUpdateRegions();
            }
        }

        dock.setAttentionStyle(
            this.settings.get_string(
                shown ? 'dock-attention-revealed' : 'dock-attention-hidden',
            ),
        );
        // Without a strut a window can cover the whole monitor; direct
        // scanout would then skip painting the dock over it.
        this._setUnredirect(
            always ||
                this._inOverview ||
                !(shown || dock.attentionActive || dock.peekActive),
        );
    }

    /** @param {boolean} enabled */
    _setUnredirect(enabled) {
        if (enabled === !this._unredirectDisabled) return;
        if (enabled) global.compositor.enable_unredirect();
        else global.compositor.disable_unredirect();
        this._unredirectDisabled = !enabled;
    }
}
