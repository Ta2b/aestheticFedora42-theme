// What the system tells us: sound, music, network, Bluetooth, brightness, notifications. Nothing is polled, everything comes through signals.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {MprisSource} from 'resource:///org/gnome/shell/ui/mpris.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

import {tr} from './i18n.js';
import {Delay, pc} from './widgets.js';

class Service extends EventEmitter {
    change() { this.emit('change'); }
    destroy() { this.disconnectAll(); }
}

export class Sound extends Service {
    constructor(state) {
        super();
        this.state = state; this.c = getMixerControl();
        this.c.connectObject('state-changed', () => this.sink(), 'default-sink-changed', () => this.sink(), this);
        this.sink();
    }
    destroy() { this.s?.disconnectObject(this); this.c.disconnectObject(this); super.destroy(); }
    sink() {
        const s = this.c.get_default_sink();
        if (s !== this.s) { this.s?.disconnectObject(this); this.s = s; s?.connectObject('notify::volume', () => this.change(), 'notify::is-muted', () => this.change(), this); }
        this.change();
    }
    get present() { return !!this.s; }
    get vol() { return this.s ? Math.round(100 * this.s.volume / this.c.get_vol_max_norm()) : 0; }
    get muted() { return !!this.s && this.s.is_muted; }
    get text() { return !this.s ? '–' : this.muted ? tr('Mute') : pc(this.vol); }
    get icon() { return !this.s || this.muted || this.vol === 0 ? 'mute' : this.vol < 50 ? 'vol' : 'vol2'; }
    set(v) { if (!this.s) return; if (this.s.is_muted) this.s.change_is_muted(false); this.s.volume = Math.round(Math.max(0, Math.min(100, v)) / 100 * this.c.get_vol_max_norm()); this.s.push_volume(); this.change(); }
    raise(d) { if (this.s) this.set(Math.abs(d) > 1 ? Math.round((this.vol + d) / 2) * 2 : this.vol + d); this.announce(); }
    toggleMute() { if (this.s) this.s.change_is_muted(!this.s.is_muted); this.announce(); }
    announce() { if (this.state.panel !== 'cc' && this.state.mode !== 'launch') this.state.notch('vol', 1700); }
}

let source = null; // GNOME has no way to close this listener: only one is opened per session
export class Music extends Service {
    constructor() {
        super();
        source ??= new MprisSource();
        source.connectObject('player-added', () => this.track(), 'player-removed', () => this.track(), this);
        this.known = new Set(); this.track();
    }
    destroy() { for (const p of this.known) p.disconnectObject(this); source.disconnectObject(this); super.destroy(); }
    track() {
        const l = source.players;
        for (const p of this.known) if (!l.includes(p)) { p.disconnectObject(this); this.known.delete(p); }
        for (const p of l) if (!this.known.has(p)) { this.known.add(p); p.connectObject('changed', () => this.select(), this); }
        this.select();
    }
    select() { const l = [...this.known]; this.p = l.find(p => p.status === 'Playing') ?? (l.includes(this.p) ? this.p : l[0]) ?? null; this.change(); }
    get present() { return !!this.p; }
    get playing() { return this.p?.status === 'Playing'; }
    get title() { return this.p?.trackTitle ?? ''; }
    get artist() { return this.p?.trackArtists?.join(', ') ?? ''; }
    get cover() { const u = this.p?.trackCoverUrl ?? ''; return u.startsWith('file://') ? Gio.File.new_for_uri(u).get_path() : ''; }
    togglePlay() { this.p?.playPause(); }
    next() { this.p?.next(); }
    previous() { this.p?.previous(); }
}

