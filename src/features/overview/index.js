// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Overview tweaks: open the overview at login, and whenever the active
 * workspace changes to one without windows. Optionally hide the workspace
 * thumbnails. Window captions never show. The favourite apps sit under the
 * search entry, as big as the dock's icons, and the workspace is small
 * enough to show part of each neighbour.
 */

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WindowPreview} from 'resource:///org/gnome/shell/ui/windowPreview.js';
import {ThumbnailsBox} from 'resource:///org/gnome/shell/ui/workspaceThumbnail.js';
import {WorkspacesView} from 'resource:///org/gnome/shell/ui/workspacesView.js';

import {Feature} from '../../core/feature.js';
import {FavoritesRow} from './favoritesRow.js';

/** The dock's app icon size at dock-size 100 (dock/dock.js). */
const DOCK_ICON_SIZE = 48;
/** The workspace's size relative to one leaving half of each neighbour visible. */
const WORKSPACE_SCALE = 1.3;

export default class OverviewFeature extends Feature {
    #laterId = 0;
    #injections = new InjectionManager();
    #captionInjections = new InjectionManager();
    #workspaceInjections = new InjectionManager();
    /** @type {FavoritesRow | null} */
    #favorites = null;
    /** The shell's own start-in-overview choice, while we override it. */
    #startInOverview = /** @type {boolean | null} */ (null);

    enable() {
        if (
            Main.layoutManager._startingUp &&
            this.settings.get_boolean('overview-on-startup')
        )
            this.#showAtStartup();

        this.signals.connect(global.workspace_manager, 'active-workspace-changed', () =>
            this.#onWorkspaceChanged(),
        );

        this.onSettingsChanged(['overview-hide-thumbnails'], () =>
            this.#syncThumbnails(),
        );
        this.#syncThumbnails();
        this.#hideCaptions();
        this.#favorites = new FavoritesRow(this.#dockIconSize());
        this.onSettingsChanged(['dock-size'], () =>
            this.#favorites?.setIconSize(this.#dockIconSize()),
        );
        this.#shrinkWorkspace();
        this.debug('enabled');
    }

    disable() {
        if (this.#laterId) global.compositor.get_laters().remove(this.#laterId);
        this.#laterId = 0;
        // Only undo the override if the startup animation hasn't read it yet.
        if (this.#startInOverview !== null && !this.#startupPrepared())
            Main.layoutManager._startInOverview = this.#startInOverview;
        this.#startInOverview = null;
        this.#injections.clear();
        this.#updateThumbnails();
        this.#captionInjections.clear();
        for (const preview of findAll(Main.layoutManager.overviewGroup, WindowPreview)) {
            if (!preview._overlayShown) continue;
            preview._title.opacity = 255;
            preview._title.show();
        }
        this.#favorites?.destroy();
        this.#favorites = null;
        this.#workspaceInjections.clear();
        Main.overview._overview._controls._workspacesDisplay.queue_relayout();
        this.debug('disabled');
    }

    /**
     * The shell hides the thumbnails, and gives their space to the
     * workspaces, when they should not show.
     */
    #syncThumbnails() {
        this.#injections.clear();
        if (this.settings.get_boolean('overview-hide-thumbnails')) {
            this.#injections.overrideMethod(
                ThumbnailsBox.prototype,
                '_updateShouldShow',
                () =>
                    /** @this {any} a ThumbnailsBox */
                    function () {
                        if (!this._shouldShow) return;
                        this._shouldShow = false;
                        this.notify('should-show');
                    },
            );
        }
        this.#updateThumbnails();
    }

