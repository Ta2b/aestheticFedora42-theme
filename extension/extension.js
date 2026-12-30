// Bureau pour GNOME Shell : assemble le cadre, la barre et le fond, et prend la place du panneau tant que l'extension est active.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {BackgroundManager} from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {mot} from './langue.js';
import {Barre} from './barre.js';
import {Cadre} from './cadre.js';
import {Coeur} from './coeur.js';
import {double, note, sans} from './doublons.js';
import {Etat} from './etat.js';
import {Arrondi} from './arrondi.js';
import {Indicateurs} from './indicateurs.js';
import {oublie} from './lanceur.js';
import {Alim, Bluetooth, Lumiere, Musique, Notifs, Reseau, Son} from './services.js';
import {T, Attente, Chauffe, echelle, fondu, plan, teinte, touche} from './pieces.js';
import {Voile} from './voile.js';

const {NORMAL, OVERVIEW, POPUP} = Shell.ActionMode, PARTOUT = NORMAL | OVERVIEW | POPUP;

class Bureau {
    constructor(ext) {
        this.ext = ext; this.liens = []; this.ids = [];
        const lm = Main.layoutManager, donnees = GLib.getenv('BUREAU_DONNEES') ?? `${ext.path}/donnees`;
        this.etat = new Etat(donnees); const {etat} = this;
        this.son = new Son(etat); this.musique = new Musique(); this.reseau = new Reseau(); this.bt = new Bluetooth(); this.alim = new Alim(); this.lumiere = new Lumiere(); this.notifs = new Notifs(etat);
        this.coeur = new Coeur(GLib.getenv('BUREAU_COEUR') ?? ext.path, donnees, etat);
        this.coeur.connect('clic', (_, n) => { etat.ici(); if (n === 3) etat.bascule('cc'); else etat.ferme(); });

        // le socle reçoit la souris et le clavier. Il n'a pas de style : l'activer ne fait pas recalculer celui de toute l'interface
        this.socle = new Clutter.Actor({name: 'bureau', layout_manager: new Clutter.FixedLayout(), reactive: false, clip_to_allocation: true});
        this.habit = plan({style_class: ''}); this.racine = plan(); this.habit.add_child(this.racine); this.socle.add_child(this.habit); // « habit » porte le style, « racine » les pièces
        // Échap ferme ; Alt+Espace aussi, car GNOME réserve ce raccourci à une fenêtre active
        this.socle.connect('captured-event', (_, e) => {
            if (e.type() !== Clutter.EventType.KEY_PRESS) return Clutter.EVENT_PROPAGATE;
            const k = e.get_key_symbol(), espace = k === Clutter.KEY_space && e.get_state() & Clutter.ModifierType.MOD1_MASK;
            if (k !== Clutter.KEY_Escape && !espace) return Clutter.EVENT_PROPAGATE;
            if (espace && etat.mode !== 'launch') etat.bascule('launch'); else etat.ferme();
            return Clutter.EVENT_STOP;
        });
        lm.addChrome(this.socle);

        // le panneau de GNOME s'efface sans être détruit
        lm.untrackChrome(lm.panelBox); lm.panelBox.hide();
        this.indics = new Indicateurs(this);

        this.chauffe = new Chauffe(() => !this.etat.ouvert && this.etat.mode === 'idle');
        this.arret = new Attente(() => this.coeur.met(this.couvert));
        etat.connect('mode', () => this.clavier()); etat.connect('panneau', () => this.clavier());
        // changer de style ou de bord : tout est reconstruit d'un coup, à la même place
        etat.connect('style', () => this.monte()); etat.connect('pos', () => this.monte()); etat.connect('catalogue', () => this.monte());
        etat.connect('max', () => this.arret.dans(700));
        this.retient(true); this.fenetres(); this.monte(); this.touches(); this.gnome();
        this.voile = new Voile(etat, lm._startingUp ? this.socle : null);
        this.coeur.connect('image', () => this.voile.leve(250));
        if (lm._startingUp && Main.overview.visible) { this.socle.show(); this.socle.opacity = 255; Main.overview.hide(); }
        lm.connectObject('monitors-changed', () => { this.monte(); this.compte(); this.voile.place(); }, this);
    }

    suit = (o, s, f) => { this.liens.push([o, o.connect(s, f)]); };
    point() { return new St.Widget({style: `background-color:${T.ac};border:2px solid ${T.sf};border-radius:5px`, width: 10, height: 10, visible: false}); }

