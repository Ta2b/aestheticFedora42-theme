// Until the first frame of the live wallpaper, the same wallpaper, still: the old one never shows up again, neither when the session opens nor on unlock.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {animate, color, Delay} from './widgets.js';

export class Veil {
    /** While a session opens, it also goes in front of the overview that GNOME has already started to show. */
    constructor({details, wallpaper}, below) {
        const lm = Main.layoutManager, textures = St.TextureCache.get_default();
        this.details = details;
        this.actors = lm.monitors.map(() => {
            const a = new Clutter.Actor({clip_to_allocation: true, background_color: color('#111111'), offscreen_redirect: Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY}); // it fades out as one block
            details.layers.forEach((_, i) => {
                const box = new Clutter.Actor(), c = textures.load_file_async(Gio.File.new_for_path(`${details.folder}/wallpapers/${wallpaper}/${i}.webp`), -1, -1, 1, 1);
                c.add_constraint(new Clutter.BindConstraint({source: box, coordinate: Clutter.BindCoordinate.SIZE})); // once loaded, the image would go back to its original size
                box.add_child(c); a.add_child(box);
            });
            if (below) lm.uiGroup.insert_child_below(a, below); else lm._backgroundGroup.add_child(a);
            return a;
        });
        this.place();
        this.fallback = new Delay(() => this.lift(300)); this.fallback.after(6000); // the live wallpaper never came: get out of the way
    }
    /** Same framing as the live wallpaper: the image covers the screen, slightly enlarged. */
    place() {
        const {layers, zoom = 1.05} = this.details;
        this.actors.forEach((a, n) => {
            const m = Main.layoutManager.monitors[n]; if (!m) { a.hide(); return; }
            a.set_position(m.x, m.y); a.set_size(m.width, m.height);
            const e = Math.max(m.width / 16, m.height / 9) * zoom, l = 16 * e, h = 9 * e, x0 = (m.width - l) / 2, y0 = (m.height - h) / 2;
            a.get_children().forEach((b, i) => { const [x, y, w, k] = layers[i]; b.set_position(x0 + x * l, y0 + y * h); b.set_size(w * l, k * h); });
        });
    }
    lift(ms) { this.fallback.stop(); for (const a of this.actors.splice(0)) if (ms) animate(a, {opacity: 0}, ms, undefined, {onStopped: () => a.destroy()}); else a.destroy(); }
}
