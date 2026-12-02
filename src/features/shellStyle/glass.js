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
 * With switchers on, so does each window or app switcher (Alt+Tab and the
 * like) and its window thumbnails.
 *
 * The dock, menu and switcher panels can also show the windows under them (windows):
 * a clone of the desktop (see WindowScene), clipped to the panel and
 * blurred, so only the panel's area is blurred. It fades out as the overview
 * opens, where the frosted wallpaper is what is behind them.
 *
 * With dark glass on, the parts inside glass are dark glass panels: the same
 * glass, 70% black, with the same edge. These are the hovered search results,
 * the system menu's buttons while unchecked, and a panel that follows the
 * hovered item of each glass menu or the selected item of each switcher.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {AppFolderDialog, FolderIcon} from 'resource:///org/gnome/shell/ui/appDisplay.js';
import {PopupMenu} from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {QuickSettingsItem} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {SwitcherList} from 'resource:///org/gnome/shell/ui/switcherPopup.js';
import {
    GridSearchResults,
    ListSearchResult,
    ListSearchResults,
} from 'resource:///org/gnome/shell/ui/search.js';
import {WorkspaceBackground} from 'resource:///org/gnome/shell/ui/workspace.js';

import {SignalTracker} from '../../core/signalTracker.js';
import {WindowScene} from './windowScene.js';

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

/** Black over a dark glass panel. */
const DARK_SHADE = 0.7;

/** @type {readonly string[]} groups shown outside the overview, fully glass */
const ALWAYS_GLASS = Object.freeze(['dock', 'menu', 'switcher']);

const TRANSPARENT = 'background-color: transparent;';
/** The glass draws its own edge in place of a menu's or switcher's border. */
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
 * Allocates the box of an item somewhere inside a sibling, kept within that
 * sibling: the hovered item of a menu, which may be scrolled.
 */
