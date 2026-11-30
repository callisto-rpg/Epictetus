// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Parts adapted from Hide Top Bar (hidetopbar@mathieu.bidon.ca),
// panelVisibilityManager.js, Copyright 2020 Thomas Vogt, GPL-3.0-or-later,
// https://gitlab.gnome.org/tuxor1337/hidetopbar :
// dropping the panel strut (and keeping it dropped while the screen is
// locked), padding the overview search entry, pausing unredirection while
// the panel is shown, and revealing the panel before Super+S / Super+V open
// their menu. See CREDITS.md.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../../core/signalTracker.js';

/** Duration of a full slide in or out, in ms. */
const SLIDE_TIME = 250;
const MIN_SLIDE_TIME = 100;

const STYLE_CLASS = 'epictetus-topbar';
const PEEK_STYLE_CLASS = 'epictetus-topbar-peek';

/**
 * Owns the top bar's position: hidden above the primary monitor on the
 * desktop, revealed on demand (with a black background) and hidden again
 * after a delay, and uncovered by the shrinking workspace when the overview
 * opens.
 *
 * The panel is moved with `translation_y` only, so LayoutManager can keep
 * managing its position, size and fullscreen visibility.
 */
export class PanelController {
    #panelBox = Main.layoutManager.panelBox;
    #signals = new SignalTracker();
    /** Waits for the pointer to leave the panel or a panel menu to close. */
    #holdSignals = new SignalTracker();
    /** One-shot frame callback used to open a menu after a reveal. */
    #frameSignals = new SignalTracker();
    #injections = new InjectionManager();
    #ready = false;
    /** Desktop reveal: 0 hidden, 1 shown. */
    #progress = 0;
    #inOverview = false;
    #clipToWorkspaces = false;
    #waitingForLeave = false;
    #unredirectDisabled = false;
    #hideDelay;
    #hideTimeoutId = 0;
    /** @type {import('@girs/st-18').default.Bin | null} */
    #searchEntryBin = null;
    /** @type {string | null} */
    #searchEntryStyle = null;
    /** @type {import('@girs/clutter-18').default.Actor | null} */
    #workspacesDisplay = null;

    /** @param {number} hideDelay - seconds a revealed panel stays */
    constructor(hideDelay) {
        this.#hideDelay = hideDelay;
    }

