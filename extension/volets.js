// Ce qui s'ouvre : centre de réglages, notifications, tableau de bord. Construits d'avance, par étapes, puis gardés prêts.
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

import {mot} from './langue.js';
import {heure} from './etat.js';
import {NOMS, STYLES} from './palettes.js';
import {T, barres, bouton, calque, dessus, ecrit, glissiere, go, ic, jauge, pc, peint, pile, pilule, plan, pochette, rang, rond, touche, txt, un, vide} from './pieces.js';

const FIN = Clutter.ActorAlign.END, MILIEU = Clutter.ActorAlign.CENTER, PLEIN = Clutter.ActorAlign.FILL, DEBUT = Clutter.ActorAlign.START;
const LARGE = 332; // 372 moins deux marges de 20
const ALIM = {'power-saver': mot('Éco', 'Eco'), balanced: mot('Équilibré', 'Balanced'), performance: 'Performance'};
const libelle = (t, p = {}) => txt(t, {t: 13, p: 600, style_class: 'mut', ...p});

export function* centre(b, suit) {
    const {etat, coeur, son, lumiere, musique, reseau, bt, alim} = b;
    const montre = (a, v) => { if (a.la !== v) { a.la = a.visible = v; b.cadre?.ajuste?.(); } }; // le volet suit la hauteur de ce qu'il contient
    const colonne = pile({style: 'spacing:14px'});

    // son et luminosité
    const gs = glissiere(son.icone, LARGE - 36, v => son.regle(v * 100), () => son.s?.change_is_muted(!son.muet));
    const gl = glissiere('sun', LARGE - 36, v => lumiere.regle(v), null);
    const dS = () => gs.dit(son.muet ? 0 : son.vol / 100, son.texte, son.icone), dL = () => { gl.visible = lumiere.la; gl.dit(lumiere.v, pc(lumiere.v * 100), 'sun'); };
    suit(son, 'change', dS); suit(lumiere, 'change', dL); dS(); dL();
    colonne.add_child(pile({style_class: 'carte', style: 'padding:14px 18px', width: LARGE}, gs, gl)); yield;

    // musique
    const po = pochette(coeur, 64, 8), t1 = txt('', {p: 700, l: 160}), t2 = txt('', {t: 13, l: 160, style_class: 'mut'}), j = rond('play', () => musique.lecture());
    const mus = rang({style_class: 'carte', style: 'padding:14px;spacing:14px', width: LARGE}, po, pile({style: 'spacing:4px', x_expand: true, y_align: MILIEU}, t1, t2), j);
    const dM = () => { montre(mus, musique.la); ecrit(t1, musique.titre); ecrit(t2, musique.artiste); po.montre(musique.pochette, etat.fond); j.dit(musique.joue ? 'pause' : 'play'); };
    suit(musique, 'change', dM); suit(etat, 'fond', dM); dM(); colonne.add_child(mus); yield;

    // réglages rapides, deux par ligne
    const tuile = (icone, nom, clic) => {
        const i = ic(icone, 18), c = bouton('tuile', rang({x_align: MILIEU, style: 'spacing:10px'}, i, txt(nom, {t: 13, p: 600})), clic, {height: 48, width: (LARGE - 10) / 2});
        c.dit = (on, n = icone) => { if (on) c.add_style_class_name('act'); else c.remove_style_class_name('act'); peint(i, n, on ? T.onf : T.fg); };
        return c;
    };
    const wi = tuile('wifi', 'Wi-Fi', () => reseau.regle(!reseau.wifi)), bl = tuile('bt', 'Bluetooth', () => bt.regle(!bt.on)), fa = tuile('img', mot('Fond animé', 'Live wallpaper'), () => etat.regle('anime', !etat.anime));
    const app = Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop'), pa = tuile('curseurs', mot('Paramètres', 'Settings'), () => { etat.ferme(); b.ouvre(app); }), tuiles = [wi, bl, fa, pa];
    const grille = pile({style: 'spacing:10px'});
    const range = () => {
        for (const x of tuiles) x.get_parent()?.remove_child(x);
        grille.destroy_all_children();
        const v = [reseau.aWifi && wi, bt.la && bl, fa, app && pa].filter(x => x);
        for (let k = 0; k < v.length; k += 2) grille.add_child(rang({style: 'spacing:10px'}, ...v.slice(k, k + 2)));
        wi.dit(reseau.wifi); bl.dit(bt.on); fa.dit(etat.anime);
    };
    for (const [o, s] of [[reseau, 'change'], [bt, 'change'], [etat, 'anime']]) suit(o, s, range);
    range(); colonne.add_child(grille); yield;
    colonne.connect('destroy', () => { for (const x of tuiles) if (!x.get_parent()) x.destroy(); });

    // alimentation
    const modes = rang({style: 'spacing:10px'}), bloc = pile({style: 'spacing:10px'}, libelle(mot('Alimentation', 'Power mode')), modes);
    const dA = () => {
        const {profils, actif} = alim, k = `${profils}`;
        if (modes.k !== k) { modes.k = k; modes.destroy_all_children(); for (const p of profils) { const c = bouton('tuile', txt(ALIM[p], {t: 13, p: 600, x_align: MILIEU}), () => alim.regle(p), {height: 40, width: (LARGE - 10 * (profils.length - 1)) / profils.length}); c.mode = p; modes.add_child(c); } }
        for (const c of modes.get_children()) if (c.mode === actif) c.add_style_class_name('act'); else c.remove_style_class_name('act');
        montre(bloc, alim.la);
    };
    suit(alim, 'change', dA); dA(); colonne.add_child(bloc); yield;

    // styles
    const lS = (LARGE - 20) / 3, modeles = STYLES.map(s => [s, new Clutter.Actor({width: dessus(lS), height: dessus(58)})]), dS3 = () => { for (const [s, a] of modeles) a.content = coeur.images([[etat.fondDe(s), 0, 0, lS, 58]], dessus(lS), dessus(58), 9); };
    colonne.add_child(pile({style: 'spacing:10px'}, libelle('Style'), rang({style: 'spacing:10px'}, ...modeles.map(([s, v]) => {
        const p = plan({width: lS, height: 58}, v);
        if (s === etat.style) p.add_child(new St.Widget({style_class: 'choisi', x: -5, y: -5, width: lS + 10, height: 68}));
        return pile({style: 'spacing:9px'}, bouton('', p, () => etat.regle('style', s)), txt(NOMS[s], {t: 13, p: 600, x_align: MILIEU}));
    })))); yield;

    // fond affiché, et tous ceux du style au choix
    const ti = txt('', {t: 14, p: 700, x_expand: true}), inf = txt('', {t: 13, l: LARGE, lignes: 2, style_class: 'mut'});
    colonne.add_child(pile({style: 'spacing:6px', width: LARGE}, rang({height: 26}, ti, ...[['prev', -1], ['next', 1]].map(([i, d]) => { const r = rond(i, () => etat.pas(d), {taille: 16}); r.translation_x = 10; return r; })), inf));
    const COL = 4, ESP = 8, BORD = 4, lF = (LARGE - (COL - 1) * ESP) / COL, hF = Math.round(lF * 9 / 16), {rayon} = etat, lignes = Math.ceil(rayon.length / COL);
    const place = n => [BORD + n % COL * (lF + ESP), BORD + Math.floor(n / COL) * (hF + ESP)], haut = n => n * (hF + ESP) - ESP + 2 * BORD;
    const choisi = new St.Widget({style_class: 'choisi', style: 'border-width:2px;border-radius:10px;', width: lF + 2 * BORD, height: hF + 2 * BORD});
    const toutes = new Clutter.Actor({width: dessus(LARGE + 2 * BORD), height: dessus(haut(lignes))}); // une seule image pour toutes les vignettes
    const planche = plan({width: LARGE + 2 * BORD, height: haut(lignes)}, toutes, ...rayon.map((id, n) => {
        const c = bouton('', null, () => etat.prend(id), {width: lF, height: hF, accessible_name: etat.catalogue.fonds[id].titre}), [x, y] = place(n); c.set_position(x, y); return c;
    }), choisi); yield;
    const defile = new St.ScrollView({child: pile({}, planche), hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.EXTERNAL, width: LARGE + 2 * BORD, x: -BORD, y: -BORD}), cadre = plan({width: LARGE, height: haut(2)}, defile); // l'anneau du fond choisi déborde un peu
    const dF = () => { ecrit(ti, etat.fiche.titre); ecrit(inf, etat.fiche.info); const [x, y] = place(rayon.indexOf(etat.fond)); choisi.set_position(x - BORD, y - BORD); };
    suit(etat, 'fond', () => { dF(); dS3(); }); dF();
    const va = defile.vadjustment; // ouverte sur le fond affiché
    const montreChoisi = () => { va.value = Math.max(0, Math.min(va.upper - va.page_size, place(rayon.indexOf(etat.fond))[1] - (va.page_size - hF) / 2)); };
    va.connect('changed', montreChoisi);
    colonne.add_child(cadre); yield;

    // session : GNOME demande toujours confirmation avant de fermer ou d'éteindre
    const s = SystemActions.getDefault();
    const fins = [['lock', mot('Verrouiller', 'Lock'), 'LockScreen'], ['sortie', mot('Déconnecter', 'Log out'), 'Logout'], ['redo', mot('Redémarrer', 'Restart'), 'Restart'], ['power', mot('Éteindre', 'Power off'), 'PowerOff']];
    const sorties = rang({style: 'spacing:8px', width: LARGE}, ...fins.map(([i, t, k]) => bouton('tuile', pile({style: 'spacing:5px', x_align: MILIEU, y_align: MILIEU}, ic(i, 18), txt(t, {t: 11, p: 600, x_align: MILIEU})), () => { etat.ferme(); s[`activate${k}`](); }, {height: 56, x_expand: true, accessible_name: t})));
    const dX = () => { fins.forEach(([, , k], i) => { sorties.get_child_at_index(i).visible = s[`can${k}`]; }); montre(sorties, fins.some(x => s[`can${x[2]}`])); };
    for (const [, , k] of fins) suit(s, `notify::can${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`, dX);
    dX(); colonne.add_child(sorties);
    /** À chaque ouverture : images redemandées si elles manquent, droits de session relus, planche sur le fond affiché. */
    const vues = () => { dS3(); toutes.content = coeur.images(rayon.map((id, n) => [id, ...place(n), lF, hF]), toutes.width, toutes.height, 7); };
    colonne.ouvre = () => { s.forceUpdate(); vues(); montreChoisi(); }; vues();
    /** Petit écran : la planche défile. Rend la hauteur totale. */
    colonne.cale = libre => {
        const autres = colonne.get_preferred_height(LARGE)[1] - cadre.height, h = Math.min(haut(lignes), Math.max(haut(2), libre - autres));
        defile.height = h; cadre.height = h - 2 * BORD; colonne.queue_relayout();
        return autres + cadre.height;
    };
    return colonne;
}

