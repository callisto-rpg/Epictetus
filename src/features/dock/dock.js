// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as Dash from 'resource:///org/gnome/shell/ui/dash.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';
import {AttentionAnimator} from './attention.js';
import {IconFlights, stageRect} from './iconFlights.js';
import {WorkspaceGrid} from './workspaceGrid.js';

const ICON_SIZE = 48;

/**
 * Puts the dock at the bottom centre of the primary monitor while it is
 * allocated. Moving it from `notify::size` instead would queue a relayout
 * every frame while items animate, and leave a stale one when the dock is
 * destroyed right after its first allocation.
 */
const BottomCentreConstraint = GObject.registerClass(
    class BottomCentreConstraint extends Clutter.Constraint {
        vfunc_update_allocation(_actor, box) {
            const monitor = Main.layoutManager.primaryMonitor;
            if (!monitor) return;
            const [width, height] = box.get_size();
            box.set_origin(
                monitor.x + Math.floor((monitor.width - width) / 2),
                monitor.y + monitor.height - height,
            );
        }
    },
);

/**
 * A row at the bottom centre of the primary monitor: the app icons of the
 * active workspace, between two separators, with a 2×2 grid for each other
 * workspace on its side (earlier workspaces left, later ones right). Icons,
 * menus and labels are the shell's own dash pieces.
 *
 * The dock only places itself; DockFeature slides it (`translation_y`).
 */
export class Dock {
    #signals = new SignalTracker();
    #workspaceSignals = new SignalTracker();
    #attentionSignals = new SignalTracker();
    /** @type {Map<Shell.App, Dash.DashItemContainer>} */
    #items = new Map();
    /** @type {Map<Meta.Workspace, {item: Dash.DashItemContainer, grid: WorkspaceGrid}>} */
    #grids = new Map();
    /** @type {Meta.Workspace | null} */
    #active = null;
    #flights = new IconFlights(ICON_SIZE);
    /** @type {St.Widget} */
    #separatorLeft;
    /** @type {St.Widget} */
    #separatorRight;
    #laterId = 0;
    #queuedAnimate = true;
    #destroyed = false;
    #openMenus = 0;
    #affectsStruts = true;
    /** @type {() => void} */
    #onChange;
    /** @type {() => void} */
    #onResize;
    /** @type {AttentionAnimator} */
    #attention;

    /**
     * @param {object} callbacks
     * @param {() => void} callbacks.onChange - `held` or `attentionActive` may
     *   have changed
     * @param {() => void} callbacks.onResize
     */
    constructor({onChange, onResize}) {
        this.#onChange = onChange;
        this.#onResize = onResize;
        this.actor = new St.BoxLayout({
            name: 'epictetus-dock',
            reactive: true,
            track_hover: true,
        });
        this.actor.add_constraint(new BottomCentreConstraint());
        Main.layoutManager.addChrome(this.actor, {
            affectsStruts: true,
            trackFullscreen: true,
        });
        this.#attention = new AttentionAnimator(this.actor);
        [this.#separatorLeft, this.#separatorRight] = [0, 1].map(() => {
            const separator = new St.Widget({
                style_class: 'epictetus-dock-separator',
                y_align: Clutter.ActorAlign.CENTER,
                visible: false,
            });
            this.actor.add_child(separator);
            return separator;
        });

