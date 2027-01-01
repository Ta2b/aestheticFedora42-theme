// The Rust companion: live wallpapers, readings, file search. One pipe, one line of JSON per message.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Delay, density, lastTouch, upload} from './widgets.js';

const DRIVERS = '/usr/share/vulkan/icd.d', MAX_SHEETS = 32;
const exists = f => GLib.file_test(f, GLib.FileTest.EXISTS);

export class Engine extends EventEmitter {
    constructor(folder, assets, state) {
        super();
        this.program = `${folder}/aesthetic-engine`; this.assets = assets; this.state = state;
        this.windows = new Set(); this.requests = new Map(); this.sheets = new Map(); this.no = 0; this.crashes = 0;
        this.retry = new Delay(() => this.launch());
        global.display.connectObject('window-created', (_, w) => this.adopt(w), this);
        Main.layoutManager.connectObject('monitors-changed', () => { for (const w of this.windows) this.place(w); }, this);
        this.e = [state.connect('wallpaper', () => this.wallpaper()), state.connect('animated', () => this.send({o: 'animated', v: state.animated}))];
        this.launch();
    }
    destroy() {
        this.ended = true; this.retry.stop();
        for (const i of this.e) this.state.disconnect(i);
        global.display.disconnectObject(this); Main.layoutManager.disconnectObject(this);
        for (const w of this.windows) w.disconnectObject(this);
        this.stop?.cancel(); try { this.stdin?.close(null); } catch { this.p?.force_exit(); } // closed pipe: the program removes its windows and stops
        this.windows.clear(); this.disconnectAll();
    }
    /** The NVIDIA card draws if there is one; otherwise the display's own GPU, at 30 frames per second. */
    launch() {
        if (this.ended || !exists(this.program)) return;
        const l = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE});
        l.setenv('AESTHETIC_ASSETS', this.assets, true);
        const nvidia = `${DRIVERS}/nvidia_icd.x86_64.json`;
        if (exists(nvidia) && exists('/proc/driver/nvidia/version') && this.crashes < 2) l.setenv('VK_DRIVER_FILES', nvidia, true);
        else {
            l.setenv('AESTHETIC_FPS', '30', true);
            const d = exists(DRIVERS) ? [...Gio.File.new_for_path(DRIVERS).enumerate_children('standard::name', 0, null)].map(i => i.get_name()).filter(n => /^(intel|radeon).*x86_64/.test(n)) : [];
            if (d.length) l.setenv('VK_DRIVER_FILES', d.map(n => `${DRIVERS}/${n}`).join(':'), true);
        }
        this.stop = new Gio.Cancellable();
        try { this.client = Meta.WaylandClient.new_subprocess(global.context, l, [this.program]); } catch (e) { logError(e, 'Aesthetic: live wallpapers'); return; }
        const p = this.p = this.client.get_subprocess();
        this.stdin = p.get_stdin_pipe(); this.startedAt = GLib.get_monotonic_time();
        this.listen(new Gio.DataInputStream({base_stream: p.get_stdout_pipe(), close_base_stream: true}), this.stop);
        p.wait_async(this.stop, (_, r) => {
            try { p.wait_finish(r); } catch { return; }
            if (this.ended || p !== this.p) return;
            this.p = this.stdin = null; this.windows.clear();
            this.crashes = GLib.get_monotonic_time() - this.startedAt > 60e6 ? 1 : this.crashes + 1;
            console.warn(`Aesthetic: the wallpaper program has stopped (${this.crashes})`);
            if (this.crashes < 5) this.retry.after(500 * 2 ** this.crashes);
        });
        this.send({o: 'animated', v: this.state.animated}); this.wallpaper(.5, .5);
        if (this.pause) this.send({o: 'pause', v: true});
    }
    send(o) { try { this.stdin?.write_all(new TextEncoder().encode(`${JSON.stringify(o)}\n`), null); } catch { /* the program has just stopped: it will be started again */ } }
    wallpaper(x = lastTouch.x, y = lastTouch.y) { this.send({o: 'wallpaper', id: this.state.wallpaper, x, y}); }
    setPaused(v) { if (v !== this.pause) { this.pause = v; this.send({o: 'pause', v}); } }
    /** Asks a question and returns the answer. */
    ask(o) { if (!this.p) return Promise.resolve(null); const n = ++this.no; return new Promise(f => { this.requests.set(n, f); this.send({...o, n}); }); }
    /** Wallpaper thumbnails in a single image: cells [wallpaper, x, y, width, height]. The returned image fills in as soon as it is ready, then stays on the graphics card. */
    images(cells, l, h, radius) {
        const e = density(), w = Math.ceil(l * e - 1e-3), k = Math.ceil(h * e - 1e-3), c = cells.map(([id, ...v]) => [id, ...v.map(x => x * e)]), key = JSON.stringify([w, k, radius, c]);
        let i = this.sheets.get(key);
        if (i) { this.sheets.delete(key); this.sheets.set(key, i); } else {
            if (this.sheets.size >= MAX_SHEETS) this.sheets.delete(this.sheets.keys().next().value);
            this.sheets.set(key, i = St.ImageContent.new_with_preferred_size(l, h));
            this.ask({o: 'images', w, h: k, r: radius * e, c}).then(f => {
                if (!f || this.ended) { this.sheets.delete(key); return; } // the companion is not there: ask again next time it opens
                try { upload(i, GLib.MappedFile.new(f, false).get_bytes(), w, k); } catch (e) { logError(e, 'Aesthetic: thumbnails'); } GLib.unlink(f);
            });
        }
        return i;
    }
    async listen(stream, stop) {
        for (;;) {
            let l;
            try { l = await new Promise((ok, no) => stream.read_line_async(GLib.PRIORITY_DEFAULT, stop, (f, r) => { try { ok(f.read_line_finish_utf8(r)[0]); } catch (e) { no(e); } })); } catch { break; }
            if (l === null) break;
            try {
                const m = JSON.parse(l);
                if (m.n) { this.requests.get(m.n)?.(m.r); this.requests.delete(m.n); } else if (m.readings) { this.state.m = m.readings; this.state.emit('readings'); } else if (m.click) this.emit('click', m.click);
            } catch (e) { logError(e, 'Aesthetic'); }
        }
        for (const f of this.requests.values()) f(null);
        this.requests.clear();
    }

    // ---- the wallpaper window becomes the background: below everything, on every workspace, absent from the lists ----
    adopt(w) {
        if (!this.client || !this.p || !this.client.owns_window(w)) return;
        w.set_type(Meta.WindowType.DESKTOP); w.hide_from_window_list(); w.stick();
        this.windows.add(w);
        w.connectObject('notify::title', () => this.place(w), 'unmanaged', () => { this.windows.delete(w); this.emit('windows'); }, this);
        w.get_compositor_private()?.connectObject('first-frame', () => this.emit('image'), this);
        this.place(w); this.emit('windows');
    }
    place(w) {
        const c = /^wallpaper:(.+)$/.exec(w.title ?? '')?.[1], i = c ? global.backend.get_monitor_manager().get_monitor_for_connector(c) : -1, m = Main.layoutManager.monitors[i < 0 ? Main.layoutManager.primaryIndex : i];
        if (m) { w.monitorIndex = m.index; w.move_frame(true, m.x, m.y); }
    }
    actor(monitorIndex) { for (const w of this.windows) if (w.monitorIndex === monitorIndex) return w.get_compositor_private(); return null; }
}
