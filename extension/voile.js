// En attendant la première image du fond animé, le même fond, immobile : l'ancien ne réapparaît ni à l'ouverture de session, ni au déverrouillage.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Attente, couleur, glisse} from './pieces.js';

export class Voile {
    /** Pendant l'ouverture de session, il passe aussi devant la vue d'ensemble que GNOME a déjà commencé à montrer. */
    constructor({fiche, fond}, sous) {
        const lm = Main.layoutManager, cache = St.TextureCache.get_default();
        this.fiche = fiche;
        this.acteurs = lm.monitors.map(() => {
            const a = new Clutter.Actor({clip_to_allocation: true, background_color: couleur('#111111'), offscreen_redirect: Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY}); // il s'efface d'un bloc
            fiche.plans.forEach((_, i) => {
                const boite = new Clutter.Actor(), c = cache.load_file_async(Gio.File.new_for_path(`${fiche.dossier}/fonds/${fond}/${i}.webp`), -1, -1, 1, 1);
                c.add_constraint(new Clutter.BindConstraint({source: boite, coordinate: Clutter.BindCoordinate.SIZE})); // une fois chargée, l'image reprendrait sa taille d'origine
                boite.add_child(c); a.add_child(boite);
            });
            if (sous) lm.uiGroup.insert_child_below(a, sous); else lm._backgroundGroup.add_child(a);
            return a;
        });
        this.place();
        this.secours = new Attente(() => this.leve(300)); this.secours.dans(6000); // le fond animé n'est pas venu : on rend la main
    }
    /** Même cadrage que le fond animé : l'image couvre l'écran, un peu agrandie. */
    place() {
        const {plans, zoom = 1.05} = this.fiche;
        this.acteurs.forEach((a, n) => {
            const m = Main.layoutManager.monitors[n]; if (!m) { a.hide(); return; }
            a.set_position(m.x, m.y); a.set_size(m.width, m.height);
            const e = Math.max(m.width / 16, m.height / 9) * zoom, l = 16 * e, h = 9 * e, x0 = (m.width - l) / 2, y0 = (m.height - h) / 2;
            a.get_children().forEach((b, i) => { const [x, y, w, k] = plans[i]; b.set_position(x0 + x * l, y0 + y * h); b.set_size(w * l, k * h); });
        });
    }
    leve(ms) { this.secours.stop(); for (const a of this.acteurs.splice(0)) if (ms) glisse(a, {opacity: 0}, ms, undefined, {onStopped: () => a.destroy()}); else a.destroy(); }
}
