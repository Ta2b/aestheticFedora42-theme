// Réglages gardés d'une session à l'autre, et ce que montre l'encoche.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';

import {PERSO, catalogue} from './fonds.js';
import {LANGUE} from './langue.js';
import {STYLES} from './palettes.js';
import {Attente, note, touche} from './pieces.js';

const FICHIER = GLib.build_filenamev([GLib.get_user_config_dir(), 'bureau', 'reglages.json']);
/** Fonds montrés à la première ouverture, un par style. */
const DEPART = {encre: '3lmrl3', bandes: '1kvqr1', ciel: '96w8e8'};
const POSITIONS = ['bottom', 'left', 'right'];
const date = o => new Intl.DateTimeFormat(LANGUE, o);
const F = {hm: date({hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}), jour: date({weekday: 'short', day: 'numeric', month: 'short'}), long: date({weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}), mois: date({month: 'short'})};
export const heure = d => F.hm.format(d);

/** Boutons d'autres extensions jamais montrés : disposition des fenêtres, premier plan. La liste se change dans reglages.json. */
const CACHES = ['tilingshell@ferrarodomenico.com', 'window-on-top@yousafesaeed.github.io'];

export class Etat extends EventEmitter {
    constructor(donnees) {
        super();
        this.donnees = donnees; this.catalogue = catalogue(donnees);
        GLib.mkdir_with_parents(PERSO, 0o755); this.guet = Gio.File.new_for_path(PERSO).monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.ajout = new Attente(() => this.relit()); this.guet.connect('changed', (_, f, g) => { if ([f, g].some(x => x?.get_basename() === 'fonds.json')) this.ajout.dans(200); });
        let g = {};
        try { g = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(FICHIER)[1])); } catch { /* première fois */ }
        this.style = STYLES.includes(g.style) ? g.style : 'encre';
        this.pos = POSITIONS.includes(g.pos) ? g.pos : 'bottom';
        this.anime = g.anime ?? true;
        this.choix = g.choix ?? DEPART;
        this.caches = Array.isArray(g.caches) ? g.caches : CACHES;
        this.silence = false;
        this.mode = 'idle'; this.panneau = ''; this.avis = {}; this.max = false; this.plein = false; this.m = {};
        this.retour = new Attente(() => this.encoche('idle'));
        this.garde = new Attente(() => this.ecris());
        this.horloge = new GnomeDesktop.WallClock({time_only: true});
        this.maintenant = new Date();
        this.tic = this.horloge.connect('notify::clock', () => {
            this.maintenant = new Date(); this.emit('heure');
        });
    }
    detruit() { this.retour.stop(); this.ajout.stop(); this.guet.cancel(); if (this.garde.id) { this.garde.stop(); this.ecris(); } this.horloge.disconnect(this.tic); this.horloge = null; this.disconnectAll(); }
    ecris() {
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(FICHIER), 0o755);
            Gio.File.new_for_path(FICHIER).replace_contents(new TextEncoder().encode(JSON.stringify({style: this.style, pos: this.pos, anime: this.anime, choix: this.choix, caches: this.caches})), null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (e) { logError(e, 'Bureau : réglages'); }
    }

    // ---- heure ----
    get hm() { return F.hm.format(this.maintenant); }
    get jour() { return F.jour.format(this.maintenant); }
    get jourLong() { return F.long.format(this.maintenant); }
    get jourMois() { return `${this.maintenant.getDate()}\n${F.mois.format(this.maintenant).replace('.', '')}`; }

    // ---- fonds ----
    get rayon() { return this.catalogue.rayons[this.style]; }
    get fond() { return this.fondDe(this.style); }
    get fiche() { return this.catalogue.fonds[this.fond]; }
    fondDe(s) { const r = this.catalogue.rayons[s]; return r.includes(this.choix[s]) ? this.choix[s] : r[0]; }
    /** Le fond reste celui qu'on a choisi, un par style. */
    prend(id) { if (id === this.fond) return; this.choix = {...this.choix, [this.style]: id}; this.garde.dans(500); this.emit('fond'); }
    /** Un fond vient d'être ajouté ou retiré à la main : la liste suit, et le nouveau s'affiche. */
    relit() {
        const avant = this.catalogue.fonds; this.catalogue = catalogue(this.donnees);
        const [id] = Object.keys(this.catalogue.fonds).filter(x => !avant[x]).slice(-1), s = STYLES.find(x => this.catalogue.rayons[x].includes(id));
        if (s) { this.choix = {...this.choix, [s]: id}; this.garde.dans(500); }
        if (s && s !== this.style) this.regle('style', s); else { this.emit('catalogue'); this.emit('fond'); }
    }
    pas(d) { const r = this.rayon; this.prend(r[(r.indexOf(this.fond) + d + r.length) % r.length]); }

    regle(cle, v) { if (this[cle] === v) return; this[cle] = v; if (cle !== 'silence') this.garde.dans(500); this.emit(cle); if (cle === 'style') this.emit('fond'); }
    tourne(cle) { const l = cle === 'style' ? STYLES : POSITIONS; this.regle(cle, l[(l.indexOf(this[cle]) + 1) % l.length]); }
    get cote() { return this.pos !== 'bottom'; }

    // ---- fenêtre agrandie : la barre du haut disparaît, celle des tâches devient pleine ----
    agrandit(max, plein) {
        if (max === this.max && plein === this.plein) return;
        const change = max !== this.max; this.max = max; this.plein = plein;
        if (change) this.ferme();
        this.emit('max', change);
    }

    // ---- encoche et volets ----
    get ouvert() { return this.mode === 'launch' || this.mode === 'dash' || this.panneau !== ''; }
    encoche(m, ms) { this.retour.stop(); const change = m !== this.mode; this.mode = m; if (ms) this.retour.dans(ms); this.emit('mode', change); }
    volet(p) { if (p !== this.panneau) { this.panneau = p; this.emit('panneau'); } }
    ferme() { this.volet(''); if (this.mode === 'launch' || this.mode === 'dash') this.encoche('idle'); }
    bascule(quoi) {
        const grand = quoi === 'launch' || quoi === 'dash', la = grand ? this.mode === quoi : this.panneau === quoi;
        if (la) return this.ferme();
        // on ouvre avant de fermer l'autre : le clavier reste pris d'un bout à l'autre
        if (grand) { this.encoche(quoi); this.volet(''); } else { this.volet(quoi); if (this.mode === 'launch' || this.mode === 'dash') this.encoche('idle'); }
    }
    dit(titre, texte, icone, plus = {}) { this.avis = {titre, texte, icone, ...plus}; this.encoche('notif', plus.duree ?? 4500); }
    ici() { note(); }
}
