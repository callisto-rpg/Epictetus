// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as Dash from 'resource:///org/gnome/shell/ui/dash.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {SignalTracker} from '../../core/signalTracker.js';
import {AttentionAnimator} from './attention.js';
import {IconFlights, stageRect} from './iconFlights.js';
import {PeekingIcons} from './peek.js';
import {RunningDots} from './runningDots.js';
import {WindowSpread} from './spread.js';
import {WorkspaceGrid} from './workspaceGrid.js';
import {WorkspaceMenu} from './workspaceMenu.js';

/** At the default size (dock-size 100). */
const ICON_SIZE = 48;
/** stylesheet.css: the dock's min-height and the separators' height, at the default size. */
const DOCK_HEIGHT = 66;
const SEPARATOR_HEIGHT = 40;
/** Opacity of the dock's other items while an app's windows are spread. */
const SPREAD_DIM_OPACITY = 128;

/**
 * @typedef {object} GridEntry
 * @property {Dash.DashItemContainer} item
 * @property {WorkspaceGrid} grid
 * @property {boolean} isNew - a "+" that makes a new workspace
 * @property {WorkspaceMenu | null} menu - the rename menu, made on first use
 */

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
 * A hairline between the app icons and the workspace grids. With fractional
 * scaling a line at a fractional device position is smeared over two device
 * pixels, so two separators would look different: snap it to whole device
 * pixels. Its width then always differs from the box it is given, so it is
 * reallocated, and snapped again, whenever the dock moves.
 */
const Separator = GObject.registerClass(
    class EpictetusDockSeparator extends St.Widget {
        vfunc_allocate(box) {
            const scale = this.get_resource_scale();
            const parentX = this.get_parent()?.allocation.x1 ?? 0;
            const x = Math.round((parentX + box.x1) * scale) / scale - parentX;
            const width = Math.max(1, Math.round(box.get_width() * scale)) / scale;
            box.set_origin(x, box.y1);
            box.set_size(width, box.get_height());
            super.vfunc_allocate(box);
        }
    },
);

/**
 * A row at the bottom centre of the primary monitor: the app icons of the
 * active workspace, between two separators, with a 2×2 grid for each other
 * workspace on its side (earlier workspaces left, later ones right). With
 * dynamic workspaces, a "+" at each end makes a new workspace: the left one
 * before the first, the right one is the trailing empty workspace. Icons,
 * menus and labels are the shell's own dash pieces.
 *
 * Dragging an app icon reorders the icons, or, dropped on a workspace,
 * sends the app's windows there.
 *
 * Expanded (see setExpanded), the dock shows the apps of every workspace
 * and no workspace grids.
 *
 * The dock only places itself; DockFeature slides it (`translation_y`).
 */
