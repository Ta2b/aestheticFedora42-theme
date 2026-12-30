// Lanceur dans l'encoche : applications, actions, fichiers, calcul.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

import {FR, mot} from './langue.js';
import {NOMS, STYLES} from './palettes.js';
import {T, bouton, calque, ecrit, ic, peint, plan, rang, txt} from './pieces.js';

const LARGE = 724, MILIEU = Clutter.ActorAlign.CENTER; // 780 moins deux marges de 28
const GENRES = [['Game', mot('Jeux', 'Games')], ['Network', 'Internet'], ['AudioVideo', mot('Multimédia', 'Multimedia')], ['Audio', mot('Multimédia', 'Multimedia')], ['Video', mot('Multimédia', 'Multimedia')], ['Graphics', mot('Images', 'Graphics')], ['Development', mot('Développement', 'Development')], ['Office', mot('Bureautique', 'Office')], ['Settings', mot('Réglages', 'Settings')], ['System', mot('Système', 'System')], ['Utility', mot('Utilitaire', 'Utility')]];

/** Minuscules sans accents, une lettre pour une lettre : les positions restent valables dans le texte d'origine. */
const plat = s => Array.from(s ?? '', c => c === '’' ? "'" : c.normalize('NFD')[0].toLowerCase()).join('');
const lettre = /[\p{L}\p{N}]/u;
function debutDeMot(n, q) { for (let i = n.indexOf(q); i >= 0; i = n.indexOf(q, i + 1)) if (i === 0 || !lettre.test(n[i - 1])) return i; return -1; }
/** 0 commence par, 1 un mot commence par, 2 contient, 3 lettres dans l'ordre, 9 rien. */
export function note(n, q) {
    if (!q) return 9;
    if (n.startsWith(q)) return 0;
    if (debutDeMot(n, q) >= 0) return 1;
    if (n.includes(q)) return 2;
    let i = 0; for (const c of n) if (c === q[i]) ++i;
    return i === q.length && q.length > 2 ? 3 : 9;
}

/** Calculatrice : + - * / ^, parenthèses, virgule ou point. En anglais, la virgule de « 1,000 » sépare les milliers. */
export function calcule(q) {
    const s = (FR ? q : q.replace(/(?<![\d.,])\d{1,3}(,\d{3})+(?![\d,])/g, n => n.replace(/,/g, ''))).replace(/\s/g, '').replace(/,/g, '.').replace(/[x×]/g, '*').replace(/÷/g, '/');
    if (!/^[\d+\-*/^().]+$/.test(s) || !/[\d)][+\-*/^]/.test(s)) return '';
    let i = 0;
    const mange = c => s[i] === c && ++i > 0;
    const somme = () => { let v = produit(); for (;;) { if (mange('+')) v += produit(); else if (mange('-')) v -= produit(); else return v; } };
    const produit = () => { let v = puissance(); for (;;) { if (mange('*')) v *= puissance(); else if (mange('/')) v /= puissance(); else return v; } };
    const puissance = () => { const v = unite(); return mange('^') ? v ** puissance() : v; };
    const unite = () => {
        if (mange('-')) return -puissance();
        if (mange('+')) return unite();
        if (mange('(')) { const v = somme(); return mange(')') ? v : NaN; }
        const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)); if (!m) return NaN;
        i += m[0].length; return Number(m[0]);
    };
    const v = somme();
    if (!Number.isFinite(v) || i !== s.length) return '';
    const a = Math.abs(v), t = v !== 0 && (a < 1e-6 || a >= 1e15) ? v.toExponential() : String(Number(v.toFixed(Math.max(0, Math.trunc(11 - Math.log10(Math.max(1, a)))))));
    return FR ? t.replace('.', ',') : t;
}

let applis = null, ecoute = 0;
function liste() {
    const sys = Shell.AppSystem.get_default();
    ecoute ||= sys.connect('installed-changed', () => { applis = null; });
    return applis ??= sys.get_installed().filter(i => i.should_show()).map(i => {
        const c = (i.get_categories() ?? '').split(';');
        return {id: i.get_id(), t: i.get_name(), g: i.get_icon(), sous: GENRES.find(([k]) => c.includes(k))?.[1] ?? 'Application', cles: [i.get_name(), i.get_generic_name(), ...i.get_keywords() ?? []].map(plat)};
    });
}
export function oublie() { if (ecoute) Shell.AppSystem.get_default().disconnect(ecoute); ecoute = 0; applis = null; }