    /** One per monitor, made with the overview. */
    #updateThumbnails() {
        for (const box of findAll(Main.layoutManager.overviewGroup, ThumbnailsBox))
            box._updateShouldShow();
    }

    /** The shell shows a window's caption (.window-caption) with its overlay, on hover. */
    #hideCaptions() {
        const hide = (/** @type {any} */ preview) => {
            preview._title.remove_all_transitions();
            preview._title.hide();
        };
        this.#captionInjections.overrideMethod(
            WindowPreview.prototype,
            'showOverlay',
            showOverlay =>
                /**
                 * @this {any} a WindowPreview
                 * @param {boolean} animate
                 */
                function (animate) {
                    showOverlay.call(this, animate);
                    hide(this);
                },
        );
        for (const preview of findAll(Main.layoutManager.overviewGroup, WindowPreview))
            hide(preview);
    }

    /** @returns {number} the dock's app icon size, which follows dock-size */
    #dockIconSize() {
        return Math.round((DOCK_ICON_SIZE * this.settings.get_int('dock-size')) / 100);
    }

    /**
     * In the window picker, the primary monitor's workspace is WORKSPACE_SCALE
     * times one leaving half of the next one visible (whose width, or height
     * with vertical workspaces, is half the view's less the spacing). Shrinks
     * with the overview opening, so it still zooms out of the desktop.
     */
    #shrinkWorkspace() {
        this.#workspaceInjections.overrideMethod(
            WorkspacesView.prototype,
            '_getFirstFitSingleWorkspaceBox',
            original =>
                /**
                 * @this {any} a WorkspacesView
                 * @param {any} box - a Clutter.ActorBox
                 * @param {number} spacing
                 * @param {boolean} vertical
                 */
                function (box, spacing, vertical) {
                    const fit = original.call(this, box, spacing, vertical);
                    if (this._monitorIndex !== Main.layoutManager.primaryIndex)
                        return fit;
                    const [width, height] = box.get_size();
                    const [fitWidth, fitHeight] = fit.get_size();
                    const [size, fitSize] = vertical
                        ? [height, fitHeight]
                        : [width, fitWidth];
                    const small = Math.min(
                        1,
                        (WORKSPACE_SCALE * (size / 2 - spacing)) / fitSize,
                    );
                    const opened = Math.clamp(this._overviewAdjustment.value, 0, 1);
                    const scale = 1 - (1 - small) * opened;
                    if (scale >= 1) return fit;

                    // The active workspace stays centred, its neighbours a spacing away.
                    const offset = vertical ? fit.y1 : fit.x1;
                    const start = vertical ? box.y1 : box.x1;
                    const current =
                        (start + (size - fitSize) / 2 - offset) / (fitSize + spacing);
                    const [w, h] = [fitWidth * scale, fitHeight * scale];
                    const step = (vertical ? h : w) + spacing;
                    const x1 = vertical
                        ? fit.x1 + (fitWidth - w) / 2
                        : start + (width - w) / 2 - current * step;
                    const y1 = vertical
                        ? start + (height - h) / 2 - current * step
                        : fit.y1 + (fitHeight - h) / 2;
                    return new Clutter.ActorBox({x1, y1, x2: x1 + w, y2: y1 + h});
                },
        );
    }

    /** @returns {boolean} whether the startup animation has picked desktop or overview */
    #startupPrepared() {
        const layout = Main.layoutManager;
        // The cover pane only exists between that choice and startup-complete.
        return !layout._startingUp || Boolean(layout._coverPane);
    }

    #showAtStartup() {
        const layout = Main.layoutManager;
        if (!layout._startInOverview && !this.#startupPrepared()) {
            // Let the shell run its own start-in-overview animation instead of
            // zooming into the desktop and then opening the overview.
            this.#startInOverview = false;
            layout._startInOverview = true;
            this.debug('startup: start in the overview');
            return;
        }
        if (layout._startInOverview) return;
        const id = this.signals.connect(layout, 'startup-complete', () => {
            this.signals.disconnect(id);
            this.debug('startup: show the overview');
            Main.overview.show();
        });
    }

    #onWorkspaceChanged() {
        if (!this.settings.get_boolean('overview-empty-workspace') || this.#laterId)
            return;
        // A touchpad switch activates the workspace from inside its animation's
        // completion; open the overview once that has finished.
        this.#laterId = global.compositor
            .get_laters()
            .add(Meta.LaterType.BEFORE_REDRAW, () => {
                this.#laterId = 0;
                if (this.#canShow() && this.#activeWorkspaceEmpty()) {
                    this.debug('empty workspace: show the overview');
                    Main.overview.show();
                }
                return GLib.SOURCE_REMOVE;
            });
    }

    /** @returns {boolean} */
    #canShow() {
        return (
            !Main.overview.visible &&
            !Main.layoutManager._startingUp &&
            Main.actionMode === Shell.ActionMode.NORMAL
        );
    }

    /**
     * Windows on every workspace (sticky, or on a secondary monitor when
     * workspaces are on the primary only) don't count.
     *
     * @returns {boolean}
     */
    #activeWorkspaceEmpty() {
        const workspace = global.workspace_manager.get_active_workspace();
        return !workspace
            .list_windows()
            .some(w => !w.skip_taskbar && !w.is_on_all_workspaces());
    }
}

/**
 * @param {any} actor - a Clutter.Actor
 * @param {Function} klass
 * @returns {any[]} the instances of klass under actor
 */
function findAll(actor, klass) {
    if (actor instanceof klass) return [actor];
    return actor.get_children().flatMap(child => findAll(child, klass));
}
