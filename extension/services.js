// Ce que le système nous dit : son, musique, réseau, Bluetooth, luminosité, notifications. Rien n'est sondé, tout vient par signaux.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {MprisSource} from 'resource:///org/gnome/shell/ui/mpris.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

import {mot} from './langue.js';
import {Attente, pc} from './pieces.js';

class Service extends EventEmitter {
    change() { this.emit('change'); }
    detruit() { this.disconnectAll(); }
}

export class Son extends Service {
    constructor(etat) {
        super();
        this.etat = etat; this.c = getMixerControl();
        this.c.connectObject('state-changed', () => this.sortie(), 'default-sink-changed', () => this.sortie(), this);
        this.sortie();
    }
    detruit() { this.s?.disconnectObject(this); this.c.disconnectObject(this); super.detruit(); }
    sortie() {
        const s = this.c.get_default_sink();
        if (s !== this.s) { this.s?.disconnectObject(this); this.s = s; s?.connectObject('notify::volume', () => this.change(), 'notify::is-muted', () => this.change(), this); }
        this.change();
    }
    get la() { return !!this.s; }
    get vol() { return this.s ? Math.round(100 * this.s.volume / this.c.get_vol_max_norm()) : 0; }
    get muet() { return !!this.s && this.s.is_muted; }
    get texte() { return !this.s ? '–' : this.muet ? mot('Muet', 'Mute') : pc(this.vol); }
    get icone() { return !this.s || this.muet || this.vol === 0 ? 'mute' : this.vol < 50 ? 'vol' : 'vol2'; }
    regle(v) { if (!this.s) return; if (this.s.is_muted) this.s.change_is_muted(false); this.s.volume = Math.round(Math.max(0, Math.min(100, v)) / 100 * this.c.get_vol_max_norm()); this.s.push_volume(); this.change(); }
    monte(d) { if (this.s) this.regle(Math.abs(d) > 1 ? Math.round((this.vol + d) / 2) * 2 : this.vol + d); this.montre(); }
    coupe() { if (this.s) this.s.change_is_muted(!this.s.is_muted); this.montre(); }
    montre() { if (this.etat.panneau !== 'cc' && this.etat.mode !== 'launch') this.etat.encoche('vol', 1700); }
}

let lecteurs = null; // GNOME ne prévoit pas de fermer cette écoute : on n'en ouvre qu'une par session
export class Musique extends Service {
    constructor() {
        super();
        lecteurs ??= new MprisSource();
        lecteurs.connectObject('player-added', () => this.suit(), 'player-removed', () => this.suit(), this);
        this.vus = new Set(); this.suit();
    }
    detruit() { for (const p of this.vus) p.disconnectObject(this); lecteurs.disconnectObject(this); super.detruit(); }
    suit() {
        const l = lecteurs.players;
        for (const p of this.vus) if (!l.includes(p)) { p.disconnectObject(this); this.vus.delete(p); }
        for (const p of l) if (!this.vus.has(p)) { this.vus.add(p); p.connectObject('changed', () => this.choisit(), this); }
        this.choisit();
    }
    choisit() { const l = [...this.vus]; this.p = l.find(p => p.status === 'Playing') ?? (l.includes(this.p) ? this.p : l[0]) ?? null; this.change(); }
    get la() { return !!this.p; }
    get joue() { return this.p?.status === 'Playing'; }
    get titre() { return this.p?.trackTitle ?? ''; }
    get artiste() { return this.p?.trackArtists?.join(', ') ?? ''; }
    get pochette() { const u = this.p?.trackCoverUrl ?? ''; return u.startsWith('file://') ? Gio.File.new_for_uri(u).get_path() : ''; }
    lecture() { this.p?.playPause(); }
    suivant() { this.p?.next(); }
    precedent() { this.p?.previous(); }
}

/** Propriétés d'un service D-Bus, sans le réveiller s'il dort. */
class Proprietes extends Service {
    constructor(bus, nom, chemin, iface) {
        super();
        this.iface = iface; this.stop = new Gio.Cancellable();
        Gio.DBusProxy.new(bus, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, nom, chemin, iface, this.stop, (_, r) => {
            try { this.p = Gio.DBusProxy.new_finish(r); } catch (e) { if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) logError(e, 'Bureau'); return; }
            this.p.connectObject('g-properties-changed', () => this.change(), 'notify::g-name-owner', () => this.change(), this);
            this.change();
        });
    }
    detruit() { this.stop.cancel(); this.p?.disconnectObject(this); super.detruit(); }
    lit(k) { return this.p?.get_cached_property(k)?.deepUnpack(); }
    ecrit(k, v) { this.p?.call('org.freedesktop.DBus.Properties.Set', new GLib.Variant('(ssv)', [this.iface, k, v]), Gio.DBusCallFlags.NONE, -1, null, (p, r) => { try { p.call_finish(r); } catch (e) { logError(e, 'Bureau'); this.change(); } }); }
}
export class Reseau extends Proprietes {
    constructor() { super(Gio.DBus.system, 'org.freedesktop.NetworkManager', '/org/freedesktop/NetworkManager', 'org.freedesktop.NetworkManager'); }
    get type() { const t = this.lit('PrimaryConnectionType') ?? ''; return t.includes('wireless') ? 'wifi' : t ? 'cable' : 'aucun'; }
    get icone() { return this.type === 'aucun' ? 'hors' : this.type; }
    get aWifi() { return this.lit('WirelessHardwareEnabled') === true && GLib.file_test('/sys/class/ieee80211', GLib.FileTest.IS_DIR); }
    get wifi() { return this.lit('WirelessEnabled') === true; }
    regle(v) { this.ecrit('WirelessEnabled', new GLib.Variant('b', v)); }
}
export class Bluetooth extends Proprietes {
    constructor() { super(Gio.DBus.session, 'org.gnome.SettingsDaemon.Rfkill', '/org/gnome/SettingsDaemon/Rfkill', 'org.gnome.SettingsDaemon.Rfkill'); }
    get la() { return this.lit('BluetoothHasAirplaneMode') === true; }
    get on() { return this.lit('BluetoothAirplaneMode') === false; }
    regle(v) { this.ecrit('BluetoothAirplaneMode', new GLib.Variant('b', !v)); }
}