export class Lanceur {
    constructor(b, hauteur) {
        this.b = b; this.hauteur = hauteur; this.sel = 0; this.confirme = ''; this.cases = []; this.tour = 0;
        this.tuiles = []; this.lignes = []; this.titres = []; this.dessins = new Map(); this.cle = ''; // pièces réutilisées d'une recherche à l'autre
        const l = this.loupe = ic('search', 20, T.mut);
        const e = this.champ = new St.Entry({style_class: 'champ', hint_text: mot('Application, fichier, calcul…', 'Apps, files, calculations…'), width: LARGE - 14 - 20 - 14 - 14, height: 34, can_focus: true});
        this.texte = e.clutter_text;
        this.texte.connect('text-changed', () => { this.sel = 0; this.confirme = ''; this.cherche(); });
        this.texte.connect('key-press-event', (_, ev) => this.touche(ev));
        l.set_position(14, 12); e.set_position(48, 5);
        this.corps = plan({x: 28, y: 24 + 61 + 18, width: LARGE});
        this.acteur = plan({width: 780}, plan({x: 28, y: 24, width: LARGE, height: 61}, l, e, new St.Widget({style_class: 'filet', y: 60, width: LARGE, height: 1})), this.corps);
        this.acteur.connect('destroy', () => { this.fini = true; });
        this.haut = 400; // le contenu vient avec « ouvre », une fois le lanceur posé à l'écran
    }
    /** À chaque ouverture : champ vide, applications et fichiers à jour. */
    ouvre() { this.sel = 0; this.confirme = ''; if (this.texte.text) this.texte.text = ''; else this.cherche(); this.relit(); }
    relit() { this.b.coeur.demande({o: 'recents', nb: 6}).then(r => { if (this.fini || !r) return; this.recents = r; if (!this.requete) this.cherche(); }); }
    /** Charge peu à peu les icônes des applications : elles sont là dès la première lettre tapée. */
    *icones() {
        const l = []; for (let i = 0; i < 12; ++i) { const c = this.case(false); c.b.hide(); l.push(c); yield; } // des lignes d'avance pour les résultats
        for (const c of l) if (!this.cases.includes(c)) c.pris = false;
        for (const a of liste()) { const i = this.icone(a.g, 28); i.ensure_style(); yield; }
    }
    prend() { this.champ.grab_key_focus(); }
    get requete() { return this.texte.text.trim(); }

    actions() {
        const {etat} = this.b, s = SystemActions.getDefault();
        return [
            ...STYLES.map(x => ({t: mot(`Passer au style ${NOMS[x]}`, `Switch to ${NOMS[x]} style`), i: 'pal', f: () => etat.regle('style', x)})),
            {t: mot("Fond d'écran suivant", 'Next wallpaper'), i: 'img', f: () => etat.pas(1)},
            {t: etat.anime ? mot("Figer le fond d'écran", 'Freeze wallpaper') : mot("Animer le fond d'écran", 'Animate wallpaper'), i: 'img', f: () => etat.regle('anime', !etat.anime)},
            ...[['bottom', mot('en bas', 'at the bottom')], ['left', mot('à gauche', 'on the left')], ['right', mot('à droite', 'on the right')]].map(([p, n]) => ({t: `${mot('Barre', 'Taskbar')} ${n}`, i: 'bar', f: () => etat.regle('pos', p)})),
            {t: etat.silence ? mot('Réactiver les notifications', 'Unmute notifications') : mot('Couper les notifications', 'Mute notifications'), i: 'belloff', f: () => etat.regle('silence', !etat.silence)},
            {t: mot("Vue d'ensemble", 'Activities overview'), i: 'menu', f: () => this.b.ensemble()},
            {t: mot("Capture d'écran", 'Take a screenshot'), i: 'cam', f: () => s.activateScreenshotUI()},
            {t: mot('Revenir au GNOME habituel', 'Go back to regular GNOME'), i: 'redo', s: 'gnome', sur: true, f: () => this.b.quitte()},
            {t: mot('Verrouiller', 'Lock'), i: 'lock', ok: s.canLockScreen, f: () => s.activateLockScreen()}, {t: mot('Fermer la session', 'Log out'), i: 'sortie', ok: s.canLogout, f: () => s.activateLogout()},
            {t: mot('Redémarrer', 'Restart'), i: 'redo', ok: s.canRestart, f: () => s.activateRestart()}, {t: mot('Éteindre', 'Power off'), i: 'power', ok: s.canPowerOff, f: () => s.activatePowerOff()},
        ].filter(x => x.ok !== false);
    }
    appli(a) { return {...a, f: () => { const x = Shell.AppSystem.get_default().lookup_app(a.id); if (x) this.b.ouvre(x); }}; }
    fichier(x) { return {t: x.t, sous: x.sous, g: Gio.ThemedIcon.new_from_names([x.ic, x.ic2]), f: () => { Gio.AppInfo.launch_default_for_uri_async(x.url, global.create_app_launch_context(0, -1), null, (_, r) => { try { Gio.AppInfo.launch_default_for_uri_finish(r); } catch (e) { this.b.etat.dit(x.t, mot("Aucune application ne sait l'ouvrir", 'No app can open it'), 'file'); logError(e, 'Bureau'); } }); }}; }