export function* historique(b, suit) {
    const {etat, notifs} = b, colonne = pile({style: 'spacing:14px'});
    const effacer = bouton('lien', txt(mot('Tout effacer', 'Clear all'), {t: 13, p: 600}), () => notifs.vide(), {y_align: MILIEU});
    colonne.add_child(rang({height: 28, width: LARGE}, txt('Notifications', {t: 16, p: 700, x_expand: true}), effacer));
    const vide_ = pile({width: LARGE, style: 'spacing:12px;padding:22px 0 26px 0'}, ic('bell', 26, T.mut), txt(mot('Rien de nouveau', 'Nothing new'), {style_class: 'mut', x_align: MILIEU}));
    const liste = pile({style: 'spacing:8px'}), defile = new St.ScrollView({child: liste, hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.EXTERNAL, width: LARGE, style: 'max-height:560px'});
    const remplit = () => {
        const l = notifs.liste;
        liste.destroy_all_children();
        vide_.visible = !l.length; effacer.visible = defile.visible = l.length > 0;
        for (const n of l) {
            const f = notifs.fiche(n), larg = LARGE - 14 - 30 - 13 - 40;
            const texte = pile({style: 'spacing:3px', width: larg}, txt(f.titre, {p: 700, l: larg}));
            if (f.texte) texte.add_child(txt(f.texte, {t: 13, l: larg, style_class: 'mut', lignes: 3}));
            texte.add_child(txt([f.app, heure(f.date)].filter(x => x).join('  ·  '), {t: 12, l: larg, style_class: 'mut', css: 'padding-top:2px'}));
            const ligne = calque({style_class: 'carte', width: LARGE, reactive: true},
                bouton('', rang({style: 'padding:13px 0 13px 14px;spacing:13px', y_align: DEBUT}, f.gicon ? new St.Icon({gicon: f.gicon, icon_size: 30, y_align: DEBUT}) : ic('bell', 30), texte), () => { etat.ferme(); notifs.active(n); }, {x_expand: true, x_align: DEBUT}));
            const x = rond('x', () => notifs.ferme(n), {taille: 13, cote: 28}); x.x_align = FIN; x.y_align = DEBUT; x.x_expand = x.y_expand = true; x.style = 'margin:6px';
            ligne.add_child(x); liste.add_child(ligne);
        }
        b.cadre.ajuste?.();
    };
    suit(notifs, 'change', remplit); remplit();
    colonne.add_child(vide_); colonne.add_child(defile); yield;
    return colonne;
}

