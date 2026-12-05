// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {AppMenu} from 'resource:///org/gnome/shell/ui/appMenu.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import {DashIcon} from 'resource:///org/gnome/shell/ui/dash.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {createFavoritesGrid, fillFavoritesGrid} from '../../core/favoritesGrid.js';
import {SignalTracker} from '../../core/signalTracker.js';

/** Icon opacities: none hovered, another one hovered, this one hovered. */
const IDLE_OPACITY = 0.4 * 255;
const DIMMED_OPACITY = 0.6 * 255;
const HOVERED_OPACITY = 255;
const HOVER_FADE_MS = 150;

/** Where the grid goes without an Applications menu, from the work area's corner. */
const FALLBACK_MARGIN = 12;

/**
 * The favourite apps at the top left of the overview, in the window picker,
 * the app grid and the search results. The grid is the Applications menu's
 * one, placed exactly where the menu shows it, so opening the menu over the
 * overview leaves the icons where they are.
 *
 * The favourites used to be a row under the search entry, and the overview
 * was laid out around it: the search entry's bin still reserves that row's
 * height (an invisible row holding one icon), so nothing else moves.
 */
export class OverviewFavorites {
    #injections = new InjectionManager();
    #signals = new SignalTracker();
    /** @type {St.Widget | null} */
    #grid = createFavoritesGrid();
    /** @type {St.BoxLayout | null} */
    #space = null;
    #laterId = 0;
    #moveLaterId = 0;
    /** @type {any} */
    #menuManager = null;
    constructor() {
        const controls = Main.overview._overview._controls;
        const grid = /** @type {St.Widget} */ (this.#grid);
        grid.name = 'epictetus-overview-favorites';
        Main.layoutManager.overviewGroup.add_child(grid);
        // The shell destroys the overview first when it shuts down.
        grid.connect('destroy', () => (this.#grid = null));
        this.#menuManager = new PopupMenu.PopupMenuManager(grid);
        // A drop anywhere on the grid, gaps included, reorders the favourites.
        grid._delegate = {
            handleDragOver: (/** @type {any} */ source) =>
                this.#isFavorite(source)
                    ? DND.DragMotionResult.MOVE_DROP
                    : DND.DragMotionResult.CONTINUE,
            acceptDrop: (
                /** @type {any} */ source,
                /** @type {any} */ _actor,
                /** @type {number} */ x,
                /** @type {number} */ y,
            ) => this.#acceptDrop(source, x, y),
        };

        this.#reserveSpace();

        const favorites = AppFavorites.getAppFavorites();
        this.#signals.connect(favorites, 'changed', () => this.#redisplay());
        this.#signals.connect(Main.overview, 'showing', () => this.#place());
        this.#signals.connect(Main.overview, 'hiding', () =>
            this.#menuManager.activeMenu?.close(BoxPointer.PopupAnimation.NONE),
        );
        this.#signals.connect(controls._stateAdjustment, 'notify::value', () =>
            this.#syncOpacity(),
        );
        // The menu may come and go with the Epictetus menu feature.
        this.#signals.connect(Main.panel._leftBox, 'child-added', () =>
            this.queuePlace(),
        );
        this.#signals.connect(Main.panel._leftBox, 'child-removed', () =>
            this.queuePlace(),
        );
        this.#redisplay();
        this.#syncOpacity();
    }

    /** The search entry's bin keeps the old row's height under the entry. */
    #reserveSpace() {
        const bin = Main.overview._overview._controls._searchEntryBin;
        const space = new St.BoxLayout({
            name: 'epictetus-overview-favorites-space',
            opacity: 0,
            reactive: false,
        });
        this.#space = space;
        space.connect('destroy', () => (this.#space = null));
        bin.get_parent().insert_child_above(space, bin);
        bin.bind_property(
            'translation-y',
            space,
            'translation-y',
            GObject.BindingFlags.SYNC_CREATE,
        );

        this.#injections.overrideMethod(
            bin,
            'get_preferred_height',
            original =>
                /**
                 * @this {any} the search entry's bin
                 * @param {number} forWidth
                 */
                function (forWidth) {
                    const [min, nat] = original.call(this, forWidth);
                    const [, spaceHeight] = space.get_preferred_height(forWidth);
                    return [min + spaceHeight, nat + spaceHeight];
                },
        );
        this.#injections.overrideMethod(
            bin,
            'allocate',
            original =>
                /**
                 * @this {any} the search entry's bin
                 * @param {any} box - a Clutter.ActorBox
                 */
                function (box) {
                    const [, spaceHeight] = space.get_preferred_height(box.get_width());
                    const entryBox = box.copy();
                    entryBox.y2 -= spaceHeight;
                    original.call(this, entryBox);
                    const spaceBox = box.copy();
                    spaceBox.y1 = entryBox.y2;
                    space.allocate_align_fill(spaceBox, 0.5, 0, false, false);
                },
        );
    }

    /** Shown while the overview is, fading in and out with it. */
    #syncOpacity() {
        const grid = /** @type {St.Widget} */ (this.#grid);
        const state = Main.overview._overview._controls._stateAdjustment.value;
        grid.opacity = 255 * Math.clamp(state, 0, 1);
        grid.visible = grid.opacity > 0;
    }

    /** Faded icons, brighter while the pointer is over the grid. */
    #syncHover() {
        const grid = this.#grid;
        if (!grid) return;
        const buttons = /** @type {St.Button[]} */ (grid.get_children());
        const anyHovered = buttons.some(b => b.hover);
        for (const button of buttons) {
            let opacity = IDLE_OPACITY;
            if (button.hover) opacity = HOVERED_OPACITY;
            else if (anyHovered) opacity = DIMMED_OPACITY;
            // Easing hides the dip while the pointer crosses a gap between icons.
            button.child?.ease({
                opacity: Math.round(opacity),
                duration: HOVER_FADE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
    }

    /** @param {any} source - what is being dragged */
    #isFavorite(source) {
        return (
            source?.epictetusFavorite === true &&
            AppFavorites.getAppFavorites().isFavorite(source.app.get_id())
        );
    }

    /**
     * @param {St.Button} button
     * @param {any} app - a Shell.App
     */
    #makeDraggable(button, app) {
        button._delegate = {
            epictetusFavorite: true,
            app,
            getDragActor: () =>
                app.create_icon_texture(/** @type {any} */ (button.child).icon_size),
            getDragActorSource: () => button.child,
        };
        DND.makeDraggable(button, {timeoutThreshold: 200});
    }

    /**
     * The favourite now sits where the closest icon was. The grid is
     * rebuilt by the move, so it waits until the drag is over.
     *
     * @param {any} source
     * @param {number} x - in the grid's coordinates
     * @param {number} y
     */
    #acceptDrop(source, x, y) {
        const grid = this.#grid;
        if (!grid || !this.#isFavorite(source)) return false;
        let pos = 0;
        let best = Infinity;
        grid.get_children().forEach((button, i) => {
            const dx = button.x + button.width / 2 - x;
            const dy = button.y + button.height / 2 - y;
            if (dx * dx + dy * dy < best) [best, pos] = [dx * dx + dy * dy, i];
        });
        const id = source.app.get_id();
        if (this.#moveLaterId) global.compositor.get_laters().remove(this.#moveLaterId);
        this.#moveLaterId = global.compositor
            .get_laters()
            .add(Meta.LaterType.BEFORE_REDRAW, () => {
                this.#moveLaterId = 0;
                AppFavorites.getAppFavorites().moveFavoriteToPos(id, pos);
                return GLib.SOURCE_REMOVE;
            });
        return true;
    }

    /**
     * The app grid's menu, on a right click or a long press.
     *
     * @param {St.Button} button
     * @param {any} app - a Shell.App
     */
    #addMenu(button, app) {
        /** @type {any} */
        let menu = null;
        const popup = () => {
            if (!menu) {
                menu = new AppMenu(button, St.Side.TOP, {
                    favoritesSection: true,
                    showSingleWindows: true,
                });
                menu.setApp(app);
                Main.uiGroup.add_child(menu.actor);
                this.#menuManager.addMenu(menu);
                button.connect('destroy', () => menu.destroy());
            }
            menu.open(BoxPointer.PopupAnimation.FULL);
        };
        const rightClick = new Clutter.ClickGesture({
            required_button: Clutter.BUTTON_SECONDARY,
            recognize_on_press: true,
        });
        rightClick.connect('recognize', popup);
        button.add_action(rightClick);
        const longPress = new Clutter.LongPressGesture();
        longPress.connect('recognize', popup);
        button.add_action(longPress);
        button.connect('popup-menu', popup);
    }

    #redisplay() {
        const grid = /** @type {St.Widget} */ (this.#grid);
        fillFavoritesGrid(grid, app => {
            Main.overview.hide();
            app.activate();
        });
        const apps = AppFavorites.getAppFavorites().getFavorites();
        grid.get_children().forEach((button, i) => {
            button.connect('notify::hover', () => this.#syncHover());
            this.#makeDraggable(/** @type {St.Button} */ (button), apps[i]);
            this.#addMenu(/** @type {St.Button} */ (button), apps[i]);
        });
        this.#syncHover();

        const space = /** @type {St.BoxLayout} */ (this.#space);
        space.destroy_all_children();
        const [first] = AppFavorites.getAppFavorites().getFavorites();
        if (first) {
            const icon = new DashIcon(first);
            icon.icon.setIconSize(
                Main.overview._overview._controls._appDisplay._grid.layout_manager
                    .iconSize,
            );
            space.add_child(icon);
        }
        // The menu is centred under its button: its width moves the grid.
        this.queuePlace();
    }

    queuePlace() {
        if (this.#laterId) return;
        this.#laterId = global.compositor
            .get_laters()
            .add(Meta.LaterType.BEFORE_REDRAW, () => {
                this.#laterId = 0;
                this.#place();
                return GLib.SOURCE_REMOVE;
            });
    }

    /**
     * The overview always shows the top bar, but an autohidden one may still
     * be (partly) slid up when this runs: undo its slide, whatever its state.
     */
    #place() {
        const [x, y] = menuGridPosition() ?? fallbackPosition();
        this.#grid?.set_position(x, y - Main.layoutManager.panelBox.translation_y);
    }

    destroy() {
        if (this.#laterId) global.compositor.get_laters().remove(this.#laterId);
        this.#laterId = 0;
        if (this.#moveLaterId) global.compositor.get_laters().remove(this.#moveLaterId);
        this.#moveLaterId = 0;
        this.#signals.disconnectAll();
        this.#injections.clear();
        this.#grid?.destroy();
        this.#grid = null;
        this.#space?.destroy();
        this.#space = null;
        Main.overview._overview._controls._searchEntryBin.queue_relayout();
    }
}

/** @returns {[number, number]} */
function fallbackPosition() {
    const area = Main.layoutManager.getWorkAreaForMonitor(
        Main.layoutManager.primaryIndex,
    );
    return [area.x + FALLBACK_MARGIN, area.y + FALLBACK_MARGIN];
}

/**
 * Where the Applications menu shows its favourites grid. The menu's box
 * pointer is laid out only while open, so a closed one is positioned the way
 * opening it would, and the grid offset inside it read from the theme.
 *
 * @returns {[number, number] | null} in the overview's (the stage's)
 *   coordinates
 */
function menuGridPosition() {
    const menu = Main.panel.statusArea['epictetus-applications']?.menu;
    const grid = menu && findGrid(menu.box);
    if (!grid || !menu.sourceActor.mapped) return null;
    if (grid.mapped) {
        const [x, y] = grid.get_transformed_position();
        return [x, y];
    }

    const boxPointer = menu._boxPointer;
    // Unmapped widgets aren't styled yet, and icons without style have no size.
    ensureStyle(boxPointer);
    boxPointer.setPosition(menu.sourceActor, menu._arrowAlignment);
    const box = new Clutter.ActorBox();
    boxPointer._reposition(box);
    // The box pointer puts its bin inside the border, under the arrow.
    const node = boxPointer.get_theme_node();
    const border = node.get_length('-arrow-border-width');
    let x = box.x1 + border;
    let y = box.y1 + border + node.get_length('-arrow-rise');
    // Each actor down to the grid is its parent's first visible child.
    for (let actor = grid; actor !== boxPointer.bin; actor = actor.get_parent()) {
        const parent = actor.get_parent();
        const parentNode = parent.get_theme_node();
        x +=
            actor.margin_left +
            parentNode.get_border_width(St.Side.LEFT) +
            parentNode.get_padding(St.Side.LEFT);
        y +=
            actor.margin_top +
            parentNode.get_border_width(St.Side.TOP) +
            parentNode.get_padding(St.Side.TOP);
    }
    return [Math.round(x), Math.round(y)];
}

/** @param {Clutter.Actor} actor */
function ensureStyle(actor) {
    if (actor instanceof St.Widget) actor.ensure_style();
    actor.get_children().forEach(ensureStyle);
}

/**
 * @param {Clutter.Actor} actor
 * @returns {St.Widget | null}
 */
function findGrid(actor) {
    if (
        actor instanceof St.Widget &&
        actor.has_style_class_name('epictetus-favorites-grid')
    )
        return actor;
    for (const child of actor.get_children()) {
        const grid = findGrid(child);
        if (grid) return grid;
    }
    return null;
}
