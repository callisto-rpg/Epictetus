// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg

/*
 * Glass workspaces: each overview workspace shows the wallpaper behind it,
 * in place and frosted, instead of its own shrinking copy. The workspace's
 * shape and shadow stay.
 *
 * A panel sits in the workspace background, above its (hidden) wallpaper.
 * It clones the monitor's backdrop and frost layers and counters the
 * workspace's transform, so they stay put on screen. A shader cuts the
 * workspace's rounded shape and adds the tint and edge. The geometry is read
 * after layout on every overview frame, since the workspaces view moves and
 * scales its workspaces without reallocating them.
 *
 * With app folders on, the folder tiles of the app grid and the open folder
 * dialog get the same panel in place of their theme background. With the
 * dock following the overview, so do the dock's workspace buttons, fully
 * frosted outside the overview too, and its app tiles while hovered. With
 * search on, so do the search bar, darkened, the search result cards, the
 * focused or selected app result and the hovered list results. With menus
 * on, every shell menu (top bar menus, the calendar, quick settings, and any
 * other PopupMenu) gets one behind its content, from its first opening.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {AppFolderDialog, FolderIcon} from 'resource:///org/gnome/shell/ui/appDisplay.js';
import {PopupMenu} from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {
    GridSearchResults,
    ListSearchResult,
    ListSearchResults,
} from 'resource:///org/gnome/shell/ui/search.js';
import {WorkspaceBackground} from 'resource:///org/gnome/shell/ui/workspace.js';

import {SignalTracker} from '../../core/signalTracker.js';

const TINT = Object.freeze({
    dark: Object.freeze({tint: 0.06, edge: 0.18}),
    light: Object.freeze({tint: 0.22, edge: 0.4}),
});

/** workspace.js BACKGROUND_CORNER_RADIUS_PIXELS, in work area pixels */
const CORNER_RADIUS = 30;

/**
 * Corner radius on screen of the small workspaces above the app grid, in
 * logical pixels. Scaled like the window picker's, theirs is a few pixels.
 */
const APP_GRID_CORNER_RADIUS = 12;

/** Extra tint of a hovered folder tile, as the theme's hover background is gone. */
const HOVER_TINT = 0.08;

/** Dark overlay of the search bar, so its text reads over a light wallpaper. */
const SEARCH_SHADE = 0.35;

const TRANSPARENT = 'background-color: transparent;';
/** The glass draws its own edge in place of the menu's border. */
const MENU_STYLE = `${TRANSPARENT} border-color: transparent;`;

const SHADER = `
uniform sampler2D tex;
uniform float width;
uniform float height;
uniform float left;
uniform float top;
uniform float texWidth;
uniform float texHeight;
uniform float radius;
uniform float tint;
uniform float edge;
uniform float shade;

void main() {
    vec2 uv = cogl_tex_coord_in[0].xy;
    vec2 halfSize = 0.5 * vec2(width, height);
    vec2 q = abs(uv * vec2(texWidth, texHeight) - vec2(left, top) - halfSize) - halfSize + radius;
    float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;

    vec4 color = texture2D(tex, uv);
    float light = tint + edge * clamp(1.0 - abs(dist + 1.0), 0.0, 1.0);
    color.rgb = mix(color.rgb * (1.0 - shade), vec3(color.a), light);
    cogl_color_out = color * clamp(0.5 - dist, 0.0, 1.0);
}`;

const GlassEffect = GObject.registerClass(
    class EpictetusGlassEffect extends Clutter.ShaderEffect {
        constructor() {
            super();
            this.set_shader_source(SHADER);
            const unit = new GObject.Value();
            unit.init(GObject.TYPE_INT);
            unit.set_int(0);
            this.set_uniform_value('tex', unit);
        }

        /** @param {Record<string, number>} uniforms */
        setFloats(uniforms) {
            for (const [name, v] of Object.entries(uniforms)) {
                const value = new GObject.Value();
                value.init(GObject.TYPE_FLOAT);
                value.set_float(v);
                this.set_uniform_value(name, value);
            }
        }
    },
);

/**
 * Gives the wrapper (see wrapChild) the whole box of its bin, padding
 * included, so the two share coordinates.
 */