/** Tableau de bord : heure, musique, machine. 940 × 250. */
export function tableau(b, suit) {
    const {etat, coeur, musique} = b, c = (940 - 76 - 72) / 3, vue = plan({width: 940, height: 250});
    const pose = (a, x) => { a.set_position(x, 30); vue.add_child(a); return a; };

    const h = txt(etat.hm, {t: 60, p: 700, n: 1, css: 'letter-spacing:-1.2px'}), jo = txt(etat.jourLong, {style_class: 'mut'});
    suit(etat, 'heure', () => { ecrit(h, etat.hm); ecrit(jo, etat.jourLong); });
    const bt = (i, t, f) => pilule([ic(i), txt(t, {t: 13, p: 600})], {clic: f});
    pose(pile({width: c * 1.05}, h, vide(1, 6), jo, vide(1, 20), rang({style: 'spacing:8px'}, bt('cog', mot('Réglages', 'Controls'), () => etat.bascule('cc')), bt('img', mot('Fond suivant', 'Next wallpaper'), () => { touche.x = .5; etat.pas(1); }))), 38);

    const lib = libelle(''), po = pochette(coeur, 64, 8), t1 = txt('', {p: 700, l: c - 78}), t2 = txt('', {t: 13, l: c - 78, lignes: 2, style_class: 'mut'});
    const eq = barres(28, 40, (c - 81) / 28, 3), pr = rond('prev', () => musique.precedent()), le = rond('play', () => musique.lecture()), su = rond('next', () => musique.suivant());
    const dM = () => {
        ecrit(lib, musique.la ? mot('En lecture', 'Now playing') : mot('Musique', 'Music')); ecrit(t1, musique.titre || mot('Aucun lecteur ouvert', 'No player open')); ecrit(t2, musique.la ? musique.artiste : mot("Lance un morceau, il s'affiche ici", 'Play something and it shows up here'));
        po.montre(musique.pochette, etat.fond); eq.joue(musique.joue);
        pr.dit('prev', !!musique.p?.canGoPrevious); le.dit(musique.joue ? 'pause' : 'play', musique.la); su.dit('next', !!musique.p?.canGoNext);
    };
    suit(musique, 'change', dM); suit(etat, 'fond', dM); dM();
    pose(pile({width: c}, lib, vide(1, 12), rang({style: 'spacing:14px'}, po, pile({style: 'spacing:4px', y_align: MILIEU}, t1, t2)), vide(1, 14), eq, vide(1, 10), rang({x_align: MILIEU, style: 'spacing:12px'}, pr, le, su)), 38 + c * 1.05 + 36);

    const l = c * .95, to = v => v >= 1000 ? `${un(v / 1000, 1)} ${mot('To', 'TB')}` : go(v);
    const duree = s => { const x = Math.floor(s / 3600), j = Math.floor(x / 24); const mn = String(Math.floor(s / 60) % 60).padStart(2, '0'); return j ? mot(`${j} j ${x % 24} h`, `${j}d ${x % 24}h`) : mot(`${x} h ${mn}`, `${x}h ${mn}m`); };
    const jd = jauge(mot('Disque', 'Disk'), l, T.c[0]), jm = jauge(mot('Mémoire', 'Memory'), l, T.c[1]), jg = jauge(mot('Carte graphique', 'Graphics card'), l, T.c[2]), al = txt('', {t: 13, style_class: 'mut'});
    const dS = () => {
        const m = etat.m;
        jd.dit(m.disqueMax < 100 ? `${un(m.disque, 1)} / ${go(m.disqueMax, 1)}` : `${to(m.disque ?? 0)} / ${to(m.disqueMax ?? 0)}`, m.disque / m.disqueMax);
        jm.dit(`${un(m.ram, 1)} / ${go(m.ramMax, 1)}`, m.ram / m.ramMax);
        jg.visible = (m.watt ?? m.tempGpu ?? null) !== null; jg.dit([(m.watt ?? null) !== null && `${un(m.watt)} W`, (m.tempGpu ?? null) !== null && `${un(m.tempGpu)}°`].filter(x => x).join(', '), (m.watt ?? 0) / (m.wattMax || 1));
        ecrit(al, mot('Allumé depuis ', 'Up for ') + duree(m.duree ?? 0));
    };
    suit(etat, 'mesures', dS); dS();
    pose(pile({width: l, style: 'spacing:12px'}, libelle(mot('Système', 'System')), jd, jm, jg, al), 940 - 38 - l);
    return vue;
}