/** Properties of a D-Bus service, without waking it up if it sleeps. */
class Properties extends Service {
    constructor(bus, name, path, iface) {
        super();
        this.iface = iface; this.stop = new Gio.Cancellable();
        Gio.DBusProxy.new(bus, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, name, path, iface, this.stop, (_, r) => {
            try { this.p = Gio.DBusProxy.new_finish(r); } catch (e) { if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) logError(e, 'Aesthetic'); return; }
            this.p.connectObject('g-properties-changed', () => this.change(), 'notify::g-name-owner', () => this.change(), this);
            this.change();
        });
    }
    destroy() { this.stop.cancel(); this.p?.disconnectObject(this); super.destroy(); }
    read(k) { return this.p?.get_cached_property(k)?.deepUnpack(); }
    write(k, v) { this.p?.call('org.freedesktop.DBus.Properties.Set', new GLib.Variant('(ssv)', [this.iface, k, v]), Gio.DBusCallFlags.NONE, -1, null, (p, r) => { try { p.call_finish(r); } catch (e) { logError(e, 'Aesthetic'); this.change(); } }); }
}
export class Network extends Properties {
    constructor() { super(Gio.DBus.system, 'org.freedesktop.NetworkManager', '/org/freedesktop/NetworkManager', 'org.freedesktop.NetworkManager'); }
    get type() { const t = this.read('PrimaryConnectionType') ?? ''; return t.includes('wireless') ? 'wifi' : t ? 'cable' : 'none'; }
    get icon() { return this.type === 'none' ? 'offline' : this.type; }
    get hasWifi() { return this.read('WirelessHardwareEnabled') === true && GLib.file_test('/sys/class/ieee80211', GLib.FileTest.IS_DIR); }
    get wifi() { return this.read('WirelessEnabled') === true; }
    set(v) { this.write('WirelessEnabled', new GLib.Variant('b', v)); }
}
export class Bluetooth extends Properties {
    constructor() { super(Gio.DBus.session, 'org.gnome.SettingsDaemon.Rfkill', '/org/gnome/SettingsDaemon/Rfkill', 'org.gnome.SettingsDaemon.Rfkill'); }
    get present() { return this.read('BluetoothHasAirplaneMode') === true; }
    get on() { return this.read('BluetoothAirplaneMode') === false; }
    set(v) { this.write('BluetoothAirplaneMode', new GLib.Variant('b', !v)); }
}

/** Power mode: saver, balanced or performance. */
export class PowerMode extends Properties {
    constructor() { super(Gio.DBus.system, 'org.freedesktop.UPower.PowerProfiles', '/org/freedesktop/UPower/PowerProfiles', 'org.freedesktop.UPower.PowerProfiles'); }
    change() { this.target = null; super.change(); }
    get profiles() { const l = this.p?.g_name_owner ? (this.read('Profiles') ?? []).map(x => x.Profile.deepUnpack()) : []; return ['power-saver', 'balanced', 'performance'].filter(x => l.includes(x)); }
    get present() { return this.profiles.length > 1; }
    get current() { return this.target ?? this.read('ActiveProfile'); }
    set(v) { if (v === this.current) return; this.write('ActiveProfile', new GLib.Variant('s', v)); this.target = v; this.emit('change'); } // shown at once, corrected if the system refuses
}

export class Brightness extends Service {
    constructor() { super(); this.g = Main.brightnessManager; this.g?.connectObject('changed', () => this.track(), this); this.track(); }
    destroy() { this.e?.disconnectObject(this); this.g?.disconnectObject(this); super.destroy(); }
    track() { const e = this.g?.globalScale ?? null; if (e !== this.e) { this.e?.disconnectObject(this); this.e = e; e?.connectObject('notify::value', () => this.change(), this); } this.change(); }
    get present() { return !!this.e; }
    get v() { return this.e?.value ?? 0; }
    set(v) { if (this.e) this.e.value = Math.max(.05, Math.min(1, v)); }
}

