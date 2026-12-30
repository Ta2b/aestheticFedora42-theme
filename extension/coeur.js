// Le compagnon en Rust : fonds animés, mesures, recherche de fichiers. Un tuyau, une ligne de JSON par message.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Attente, emplit, finesse, touche} from './pieces.js';

const CARTES = '/usr/share/vulkan/icd.d';
const existe = f => GLib.file_test(f, GLib.FileTest.EXISTS);

export class Coeur extends EventEmitter {
    constructor(dossier, donnees, etat) {
        super();
        this.programme = `${dossier}/bureau-coeur`; this.donnees = donnees; this.etat = etat;
        this.fenetres = new Set(); this.demandes = new Map(); this.planches = new Map(); this.no = 0; this.chutes = 0;
        this.reprise = new Attente(() => this.lance());
        global.display.connectObject('window-created', (_, w) => this.adopte(w), this);
        Main.layoutManager.connectObject('monitors-changed', () => { for (const w of this.fenetres) this.place(w); }, this);
        this.e = [etat.connect('fond', () => this.fond()), etat.connect('anime', () => this.dis({o: 'anime', v: etat.anime}))];
        this.lance();
    }
    detruit() {
        this.fin = true; this.reprise.stop();
        for (const i of this.e) this.etat.disconnect(i);
        global.display.disconnectObject(this); Main.layoutManager.disconnectObject(this);
        for (const w of this.fenetres) w.disconnectObject(this);
        this.stop?.cancel(); try { this.entree?.close(null); } catch { this.p?.force_exit(); } // tuyau fermé : le programme retire ses fenêtres et s'arrête
        this.fenetres.clear(); this.disconnectAll();
    }
    /** La carte NVIDIA dessine si elle est là ; sinon la puce de l'écran, à 30 images par seconde. */
    lance() {
        if (this.fin || !existe(this.programme)) return;
        const l = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE});
        l.setenv('BUREAU_DONNEES', this.donnees, true);
        const nvidia = `${CARTES}/nvidia_icd.x86_64.json`;
        if (existe(nvidia) && existe('/proc/driver/nvidia/version') && this.chutes < 2) l.setenv('VK_DRIVER_FILES', nvidia, true);
        else {
            l.setenv('BUREAU_IPS', '30', true);
            const d = existe(CARTES) ? [...Gio.File.new_for_path(CARTES).enumerate_children('standard::name', 0, null)].map(i => i.get_name()).filter(n => /^(intel|radeon).*x86_64/.test(n)) : [];
            if (d.length) l.setenv('VK_DRIVER_FILES', d.map(n => `${CARTES}/${n}`).join(':'), true);
        }
        this.stop = new Gio.Cancellable();
        try { this.client = Meta.WaylandClient.new_subprocess(global.context, l, [this.programme]); } catch (e) { logError(e, 'Bureau : fonds animés'); return; }
        const p = this.p = this.client.get_subprocess();
        this.entree = p.get_stdin_pipe(); this.depart = GLib.get_monotonic_time();
        this.ecoute(new Gio.DataInputStream({base_stream: p.get_stdout_pipe(), close_base_stream: true}), this.stop);
        p.wait_async(this.stop, (_, r) => {
            try { p.wait_finish(r); } catch { return; }
            if (this.fin || p !== this.p) return;
            this.p = this.entree = null; this.fenetres.clear();
            this.chutes = GLib.get_monotonic_time() - this.depart > 60e6 ? 1 : this.chutes + 1;
            console.warn(`Bureau : le programme des fonds s'est arrêté (${this.chutes})`);
            if (this.chutes < 5) this.reprise.dans(500 * 2 ** this.chutes);
        });
        this.dis({o: 'anime', v: this.etat.anime}); this.fond(.5, .5);
        if (this.pause) this.dis({o: 'pause', v: true});
    }
    dis(o) { try { this.entree?.write_all(new TextEncoder().encode(`${JSON.stringify(o)}\n`), null); } catch { /* le programme vient de s'arrêter : il sera relancé */ } }
    fond(x = touche.x, y = touche.y) { this.dis({o: 'fond', id: this.etat.fond, x, y}); }
    met(v) { if (v !== this.pause) { this.pause = v; this.dis({o: 'pause', v}); } }
    /** Pose une question et rend la réponse. */
    demande(o) { if (!this.p) return Promise.resolve(null); const n = ++this.no; return new Promise(f => { this.demandes.set(n, f); this.dis({...o, n}); }); }
    /** Vignettes de fonds d'un seul tenant : cases [fond, x, y, largeur, hauteur]. L'image rendue se remplit dès qu'elle est prête, puis reste sur la carte graphique. */
    images(cases, l, h, rayon) {
        const e = finesse(), w = Math.ceil(l * e - 1e-3), k = Math.ceil(h * e - 1e-3), c = cases.map(([id, ...v]) => [id, ...v.map(x => x * e)]), cle = JSON.stringify([w, k, rayon, c]);
        let i = this.planches.get(cle);
        if (!i) {
            this.planches.set(cle, i = St.ImageContent.new_with_preferred_size(l, h));
            this.demande({o: 'images', w, h: k, r: rayon * e, c}).then(f => {
                if (!f || this.fin) { this.planches.delete(cle); return; } // le compagnon n'est pas là : on redemandera à la prochaine ouverture
                try { emplit(i, GLib.MappedFile.new(f, false).get_bytes(), w, k); } catch (e) { logError(e, 'Bureau : vignettes'); } GLib.unlink(f);
            });
        }
        return i;
    }
    async ecoute(flux, stop) {
        for (;;) {
            let l;
            try { l = await new Promise((ok, non) => flux.read_line_async(GLib.PRIORITY_DEFAULT, stop, (f, r) => { try { ok(f.read_line_finish_utf8(r)[0]); } catch (e) { non(e); } })); } catch { break; }
            if (l === null) break;
            try {
                const m = JSON.parse(l);
                if (m.n) { this.demandes.get(m.n)?.(m.r); this.demandes.delete(m.n); } else if (m.mesures) { this.etat.m = m.mesures; this.etat.emit('mesures'); } else if (m.clic) this.emit('clic', m.clic);
            } catch (e) { logError(e, 'Bureau'); }
        }
        for (const f of this.demandes.values()) f(null);
        this.demandes.clear();
    }

    // ---- la fenêtre du fond devient le fond : sous tout le reste, sur tous les espaces, absente des listes ----
    adopte(w) {
        if (!this.client || !this.p || !this.client.owns_window(w)) return;
        w.set_type(Meta.WindowType.DESKTOP); w.hide_from_window_list(); w.stick();
        this.fenetres.add(w);
        w.connectObject('notify::title', () => this.place(w), 'unmanaged', () => { this.fenetres.delete(w); this.emit('fenetres'); }, this);
        w.get_compositor_private()?.connectObject('first-frame', () => this.emit('image'), this);
        this.place(w); this.emit('fenetres');
    }
    place(w) {
        const c = /^fond:(.+)$/.exec(w.title ?? '')?.[1], i = c ? global.backend.get_monitor_manager().get_monitor_for_connector(c) : -1, m = Main.layoutManager.monitors[i < 0 ? Main.layoutManager.primaryIndex : i];
        if (m) { w.ecran = m.index; w.move_frame(true, m.x, m.y); }
    }
    acteur(ecran) { for (const w of this.fenetres) if (w.ecran === ecran) return w.get_compositor_private(); return null; }
}