    // ---- construction ----
    monte() {
        const m = Main.layoutManager.primaryMonitor, lm_ = Main.layoutManager._startingUp; if (!m) return;
        this.demonte();
        teinte(this.etat.style); echelle(m.geometry_scale > 1 ? 1 : global.display.get_monitor_scale(m.index));
        this.W = m.width; this.H = m.height;
        this.habit.style_class = `b-${this.etat.style}`;
        this.socle.set_position(m.x, m.y); this.socle.set_size(m.width, m.height); this.habit.set_size(m.width, m.height); this.racine.set_size(m.width, m.height);
        this.cadre = new Cadre(this); this.barre = new Barre(this);
        this.range(); this.reserve();
        if (this.prise) this.cadre.lanceur?.prend();
        this.chauffe.lance(this.cadre.prepare(), lm_ ? 2500 : 1200);
    }
    demonte() {
        this.indics.quitte(); this.chauffe.stop();
        for (const [o, i] of this.liens.splice(0)) o.disconnect(i);
        this.barre?.detruit(); this.cadre?.detruit(); this.barre = this.cadre = null;
        this.racine.destroy_all_children();
    }
    /** Le lanceur et les volets prennent le clavier et la souris, puis les rendent. */
    clavier() {
        const {ouvert} = this.etat;
        this.socle.reactive = ouvert; // sans quoi la touche Échap ne lui parvient pas
        if (ouvert && !this.prise) { this.prise = Main.pushModal(this.socle, {actionMode: POPUP}); if (this.etat.mode === 'launch') this.cadre.lanceur?.prend(); } else if (!ouvert && this.prise) { const p = this.prise; this.prise = null; Main.popModal(p); } else if (ouvert) { if (this.etat.mode === 'launch') this.cadre.lanceur?.prend(); else this.socle.grab_key_focus(); }
        if (this.cadre) this.cadre.voile.visible = ouvert;
    }
    ouvre(app, neuve) {
        if (neuve && app.can_open_new_window()) app.open_new_window(-1); else app.activate();
        if (Main.overview.visible) Main.overview.hide();
    }

    // ---- place laissée aux fenêtres ----
    reserve() {
        const {etat, W, H} = this, {x, y} = Main.layoutManager.primaryMonitor, {max, pos} = etat, k = `${x},${y},${W},${H},${max},${pos}`;
        if (k === this.kr) return; this.kr = k;
        const [haut, bas, g, d] = max ? [0, pos === 'bottom' ? 32 : 0, pos === 'left' ? 38 : 0, pos === 'right' ? 38 : 0] : [46, pos === 'bottom' ? 58 : 7, pos === 'left' ? 58 : 7, pos === 'right' ? 58 : 7];
        for (const r of this.reserves ?? []) r.destroy();
        this.reserves = [[x, y, W, haut], [x, y + H - bas, W, bas], [x, y, g, H], [x + W - d, y, d, H]].filter(r => r[2] && r[3]).map(([x, y, width, height]) => { const a = new Clutter.Actor({x, y, width, height}); Main.layoutManager.addChrome(a, {affectsStruts: true}); return a; });
    }