const HTML_ENTITIES = {
    lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', nbsp: ' ',
    eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë',
    agrave: 'à', acirc: 'â', ccedil: 'ç',
    icirc: 'î', iuml: 'ï', ocirc: 'ô',
    ugrave: 'ù', ucirc: 'û', uuml: 'ü',
    Eacute: 'É', Egrave: 'È', Ecirc: 'Ê', Agrave: 'À', Ccedil: 'Ç', Ocirc: 'Ô',
    laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…',
    rsquo: '’', lsquo: '‘', euro: '€', deg: '°',
};
const clean = s => String(s ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:b|i|u|a|span|font|p|img)(?:\s+[^>]*)?>/gi, m =>
        /^<(?:a|img|span|font|p)\s/i.test(m) && !m.includes('=') ? m : ''
    )
    .replace(/&#[xX]([0-9a-fA-F]+);|&#(\d+);|&([a-zA-Z]+);/g, (all, hex, dec, name) => {
        if (hex || dec) {
            const cp = parseInt(hex ?? dec, hex ? 16 : 10);
            return cp >= 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : all;
        }
        return HTML_ENTITIES[name] ?? all;
    })
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
/** GNOME keeps the notifications; the notch shows them one by one instead of its banners. */
export class Notifs extends Service {
    constructor(state) {
        super();
        this.state = state; this.queue = []; this.received = 0; this.tray = Main.messageTray; this.sources = new Set(); this.expirations = new Set();
        this.tray.bannerBlocked = true;
        this.tray.connectObject('source-added', (_, s) => this.source(s), 'source-removed', (_, s) => { s.disconnectObject(this); this.sources.delete(s); this.change(); }, this);
        for (const s of this.tray.getSources()) this.source(s);
        this.nextDelay = new Delay(() => this.showNext());
        this.listener = state.connect('mode', () => { if (state.mode === 'idle' && this.queue.length) this.nextDelay.after(350); });
        this.panelListener = state.connect('panel', () => { if (state.panel === 'hist') this.markSeen(); });
    }
    destroy() { this.nextDelay.stop(); for (const id of this.expirations) GLib.source_remove(id); this.expirations.clear(); this.state.disconnect(this.listener); this.state.disconnect(this.panelListener); for (const s of this.sources) s.disconnectObject(this); this.tray.disconnectObject(this); this.tray.bannerBlocked = false; super.destroy(); }
    source(s) {
        if (this.sources.has(s)) return;
        this.sources.add(s);
        s.connectObject('notification-request-banner', (_, n) => this.receive(n), 'notification-removed', (_, n) => { this.queue = this.queue.filter(x => x !== n); this.change(); }, 'notification-added', () => this.change(), this);
    }
    get list() { return [...this.sources].flatMap(s => s.notifications).sort((a, b) => b.datetime.compare(a.datetime)); }
    get unread() { return Math.min(this.received, this.list.length); }
    markSeen() { this.received = 0; this.queue = []; if (this.state.mode === 'notif') this.state.notch('idle'); this.change(); }
    clear() { this.received = 0; for (const n of this.list) n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED); this.change(); }
    receive(n) {
        if (n.acknowledged) return;
        const critical = n.urgency === MessageTray.Urgency.CRITICAL;
        n.acknowledged = true; // read through the notch: GNOME no longer has to show it
        if (this.state.panel !== 'hist') ++this.received;
        this.change();
        if (n.urgency === MessageTray.Urgency.LOW || (!critical && (this.state.silent || !n.source.policy.showBanners || (this.state.fullscreen && !n.forFeedback)))) return;
        if (!this.queue.includes(n)) this.queue.push(n);
        this.showNext();
    }
    showNext() {
        if (!this.queue.length || this.state.mode === 'notif' || this.state.mode === 'launch' || this.state.mode === 'dash') return;
        const n = this.queue.shift(), app = n.source.title;
        n.playSound();
        this.state.notify(clean(n.title) || app, clean(n.body) || app, 'bell', {gicon: n.gicon ?? n.source.icon, n, duration: n.urgency === MessageTray.Urgency.CRITICAL ? 9000 : 4500});
        // Defer transient expiry out of synchronous addNotification() so GNOME does not access a disposed Source
        if (n.isTransient) {
            const id = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this.expirations.delete(id); try { n.destroy(MessageTray.NotificationDestroyedReason.EXPIRED); } catch {} return GLib.SOURCE_REMOVE; });
            this.expirations.add(id);
        }
    }
    details(n) { return {title: clean(n.title), text: clean(n.body), gicon: n.gicon ?? n.source.icon, app: n.source.title, date: new Date(n.datetime.to_unix() * 1000)}; }
    activate(n) { this.received = Math.max(0, this.received - 1); if (n && this.list.includes(n)) n.activate(); this.change(); }
    close(n) { n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED); }
}
