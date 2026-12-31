// The room left for windows, workspace by workspace. A maximized window gets its final size at once: it does not stop below the top bar first, to jump once the bar is gone.
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SOLID} from './taskbar.js';
import {Delay} from './widgets.js';

const {TOP, BOTTOM, LEFT, RIGHT} = Meta.Side;

export class Room {
    constructor(state) {
        this.state = state; this.others = []; this.applied = new WeakMap(); this.idles = new Set();
        this.leaving = new Delay(() => this.sync());
        // GNOME gives every workspace the same room: ours is added on the way
        const self = this; this.inj = new InjectionManager();
        this.inj.overrideMethod(Meta.Workspace.prototype, 'set_builtin_struts', original => function (l) {
            self.raw = original; const max = self.isMaximized(this); self.others = l; self.applied.set(this, self.key(max));
            original.call(this, [...l, ...self.struts(max)]);
        });
        global.window_manager.connectObject('unminimize', (_, a) => this.aim(a), this);
        global.workspace_manager.connectObject('active-workspace-changed', m => this.check(m.get_active_workspace()), this);
        Main.layoutManager._queueUpdateRegions();
    }
    key(max) { const {x, y, width, height} = Main.layoutManager.primaryMonitor ?? {}; return `${x},${y},${width},${height},${this.state.pos},${max}`; }
    struts(max) {
        const m = Main.layoutManager.primaryMonitor, {pos} = this.state; if (!m) return [];
        const {x, y, width: W, height: H} = m, [near, far, top] = max ? [SOLID, 0, 0] : [58, 7, 46], [b, l, r] = ['bottom', 'left', 'right'].map(p => p === pos ? near : far);
        return [[TOP, x, y, W, top], [BOTTOM, x, y + H - b, W, b], [LEFT, x, y, l, H], [RIGHT, x + W - r, y, r, H]].filter(s => s[3] && s[4]).map(([side, x, y, width, height]) => new Meta.Strut({side, rect: new Mtk.Rectangle({x, y, width, height})}));
    }
    maximized(ws) { return ws.list_windows().filter(w => w.is_maximized() && !w.minimized && w.get_monitor() === Main.layoutManager.primaryIndex && w.window_type !== Meta.WindowType.DESKTOP); }
    isMaximized(ws) { return this.leaving.id && this.applied.get(ws) === this.key(true) || this.maximized(ws).length > 0; }
    sync() {
        const m = global.workspace_manager;
        for (let i = 0; i < m.n_workspaces; ++i) {
            const ws = m.get_workspace_by_index(i); if (this.applied.get(ws) === this.key(this.isMaximized(ws))) continue;
            ws.set_builtin_struts(this.others);
        }
    }
    /** GNOME holds the windows of every workspace back with the bars of the one on screen. When you get there, the maximized ones are measured again if needed.
        The room is emptied then given back for that: moving the window from here would make GNOME forget the size it had before. */
    check(ws) { if (this.raw && this.maximized(ws).some(w => !w.get_work_area_current_monitor().equal(w.get_frame_rect()))) { this.raw.call(ws, []); ws.set_builtin_struts(this.others); } }

    follow(w) {
        w.connectObject('notify::maximized-horizontally', () => this.resized(w), 'notify::maximized-vertically', () => this.resized(w), 'notify::minimized', () => {
            if (w.minimized && w.is_maximized()) this.leaving.after(450); // it keeps its size while it flies away
            this.sync();
        }, this);
    }
    resized(w) {
        if (w.get_frame_rect().width) return this.sync(); // GNOME has not computed the new size yet: it will be the right one
        // a window that is only being created: GNOME is in the middle of placing it, and must not have its measurements changed now
        const id = GLib.idle_add(GLib.PRIORITY_HIGH, () => { this.idles.delete(id); this.sync(); return GLib.SOURCE_REMOVE; });
        this.idles.add(id);
    }
    /** A window coming back from the taskbar: GNOME sends it where it was, we send it where it will be. */
    aim(a) {
        const w = a.meta_window; if (!w?.is_maximized()) return;
        const r = w.get_work_area_current_monitor(), f = w.get_frame_rect(), b = w.get_buffer_rect();
        a.get_transition('x')?.set_to(r.x + b.x - f.x); a.get_transition('y')?.set_to(r.y + b.y - f.y);
    }
    destroy() {
        this.leaving.stop(); for (const i of this.idles) GLib.source_remove(i);
        this.inj.clear(); global.window_manager.disconnectObject(this); global.workspace_manager.disconnectObject(this);
        for (const a of global.get_window_actors()) a.meta_window?.disconnectObject(this);
        Main.layoutManager._queueUpdateRegions();
    }
}