/** Mode d'alimentation : économe, équilibré ou performant. */
export class Alim extends Proprietes {
    constructor() { super(Gio.DBus.system, 'org.freedesktop.UPower.PowerProfiles', '/org/freedesktop/UPower/PowerProfiles', 'org.freedesktop.UPower.PowerProfiles'); }
    change() { this.vise = null; super.change(); }
    get profils() { const l = this.p?.g_name_owner ? (this.lit('Profiles') ?? []).map(x => x.Profile.deepUnpack()) : []; return ['power-saver', 'balanced', 'performance'].filter(x => l.includes(x)); }
    get la() { return this.profils.length > 1; }
    get actif() { return this.vise ?? this.lit('ActiveProfile'); }
    regle(v) { if (v === this.actif) return; this.ecrit('ActiveProfile', new GLib.Variant('s', v)); this.vise = v; this.emit('change'); } // affiché tout de suite, corrigé si le système refuse
}

export class Lumiere extends Service {
    constructor() { super(); this.g = Main.brightnessManager; this.g?.connectObject('changed', () => this.suit(), this); this.suit(); }
    detruit() { this.e?.disconnectObject(this); this.g?.disconnectObject(this); super.detruit(); }
    suit() { const e = this.g?.globalScale ?? null; if (e !== this.e) { this.e?.disconnectObject(this); this.e = e; e?.connectObject('notify::value', () => this.change(), this); } this.change(); }
    get la() { return !!this.e; }
    get v() { return this.e?.value ?? 0; }
    regle(v) { if (this.e) this.e.value = Math.max(.05, Math.min(1, v)); }
}

const net = s => String(s ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** GNOME garde les notifications ; l'encoche les montre une par une à la place de ses bandeaux. */
export class Notifs extends Service {
    constructor(etat) {
        super();
        this.etat = etat; this.file = []; this.recues = 0; this.bac = Main.messageTray; this.sources = new Set();
        this.bac.bannerBlocked = true;
        this.bac.connectObject('source-added', (_, s) => this.source(s), 'source-removed', (_, s) => { s.disconnectObject(this); this.sources.delete(s); this.change(); }, this);
        for (const s of this.bac.getSources()) this.source(s);
        this.suite = new Attente(() => this.prochaine());
        this.ecoute = etat.connect('mode', () => { if (etat.mode === 'idle' && this.file.length) this.suite.dans(350); });
        this.lecture = etat.connect('panneau', () => { if (etat.panneau === 'hist') this.vu(); });
    }
    detruit() { this.suite.stop(); this.etat.disconnect(this.ecoute); this.etat.disconnect(this.lecture); for (const s of this.sources) s.disconnectObject(this); this.bac.disconnectObject(this); this.bac.bannerBlocked = false; super.detruit(); }
    source(s) {
        if (this.sources.has(s)) return;
        this.sources.add(s);
        s.connectObject('notification-request-banner', (_, n) => this.recoit(n), 'notification-removed', (_, n) => { this.file = this.file.filter(x => x !== n); this.change(); }, 'notification-added', () => this.change(), this);
    }
    get liste() { return [...this.sources].flatMap(s => s.notifications).sort((a, b) => b.datetime.compare(a.datetime)); }
    get nonLues() { return Math.min(this.recues, this.liste.length); }
    vu() { this.recues = 0; this.file = []; if (this.etat.mode === 'notif') this.etat.encoche('idle'); this.change(); }
    vide() { this.recues = 0; for (const n of this.liste) n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED); this.change(); }
    recoit(n) {
        if (n.acknowledged) return;
        const grave = n.urgency === MessageTray.Urgency.CRITICAL;
        n.acknowledged = true; // lue par l'encoche : GNOME n'a plus à l'afficher
        if (this.etat.panneau !== 'hist') ++this.recues;
        this.change();
        if (n.urgency === MessageTray.Urgency.LOW || (!grave && (this.etat.silence || !n.source.policy.showBanners || (this.etat.plein && !n.forFeedback)))) return;
        if (!this.file.includes(n)) this.file.push(n);
        this.prochaine();
    }
    prochaine() {
        if (!this.file.length || this.etat.mode === 'notif' || this.etat.mode === 'launch' || this.etat.mode === 'dash') return;
        const n = this.file.shift(), app = n.source.title;
        n.playSound();
        this.etat.dit(net(n.title) || app, net(n.body) || app, 'bell', {gicon: n.gicon ?? n.source.icon, n, duree: n.urgency === MessageTray.Urgency.CRITICAL ? 9000 : 4500});
        if (n.isTransient) n.destroy(MessageTray.NotificationDestroyedReason.EXPIRED);
    }
    fiche(n) { return {titre: net(n.title), texte: net(n.body), gicon: n.gicon ?? n.source.icon, app: n.source.title, date: new Date(n.datetime.to_unix() * 1000)}; }
    active(n) { this.recues = Math.max(0, this.recues - 1); if (n && this.liste.includes(n)) n.activate(); this.change(); }
    ferme(n) { n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED); }
}