export class Dock {
    #signals = new SignalTracker();
    #workspaceSignals = new SignalTracker();
    #attentionSignals = new SignalTracker();
    #minimizeSignals = new SignalTracker();
    /** @type {Map<Shell.App, Dash.DashItemContainer>} */
    #items = new Map();
    /** @type {Map<Meta.Workspace, GridEntry>} */
    #grids = new Map();
    /** @type {GridEntry | null} the left "+" */
    #newFirst = null;
    /** @type {Dash.ShowAppsIcon | null} shown on an empty workspace */
    #appGrid = null;
    #appGridButton = true;
    /** @type {WeakMap<Dash.DashItemContainer, RunningDots>} */
    #dots = new WeakMap();
    #clickMinimize = false;
    #peekMinimized = true;
    #doubleClickSpread = true;
    #spreadBlurRadius = 0;
    /** @type {{app: Shell.App, time: number, minimized: Meta.Window[]} | null} */
    #lastClick = null;
    /** @type {WindowSpread | null} */
    #spread = null;
    /** @type {WeakSet<AppDisplay.AppIcon>} peeking when the pointer came onto them */
    #peekEntered = new WeakSet();
    #menuManager;
    #newWorkspaceButtons = true;
    #tooltips = false;
    /** @type {import('./workspaceNames.js').WorkspaceNames | null} */
    #names = null;
    /** @type {Meta.Workspace | null} */
    #active = null;
    #scale = 1;
    #expanded = false;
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
    /** @type {Shell.App[]} the order set by dragging; other apps come after */
    #order = [];
    /** @type {{app: Shell.App, item: Dash.DashItemContainer, monitor: object} | null} */
    #drag = null;
    /** @type {() => void} */
    #onChange;
    /** @type {() => void} */
    #onResize;
    /** @type {AttentionAnimator} */
    #attention;
    /** @type {PeekingIcons} */
    #peek;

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
        this.actor._delegate = {
            handleDragOver: (source, _actor, x) => this.#dragOver(source, x),
            acceptDrop: source => this.#dropOnDock(source),
        };
        this.actor.add_constraint(new BottomCentreConstraint());
        this.#menuManager = new PopupMenu.PopupMenuManager(this.actor);
        Main.layoutManager.addChrome(this.actor, {
            affectsStruts: true,
            trackFullscreen: true,
        });
        this.#attention = new AttentionAnimator(this.actor);
        this.#peek = new PeekingIcons(this.actor);
        [this.#separatorLeft, this.#separatorRight] = ['left', 'right'].map(side => {
            const separator = new Separator({
                style_class: `epictetus-dock-separator epictetus-dock-separator-${side}`,
                y_align: Clutter.ActorAlign.CENTER,
                visible: false,
            });
            separator.connect('resource-scale-changed', () => separator.queue_relayout());
            this.actor.add_child(separator);
            return separator;
        });

        this.#signals.connect(this.actor, 'notify::size', () => {
            this.#updateClip();
            this.#peek.update();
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

    /**
     * @returns {boolean} the pointer is on the dock, one of its menus is open,
     *   an icon is dragged or an app's windows are spread
     */
    get held() {
        return (
            !this.#destroyed &&
            (this.actor.hover ||
                this.#openMenus > 0 ||
                this.#drag !== null ||
                this.#spread !== null)
        );
    }

    /** @returns {boolean} an attention animation is running */
    get attentionActive() {
        return this.#attention.active;
    }

    /** @returns {boolean} icons of minimized apps peek out of a hidden dock */
    get peekActive() {
        return this.#peek.active;
    }

    /** @param {import('./attention.js').AttentionStyle} style */
    setAttentionStyle(style) {
        const wasActive = this.#attention.active;
        this.#attention.setStyle(style);
        if (this.#attention.active !== wasActive) this.#onChange();
    }

    /**
     * @param {object} options
     * @param {boolean} options.newWorkspaceButtons - a "+" at each end
     * @param {boolean} options.appGridButton - an app grid button on an
     *   empty workspace
     * @param {boolean} options.clickMinimize - clicking the focused app's
     *   icon minimizes it
     * @param {boolean} options.doubleClickSpread - double-clicking an app
     *   with several windows spreads them
     * @param {number} options.spreadBlurRadius - blur of the desktop behind
     *   the spread, the glass workspaces' one
     * @param {boolean} options.peekMinimized - icons of apps with a
     *   minimized window peek out of a hidden dock
     * @param {boolean} options.tooltips - labels on hover
     * @param {import('./workspaceNames.js').WorkspaceNames | null} options.names -
     *   workspace names, which can then be edited by a right click
     * @param {number} options.size - percent of the default size
     */
    setOptions({
        newWorkspaceButtons,
        appGridButton,
        clickMinimize,
        peekMinimized,
        doubleClickSpread,
        spreadBlurRadius,
        tooltips,
        names,
        size,
    }) {
        this.#setScale(size / 100);
        this.#newWorkspaceButtons = newWorkspaceButtons;
        this.#appGridButton = appGridButton;
        this.#clickMinimize = clickMinimize;
        this.#peekMinimized = peekMinimized;
        this.#doubleClickSpread = doubleClickSpread;
        this.#spreadBlurRadius = spreadBlurRadius;
        this.#tooltips = tooltips;
        this.#names = names;
        this.#queueUpdate();
    }

    /**
     * Icons are drawn at their size, so a new size makes new items.
     *
     * @param {number} scale
     */
    #setScale(scale) {
        if (scale === this.#scale) return;
        this.#scale = scale;
        this.#flights.finish();
        this.#flights = new IconFlights(this.#iconSize);
        this.#syncAttention(new Set());
        this.#peek.setIcons([]);
        for (const item of this.#items.values()) item.destroy();
        this.#items.clear();
        for (const {item} of this.#grids.values()) item.destroy();
        this.#grids.clear();
        this.#newFirst?.item.destroy();
        this.#newFirst = null;
        this.#appGrid?.destroy();
        this.#appGrid = null;
        this.actor.style = `min-height: ${Math.round(DOCK_HEIGHT * scale)}px;`;
        for (const separator of [this.#separatorLeft, this.#separatorRight])
            separator.style = `height: ${Math.round(SEPARATOR_HEIGHT * scale)}px;`;
        this.#queueUpdate(false);
    }

    /** @returns {number} the app icons' size */
    get #iconSize() {
        return Math.round(ICON_SIZE * this.#scale);
    }

    /**
     * Shows every workspace's apps as if they were on the active one, for
     * the Super+Tab switcher (see switcher.js).
     *
     * @param {boolean} expanded
     */
    setExpanded(expanded) {
        if (expanded === this.#expanded || this.#destroyed) return;
        this.#expanded = expanded;
        this.#flights.finish();
        this.#update(this.#canAnimate);
    }

    /** @returns {{app: Shell.App, item: Dash.DashItemContainer}[]} in their place */
    get appItems() {
        const appOf = new Map([...this.#items].map(([app, item]) => [item, app]));
        return this.#shownItems.map(item => ({app: appOf.get(item), item}));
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
     * @param {Meta.Workspace} active
     * @returns {Meta.Window[]} the windows whose apps are in the middle:
     *   the active workspace's, or every workspace's while expanded
     */
    #shownWindows(active) {
        if (!this.#expanded) return this.#windowsOf(active);
        const workspaceManager = global.workspace_manager;
        const windows = new Set();
        for (let i = 0; i < workspaceManager.n_workspaces; i++) {
            for (const window of this.#windowsOf(
                workspaceManager.get_workspace_by_index(i),
            ))
                windows.add(window);
        }
        return [...windows].sort(
            (a, b) => a.get_stable_sequence() - b.get_stable_sequence(),
        );
    }

    /**
     * @param {Meta.Workspace} workspace
     * @returns {Shell.App[]} in the dragged order, then of their first window
     */
    #appsOf(workspace) {
        return this.#appsIn(this.#windowsOf(workspace));
    }

    /**
     * @param {Meta.Window[]} windows - oldest first
     * @returns {Shell.App[]} in the dragged order, then of their first window
     */
    #appsIn(windows) {
        const tracker = Shell.WindowTracker.get_default();
        const apps = [];
        for (const window of windows) {
            const app = tracker.get_window_app(window);
            if (app && !apps.includes(app)) apps.push(app);
        }
        const rank = app => {
            const i = this.#order.indexOf(app);
            return i < 0 ? this.#order.length : i;
        };
        return apps.sort((a, b) => rank(a) - rank(b));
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
        this.#order = this.#order.filter(app => app.state !== Shell.AppState.STOPPED);
        const tracker = Shell.WindowTracker.get_default();
        const shownWindows = this.#shownWindows(active);
        const apps = this.#appsIn(shownWindows);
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
        this.#peek.setIcons([]);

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

        const windowCounts = new Map();
        for (const window of shownWindows) {
            const app = tracker.get_window_app(window);
            if (app) windowCounts.set(app, (windowCounts.get(app) ?? 0) + 1);
        }
        // The shell's minimize animation heads for the window's icon geometry.
        this.#minimizeSignals.disconnectAll();
        for (const window of this.#windowsOf(active)) {
            this.#minimizeSignals.connect(window, 'notify::minimized', () => {
                if (this.#peekMinimized) this.#queueUpdate();
                const item = this.#items.get(tracker.get_window_app(window));
                if (!window.minimized || !item) return;
                window.set_icon_geometry(new Mtk.Rectangle(stageRect(item)));
            });
        }
        apps.forEach((app, i) =>
            this.#dots.get(items[i])?.setCount(windowCounts.get(app) ?? 0),
        );
        this.#syncPeek(active, urgent);

        const appGrid = this.#appGridButton && !apps.length && !this.#expanded;
        if (appGrid && !this.#appGrid) {
            this.#appGrid = this.#createAppGrid();
            this.actor.add_child(this.#appGrid);
            this.#appGrid.show(animate);
        } else if (!appGrid && this.#appGrid) {
            if (animate) this.#appGrid.animateOutAndDestroy();
            else this.#appGrid.destroy();
            this.#appGrid = null;
        }
        if (this.#appGrid) items.push(this.#appGrid);

        const left = [];
        const right = [];
        const shown = new Set();
        const n = workspaceManager.n_workspaces;
        const newButtons =
            (this.#newWorkspaceButtons || this.#drag !== null) &&
            Meta.prefs_get_dynamic_workspaces() &&
            !this.#expanded;
        for (let i = 0; i < n; i++) {
            const workspace = workspaceManager.get_workspace_by_index(i);
            // Expanded, the grids' apps are all in the middle.
            if (workspace === active || this.#expanded) continue;
            const workspaceApps = this.#appsOf(workspace);
            // The shell keeps one empty workspace last: the right "+".
            const isNew =
                Meta.prefs_get_dynamic_workspaces() &&
                i === n - 1 &&
                !workspaceApps.length;
            if (isNew && !newButtons) continue;
            shown.add(workspace);
            let entry = this.#grids.get(workspace);
            if (!entry) {
                entry = this.#createGrid(workspace);
                this.#grids.set(workspace, entry);
                this.actor.add_child(entry.item);
                entry.item.show(animate);
            }
            entry.isNew = isNew;
            entry.grid.setApps(workspaceApps);
            entry.item.setLabelText(isNew ? _('New workspace') : this.#workspaceName(i));
            (i < active.index() ? left : right).push(entry.item);
        }
        for (const [workspace, {item}] of this.#grids) {
            if (shown.has(workspace)) continue;
            this.#grids.delete(workspace);
            if (animate) item.animateOutAndDestroy();
            else item.destroy();
        }

        if (newButtons && !this.#newFirst) {
            this.#newFirst = this.#createGrid(null);
            this.#newFirst.item.setLabelText(_('New workspace'));
            this.actor.add_child(this.#newFirst.item);
            this.#newFirst.item.show(animate);
        } else if (!newButtons && this.#newFirst) {
            if (animate) this.#newFirst.item.animateOutAndDestroy();
            else this.#newFirst.item.destroy();
            this.#newFirst = null;
        }
        if (this.#newFirst) left.unshift(this.#newFirst.item);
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
     * @param {number} index
     * @returns {string}
     */
    #workspaceName(index) {
        return this.#names?.get(index) || _('Workspace %d').format(index + 1);
    }

    /**
     * Insert a workspace before the first one, unless that one is empty.
     *
     * @returns {Meta.Workspace} the empty first workspace
     */
    #emptyFirstWorkspace() {
        const workspaceManager = global.workspace_manager;
        const first = workspaceManager.get_workspace_by_index(0);
        if (this.#windowsOf(first).length) Main.wm.insertWorkspace(0);
        return workspaceManager.get_workspace_by_index(0);
    }

    /**
     * @param {Meta.Workspace | null} workspace - null for the left "+"
     * @returns {GridEntry}
     */
    #createGrid(workspace) {
        const item = new Dash.DashItemContainer();
        /** @type {GridEntry} */
        const entry = {item, grid: null, isNew: !workspace, menu: null};
        entry.grid = new WorkspaceGrid(
            workspace,
            {
                onActivate: () => {
                    item.hideLabel();
                    if (workspace) workspace.activate(global.get_current_time());
                    else this.#emptyFirstWorkspace().activate(global.get_current_time());
                },
                onMenu: () => {
                    if (!workspace || entry.isNew || !this.#names) return;
                    item.hideLabel();
                    entry.menu ??= this.#createMenu(entry, workspace);
                    const index = workspace.index();
                    entry.menu.open(
                        this.#names.get(index),
                        _('Workspace %d').format(index + 1),
                    );
                },
            },
            this.#scale,
        );
        const {actor} = entry.grid;
        item.setChild(actor);
        actor.connect('notify::hover', () => {
            if (actor.hover && this.#tooltips) item.showLabel();
            else item.hideLabel();
        });
        actor.connect('destroy', () => entry.menu?.destroy());
        actor._delegate = {
            handleDragOver: source =>
                this.#dragged(source)
                    ? DND.DragMotionResult.MOVE_DROP
                    : DND.DragMotionResult.CONTINUE,
            acceptDrop: source => {
                if (!this.#dragged(source)) return false;
                this.#sendWindows(this.#drag.app, workspace);
                return true;
            },
        };
        return entry;
    }

    /**
     * The shell's own button, showing the app grid like the dash's. The
     * overview's hidden dash keeps the grid state. The button does not mirror
     * it: the theme would give it a background in the app grid.
     *
     * @returns {Dash.ShowAppsIcon}
     */
    #createAppGrid() {
        const item = new Dash.ShowAppsIcon();
        item.icon.setIconSize(this.#iconSize);
        item.setLabelText(_('Show Apps'));
        const button = item.toggleButton;
        button.add_style_class_name('overview-tile');
        button.toggle_mode = false;
        button.connect('clicked', () => {
            item.hideLabel();
            if (Main.overview.visible) {
                const {showAppsButton} = Main.overview.dash;
                showAppsButton.checked = !showAppsButton.checked;
            } else {
                Main.overview.showApps();
            }
        });
        button.connect('notify::hover', () => {
            if (button.hover && this.#tooltips) item.showLabel();
            else item.hideLabel();
        });
        return item;
    }

    /**
     * @param {GridEntry} entry
     * @param {Meta.Workspace} workspace
     * @returns {WorkspaceMenu}
     */
    #createMenu(entry, workspace) {
        const menu = new WorkspaceMenu(entry.grid.actor, this.#menuManager, name =>
            this.#names?.set(workspace.index(), name),
        );
        let open = false;
        const setOpen = opened => {
            if (opened === open) return;
            open = opened;
            this.#openMenus += opened ? 1 : -1;
            this.#onChange();
        };
        menu.menu.connect('open-state-changed', (_menu, opened) => setOpen(opened));
        menu.menu.connect('destroy', () => setOpen(false));
        return menu;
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
     * @param {Meta.Workspace} workspace
     * @param {Set<Shell.App>} urgent - these move for attention instead
     */
    #syncPeek(workspace, urgent) {
        const wasActive = this.#peek.active;
        const icons = [];
        if (this.#peekMinimized) {
            for (const [app, item] of this.#items) {
                if (!urgent.has(app) && this.#minimizedWindows(app, workspace).length)
                    icons.push(item.child);
            }
        }
        this.#peek.setIcons(icons);
        if (this.#peek.active !== wasActive) this.#onChange();
    }

    /**
     * @param {Shell.App} app
     * @param {Meta.Workspace} workspace
     * @returns {Meta.Window[]}
     */
    #minimizedWindows(app, workspace) {
        return app
            .get_windows()
            .filter(w => w.minimized && w.located_on_workspace(workspace));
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
        icon.icon.setIconSize(this.#iconSize);
        item.setChild(icon);
        // One dot per window replaces the shell's single running dot.
        icon._dot.opacity = 0;
        const dots = new RunningDots();
        icon._iconContainer.add_child(dots);
        this.#dots.set(item, dots);
        // The item's label replaces the icon's own (as in the dash).
        icon.label_actor = null;
        item.setLabelText(app.get_name());

        const syncLabel = () => {
            if (this.#tooltips && icon.shouldShowTooltip()) item.showLabel();
            else item.hideLabel();
        };
        icon.connect('notify::hover', syncLabel);
        icon.connect('sync-tooltip', syncLabel);
        icon.connect('clicked', () => item.hideLabel());
        // AppIcon's vfunc_clicked calls activate().
        const activate = icon.activate.bind(icon);
        icon.activate = button => {
            if (this.#spreadOnDoubleClick(app, button)) return;
            if (this.#unminimizeOnClick(app, icon, button)) return;
            const minimized = this.#minimizeOnClick(app, button);
            if (!minimized) activate(button);
            if (this.#lastClick)
                this.#lastClick.minimized = minimized ? this.#appWindows(app) : [];
        };
        // Hovering a peeking icon reveals the dock, so remember it peeked.
        icon.connect('notify::hover', () => {
            if (!icon.hover) this.#peekEntered.delete(icon);
            else if (this.#peek.has(icon) && this.actor.translation_y > 0)
                this.#peekEntered.add(icon);
        });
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

        // The shell's own draggable would also drive the hidden overview's
        // app grid and dash.
        icon.getDragActor = () => app.create_icon_texture(this.#iconSize);
        const draggable = DND.makeDraggable(icon, {timeoutThreshold: 200});
        draggable.connect('drag-begin', () => this.#beginDrag(app, item));
        draggable.connect('drag-end', () => this.#endDrag());
        return item;
    }

    /**
     * @param {Shell.App} app
     * @param {Dash.DashItemContainer} item
     */
    #beginDrag(app, item) {
        if (this.#destroyed) return;
        this.#endDrag();
        item.hideLabel();
        item.child.scaleAndFade();
        // Grids light up under the pointer: hover isn't tracked during a grab.
        const monitor = {
            dragMotion: ({targetActor}) => {
                for (const {grid} of this.#gridEntries)
                    grid.actor.hover = grid.actor.contains(targetActor);
                return DND.DragMotionResult.CONTINUE;
            },
        };
        DND.addDragMonitor(monitor);
        this.#drag = {app, item, monitor};
        // The "+" buttons are drop targets even when the setting hides them.
        if (!this.#newWorkspaceButtons) this.#queueUpdate();
        this.#onChange();
    }

    #endDrag() {
        if (!this.#drag) return;
        const {item, monitor} = this.#drag;
        DND.removeDragMonitor(monitor);
        this.#drag = null;
        if (this.#destroyed) return;
        // The item is gone if its last window closed during the drag.
        if ([...this.#items.values()].includes(item)) item.child.undoScaleAndFade();
        for (const {grid} of this.#gridEntries) grid.actor.hover = false;
        // Puts the icons back in order after a drag that was cancelled.
        this.#queueUpdate();
        this.#onChange();
    }

    /** @returns {GridEntry[]} */
    get #gridEntries() {
        return [...this.#grids.values(), ...(this.#newFirst ? [this.#newFirst] : [])];
    }

    /**
     * @param {object} source - the dragged object
     * @returns {boolean} it is the icon this dock is dragging
     */
    #dragged(source) {
        return !this.#destroyed && source === this.#drag?.item.child;
    }

    /** @returns {Dash.DashItemContainer[]} the app items, in their place */
    get #shownItems() {
        const items = new Set(this.#items.values());
        return this.actor.get_children().filter(child => items.has(child));
    }

    /**
     * Moves the dragged icon to where the pointer is among the others.
     *
     * @param {object} source
     * @param {number} x - in the dock
     * @returns {DND.DragMotionResult}
     */
    #dragOver(source, x) {
        if (!this.#dragged(source)) return DND.DragMotionResult.CONTINUE;
        const {item} = this.#drag;
        const others = this.#shownItems.filter(other => other !== item);
        const index = others.filter(
            other => (other.allocation.x1 + other.allocation.x2) / 2 < x,
        ).length;
        if (index > 0) this.actor.set_child_above_sibling(item, others[index - 1]);
        else if (others.length) this.actor.set_child_below_sibling(item, others[0]);
        return DND.DragMotionResult.MOVE_DROP;
    }

    /**
     * Keeps the order the icons were dragged to. Apps not shown keep their
     * place among the others.
     *
     * @param {object} source
     * @returns {boolean} accepted
     */
    #dropOnDock(source) {
        if (!this.#dragged(source)) return false;
        const appOf = new Map([...this.#items].map(([app, item]) => [item, app]));
        const apps = this.#shownItems.map(item => appOf.get(item));
        for (const app of apps) if (!this.#order.includes(app)) this.#order.push(app);
        const slots = apps.map(app => this.#order.indexOf(app)).sort((a, b) => a - b);
        slots.forEach((slot, i) => (this.#order[slot] = apps[i]));
        return true;
    }

    /**
     * Moves the app's windows from the active workspace.
     *
     * @param {Shell.App} app
     * @param {Meta.Workspace | null} workspace - null for a new first one
     */
    #sendWindows(app, workspace) {
        const active = global.workspace_manager.get_active_workspace();
        const tracker = Shell.WindowTracker.get_default();
        const windows = this.#windowsOf(active).filter(
            window =>
                tracker.get_window_app(window) === app && !window.is_on_all_workspaces(),
        );
        if (!windows.length) return;
        const target = workspace ?? this.#emptyFirstWorkspace();
        for (const window of windows) window.change_workspace(target);
    }

    /**
     * @param {Shell.App} app
     * @returns {Meta.Window[]} its windows on the active workspace
     */
    #appWindows(app) {
        const workspace = global.workspace_manager.get_active_workspace();
        return app.get_windows().filter(w => w.located_on_workspace(workspace));
    }

    /**
     * The first click acts as usual; the second, soon after, spreads the
     * app's windows. A first click that minimized them is undone.
     *
     * @param {Shell.App} app
     * @param {number} button
     * @returns {boolean} whether the windows were spread
     */
    #spreadOnDoubleClick(app, button) {
        const time = Date.now();
        const last = this.#lastClick;
        this.#lastClick = null;
        if (!this.#doubleClickSpread || button !== Clutter.BUTTON_PRIMARY) return false;
        if (Main.overview.visible) return false;
        const windows = this.#appWindows(app);
        if (windows.length < 2) return false;
        const {double_click_time: doubleClickTime} = Clutter.Settings.get_default();
        if (!last || last.app !== app || time - last.time > doubleClickTime) {
            this.#lastClick = {app, time, minimized: []};
            return false;
        }
        for (const window of last.minimized) window.unminimize();
        this.#spread?.close();
        // The dock is shown, as it was clicked: its resting top, without the slide.
        const top = this.actor.get_transformed_position()[1] - this.actor.translation_y;
        const spread = new WindowSpread(windows, {
            bottom: top,
            blurRadius: this.#spreadBlurRadius,
            onClose: () => {
                if (this.#spread !== spread) return;
                this.#spread = null;
                this.#dimOthers(null);
                this.#onChange();
            },
        });
        this.#spread = spread;
        // Above the spread, with the other apps faded.
        this.actor.get_parent()?.set_child_above_sibling(this.actor, spread.actor);
        this.#dimOthers(app);
        this.#onChange();
        return true;
    }

    /** @param {Shell.App | null} app - the one left opaque; null restores all */
    #dimOthers(app) {
        for (const child of this.actor.get_children()) {
            const dimmed = app !== null && child !== this.#items.get(app);
            child.opacity = dimmed ? SPREAD_DIM_OPACITY : 255;
        }
    }

    /**
     * @param {Shell.App} app
     * @param {AppDisplay.AppIcon} icon
     * @param {number} button
     * @returns {boolean} whether a peeking icon restored the app's windows
     */
    #unminimizeOnClick(app, icon, button) {
        if (button !== Clutter.BUTTON_PRIMARY || !this.#peekEntered.has(icon))
            return false;
        this.#peekEntered.delete(icon);
        const windows = this.#minimizedWindows(
            app,
            global.workspace_manager.get_active_workspace(),
        );
        if (!windows.length) return false;
        for (const window of windows) window.unminimize();
        Main.activateWindow(windows.at(-1));
        return true;
    }

    /**
     * @param {Shell.App} app
     * @param {number} button
     * @returns {boolean} whether the app's windows were minimized
     */
    #minimizeOnClick(app, button) {
        if (!this.#clickMinimize || button !== Clutter.BUTTON_PRIMARY) return false;
        if (Main.overview.visible) return false;
        // Ctrl+click opens a new window, as in the shell.
        const modifiers = Clutter.get_current_event()?.get_state() ?? 0;
        if (modifiers & Clutter.ModifierType.CONTROL_MASK) return false;
        const focused = global.display.focus_window;
        if (!focused || Shell.WindowTracker.get_default().get_window_app(focused) !== app)
            return false;

        const workspace = global.workspace_manager.get_active_workspace();
        for (const window of app.get_windows()) {
            if (window.located_on_workspace(workspace) && window.can_minimize())
                window.minimize();
        }
        return true;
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
        this.#endDrag();
        this.#flights.finish();
        const spread = this.#spread;
        this.#spread = null;
        spread?.close();
        this.#lastClick = null;
        this.#attention.destroy();
        this.#peek.destroy();
        this.#attentionSignals.disconnectAll();
        this.#minimizeSignals.disconnectAll();
        this.#workspaceSignals.disconnectAll();
        this.#signals.disconnectAll();
        this.#items.clear();
        this.#grids.clear();
        this.#newFirst = null;
        this.#appGrid = null;
    }

    destroy() {
        if (this.#destroyed) return;
        this.#teardown();
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
    }
}