const ItemBox = GObject.registerClass(
    class EpictetusItemBox extends Clutter.Constraint {
        /**
         * @param {() => Clutter.Actor | null} item
         * @param {Clutter.Actor} source - the sibling holding it
         */
        constructor(item, source) {
            super();
            this._item = item;
            this._source = source;
        }

        /**
         * @param {Clutter.Actor} actor
         * @param {Clutter.ActorBox} box
         */
        vfunc_update_allocation(actor, box) {
            const item = this._item();
            const {x1, y1, x2, y2} = this._source.allocation;
            if (!item?.mapped || x2 < x1 || y2 < y1) {
                box.init_rect(0, 0, 0, 0);
                return;
            }
            const at = item.apply_relative_transform_to_point(
                this._source,
                new Graphene.Point3D(),
            );
            const [width, height] = item.get_size();
            const left = Math.max(x1 + at.x, x1),
                top = Math.max(y1 + at.y, y1);
            const right = Math.min(x1 + at.x + width, x2),
                bottom = Math.min(y1 + at.y + height, y2);
            box.init_rect(
                left,
                top,
                Math.max(right - left, 0),
                Math.max(bottom - top, 0),
            );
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
 * @property {'workspace' | 'folder' | 'dock' | 'search' | 'menu' | 'switcher'} group
 *   what it is on
 * @property {() => boolean} [open] - a menu's or switcher's panel is followed
 *   while open
 * @property {number} [shade] - dark overlay, 0 to 1
 * @property {boolean} [dark] - dark glass: shaded, untinted
 * @property {() => boolean} [shown] - shown only while this is true
 * @property {((shown: boolean) => void) | undefined} [onShown] - swaps the
 *   owner's theme background for the panel while shown
 * @property {boolean} [wasShown]
 * @property {Windows | null} windows - the windows under a dock, menu or
 *   switcher panel
 * @property {string} state - last applied geometry, to skip unchanged frames
 */

/**
 * @typedef {object} Windows
 * @property {Clutter.Actor} layer - clipped to the panel, plus the blur margin
 * @property {Clutter.Clone} clone - of the window scene
 * @property {Shell.BlurEffect} blur
 */

export class Glass {
    #injections = new InjectionManager();
    #folderInjections = new InjectionManager();
    #searchInjections = new InjectionManager();
    #menuInjections = new InjectionManager();
    #switcherInjections = new InjectionManager();
    #signals = new SignalTracker();
    #dockSignals = new SignalTracker();
    /** @type {Set<Panel>} */
    #panels = new Set();
    #frameId = 0;
    #backdrop;
    #tint;
    #tinted;
    /** @type {WindowScene | null} */
    #scene = null;
    #windowsRadius;
    #darkGlass;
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
     * @param {boolean} params.switchers - also the window and app switchers
     * @param {boolean} params.windows - dock, menu and switcher panels show the
     *   windows
     * @param {number} params.windowsRadius - blur of those windows
     * @param {boolean} params.darkGlass - parts inside glass are dark glass
     */
    constructor(
        backdrop,
        {
            dark,
            tinted,
            folders,
            search,
            dock,
            menus,
            switchers,
            windows,
            windowsRadius,
            darkGlass,
        },
    ) {
        this.#backdrop = backdrop;
        this.#tint = dark ? TINT.dark : TINT.light;
        this.#tinted = tinted;
        this.#windowsRadius = windowsRadius;
        this.#darkGlass = darkGlass;
        if (windows) this.#scene = new WindowScene(backdrop);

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
        this.setSwitchers(switchers);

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

    /** @param {boolean} windows */
    setWindows(windows) {
        if (windows === !!this.#scene) return;
        if (windows) {
            this.#scene = new WindowScene(this.#backdrop);
            for (const panel of this.#panels) this.#addWindows(panel);
        } else {
            for (const panel of this.#panels) this.#removeWindows(panel);
            this.#scene.destroy();
            this.#scene = null;
        }
    }

    /** @param {number} radius */
    setWindowsRadius(radius) {
        this.#windowsRadius = radius;
        for (const panel of this.#panels) {
            if (!panel.windows) continue;
            panel.windows.blur.radius = radius;
            panel.state = '';
            this.#update(panel);
        }
    }

    /** @param {Panel} panel */
    #addWindows(panel) {
        if (!this.#scene || panel.windows) return;
        if (!ALWAYS_GLASS.includes(panel.group)) return;
        const clone = new Clutter.Clone({source: this.#scene.actor});
        // Clipped, its paint volume is its own box: the blur covers that box only.
        const layer = new Clutter.Actor({
            name: 'epictetus-glass-windows',
            clip_to_allocation: true,
        });
        layer.add_child(clone);
        const blur = new Shell.BlurEffect({
            mode: Shell.BlurMode.ACTOR,
            radius: this.#windowsRadius,
        });
        layer.add_effect(blur);
        panel.actor.add_child(layer);
        panel.windows = {layer, clone, blur};
        panel.state = '';
        this.#update(panel);
    }

    /** @param {Panel} panel */
    #removeWindows(panel) {
        if (!panel.windows) return;
        panel.windows.layer.destroy();
        panel.windows = null;
        for (const layer of panel.layers) layer.show();
        panel.state = '';
        this.#update(panel);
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
            glass.#attachTile(item, 'search', {when: 'hover', dark: glass.#darkGlass});
        // App results are AppIcons, made by the app provider, not GridSearchResults.
        const attachIcon = (/** @type {any} */ icon) =>
            glass.#attachTile(icon, 'search', {when: 'selected', dark: glass.#darkGlass});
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
                this.#attachTile(button, 'dock', {when: 'hover'});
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
                    // Toggles come and go with devices and extensions.
                    if (glass.#darkGlass) glass.#attachButtons(this, attached);
                    open.call(this, ...args);
                },
        );
    }

    /**
     * Each switcher (window, app, input source and Ctrl+Alt+Tab, and an app's
     * window thumbnails) is a new SwitcherList, made as it opens.
     *
     * @param {boolean} switchers
     */
    setSwitchers(switchers) {
        this.#switcherInjections.clear();
        this.#removePanels('switcher');
        if (!switchers) return;

        const glass = this;
        /** @type {WeakMap<object, () => void>} */
        const highlighted = new WeakMap();
        this.#switcherInjections.overrideMethod(
            SwitcherList.prototype,
            '_init',
            init =>
                /**
                 * @this {any} the new switcher list
                 * @param {...any} args
                 */
                function (...args) {
                    init.call(this, ...args);
                    const onHighlight = glass.#attachSwitcher(this);
                    if (onHighlight) highlighted.set(this, onHighlight);
                },
        );
        this.#switcherInjections.overrideMethod(
            SwitcherList.prototype,
            'highlight',
            highlight =>
                /**
                 * @this {any} the switcher list
                 * @param {...any} args
                 */
                function (...args) {
                    highlight.call(this, ...args);
                    highlighted.get(this)?.();
                },
        );
    }

    /**
     * The panels are the list's first children. The list allocates only its
     * own, so they are allocated here, after the list, as it scrolls and as
     * its highlighted item changes.
     *
     * @param {any} list - a SwitcherList
     * @returns {(() => void) | null} follows the highlighted item
     */
    #attachSwitcher(list) {
        const style = list.style;
        const open = () => list.mapped;
        const panel = this.#addPanel(Main.layoutManager.primaryIndex, {
            radius: (width, sx) => themeRadius(list) * sx,
            lit: () => false,
            restore: () => (list.style = style),
            group: 'switcher',
            open,
        });
        if (!panel) return null;
        list.insert_child_at_index(panel.actor, 0);
        list.style = `${style ?? ''}${MENU_STYLE}`;

        // The scroll view is the items' frame, in the list's coordinates.
        const setItem = this.#darkGlass
            ? this.#addItemPanel(panel, list._scrollView, open)
            : null;
        const layout = () => {
            const [width, height] = list.allocation.get_size();
            const box = new Clutter.ActorBox();
            box.init_rect(0, 0, width, height);
            for (const child of list.get_children())
                if (child.name === 'epictetus-glass') child.allocate(box);
        };
        list.connectObject(
            'notify::allocation',
            layout,
            'notify::mapped',
            () => this.#syncFrames(),
            panel.actor,
        );
        list._scrollView.hadjustment.connectObject('notify::value', layout, panel.actor);
        return () => {
            setItem?.(list._items[list._highlighted] ?? null);
            layout();
        };
    }

    /**
     * @param {any} menu - a PopupMenu
     * @returns {number} the monitor it opens on
     */
    #menuMonitor(menu) {
        const monitor = Main.layoutManager.findIndexForActor(menu.sourceActor);
        return monitor < 0 ? Main.layoutManager.primaryIndex : monitor;
    }

    /** @param {any} menu - a PopupMenu */
    #attachMenu(menu) {
        const panel = this.#attachBehind(menu.box, 'menu', 0, {
            monitorIndex: this.#menuMonitor(menu),
            style: MENU_STYLE,
            open: () => menu.isOpen,
        });
        if (!panel) return;
        menu.connectObject('open-state-changed', () => this.#syncFrames(), panel.actor);
        if (this.#darkGlass) this.#attachHover(menu, panel);
    }

    /**
     * A dark glass panel under the menu's hovered item, between the menu's
     * glass and its box. Items in submenus are the menu's active item too.
     *
     * @param {any} menu - a PopupMenu
     * @param {Panel} menuPanel
     */
    #attachHover(menu, menuPanel) {
        const setItem = this.#addItemPanel(menuPanel, menu.box, () => menu.isOpen);
        menu.connectObject(
            'active-changed',
            (_menu, next) => setItem?.(next),
            menuPanel.actor,
        );
    }

    /**
     * A dark glass panel just above an owner's glass, under one of its items,
     * whose theme background it replaces while there.
     *
     * @param {Panel} under - the owner's glass
     * @param {Clutter.Actor} source - a sibling of the panel, holding the items
     * @param {Panel['open']} open
     * @returns {((item: St.Widget | null) => void) | null} sets the item
     */
    #addItemPanel(under, source, open) {
        /** @type {St.Widget | null} */
        let item = null;
        /** @type {string | null} */
        let itemStyle = null;
        const panel = this.#addPanel(under.monitorIndex, {
            radius: (width, sx) => (item ? themeRadius(item) : 0) * sx,
            lit: () => false,
            shown: () => !!item?.mapped,
            restore: () => {},
            group: under.group,
            dark: true,
            open,
        });
        if (!panel) return null;
        panel.actor.add_constraint(new ItemBox(() => item, source));
        under.actor.get_parent()?.insert_child_above(panel.actor, under.actor);
        // Gone with the owner's glass: the item gets its own background back.
        panel.actor.connect('destroy', () => {
            if (item) item.style = itemStyle;
        });
        return next => {
            if (next === item) return;
            if (item) {
                item.style = itemStyle;
                item.disconnectObject(panel.actor);
            }
            item = next;
            itemStyle = item?.style ?? null;
            if (item) {
                item.style = `${itemStyle ?? ''}${TRANSPARENT}`;
                item.connectObject('destroy', () => (item = null), panel.actor);
            }
            panel.actor.queue_relayout();
        };
    }

    /**
     * The system menu's toggles and round buttons, not the slider buttons,
     * which have no background. A toggle with a menu is one panel, under
     * both halves.
     *
     * @param {any} menu - a PopupMenu
     * @param {WeakSet<object>} attached
     */
    #attachButtons(menu, attached) {
        const walk = (/** @type {Clutter.Actor} */ actor) => {
            if (!(actor instanceof QuickSettingsItem)) {
                for (const child of actor.get_children()) walk(child);
                return;
            }
            const item = /** @type {any} */ (actor);
            if (item.has_style_class_name('quick-settings-system-item')) {
                for (const child of item.get_children()) walk(child);
                return;
            }
            const withMenu = item.has_style_class_name('quick-toggle-has-menu');
            const round =
                item.has_style_class_name('icon-button') &&
                !item.has_style_class_name('flat');
            if (attached.has(item)) return;
            if (!withMenu && !round && !item.has_style_class_name('quick-toggle')) return;
            attached.add(item);
            const halves = withMenu ? item._box.get_children() : [item];
            this.#attachTile(item, 'menu', {
                when: 'unchecked',
                dark: true,
                styled: halves.filter(
                    (/** @type {St.Widget} */ w) =>
                        !w.has_style_class_name('quick-toggle-separator'),
                ),
                shape: halves[0],
                monitorIndex: this.#menuMonitor(menu),
                open: () => menu.isOpen,
            });
        };
        walk(menu.box);
    }

    /** @param {Panel['group']} group */
    #removePanels(group) {
        for (const panel of [...this.#panels]) {
            // A menu's hover panel goes with the menu's glass.
            if (panel.group !== group || !this.#panels.has(panel)) continue;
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
     * @param {any} icon - a FolderIcon, a dock button, a search result or a
     *   system menu button
     * @param {Panel['group']} group
     * @param {object} [options]
     * @param {'always' | 'hover' | 'selected' | 'unchecked'} [options.when] -
     *   glass always; only while hovered, the theme's other states stay; only
     *   while focused or selected by the keyboard, with no theme background
     *   at all; or while unchecked, a checked toggle keeps its theme colour
     * @param {boolean} [options.dark] - dark glass
     * @param {St.Widget[]} [options.styled] - whose theme background the
     *   panel replaces; the tile's
     * @param {St.Widget} [options.shape] - whose corners it has; the tile's
     * @param {number} [options.monitorIndex] - whose backdrop; the primary's
     * @param {Panel['open']} [options.open]
     */
    #attachTile(
        icon,
        group,
        {
            when = 'always',
            dark = false,
            styled = [icon],
            shape = icon,
            monitorIndex = Main.layoutManager.primaryIndex,
            open,
        } = {},
    ) {
        const styles = styled.map(widget => widget.style);
        const setTransparent = (/** @type {boolean} */ on) =>
            styled.forEach((widget, i) => {
                widget.style = on ? `${styles[i] ?? ''}${TRANSPARENT}` : styles[i];
            });
        const selected = () => icon.has_style_pseudo_class('selected');
        // A search result is selected by the keyboard.
        const focused = () => icon.has_style_pseudo_class('focus') || selected();
        const hovered = () =>
            icon.hover || icon.has_style_pseudo_class('drop') || selected();
        const shown = {
            always: undefined,
            hover: hovered,
            selected: focused,
            unchecked: () => !icon.checked,
        }[when];
        let unwrap = () => {};
        const panel = this.#addPanel(monitorIndex, {
            radius: (width, sx) => themeRadius(shape) * sx,
            lit: when === 'selected' ? focused : hovered,
            restore: () => {
                setTransparent(false);
                unwrap();
            },
            group,
            dark,
            shown,
            onShown:
                when === 'hover' || when === 'unchecked' ? setTransparent : undefined,
            open,
        });
        if (!panel) return;
        unwrap = wrapChild(icon, panel.actor);
        if (!panel.onShown) setTransparent(true);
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
     * @param {Pick<Panel, 'radius' | 'lit' | 'restore' | 'group' | 'shown' | 'onShown' | 'shade' | 'dark' | 'open'>} owner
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
            windows: null,
            // Hidden until its first update finds it shown.
            wasShown: !owner.shown,
            state: '',
        };
        if (owner.shown) actor.opacity = 0;
        this.#panels.add(panel);
        this.#addWindows(panel);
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
        // Hidden panels skip the geometry; a hover panel without an item has none.
        const shown = panel.shown?.() ?? true;
        if (shown !== panel.wasShown) {
            panel.wasShown = shown;
            panel.state = '';
            if (panel.shown) actor.opacity = shown ? 255 : 0;
            panel.onShown?.(shown);
        }
        if (!shown) return;

        const [width, height] = actor.get_size();
        const monitor = Main.layoutManager.monitors[panel.monitorIndex];
        if (!width || !height || !monitor || !actor.mapped) return;

        const box = actor.get_transformed_extents();
        const bx = box.get_x(),
            by = box.get_y();
        const sx = box.get_width() / width,
            sy = box.get_height() / height;
        // Glass follows the overview, also in the app grid where the shell
        // shows its workspaces square and flat. The dock, menus and switchers
        // are always glass.
        const progress = ALWAYS_GLASS.includes(panel.group)
            ? 1
            : Math.min(this.#overview.value, 1);
        const radius = panel.radius(width, sx, progress);
        const lit = panel.lit();
        // The state stays at 1 once the overview is hidden after startup.
        const overview = Main.overview.visible ? Math.min(this.#overview.value, 1) : 0;
        const windows = panel.windows ? 1 - overview : 0;

        const state = [bx, by, sx, sy, radius, progress, lit, windows].join();
        if (state === panel.state) return;
        panel.state = state;

        for (const layer of panel.layers) {
            layer.set_scale(1 / sx, 1 / sy);
            layer.set_translation((monitor.x - bx) / sx, (monitor.y - by) / sy, 0);
        }
        panel.frost.opacity = Math.round(255 * progress);
        if (panel.windows) this.#placeWindows(panel.windows, windows, bx, by, sx, sy);
        // Opaque windows cover the wallpaper: it needs no painting.
        for (const layer of panel.layers) layer.visible = windows < 1;
        panel.effect.setFloats({
            ...textureBox(bx, by, width * sx, height * sy),
            width: width * sx,
            height: height * sy,
            radius: Math.min(radius, (width * sx) / 2, (height * sy) / 2),
            tint:
                ((this.#tinted && !panel.dark ? this.#tint.tint : 0) +
                    (lit ? HOVER_TINT : 0)) *
                progress,
            edge: this.#tint.edge * progress,
            shade: (panel.dark ? DARK_SHADE : (panel.shade ?? 0)) * progress,
        });
    }

    /**
     * The clone shows the scene where it is on screen. The layer
     * reaches a blur radius past the panel, which clips it, so the blur
     * has no faded edge.
     *
     * @param {Windows} windows
     * @param {number} shown - 0 to 1
     * @param {number} bx - panel's stage position and scale
     * @param {number} by
     * @param {number} sx
     * @param {number} sy
     */
    #placeWindows({layer, clone}, shown, bx, by, sx, sy) {
        layer.visible = shown > 0;
        layer.opacity = Math.round(255 * shown);
        if (!shown) return;
        const [width, height] = layer.get_parent().get_size();
        const pad = this.#windowsRadius;
        layer.set_position(-pad, -pad);
        layer.set_size(width + 2 * pad, height + 2 * pad);
        clone.set_scale(1 / sx, 1 / sy);
        clone.set_translation(pad - bx / sx, pad - by / sy, 0);
    }

    destroy() {
        this.#signals.disconnectAll();
        this.#dockSignals.disconnectAll();
        this.#frameId = 0;
        this.#injections.clear();
        this.#folderInjections.clear();
        this.#searchInjections.clear();
        this.#menuInjections.clear();
        this.#switcherInjections.clear();
        for (const panel of [...this.#panels]) {
            if (!this.#panels.has(panel)) continue;
            panel.actor.destroy();
            panel.restore();
        }
        this.#panels.clear();
        this.#scene?.destroy();
        this.#scene = null;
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