    // ---- fenêtres agrandies ----
    fenetres() {
        const f = () => this.compte(), suis = w => { if (w && !this.coeur.fenetres.has(w)) w.connectObject('notify::maximized-horizontally', f, 'notify::maximized-vertically', f, 'notify::minimized', f, 'notify::fullscreen', f, 'workspace-changed', f, 'unmanaged', f, this); };
        for (const a of global.get_window_actors()) suis(a.meta_window);
        global.display.connectObject('window-created', (_, w) => { suis(w); f(); }, 'in-fullscreen-changed', f, 'window-entered-monitor', f, this);
        global.workspace_manager.connectObject('active-workspace-changed', f, this);
        this.compte();
    }
    compte() {
        this.plus_tard ||= global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this.plus_tard = 0; if (!this.racine) return GLib.SOURCE_REMOVE;
            const ws = global.workspace_manager.get_active_workspace(), p = Main.layoutManager.primaryIndex, plein = new Set(), couverts = new Set();
            for (const w of ws.list_windows()) if (!w.minimized && !w.is_hidden() && w.window_type !== Meta.WindowType.DESKTOP) { if (w.fullscreen) plein.add(w.get_monitor()); if (w.fullscreen || w.is_maximized()) couverts.add(w.get_monitor()); }
            this.couvert = Main.layoutManager.monitors.every(m => couverts.has(m.index));
            this.retient(!Main.layoutManager.monitors.every(m => plein.has(m.index)));
            this.etat.agrandit(couverts.has(p), plein.has(p)); this.arret.dans(this.couvert ? 700 : 0);
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Sans fenêtre ouverte, GNOME enverrait le fond animé droit à l'écran, sans l'interface posée dessus. Permis seulement quand du plein écran couvre tout. */
    retient(v) { if (v === !!this.retenu) return; this.retenu = v; if (v) global.compositor.disable_unredirect(); else global.compositor.enable_unredirect(); }

    // ---- indicateurs du panneau : ceux de l'école restent visibles ----
    nid(max) { this.enBas = max; this.range(); }
    range() {
        if (!this.indics || !this.cadre || !this.barre?.nid) return;
        const {la} = this.indics, {nid: haut} = this.cadre, bas = this.barre.nid, {cote} = this.etat;
        if (this.enBas) this.indics.pose(bas, cote, cote ? 14 : 17); else this.indics.pose(haut.child.get_last_child(), false, 12);
        haut.visible = la && !this.enBas; bas.visible = la && !!this.enBas;
    }

    // ---- raccourcis ----
    touches() {
        const {etat} = this, wm = Main.wm, reg = this.reglages = this.ext.getSettings(), centre = f => () => { touche.x = touche.y = .5; f(); };
        const l = {lanceur: () => etat.bascule('launch'), centre: () => etat.bascule('cc'), notifications: () => etat.bascule('hist'), tableau: () => etat.bascule('dash'), 'fond-suivant': centre(() => etat.pas(1)), 'style-suivant': centre(() => etat.tourne('style')), barre: () => etat.tourne('pos'), 'vue-ensemble': () => this.ensemble()};
        // les actions de GNOME qui portent les mêmes touches se taisent le temps de l'extension
        this.rendus = [];
        const shell = new Gio.Settings({schema_id: 'org.gnome.shell.keybindings'});
        wm.removeKeybinding('focus-active-notification');
        this.rendus.push(() => wm.addKeybinding('focus-active-notification', shell, Meta.KeyBindingFlags.NONE, NORMAL | OVERVIEW, Main.messageTray._expandActiveNotification.bind(Main.messageTray)));
        const remplace = (nom, f, drapeau, origine, modes) => { wm.removeKeybinding(nom); wm.addKeybinding(nom, shell, drapeau, PARTOUT, f); this.rendus.push(() => { wm.removeKeybinding(nom); wm.addKeybinding(nom, shell, drapeau, modes, origine); }); };
        const U = Meta.KeyBindingFlags.IGNORE_AUTOREPEAT;
        remplace('toggle-message-tray', () => etat.bascule('hist'), U, wm._toggleCalendar.bind(wm), PARTOUT);
        remplace('toggle-quick-settings', () => etat.bascule('cc'), U, wm._toggleQuickSettings.bind(wm), PARTOUT);
        for (let i = 1; i < 10; ++i) remplace(`switch-to-application-${i}`, () => this.barre?.va(i), U, wm._switchToApplication.bind(wm), NORMAL | OVERVIEW);
        Meta.keybindings_set_custom_handler('activate-window-menu', l.lanceur); wm.allowKeybinding('activate-window-menu', PARTOUT);
        this.rendus.push(() => { Meta.keybindings_set_custom_handler('activate-window-menu', null); wm.allowKeybinding('activate-window-menu', NORMAL); });
        for (const [n, f] of Object.entries(l)) { wm.addKeybinding(n, reg, U, PARTOUT, f); this.rendus.push(() => wm.removeKeybinding(n)); }
        // Super seul : le lanceur, à la place de la vue d'ensemble
        const d = global.display, id = GObject.signal_handler_find(d, {signalId: 'overlay-key'});
        if (id) { GObject.signal_handler_block(d, id); this.rendus.push(() => GObject.signal_handler_unblock(d, id)); }
        const mien = d.connect('overlay-key', () => { if (Main.overview.visible) Main.overview.hide(); else l.lanceur(); });
        wm.allowKeybinding('overlay-key', PARTOUT);
        this.rendus.push(() => { d.disconnect(mien); wm.allowKeybinding('overlay-key', NORMAL | OVERVIEW); });
    }
    ensemble() { this.etat.ferme(); Main.overview.toggle(); }
    quitte() { const p = GLib.build_filenamev([this.ext.path, 'bureau']); if (GLib.file_test(p, GLib.FileTest.IS_EXECUTABLE)) Gio.Subprocess.new([p, 'arrete'], Gio.SubprocessFlags.NONE); else Main.extensionManager.disableExtension(this.ext.uuid); }

    // ---- ce que GNOME affichait lui-même ----
    gnome() {
        const {etat} = this, lm = Main.layoutManager, inj = this.inj = new InjectionManager(), osd = Main.osdWindowManager, moi = this;
        const montre = (icone, texte, part, max) => {
            const n = (icone?.get_names?.() ?? []).join(' '), v = part === undefined || part === null ? null : Math.max(0, Math.min(1, part / Math.max(1, max > 0 ? max : 1)));
            if (etat.mode === 'launch' || etat.mode === 'dash') return;
            if (/audio-volume/.test(n)) { if (etat.panneau !== 'cc') etat.encoche('vol', 1700); } else if (/brightness/.test(n) && v !== null && this.lumiere.la) { if (etat.panneau !== 'cc') etat.encoche('lum', 1700); } else {
                const nom = /microphone.*(muted|disabled)/.test(n) ? 'micoff' : /microphone/.test(n) ? 'mic' : null;
                etat.avis = {osd: {nom, gicon: icone, texte: texte || (nom === 'micoff' ? mot('Micro coupé', 'Microphone off') : nom ? mot('Micro ouvert', 'Microphone on') : ''), part: v}}; etat.encoche('osd', 1700);
            }
        };
        inj.overrideMethod(osd, 'show', () => (icone, texte, niveaux) => { const x = Object.values(niveaux ?? {})[0] ?? {}; montre(icone, texte, x.level, x.maxLevel); });
        inj.overrideMethod(osd, 'showOne', () => (_, icone, texte, part, max) => montre(icone, texte, part, max));
        inj.overrideMethod(osd, 'showAll', () => (icone, texte, part, max) => montre(icone, texte, part, max));

        // vue d'ensemble : le cadre s'efface, et les espaces montrent le fond vivant
        Main.overview.connectObject('showing', () => { etat.ferme(); if (!lm._startingUp) fondu(this.socle, false, 180); }, 'hiding', () => fondu(this.socle, true, 250), 'hidden', () => { this.socle.remove_all_transitions(); this.socle.show(); this.socle.opacity = 255; }, this);
        inj.overrideMethod(BackgroundManager.prototype, '_createBackgroundActor', avant => function (...a) {
            const fond = avant.apply(this, a), source = this._container === Main.layoutManager._backgroundGroup ? null : moi.coeur.acteur(this._monitorIndex);
            if (source) {
                const c = new Clutter.Clone({source, reactive: false}); c.add_constraint(new Clutter.BindConstraint({source: fond, coordinate: Clutter.BindCoordinate.SIZE}));
                c.add_effect(new Arrondi(fond.content)); fond.add_child(c);
            }
            return fond;
        });
        if (Main.overview.visible) { this.socle.hide(); this.socle.opacity = 0; }
    }

    detruit() {
        const lm = Main.layoutManager, {socle} = this; this.retient(false); this.chauffe.stop();
        for (const f of this.rendus.reverse()) f();
        this.inj.clear(); Main.overview.disconnectObject(this); lm.disconnectObject(this); global.display.disconnectObject(this); global.workspace_manager.disconnectObject(this);
        for (const a of global.get_window_actors()) a.meta_window?.disconnectObject(this);
        if (this.plus_tard) global.compositor.get_laters().remove(this.plus_tard);
        this.arret.stop();
        if (this.prise) { Main.popModal(this.prise); this.prise = null; }
        this.voile.leve(0); this.demonte();
        this.indics.detruit();
        this.coeur.detruit();
        for (const s of ['son', 'musique', 'reseau', 'bt', 'alim', 'lumiere', 'notifs']) this[s].detruit();
        this.etat.detruit(); oublie();
        for (const r of this.reserves ?? []) r.destroy();
        this.racine = this.habit = this.socle = null; socle.destroy();
        lm.trackChrome(lm.panelBox, {affectsStruts: true, trackFullscreen: true}); lm.panelBox.show();
        this.reglages = null;
    }
}

export default class ExtensionBureau extends Extension {
    enable() {
        const lm = Main.layoutManager;
        if (lm._startingUp) { // la session s'ouvre sur le bureau, pas sur la vue d'ensemble
            const {hasOverview} = Main.sessionMode; Main.sessionMode.hasOverview = false;
            this.rend = () => { this.rend = null; Main.sessionMode.hasOverview = hasOverview; Main.panel.style = null; };
            lm.connectObject('startup-complete', () => this.rend?.(), this);
        }
        this.ecarte();
        this.b = new Bureau(this);
    }
    disable() { Main.layoutManager.disconnectObject(this); this.rend?.(); this.tri?.stop(); this.b?.detruit(); this.b = this.tri = null; } // aussi au verrouillage : l'écran de verrouillage reste celui de l'école

    /** Met les doublons en pause. À l'ouverture de session, GNOME parcourt encore sa liste : ceux qui suivent en sortent avant d'avoir été lancés. */
    ecarte() {
        const s = global.settings, l = s.get_strv('enabled-extensions'), suite = Main.extensionManager._enabledExtensions ?? [];
        if (!l.some(double)) return;
        for (let j = suite.length - 1, i = suite.indexOf(this.uuid); i >= 0 && j > i; --j) if (double(suite[j])) suite.splice(j, 1);
        const pose = () => { try { note(l, this.uuid); s.set_strv('enabled-extensions', sans(l, this.uuid)); } catch (e) { logError(e, 'Bureau : liste des extensions'); } };
        // ceux qui tournent déjà attendent que GNOME ait fini de tout lancer
        if (l.some(u => double(u) && Main.extensionManager.lookup(u)?.state === 1)) { this.tri = new Attente(pose); this.tri.dans(2500); } else pose();
    }
}