    start() {
        if (!Main.layoutManager._startingUp) {
            this.#setup();
            return;
        }
        // The startup animation slides the panel in; take over afterwards.
        const id = this.#signals.connect(Main.layoutManager, 'startup-complete', () => {
            this.#signals.disconnect(id);
            this.#setup();
        });
    }

    destroy() {
        this.#signals.disconnectAll();
        this.#holdSignals.disconnectAll();
        this.#frameSignals.disconnectAll();
        this.#cancelHide();
        if (!this.#ready) return;
        this.#ready = false;

        this.#injections.clear();
        const box = this.#panelBox;
        box.remove_transition('translation-y');
        box.remove_clip();
        box.translation_y = 0;
        this.#setPeek(false);
        Main.panel.remove_style_class_name(STYLE_CLASS);
        this.#searchEntryBin?.set_style(this.#searchEntryStyle);
        // The shell disables extensions while the screen is locked. Giving
        // the strut back then would shrink the work area and push windows
        // down until the next unlock.
        this.#setStrut(Main.sessionMode.currentMode !== 'unlock-dialog');
    }

    /** @param {number} seconds */
    set hideDelay(seconds) {
        this.#hideDelay = seconds;
    }

    /** Whether the panel can be revealed right now (desktop, not starting up). */
    get canReveal() {
        return this.#ready && !this.#inOverview;
    }

    /** Whether the panel is shown (or showing) on the desktop. */
    get revealed() {
        return this.canReveal && this.#progress > 0;
    }

    /**
     * Stop any slide and auto-hide so a gesture can drive the panel.
     *
     * @returns {number} the current reveal progress, 0 to 1
     */
    beginDrag() {
        this.#stopWaiting();
        this.#panelBox.remove_transition('translation-y');
        this.#progress = this.#currentProgress(0);
        return this.#progress;
    }

    /** @param {number} progress - 0 hidden to 1 shown, follows the finger */
    drag(progress) {
        this.#setProgress(Math.clamp(progress, 0, 1));
    }

    /** Slide the panel in, then hide it after the delay. */
    reveal() {
        if (!this.canReveal) return;
        this.#slideTo(1);
        this.#scheduleHide();
    }

    conceal() {
        if (!this.canReveal) return;
        this.#stopWaiting();
        this.#slideTo(0);
    }

    toggle() {
        if (this.#progress === 1) this.conceal();
        else this.reveal();
    }

    openQuickSettings() {
        if (!Main.panel.statusArea.quickSettings?.menu.isOpen)
            Main.panel.toggleQuickSettings();
    }

    #setup() {
        const {overview, panel} = Main;
        this.#setStrut(false);
        panel.add_style_class_name(STYLE_CLASS);

        const controls = overview._overview?.controls;
        this.#searchEntryBin = controls?._searchEntryBin ?? null;
        this.#searchEntryStyle = this.#searchEntryBin?.get_style() ?? null;
        this.#workspacesDisplay = controls?._workspacesDisplay ?? null;

        this.#signals.connect(overview, 'showing', () => this.#onOverviewShowing());
        this.#signals.connect(overview, 'shown', () => this.#stopClipping());
        this.#signals.connect(overview, 'hiding', () => this.#startClipping());
        this.#signals.connect(overview, 'hidden', () => this.#onOverviewHidden());
        this.#signals.connect(this.#panelBox, 'notify::height', () =>
            this.#onPanelHeightChanged(),
        );
        this.#signals.connect(panel, 'leave-event', () => this.#onPanelLeft());
        if (this.#workspacesDisplay) {
            this.#signals.connect(this.#workspacesDisplay, 'notify::allocation', () =>
                this.#updateClip(),
            );
        }

        // Main.panel is the only Panel, so patching its prototype is enough.
        const proto = Object.getPrototypeOf(panel);
        for (const name of ['toggleQuickSettings', 'toggleCalendar']) {
            this.#injections.overrideMethod(
                proto,
                name,
                original =>
                    (...args) =>
                        this.#openPanelMenu(() => original.apply(panel, args)),
            );
        }

        this.#updateSearchEntryPadding();
        this.#inOverview = overview.visible;
        this.#ready = true;
        if (this.#inOverview) this.#panelBox.translation_y = 0;
        else this.#setProgress(0);
    }

    /** @param {boolean} affectsStruts */
    #setStrut(affectsStruts) {
        Main.layoutManager.untrackChrome(this.#panelBox);
        Main.layoutManager.trackChrome(this.#panelBox, {
            affectsStruts,
            trackFullscreen: true,
        });
    }

    /**
     * @param {number} fallback - returned when the panel has no height yet
     * @returns {number}
     */
    #currentProgress(fallback) {
        const {height, translation_y: y} = this.#panelBox;
        return height > 0 ? Math.clamp(1 + y / height, 0, 1) : fallback;
    }

    /** @param {number} progress */
    #setProgress(progress) {
        this.#progress = progress;
        this.#panelBox.translation_y = -this.#panelBox.height * (1 - progress);
        this.#setPeek(progress > 0);
        Main.layoutManager._queueUpdateRegions();
    }

    /** @param {number} target - 0 or 1 */
    #slideTo(target) {
        const box = this.#panelBox;
        box.remove_transition('translation-y');
        const distance = Math.abs(target - this.#currentProgress(target));
        this.#progress = target;
        if (target > 0) this.#setPeek(true);
        box.ease({
            translation_y: -box.height * (1 - target),
            duration: Math.max(MIN_SLIDE_TIME, SLIDE_TIME * distance),
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                if (target === 0) this.#setPeek(false);
                Main.layoutManager._queueUpdateRegions();
            },
        });
    }

    /**
     * Black background while shown on the desktop. A maximized window covers
     * the whole monitor once the strut is gone, so unredirection (direct
     * scanout) must pause or the panel would not be painted over it.
     *
     * @param {boolean} on
     */
    #setPeek(on) {
        if (on) Main.panel.add_style_class_name(PEEK_STYLE_CLASS);
        else Main.panel.remove_style_class_name(PEEK_STYLE_CLASS);

        if (on === this.#unredirectDisabled) return;
        if (on) global.compositor.disable_unredirect();
        else global.compositor.enable_unredirect();
        this.#unredirectDisabled = on;
    }

    /**
     * Run a panel menu toggle (Super+S, Super+V, the long swipe). A hidden
     * panel is shown first; the menu opens on the next frame that paints the
     * panel, so the pointer pick sees the panel before the menu grab starts.
     *
     * @param {() => void} toggleMenu
     */
    #openPanelMenu(toggleMenu) {
        const box = this.#panelBox;
        const shown = this.#progress === 1 && !box.get_transition('translation-y');
        if (!this.canReveal || shown || !box.visible) {
            toggleMenu();
            if (this.revealed) this.#scheduleHide();
            return;
        }

        this.#stopWaiting();
        box.remove_transition('translation-y');
        this.#setProgress(1);
        this.#frameSignals.connect(global.stage, 'after-update', (_stage, view) => {
            if (!box.peek_stage_views().includes(view)) return;
            this.#frameSignals.disconnectAll();
            toggleMenu();
            this.#scheduleHide();
        });
    }

    #scheduleHide() {
        this.#cancelHide();
        this.#hideTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            Math.round(this.#hideDelay * 1000),
            () => {
                this.#hideTimeoutId = 0;
                this.#hideWhenIdle();
                return GLib.SOURCE_REMOVE;
            },
        );
    }

    #cancelHide() {
        if (this.#hideTimeoutId) GLib.Source.remove(this.#hideTimeoutId);
        this.#hideTimeoutId = 0;
    }

    #stopWaiting() {
        this.#cancelHide();
        this.#holdSignals.disconnectAll();
        this.#frameSignals.disconnectAll();
        this.#waitingForLeave = false;
    }

    /** Hide now, unless a panel menu is open or the pointer is on the panel. */
    #hideWhenIdle() {
        if (!this.revealed) return;

        const menu = Main.panel.menuManager.activeMenu;
        if (menu) {
            this.#holdSignals.connect(menu, 'open-state-changed', (_menu, open) => {
                if (open) return;
                this.#holdSignals.disconnectAll();
                this.#scheduleHide();
            });
            return;
        }
        if (this.#pointerOnPanel()) {
            this.#waitingForLeave = true;
            return;
        }
        this.conceal();
    }

    #onPanelLeft() {
        if (this.#waitingForLeave && !this.#pointerOnPanel()) {
            this.#waitingForLeave = false;
            this.#scheduleHide();
        }
        return Clutter.EVENT_PROPAGATE;
    }

    /** @returns {boolean} */
    #pointerOnPanel() {
        const [x, y] = global.get_pointer();
        const [px, py] = this.#panelBox.get_transformed_position();
        const [width, height] = this.#panelBox.get_transformed_size();
        return x >= px && x < px + width && y >= py && y < py + height;
    }

    #onOverviewShowing() {
        this.#stopWaiting();
        const box = this.#panelBox;
        box.remove_transition('translation-y');
        // A hidden panel gets uncovered by the shrinking workspace; one that
        // is already showing just stays.
        const hidden = this.#currentProgress(0) === 0;
        this.#inOverview = true;
        this.#progress = 0;
        this.#setPeek(false);
        box.translation_y = 0;
        if (hidden) this.#startClipping();
        Main.layoutManager._queueUpdateRegions();
    }

    #onOverviewHidden() {
        this.#stopClipping();
        this.#inOverview = false;
        this.#setProgress(0);
    }

    #startClipping() {
        this.#clipToWorkspaces = true;
        this.#updateClip();
    }

    #stopClipping() {
        this.#clipToWorkspaces = false;
        this.#panelBox.remove_clip();
    }

    /**
     * Show only the part of the panel above the workspaces, so the panel
     * looks like it lies under the desktop as it shrinks into the overview.
     */
    #updateClip() {
        if (!this.#clipToWorkspaces) return;
        const box = this.#panelBox;
        let visible = box.height;
        if (this.#workspacesDisplay) {
            const [, top] = this.#workspacesDisplay.get_transformed_position();
            const [, panelTop] = box.get_transformed_position();
            visible = Math.clamp(top - panelTop, 0, box.height);
        }
        box.set_clip(0, 0, box.width, visible);
    }

    #onPanelHeightChanged() {
        this.#updateSearchEntryPadding();
        if (!this.#inOverview && !this.#panelBox.get_transition('translation-y'))
            this.#setProgress(this.#progress);
    }

    /** Keep the overview's search entry clear of the panel, which no longer has a strut. */
    #updateSearchEntryPadding() {
        const style = `${this.#searchEntryStyle ?? ''} padding-top: ${this.#panelBox.height}px;`;
        this.#searchEntryBin?.set_style(style.trim());
    }
}