    async cherche() {
        const brut = this.requete, q = plat(brut), tour = ++this.tour;
        if (!q) {
            const S = [], m = Shell.AppUsage.get_default().get_most_used().map(a => a.get_id()), fav = global.settings.get_strv('favorite-apps'), L = liste();
            const a = [...new Set([...m.slice(0, 6), ...fav, ...m])].map(id => L.find(x => x.id === id)).filter(x => x).slice(0, 6);
            if (a.length) S.push({titre: mot('Souvent utilisées', 'Frequently used'), col: 6, l: a.map(x => this.appli(x))});
            if (this.recents?.length) S.push({titre: mot('Fichiers récents', 'Recent files'), col: 2, l: this.recents.map(x => this.fichier(x))});
            return this.montre(S, '');
        }
        const usage = Shell.AppUsage.get_default(), S = [], c = calcule(brut);
        if (c) S.push({titre: mot('Calcul', 'Calculation'), l: [{t: `= ${c}`, i: 'calc', sous: mot('Copier', 'Copy'), brut: true, f: () => { St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, c); this.b.etat.dit(`= ${c}`, mot('Résultat copié', 'Result copied'), 'calc'); return true; }}]});
        // le nom passe devant ; la description et les mots-clés n'acceptent pas les correspondances vagues
        const a = liste().map(x => [Math.min(...x.cles.map((k, i) => { const n = note(k, q); return i === 0 ? n : n < 2 ? n + 4 : 9; })), x]).filter(x => x[0] < 9)
            .sort((x, y) => x[0] - y[0] || usage.compare(x[1].id, y[1].id) || x[1].cles[0].localeCompare(y[1].cles[0])).slice(0, 5);
        if (a.length) S.push({titre: 'Applications', l: a.map(x => this.appli(x[1]))});
        const k = this.actions().map(x => [note(plat(x.t), q), x]).filter(x => x[0] < 3).sort((x, y) => x[0] - y[0]).slice(0, 3).map(x => x[1]);
        if (k.length) S.push({titre: 'Actions', l: k});
        const f = q.length > 1 ? await this.b.coeur.demande({o: 'cherche', q: brut, nb: 4}) : null;
        if (tour !== this.tour || this.fini) return;
        if (f?.length) S.push({titre: mot('Fichiers', 'Files'), l: f.map(x => this.fichier(x))});
        // une vraie correspondance écarte les approximatives, et la meilleure passe en tête
        const n = o => o.brut ? -1 : note(plat(o.t), q), tete = Math.min(9, ...S.map(s => Math.min(...s.l.map(n))));
        if (tete >= 0 && tete < 3) for (const s of S) s.l = s.l.filter(o => n(o) !== 3);
        S.forEach((s, i) => { s.rang = Math.min(4, ...s.l.map(n)) + i / 10; });
        const R = S.filter(s => s.l.length).sort((x, y) => x.rang - y.rang);
        if (!R.length) R.push({titre: mot(`Rien ici ne correspond à « ${brut} »`, `Nothing here matches “${brut}”`), l: [{t: mot('Chercher sur le web', 'Search the web'), i: 'globe', brut: true, f: () => Gio.AppInfo.launch_default_for_uri_async(`https://duckduckgo.com/?q=${encodeURIComponent(brut)}`, global.create_app_launch_context(0, -1), null, null)}]});
        this.montre(R, q);
    }

    montre(S, q) {
        const cle = JSON.stringify([q, S.map(s => [s.titre, s.l.map(o => [o.t, o.sous, o.i, o.id])])]), suite = S.flatMap(s => s.l);
        if (cle === this.cle && suite.length === this.cases.length) { this.cases.forEach((c, n) => { c.o = suite[n]; }); this.choisit(Math.min(this.sel, this.cases.length - 1)); return; }
        this.cle = cle;
        for (const c of this.cases) { this.allume(c, false); c.pris = false; }
        this.cases = []; let y = 0, nt = 0;
        for (const s of S) {
            const col = s.col ?? 1, tuile = col === 6, esp = tuile ? 6 : 10, l = Math.floor((LARGE - esp * (col - 1)) / col), h = tuile ? 100 : 46;
            const t = this.titres[nt] ??= this.pose(txt('', {t: 12, p: 600, l: LARGE - 28, x: 14, style_class: 'mut'})); ++nt;
            ecrit(t, s.titre); t.y = y; t.show(); if (!this.ht) t.ensure_style(); this.ht ??= Math.ceil(t.get_preferred_height(-1)[1]); y += this.ht + 8;
            s.l.forEach((o, i) => { const c = this.case(tuile); this.remplit(c, o, l, col === 1, q); c.b.set_position(i % col * (l + esp), y + Math.floor(i / col) * (h + 2)); });
            const n = Math.ceil(s.l.length / col); y += n * h + (n - 1) * 2 + 16;
        }
        for (const c of [...this.tuiles, ...this.lignes]) if (!c.pris) { c.b.hide(); this.range(c); }
        for (const t of this.titres.slice(nt)) t.hide();
        y = Math.max(0, y - 16); this.corps.height = y;
        if (this.sel >= this.cases.length) this.sel = 0;
        this.choisit(this.sel);
        this.haut = 24 + 61 + 18 + y + 26;
        this.hauteur(this.haut);
    }
    pose(a) { this.corps.add_child(a); return a; }
    /** Une icône d'application ou de fichier, gardée une fois chargée. */
    icone(g, taille) {
        const k = `${taille}|${g.to_string() ?? ''}`; let l = this.dessins.get(k); if (!l) this.dessins.set(k, l = []);
        let i = l.find(x => x.libre);
        if (!i) { l.push(i = new St.Icon({gicon: g, icon_size: taille, fallback_icon_name: taille > 40 ? 'application-x-executable' : 'text-x-generic', visible: false})); this.reserve ??= this.poseReserve(); this.reserve.add_child(i); i.libre = true; }
        return i;
    }
    poseReserve() { const r = plan({visible: false}); this.acteur.add_child(r); return r; }
    /** Rend l'icône empruntée par une case. */
    range(c) { if (!c.g) return; c.g.get_parent()?.remove_child(c.g); this.reserve.add_child(c.g); c.g.libre = true; c.g.hide(); c.g = null; }
    /** Une case libre, ou une neuve. */
    case(tuile) {
        const l = tuile ? this.tuiles : this.lignes; let c = l.find(x => !x.pris);
        if (!c) {
            c = {tuile, i: ic('x', 19), g: null, on: false};
            if (tuile) c.a = c.fond = plan({height: 100}, c.i, c.t = txt('', {t: 13, p: 600, a: MILIEU, x: 8, y: 67}));
            else {
                c.touche = new St.Bin({style_class: 'touche', height: 22, y_align: MILIEU, visible: false, child: txt(mot('Entrée', 'Enter'), {})});
                c.s = txt('', {t: 13, style_class: 'mut', css: 'max-width:150px;text-align:right'}); c.t = txt('', {t: 15, p: 600, x_expand: true});
                c.a = calque({height: 46}, c.fond = plan({x_expand: true, y_expand: true}, c.i), rang({x_expand: true, y_expand: true, y_align: Clutter.ActorAlign.FILL, style: 'spacing:12px;padding:0 14px 0 56px'}, c.t, c.s, c.touche));
            }
            c.b = this.pose(bouton('case', c.a, () => this.lance(c.n), {height: tuile ? 100 : 46, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL}));
            // la souris choisit quand elle bouge, pas quand la liste change sous elle
            c.b.connect('motion-event', () => { if (this.sel !== c.n) { this.confirme = ''; this.choisit(c.n); } return Clutter.EVENT_PROPAGATE; });
            l.push(c);
        }
        c.pris = true; return c;
    }
    remplit(c, o, l, large, q) {
        Object.assign(c, {o, q, large, n: this.cases.length}); this.cases.push(c);
        const g = o.g ? this.icone(o.g, c.tuile ? 44 : 28) : null;
        if (g !== c.g || !g) { this.range(c); if (g) { g.libre = false; g.get_parent().remove_child(g); c.fond.insert_child_at_index(g, 0); g.show(); c.g = g; } }
        c.i.visible = !g; if (!g) { peint(c.i, o.i, T.fg); c.i.set_position(18.5, 13.5); } else if (c.tuile) g.set_position((l - 44) / 2, 14); else g.set_position(14, 9);
        c.a.width = c.b.width = l;
        if (c.tuile) { c.t.width = l - 16; ecrit(c.t, o.t); } else { c.s.visible = !!o.sous; ecrit(c.s, o.sous); }
        this.nomme(c, false); c.b.show();
    }
    /** Le passage trouvé ressort en couleur, ou souligné sur la ligne choisie. */
    nomme(c, on) {
        if (c.tuile) return;
        const e = s => GLib.markup_escape_text(s, -1), t = c.o.t;
        if (this.confirme && this.confirme === c.o.s) { c.t.clutter_text.set_markup(e(mot('Confirmer : ', 'Confirm: ') + t[0].toLowerCase() + t.slice(1) + mot(' ?', '?'))); return; }
        const n = plat(t), d = c.o.brut || !c.q ? -1 : debutDeMot(n, c.q), i = d >= 0 ? d : c.o.brut || !c.q ? -1 : n.indexOf(c.q);
        if (i < 0) { c.t.clutter_text.set_markup(e(t)); return; }
        const L = Array.from(t), k = Array.from(c.q).length, m = e(L.slice(i, i + k).join(''));
        c.t.clutter_text.set_markup(e(L.slice(0, i).join('')) + (on ? `<u>${m}</u>` : `<span foreground="${T.ac}">${m}</span>`) + e(L.slice(i + k).join('')));
    }
    allume(c, on) {
        if (c.on !== on) { c.on = on; if (on) c.b.add_style_class_name('sel'); else c.b.remove_style_class_name('sel'); }
        if (!c.o.g) peint(c.i, c.o.i, on ? T.onf : T.fg);
        if (c.touche) c.touche.visible = on && c.large;
        this.nomme(c, on);
    }
    choisit(n) {
        const a = this.cases[this.sel], c = this.cases[n];
        if (a && a !== c) this.allume(a, false);
        if (c) this.allume(c, true);
        this.sel = n;
    }
    lance(n) {
        const c = this.cases[n]; if (!c?.pris) return;
        if (c.o.sur && this.confirme !== c.o.s) { this.confirme = c.o.s; this.choisit(n); return; } // une seconde validation avant de quitter
        const reste = c.o.f() === true;
        if (!reste) this.b.etat.ferme(); else this.b.etat.volet('');
    }
    /** Voisin le plus proche dans la direction demandée : marche en liste comme en grille. */
    va(dx, dy) {
        const c = this.cases[this.sel]; if (!c) return;
        const m = o => { const [x, y] = o.b.get_transformed_position(), [w, h] = o.b.get_transformed_size(); return [x + w / 2, y + h / 2, w]; }, a = m(c);
        let best = -1, bd = 1e9;
        for (const o of this.cases) {
            if (o === c) continue;
            const b = m(o), x = b[0] - a[0], y = b[1] - a[1], al = dx * x + dy * y; if (al <= 2) continue;
            const d = al + 3 * Math.abs(dx ? y : x) * (dy && b[2] !== a[2] ? .2 : 1);
            if (d < bd) { bd = d; best = o.n; }
        }
        if (best >= 0) { this.confirme = ''; this.choisit(best); }
    }
    touche(ev) {
        const k = ev.get_key_symbol(), v = this.texte.text === '', K = Clutter;
        const f = {[K.KEY_Down]: () => this.va(0, 1), [K.KEY_Up]: () => this.va(0, -1), [K.KEY_Return]: () => this.lance(this.sel), [K.KEY_KP_Enter]: () => this.lance(this.sel), [K.KEY_Escape]: () => this.b.etat.ferme(), [K.KEY_Tab]: () => { this.confirme = ''; this.choisit((this.sel + 1) % Math.max(1, this.cases.length)); }};
        if (v) { f[K.KEY_Right] = () => this.va(1, 0); f[K.KEY_Left] = () => this.va(-1, 0); }
        if (!f[k]) return Clutter.EVENT_PROPAGATE;
        this.b.etat.ici(); f[k](); return Clutter.EVENT_STOP;
    }
}