const FillBin = GObject.registerClass(
    class EpictetusFillBin extends Clutter.Constraint {
        /** @param {St.Bin} bin */
        constructor(bin) {
            super();
            this._bin = bin;
        }

        /**
         * @param {Clutter.Actor} actor
         * @param {Clutter.ActorBox} box
         */
        vfunc_update_allocation(actor, box) {
            const {allocation} = this._bin;
            box.init_rect(0, 0, allocation.get_width(), allocation.get_height());
        }
    },
);

/**
 * Lays out a bin's child in the bin's content box, as the bin would, and the
 * panel over the whole box.
 */
const BinChildLayout = GObject.registerClass(
    class EpictetusBinChildLayout extends Clutter.LayoutManager {
        /**
         * @param {St.Bin} bin
         * @param {Clutter.Actor} child
         */
        constructor(bin, child) {
            super();
            this._bin = bin;
            this._child = child;
        }

        /**
         * @param {Clutter.Actor} container
         * @param {number} forHeight
         * @returns {[number, number]}
         */
        vfunc_get_preferred_width(container, forHeight) {
            return this._child.get_preferred_width(forHeight);
        }

        /**
         * @param {Clutter.Actor} container
         * @param {number} forWidth
         * @returns {[number, number]}
         */
        vfunc_get_preferred_height(container, forWidth) {
            return this._child.get_preferred_height(forWidth);
        }

        /**
         * @param {Clutter.Actor} container
         * @param {Clutter.ActorBox} box
         */
        vfunc_allocate(container, box) {
            const node = this._bin.peek_theme_node();
            for (const actor of container.get_children()) {
                if (actor === this._child && node)
                    actor.allocate(node.get_content_box(box));
                else actor.allocate(box);
            }
        }
    },
);

/**
 * Allocates the box of a sibling, its margins excluded. The parent's layout
 * would give the panel its own box, and BindConstraint does not override it.
 * The parent allocates the panel before its sibling, so the panel is
 * allocated again once the sibling has its box.
 */
const SameBox = GObject.registerClass(
    class EpictetusSameBox extends Clutter.Constraint {
        /** @param {Clutter.Actor} source - a sibling */
        constructor(source) {
            super();
            this._source = source;
        }

        /**
         * @param {Clutter.Actor} actor
         * @param {Clutter.ActorBox} box
         */
        vfunc_update_allocation(actor, box) {
            const {x1, y1, x2, y2} = this._source.allocation;
            // A hidden result card was never allocated: its box is inverted.
            if (x2 < x1 || y2 < y1) box.init_rect(0, 0, 0, 0);
            else box.init_rect(x1, y1, x2 - x1, y2 - y1);
        }
    },
);

/**
 * @typedef {object} Panel
 * @property {Clutter.Actor} actor
 * @property {Clutter.Clone[]} layers - backdrop and frost clones
 * @property {Clutter.Clone} frost
 * @property {GlassEffect} effect
 * @property {number} monitorIndex
 * @property {(width: number, sx: number, progress: number) => number} radius
 *   corner radius on screen, from the panel's width and horizontal scale
 * @property {() => boolean} lit - hovered, selected or a drop target
 * @property {() => void} restore - give the owner its own background back
 * @property {'workspace' | 'folder' | 'dock' | 'search' | 'menu'} group - what it is on
 * @property {() => boolean} [open] - a menu's panel is followed while open
 * @property {number} [shade] - dark overlay, 0 to 1
 * @property {boolean} [litOnly] - shown only while lit
 * @property {((lit: boolean) => void) | undefined} [onLit] - swaps the
 *   owner's theme background for the panel while lit
 * @property {string} state - last applied geometry, to skip unchanged frames
 */

export class Glass {
    #injections = new InjectionManager();
    #folderInjections = new InjectionManager();
    #searchInjections = new InjectionManager();
    #menuInjections = new InjectionManager();
    #signals = new SignalTracker();
    #dockSignals = new SignalTracker();
    /** @type {Set<Panel>} */
    #panels = new Set();
    #frameId = 0;
    #backdrop;
    #tint;
    #tinted;
    #overview = Main.overview._overview._controls._stateAdjustment;