        this.#signals.connect(this.actor, 'notify::size', () => {
            this.#updateClip();
            this.#onResize();
        });
        this.#signals.connect(this.actor, 'notify::translation-y', () =>
            this.#updateClip(),
        );
        this.#signals.connect(this.actor, 'notify::hover', () => this.#onChange());
        // The shell destroys its actors on shutdown without disabling us.
        this.#signals.connect(this.actor, 'destroy', () => this.#teardown());
        this.#signals.connect(Main.layoutManager, 'monitors-changed', () =>
            this.actor.queue_relayout(),
        );
        const workspaceManager = global.workspace_manager;
        this.#signals.connect(workspaceManager, 'active-workspace-changed', () =>
            this.#onActiveWorkspaceChanged(),
        );
        for (const signal of [
            'workspace-added',
            'workspace-removed',
            'workspaces-reordered',
        ]) {
            this.#signals.connect(workspaceManager, signal, () => {
                this.#watchWorkspaces();
                this.#queueUpdate();
            });
        }
        this.#signals.connect(
            Shell.WindowTracker.get_default(),
            'tracked-windows-changed',
            () => this.#queueUpdate(),
        );
        this.#signals.connect(Shell.AppSystem.get_default(), 'app-state-changed', () =>
            this.#queueUpdate(),
        );
        for (const signal of ['window-demands-attention', 'window-marked-urgent'])
            this.#signals.connect(global.display, signal, () => this.#queueUpdate());

        this.#watchWorkspaces();
        // Filled before the first frame, not now: children added to an actor
        // destroyed before its first allocation leave a stale relayout.
        this.#queueUpdate(false);
    }

    /** @returns {boolean} the pointer is on the dock or one of its menus is open */
    get held() {
        return !this.#destroyed && (this.actor.hover || this.#openMenus > 0);
    }

    /** @returns {boolean} an attention animation is running */
    get attentionActive() {
        return this.#attention.active;
    }

    /** @param {import('./attention.js').AttentionStyle} style */
    setAttentionStyle(style) {
        const wasActive = this.#attention.active;
        this.#attention.setStyle(style);
        if (this.#attention.active !== wasActive) this.#onChange();
    }

    /** @param {boolean} affectsStruts */
    setStrut(affectsStruts) {
        if (affectsStruts === this.#affectsStruts) return;
        this.#affectsStruts = affectsStruts;
        Main.layoutManager.untrackChrome(this.actor);
        Main.layoutManager.trackChrome(this.actor, {
            affectsStruts,
            trackFullscreen: true,
        });
    }

    /** @returns {{x: number, y: number, width: number, height: number} | null} */
    get shownRect() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor || this.#destroyed) return null;
        const [width, height] = this.actor.get_size();
        return {
            x: this.actor.get_allocation_box().x1,
            y: monitor.y + monitor.height - height,
            width,
            height,
        };
    }

    /**
     * @param {Meta.Workspace} workspace
     * @returns {Meta.Window[]} its windows, oldest first
     */
    #windowsOf(workspace) {
        return workspace
            .list_windows()
            .filter(w => !w.is_skip_taskbar())
            .sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());
    }

    /**
     * @param {Meta.Workspace} workspace
     * @returns {Shell.App[]} in the order of their first window
     */
    #appsOf(workspace) {
        const tracker = Shell.WindowTracker.get_default();
        const apps = [];
        for (const window of this.#windowsOf(workspace)) {
            const app = tracker.get_window_app(window);
            if (app && !apps.includes(app)) apps.push(app);
        }
        return apps;
    }

    #watchWorkspaces() {
        this.#workspaceSignals.disconnectAll();
        const workspaceManager = global.workspace_manager;
        for (let i = 0; i < workspaceManager.n_workspaces; i++) {
            const workspace = workspaceManager.get_workspace_by_index(i);
            for (const signal of ['window-added', 'window-removed'])
                this.#workspaceSignals.connect(workspace, signal, () =>
                    this.#queueUpdate(),
                );
        }
    }

    /** @returns {boolean} the dock is fully shown, so icons can fly */
    get #canAnimate() {
        return (
            St.Settings.get().enable_animations &&
            this.actor.mapped &&
            this.actor.translation_y === 0
        );
    }

    /**
     * The new workspace's icons grow out of its grid into the middle, while
     * the old workspace's icons shrink into a new grid in its place.
     */
    #onActiveWorkspaceChanged() {
        this.#flights.finish();
        const from = this.#active;
        const to = global.workspace_manager.get_active_workspace();
        if (!this.#canAnimate || !from) {
            this.#update(false, true);
            return;
        }

        /** @type {Map<Shell.App, import('./iconFlights.js').Rect>} */
        const growing = new Map();
        const toGrid = this.#grids.get(to)?.grid;
        for (const app of toGrid ? this.#appsOf(to) : []) {
            const icon = toGrid.iconFor(app);
            if (icon) growing.set(app, stageRect(icon));
        }
        toGrid?.setContentOpacity(0);

        /** @type {Map<Shell.App, import('./iconFlights.js').Rect>} */
        const shrinking = new Map();
        for (const [app, item] of this.#items) {
            shrinking.set(app, stageRect(item.child.icon.icon));
            item.child.opacity = 0;
        }

        this.#update(true, true);

        const flights = [];
        for (const [app, rect] of growing) {
            const item = this.#items.get(app);
            if (item) flights.push({app, from: rect, to: item.child.icon.icon});
        }
        const fromGrid = this.#grids.get(from)?.grid;
        for (const [app, rect] of fromGrid ? shrinking : []) {
            const target = fromGrid.iconFor(app);
            if (target)
                flights.push({
                    app,
                    from: rect,
                    to: target,
                    fade: target === fromGrid.more,
                });
        }
        this.#flights.start(this.actor, flights);
    }

    // Workspace signals fire before the window list changes, and often several
    // at once: update once, before the next frame.
    /** @param {boolean} [animate] - false if any queued update says so */
    #queueUpdate(animate = true) {
        this.#queuedAnimate = this.#laterId ? this.#queuedAnimate && animate : animate;
        if (this.#laterId) return;
        this.#laterId = global.compositor
            .get_laters()
            .add(Meta.LaterType.BEFORE_REDRAW, () => {
                this.#laterId = 0;
                this.#update(this.#queuedAnimate);
                return false;
            });
    }

    #cancelUpdate() {
        if (!this.#laterId) return;
        global.compositor.get_laters().remove(this.#laterId);
        this.#laterId = 0;
    }

    /**
     * @param {boolean} animate
     * @param {boolean} [replaceItems] - new items for every app (after a
     *   workspace switch, so each icon flies to its own new place)
     */
    #update(animate, replaceItems = false) {
        this.#cancelUpdate();
        const workspaceManager = global.workspace_manager;
        const active = workspaceManager.get_active_workspace();
        this.#active = active;
        const tracker = Shell.WindowTracker.get_default();
        const apps = this.#appsOf(active);
        /** @type {Set<Shell.App>} */
        const urgent = new Set();
        this.#attentionSignals.disconnectAll();
        for (const window of this.#windowsOf(active)) {
            if (!window.demands_attention && !window.urgent) continue;
            const app = tracker.get_window_app(window);
            if (app) urgent.add(app);
            // Focusing the window (or the app) clears these.
            for (const prop of ['demands-attention', 'urgent']) {
                this.#attentionSignals.connect(window, `notify::${prop}`, () =>
                    this.#queueUpdate(),
                );
            }
        }

        // Stop animating icons before they go away.
        if (replaceItems) this.#syncAttention(new Set());
        else this.#syncAttention(urgent);

        for (const [app, item] of this.#items) {
            if (apps.includes(app) && !replaceItems) continue;
            this.#items.delete(app);
            if (animate) item.animateOutAndDestroy();
            else item.destroy();
        }
        const items = apps.map(app => {
            let item = this.#items.get(app);
            if (!item) {
                item = this.#createItem(app);
                this.#items.set(app, item);
                this.actor.add_child(item);
                item.show(animate);
            }
            return item;
        });

        const left = [];
        const right = [];
        const workspaces = new Set();
        for (let i = 0; i < workspaceManager.n_workspaces; i++) {
            const workspace = workspaceManager.get_workspace_by_index(i);
            workspaces.add(workspace);
            if (workspace === active) continue;
            let entry = this.#grids.get(workspace);
            if (!entry) {
                entry = this.#createGrid(workspace);
                this.#grids.set(workspace, entry);
                this.actor.add_child(entry.item);
                entry.item.show(animate);
            }
            entry.grid.setApps(this.#appsOf(workspace));
            entry.item.setLabelText(_('Workspace %d').format(i + 1));
            (i < active.index() ? left : right).push(entry.item);
        }
        for (const [workspace, {item}] of this.#grids) {
            if (workspace !== active && workspaces.has(workspace)) continue;
            this.#grids.delete(workspace);
            if (animate) item.animateOutAndDestroy();
            else item.destroy();
        }
        this.#separatorLeft.visible = left.length > 0;
        this.#separatorRight.visible = right.length > 0;

        // Clutter puts a child "below null" first and "above null" last.
        const order = [
            ...left,
            this.#separatorLeft,
            ...items,
            this.#separatorRight,
            ...right,
        ];
        order.forEach((child, i) => {
            if (i) this.actor.set_child_above_sibling(child, order[i - 1]);
            else this.actor.set_child_below_sibling(child, null);
        });

        this.#syncAttention(urgent);
    }

    /**
     * @param {Meta.Workspace} workspace
     * @returns {{item: Dash.DashItemContainer, grid: WorkspaceGrid}}
     */
    #createGrid(workspace) {
        const item = new Dash.DashItemContainer();
        const grid = new WorkspaceGrid(workspace);
        item.setChild(grid.actor);
        grid.actor.connect('notify::hover', () => {
            if (grid.actor.hover) item.showLabel();
            else item.hideLabel();
        });
        grid.actor.connect('clicked', () => item.hideLabel());
        return {item, grid};
    }

    /** @param {Set<Shell.App>} urgent */
    #syncAttention(urgent) {
        const icons = [];
        for (const [app, item] of this.#items)
            if (urgent.has(app)) icons.push(item.child);
        const wasActive = this.#attention.active;
        this.#attention.setIcons(icons);
        if (this.#attention.active !== wasActive) this.#onChange();
    }

    /**
     * @param {Shell.App} app
     * @returns {Dash.DashItemContainer}
     */
    #createItem(app) {
        const item = new Dash.DashItemContainer();
        const icon = new AppDisplay.AppIcon(app, {
            setSizeManually: true,
            showLabel: false,
            isDraggable: false,
            popupMenuSide: St.Side.BOTTOM,
        });
        icon.icon.setIconSize(ICON_SIZE);
        item.setChild(icon);
        // The item's label replaces the icon's own (as in the dash).
        icon.label_actor = null;
        item.setLabelText(app.get_name());

        const syncLabel = () => {
            if (icon.shouldShowTooltip()) item.showLabel();
            else item.hideLabel();
        };
        icon.connect('notify::hover', syncLabel);
        icon.connect('sync-tooltip', syncLabel);
        icon.connect('clicked', () => item.hideLabel());
        let menuOpen = false;
        const setMenuOpen = opened => {
            if (opened === menuOpen) return;
            menuOpen = opened;
            this.#openMenus += opened ? 1 : -1;
            this.#onChange();
        };
        icon.connect('menu-state-changed', (_icon, opened) => {
            if (opened) item.hideLabel();
            setMenuOpen(opened);
        });
        icon.connect('destroy', () => setMenuOpen(false));
        return item;
    }

    /**
     * Cut the dock at the bottom of the monitor, so a hidden dock never shows
     * on a monitor below. Icons that pop out above it stay visible.
     */
    #updateClip() {
        const [width, height] = this.actor.get_size();
        const above = 2 * height;
        this.actor.set_clip(
            -width,
            -above,
            3 * width,
            above + Math.max(0, height - this.actor.translation_y),
        );
    }

    /** @returns {boolean} */
    get destroyed() {
        return this.#destroyed;
    }

    #teardown() {
        if (this.#destroyed) return;
        this.#destroyed = true;
        this.#onChange = this.#onResize = () => {};
        this.#cancelUpdate();
        this.#flights.finish();
        this.#attention.destroy();
        this.#attentionSignals.disconnectAll();
        this.#workspaceSignals.disconnectAll();
        this.#signals.disconnectAll();
        this.#items.clear();
        this.#grids.clear();
    }

    destroy() {
        if (this.#destroyed) return;
        this.#teardown();
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
    }
}
