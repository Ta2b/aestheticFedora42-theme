// "Go to the desktop": minimizes every window, then brings them back as they were. GNOME has this too, but gives extensions no way to call it.
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {animate, SMOOTH} from './widgets.js';

const MOVABLE = [Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG, Meta.WindowType.UTILITY];
const actor = w => w.get_compositor_private();
const here = w => w.located_on_workspace(global.workspace_manager.get_active_workspace());

export class ShowDesktop {
    constructor() { this.aside = []; this.busy = false; }
    /** What can be set aside on this workspace, from the lowest to the highest. Dialogs follow the window they belong to. */
    get windows() {
        const l = global.workspace_manager.get_active_workspace().list_windows();
        return global.display.sort_windows_by_stacking(l.filter(w => !w.minimized && MOVABLE.includes(w.window_type) && !w.get_transient_for()));
    }
    /** Each workspace has its own. */
    get waiting() { return this.aside.filter(w => w.minimized && actor(w) && here(w)); }
    get useful() { return this.waiting.length > 0 || this.windows.length > 0; }
    toggle() {
        if (this.busy) return;
        const l = this.windows;
        if (l.length) this.hide(l); else this.bringBack(this.waiting);
    }
    /** All together in one short fade: with GNOME's own effect, each window would fly away on its own. */
    hide(l) {
        this.aside = [...this.aside.filter(w => actor(w) && !here(w)), ...l]; this.busy = true; let left = l.length;
        for (const w of l) {
            const a = actor(w), end = () => { if (actor(w)) { Main.wm.skipNextEffect(a); w.minimize(); a.opacity = 255; } if (!--left) this.busy = false; };
            animate(a, {opacity: 0}, 130, SMOOTH, {onStopped: end});
        }
    }
    bringBack(l) {
        this.aside = this.aside.filter(w => !l.includes(w));
        for (const w of l) { const a = actor(w); Main.wm.skipNextEffect(a); a.opacity = 0; w.unminimize(); animate(a, {opacity: 255}, 180, SMOOTH, {onStopped: () => { a.opacity = 255; }}); }
        l.at(-1)?.activate(global.get_current_time());
    }
}