    /**
     * @param {import('./backdrop.js').Backdrop} backdrop
     * @param {object} params
     * @param {boolean} params.dark - dark colour scheme
     * @param {boolean} params.tinted - lighten the panels; the edge stays
     * @param {boolean} params.folders - also the app grid's folders
     * @param {boolean} params.search - also the search bar and results
     * @param {boolean} params.dock - also the dock's workspace buttons
     * @param {boolean} params.menus - also the shell's menus
     */
    constructor(backdrop, {dark, tinted, folders, search, dock, menus}) {
        this.#backdrop = backdrop;
        this.#tint = dark ? TINT.dark : TINT.light;
        this.#tinted = tinted;

        const glass = this;
        this.#injections.overrideMethod(
            WorkspaceBackground.prototype,
            '_init',
            init =>
                /**
                 * @this {any} the new WorkspaceBackground
                 * @param {...any} args
                 */
                function (...args) {
                    init.call(this, ...args);
                    glass.#attach(this);
                },
        );
        for (const background of findAll(
            Main.layoutManager.overviewGroup,
            WorkspaceBackground,
        ))
            this.#attach(background);
        this.setFolders(folders);
        this.setSearch(search);
        this.setDock(dock);
        this.setMenus(menus);

        this.#signals.connect(Main.overview, 'showing', () => this.#syncFrames());
        this.#signals.connect(Main.overview, 'hidden', () => this.#syncFrames());
        this.#syncFrames();
    }

    /** @param {boolean} tinted */
    setTinted(tinted) {
        this.#tinted = tinted;
        for (const panel of this.#panels) {
            panel.state = '';
            this.#update(panel);
        }
    }

    /** @param {boolean} folders */
    setFolders(folders) {
        this.#folderInjections.clear();
        this.#removePanels('folder');
        if (!folders) return;

        const glass = this;
        for (const [klass, attach] of [
            [FolderIcon, (/** @type {any} */ icon) => glass.#attachTile(icon, 'folder')],
            [
                AppFolderDialog,
                (/** @type {any} */ dialog) =>
                    glass.#attachBehind(dialog._viewBox, 'folder'),
            ],
        ]) {
            this.#folderInjections.overrideMethod(
                klass.prototype,
                '_init',
                init =>
                    /**
                     * @this {any} the new folder tile or dialog
                     * @param {...any} args
                     */
                    function (...args) {
                        init.call(this, ...args);
                        attach(this);
                    },
            );
            for (const owner of findAll(Main.layoutManager.overviewGroup, klass))
                attach(owner);
        }
    }

    /** @param {boolean} search */
    setSearch(search) {
        this.#searchInjections.clear();
        this.#removePanels('search');
        if (!search) return;

        this.#attachBehind(Main.overview.searchEntry, 'search', SEARCH_SHADE);
        const glass = this;
        const attachCard = (/** @type {any} */ results) =>
            glass.#attachBehind(results._container, 'search');
        const attachItem = (/** @type {any} */ item) =>
            glass.#attachTile(item, 'search', 'hover');
        // App results are AppIcons, made by the app provider, not GridSearchResults.
        const attachIcon = (/** @type {any} */ icon) =>
            glass.#attachTile(icon, 'search', 'selected');
        for (const [klass, attach] of [
            [ListSearchResults, attachCard],
            [ListSearchResult, attachItem],
        ]) {
            this.#searchInjections.overrideMethod(
                klass.prototype,
                '_init',
                init =>
                    /**
                     * @this {any} the new result card or list item
                     * @param {...any} args
                     */
                    function (...args) {
                        init.call(this, ...args);
                        attach(this);
                    },
            );
        }
        this.#searchInjections.overrideMethod(
            GridSearchResults.prototype,
            '_createResultDisplay',
            create =>
                /**
                 * @this {any} the grid of results
                 * @param {...any} args
                 */
                function (...args) {
                    const display = create.call(this, ...args);
                    if (display) attachIcon(display);
                    return display;
                },
        );
        // Results are kept unparented while not shown.
        for (const results of findAll(
            Main.layoutManager.overviewGroup,
            ListSearchResults,
        )) {
            attachCard(results);
            for (const item of Object.values(results._resultDisplays)) attachItem(item);
        }
        for (const results of findAll(
            Main.layoutManager.overviewGroup,
            GridSearchResults,
        )) {
            for (const icon of Object.values(results._resultDisplays)) attachIcon(icon);
        }
    }

    /**
     * The dock (dock feature) is a chrome actor named epictetus-dock; each
     * workspace button or app tile is the child of a dock item.
     *
     * @param {boolean} dock
     */
    setDock(dock) {
        this.#dockSignals.disconnectAll();
        this.#removePanels('dock');
        if (!dock) return;

        const attachItem = (/** @type {Clutter.Actor} */ item) => {
            const button = /** @type {any} */ (item).child;
            if (button?.has_style_class_name?.('epictetus-dock-workspace'))
                this.#attachTile(button, 'dock');
            else if (button?.has_style_class_name?.('overview-tile'))
                this.#attachTile(button, 'dock', 'hover');
        };
        const watch = (/** @type {Clutter.Actor} */ actor) => {
            if (actor.name !== 'epictetus-dock') return;
            const added = this.#dockSignals.connect(actor, 'child-added', (_dock, item) =>
                attachItem(item),
            );
            // A dock turned off and on is a new actor: forget the old one's
            // handlers, which can't be disconnected once it is disposed.
            const destroyed = this.#dockSignals.connect(actor, 'destroy', () => {
                this.#dockSignals.disconnect(added);
                this.#dockSignals.disconnect(destroyed);
            });
            for (const item of actor.get_children()) attachItem(item);
        };
        this.#dockSignals.connect(
            Main.layoutManager.uiGroup,
            'child-added',
            (_g, actor) => watch(actor),
        );
        for (const actor of Main.layoutManager.uiGroup.get_children()) watch(actor);
    }

    /**
     * Menus are made all over the shell and by other extensions, many before
     * this one: each gets its panel on its first opening.
     *
     * @param {boolean} menus
     */
    setMenus(menus) {
        this.#menuInjections.clear();
        this.#removePanels('menu');
        if (!menus) return;

        const glass = this;
        /** @type {WeakSet<object>} */
        const attached = new WeakSet();
        this.#menuInjections.overrideMethod(
            PopupMenu.prototype,
            'open',
            open =>
                /**
                 * @this {any} the menu
                 * @param {...any} args
                 */
                function (...args) {
                    if (!attached.has(this)) {
                        attached.add(this);
                        glass.#attachMenu(this);
                    }
                    open.call(this, ...args);
                },
        );
    }

    /** @param {any} menu - a PopupMenu */
    #attachMenu(menu) {
        const monitor = Main.layoutManager.findIndexForActor(menu.sourceActor);
        const panel = this.#attachBehind(menu.box, 'menu', 0, {
            monitorIndex: monitor < 0 ? Main.layoutManager.primaryIndex : monitor,
            style: MENU_STYLE,
            open: () => menu.isOpen,
        });
        if (!panel) return;
        menu.connectObject('open-state-changed', () => this.#syncFrames(), panel.actor);
    }

    /** @param {Panel['group']} group */
    #removePanels(group) {
        for (const panel of [...this.#panels]) {
            if (panel.group !== group) continue;
            panel.actor.destroy();
            panel.restore();
        }
    }

    /** @param {any} background - a WorkspaceBackground */
    #attach(background) {
        const panel = this.#addPanel(background.monitor_index, {
            radius: (width, sx, progress) => {
                const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
                const scaled =
                    (CORNER_RADIUS * scaleFactor * width * sx) /
                    background._workarea.width;
                // The workspace's own state is 1 in the window picker, 0 in the app grid.
                const appGrid = 1 - background._stateAdjustment.value;
                const least = APP_GRID_CORNER_RADIUS * scaleFactor * appGrid;
                return Math.max(scaled, least) * progress;
            },
            lit: () => false,
            restore: () => background._backgroundGroup.show(),
            group: 'workspace',
        });
        if (!panel) return;
        background._bin.insert_child_above(panel.actor, background._backgroundGroup);
        background._backgroundGroup.hide();
    }

    /**
     * The panel goes under the tile's content and over its padding too,
     * where the theme draws the background.
     *
     * @param {any} icon - a FolderIcon, a dock button or a search result
     * @param {Panel['group']} group
     * @param {'always' | 'hover' | 'selected'} [when] - glass always; only
     *   while hovered, the theme's other states stay; or only while focused
     *   or selected by the keyboard, with no theme background at all
     */
    #attachTile(icon, group, when = 'always') {
        const style = icon.style;
        const transparent = `${style ?? ''}${TRANSPARENT}`;
        const selected = () => icon.has_style_pseudo_class('selected');
        let unwrap = () => {};
        const panel = this.#addPanel(Main.layoutManager.primaryIndex, {
            radius: (width, sx) => themeRadius(icon) * sx,
            // A search result is selected by the keyboard.
            lit:
                when === 'selected'
                    ? () => icon.has_style_pseudo_class('focus') || selected()
                    : () =>
                          icon.hover || icon.has_style_pseudo_class('drop') || selected(),
            restore: () => {
                icon.style = style;
                unwrap();
            },
            group,
            litOnly: when !== 'always',
            onLit:
                when === 'hover'
                    ? lit => {
                          icon.style = lit ? transparent : style;
                      }
                    : undefined,
        });
        if (!panel) return;
        unwrap = wrapChild(icon, panel.actor);
        if (when !== 'always') panel.actor.opacity = 0;
        if (when !== 'hover') icon.style = transparent;
    }

    /**
     * The panel is a sibling under the box, bound to its geometry. The box
     * is the child of a bin, so they share a wrapper (see wrapChild).
     *
     * @param {St.Widget} box - an open folder's box, a search result card or
     *   the search bar
     * @param {Panel['group']} group
     * @param {number} [shade] - dark overlay, 0 to 1
     * @param {object} [options]
     * @param {number} [options.monitorIndex] - whose backdrop; the primary's
     * @param {string} [options.style] - replaces the box's theme background
     * @param {Panel['open']} [options.open]
     * @returns {Panel | null}
     */
    #attachBehind(box, group, shade = 0, {monitorIndex, style: glassStyle, open} = {}) {
        const bin = box.get_parent();
        if (!(bin instanceof St.Bin) || bin.child !== box) return null;
        const style = box.style;
        let unwrap = () => {};
        const panel = this.#addPanel(monitorIndex ?? Main.layoutManager.primaryIndex, {
            radius: (width, sx) => themeRadius(box) * sx,
            lit: () => false,
            restore: () => {
                box.style = style;
                unwrap();
            },
            group,
            shade,
            open,
        });
        if (!panel) return null;
        panel.actor.add_constraint(new SameBox(box));
        box.connectObject(
            'notify::allocation',
            () => panel.actor.allocate(box.allocation),
            panel.actor,
        );
        unwrap = wrapChild(bin, panel.actor);
        box.style = `${style ?? ''}${glassStyle ?? TRANSPARENT}`;
        return panel;
    }

    /**
     * @param {number} monitorIndex
     * @param {Pick<Panel, 'radius' | 'lit' | 'restore' | 'group' | 'litOnly' | 'onLit' | 'shade' | 'open'>} owner
     * @returns {Panel | null} not yet in the stage
     */
    #addPanel(monitorIndex, owner) {
        const layers = this.#backdrop.layers(monitorIndex);
        if (!layers?.frost) return null;

        const actor = new Clutter.Actor({
            name: 'epictetus-glass',
            clip_to_allocation: true,
            x_expand: true,
            y_expand: true,
            // The full-monitor clones must not size the workspace.
            min_width: 0,
            min_height: 0,
            natural_width: 0,
            natural_height: 0,
        });
        const base = new Clutter.Clone({source: layers.backdrop});
        const frost = new Clutter.Clone({source: layers.frost, opacity: 0});
        actor.add_child(base);
        actor.add_child(frost);
        const effect = new GlassEffect();
        actor.add_effect(effect);

        /** @type {Panel} */
        const panel = {
            ...owner,
            actor,
            layers: [base, frost],
            frost,
            effect,
            monitorIndex,
            state: '',
        };
        this.#panels.add(panel);
        actor.connect('destroy', () => {
            this.#panels.delete(panel);
            if (panel.group === 'dock') this.#syncFrames();
        });
        if (panel.group === 'dock') this.#syncFrames();
        return panel;
    }

    /**
     * Follow the frames while the overview is shown, while the dock has
     * glass (it slides and its items grow) or while a glass menu is open.
     * A still desktop draws no frames.
     */
    #syncFrames() {
        const track =
            Main.overview.visible ||
            [...this.#panels].some(panel => panel.group === 'dock' || panel.open?.());
        if (track && !this.#frameId) {
            this.#frameId = this.#signals.connect(global.stage, 'prepare-frame', () => {
                for (const panel of this.#panels) this.#update(panel);
            });
        } else if (!track && this.#frameId) {
            this.#signals.disconnect(this.#frameId);
            this.#frameId = 0;
        }
    }

    /** @param {Panel} panel */
    #update(panel) {
        const {actor} = panel;
        const [width, height] = actor.get_size();
        const monitor = Main.layoutManager.monitors[panel.monitorIndex];
        if (!width || !height || !monitor || !actor.mapped) return;

        const box = actor.get_transformed_extents();
        const bx = box.get_x(),
            by = box.get_y();
        const sx = box.get_width() / width,
            sy = box.get_height() / height;
        // Glass follows the overview, also in the app grid where the shell
        // shows its workspaces square and flat. The dock and menus are always glass.
        const progress =
            panel.group === 'dock' || panel.group === 'menu'
                ? 1
                : Math.min(this.#overview.value, 1);
        const radius = panel.radius(width, sx, progress);
        const lit = panel.lit();

        const state = [bx, by, sx, sy, radius, progress, lit].join();
        if (state === panel.state) return;
        panel.state = state;

        if (panel.litOnly) actor.opacity = lit ? 255 : 0;
        panel.onLit?.(lit);

        for (const layer of panel.layers) {
            layer.set_scale(1 / sx, 1 / sy);
            layer.set_translation((monitor.x - bx) / sx, (monitor.y - by) / sy, 0);
        }
        panel.frost.opacity = Math.round(255 * progress);
        panel.effect.setFloats({
            ...textureBox(bx, by, width * sx, height * sy),
            width: width * sx,
            height: height * sy,
            radius: Math.min(radius, (width * sx) / 2, (height * sy) / 2),
            tint:
                ((this.#tinted ? this.#tint.tint : 0) + (lit ? HOVER_TINT : 0)) *
                progress,
            edge: this.#tint.edge * progress,
            shade: (panel.shade ?? 0) * progress,
        });
    }

    destroy() {
        this.#signals.disconnectAll();
        this.#dockSignals.disconnectAll();
        this.#frameId = 0;
        this.#injections.clear();
        this.#folderInjections.clear();
        this.#searchInjections.clear();
        this.#menuInjections.clear();
        for (const {actor, restore} of [...this.#panels]) {
            actor.destroy();
            restore();
        }
        this.#panels.clear();
    }
}

/**
 * The offscreen texture is not the actor's box: Clutter pads it and snaps it
 * to pixels (_clutter_actor_box_enlarge_for_effects). Without this the edge
 * falls in the padding on the top and left sides.
 *
 * @param {number} x - actor's stage position and size
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @returns {Record<string, number>} actor's offset in the texture, and its size
 */
function textureBox(x, y, width, height) {
    const x2 = Math.ceil(x + width + 0.75);
    const y2 = Math.ceil(y + height + 0.75);
    const texWidth = Math.round(width) + 3;
    const texHeight = Math.round(height) + 3;
    return {left: x - (x2 - texWidth), top: y - (y2 - texHeight), texWidth, texHeight};
}

/**
 * An St.Bin has one child: a second one takes over its child property, which
 * turns null once that one is removed, and the shell reads it. The panel and
 * the bin's child share a wrapper instead, in the child's place. The wrapper
 * covers the bin and lays the child out as the bin did, so the child keeps
 * its allocation: the folder dialog tests clicks against its box's.
 *
 * @param {St.Bin} bin
 * @param {Clutter.Actor} panel
 * @returns {() => void} puts the child back in the bin
 */
function wrapChild(bin, panel) {
    const child = /** @type {Clutter.Actor} */ (bin.child);
    const wrapper = new Clutter.Actor({
        name: 'epictetus-glass-wrapper',
        layout_manager: new BinChildLayout(bin, child),
        x_expand: child.x_expand,
        y_expand: child.y_expand,
    });
    wrapper.add_constraint(new FillBin(bin));
    // Moving the search entry would drop its key focus.
    const move = (/** @type {() => void} */ reparent) => {
        const focus = global.stage.key_focus;
        const focused = focus && child.contains(focus);
        reparent();
        if (focused) focus.grab_key_focus();
    };
    move(() => {
        bin.child = wrapper;
        wrapper.add_child(panel);
        wrapper.add_child(child);
    });
    return () => {
        if (bin.child !== wrapper) return;
        move(() => {
            wrapper.remove_child(child);
            bin.child = child;
        });
        wrapper.destroy();
    };
}

/**
 * @param {St.Widget} widget
 * @returns {number} its theme's corner radius, 0 before it is styled
 */
function themeRadius(widget) {
    return widget.peek_theme_node()?.get_border_radius(St.Corner.TOPLEFT) ?? 0;
}

/**
 * @param {Clutter.Actor} actor
 * @param {Function} klass
 * @returns {any[]} the instances of klass under actor
 */
function findAll(actor, klass) {
    if (actor instanceof klass) return [actor];
    return actor.get_children().flatMap(child => findAll(child, klass));
}
