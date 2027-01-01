// What opens: controls, notifications, dashboard. Built ahead of time, step by step, then kept ready.
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

import {tr} from './i18n.js';
import {NAMES, STYLES} from './palettes.js';
import {timeOf} from './state.js';
import {T, button, canvas, cover, gap, gauge, go, ic, lastTouch, musicBars, num, overlay, paint, pc, pill, roundButton, roundUp, row, setText, sliderRow, stack, txt} from './widgets.js';

const END = Clutter.ActorAlign.END, CENTER = Clutter.ActorAlign.CENTER, FILL = Clutter.ActorAlign.FILL, START = Clutter.ActorAlign.START;
const INNER = 332; // 372 minus two margins of 20
const POWER_MODES = {'power-saver': tr('Eco'), balanced: tr('Balanced'), performance: 'Performance'};
const caption = (t, p = {}) => txt(t, {t: 13, p: 600, style_class: 'muted', ...p});

export function* controls(b, watch) {
    const {state, engine, sound, brightness, music, network, bt, power} = b;
    const reveal = (a, v) => { if (a.present !== v) { a.present = a.visible = v; b.frame?.adjust?.(); } }; // the panel follows the height of its contents
    const column = stack({style: 'spacing:14px'});

    // sound and brightness
    const gs = sliderRow(sound.icon, INNER - 36, v => sound.set(v * 100), () => sound.s?.change_is_muted(!sound.muted));
    const gl = sliderRow('sun', INNER - 36, v => brightness.set(v), null);
    const dS = () => gs.update(sound.muted ? 0 : sound.vol / 100, sound.text, sound.icon), dL = () => { gl.visible = brightness.present; gl.update(brightness.v, pc(brightness.v * 100), 'sun'); };
    watch(sound, 'change', dS); watch(brightness, 'change', dL); dS(); dL();
    column.add_child(stack({style_class: 'card', style: 'padding:14px 18px', width: INNER}, gs, gl)); yield;

    // music
    const po = cover(engine, 64, 8), t1 = txt('', {p: 700, l: 160}), t2 = txt('', {t: 13, l: 160, style_class: 'muted'}), j = roundButton('play', () => music.togglePlay());
    const mus = row({style_class: 'card', style: 'padding:14px;spacing:14px', width: INNER}, po, stack({style: 'spacing:4px', x_expand: true, y_align: CENTER}, t1, t2), j);
    const dM = () => { reveal(mus, music.present); setText(t1, music.title); setText(t2, music.artist); po.reveal(music.cover, state.wallpaper); j.update(music.playing ? 'pause' : 'play'); };
    watch(music, 'change', dM); watch(state, 'wallpaper', dM); dM(); column.add_child(mus); yield;

    // quick settings, two per row
    const tile = (icon, name, onClick) => {
        const i = ic(icon, 18), c = button('tile', row({x_align: CENTER, style: 'spacing:10px'}, i, txt(name, {t: 13, p: 600})), onClick, {height: 48, width: (INNER - 10) / 2});
        c.update = (on, n = icon) => { if (on) c.add_style_class_name('on'); else c.remove_style_class_name('on'); paint(i, n, on ? T.onf : T.fg); };
        return c;
    };
    const wi = tile('wifi', 'Wi-Fi', () => network.set(!network.wifi)), bl = tile('bt', 'Bluetooth', () => bt.set(!bt.on)), fa = tile('img', tr('Live wallpaper'), () => state.set('animated', !state.animated));
    const app = Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop'), pa = tile('sliders', tr('Settings'), () => { state.close(); b.open(app); }), tiles = [wi, bl, fa, pa];
    const grid = stack({style: 'spacing:10px'});
    const arrange = () => {
        for (const x of tiles) x.get_parent()?.remove_child(x);
        grid.destroy_all_children();
        const v = [network.hasWifi && wi, bt.present && bl, fa, app && pa].filter(x => x);
        for (let k = 0; k < v.length; k += 2) grid.add_child(row({style: 'spacing:10px'}, ...v.slice(k, k + 2)));
        wi.update(network.wifi); bl.update(bt.on); fa.update(state.animated);
    };
    for (const [o, s] of [[network, 'change'], [bt, 'change'], [state, 'animated']]) watch(o, s, arrange);
    arrange(); column.add_child(grid); yield;
    column.connect('destroy', () => { for (const x of tiles) if (!x.get_parent()) x.destroy(); });

    // power mode
    const modes = row({style: 'spacing:10px'}), block = stack({style: 'spacing:10px'}, caption(tr('Power mode')), modes);
    const dA = () => {
        const {profiles, current} = power, k = `${profiles}`;
        if (modes.k !== k) { modes.k = k; modes.destroy_all_children(); for (const p of profiles) { const c = button('tile', txt(POWER_MODES[p], {t: 13, p: 600, x_align: CENTER}), () => power.set(p), {height: 40, width: (INNER - 10 * (profiles.length - 1)) / profiles.length}); c.mode = p; modes.add_child(c); } }
        for (const c of modes.get_children()) if (c.mode === current) c.add_style_class_name('on'); else c.remove_style_class_name('on');
        reveal(block, power.present);
    };
    watch(power, 'change', dA); dA(); column.add_child(block); yield;

    // styles
    const lS = (INNER - 20) / 3, samples = STYLES.map(s => [s, new Clutter.Actor({width: roundUp(lS), height: roundUp(58)})]), dS3 = () => { for (const [s, a] of samples) a.content = engine.images([[state.wallpaperOf(s), 0, 0, lS, 58]], roundUp(lS), roundUp(58), 9); };
    column.add_child(stack({style: 'spacing:10px'}, caption('Style'), row({style: 'spacing:10px'}, ...samples.map(([s, v]) => {
        const p = canvas({width: lS, height: 58}, v);
        if (s === state.style) p.add_child(new St.Widget({style_class: 'chosen', x: -5, y: -5, width: lS + 10, height: 68}));
        return stack({style: 'spacing:9px'}, button('', p, () => state.set('style', s)), txt(NAMES[s], {t: 13, p: 600, x_align: CENTER}));
    })))); yield;

    // current wallpaper, and all those of the style to pick from
    const ti = txt('', {t: 14, p: 700, x_expand: true}), inf = txt('', {t: 13, l: INNER, lines: 2, style_class: 'muted'});
    column.add_child(stack({style: 'spacing:6px', width: INNER}, row({height: 26}, ti, ...[['prev', -1], ['next', 1]].map(([i, d]) => { const r = roundButton(i, () => state.step(d), {size: 16}); r.translation_x = 10; return r; })), inf));
    const COL = 4, GAP = 8, RING = 4, lF = (INNER - (COL - 1) * GAP) / COL, hF = Math.round(lF * 9 / 16), {shelf} = state, lines = Math.ceil(shelf.length / COL);
    const place = n => [RING + n % COL * (lF + GAP), RING + Math.floor(n / COL) * (hF + GAP)], heightOf = n => n * (hF + GAP) - GAP + 2 * RING;
    const chosen = new St.Widget({style_class: 'chosen', style: 'border-width:2px;border-radius:10px;', width: lF + 2 * RING, height: hF + 2 * RING});
    const thumbnails = new Clutter.Actor({width: roundUp(INNER + 2 * RING), height: roundUp(heightOf(lines))}); // a single image for all the thumbnails
    const sheet = canvas({width: INNER + 2 * RING, height: heightOf(lines)}, thumbnails, ...shelf.map((id, n) => {
        const c = button('', null, () => state.pick(id), {width: lF, height: hF, accessible_name: state.catalogue.wallpapers[id].title}), [x, y] = place(n); c.set_position(x, y); return c;
    }), chosen); yield;
    const scroller = new St.ScrollView({child: stack({}, sheet), hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.EXTERNAL, width: INNER + 2 * RING, x: -RING, y: -RING}), frame = canvas({width: INNER, height: heightOf(2)}, scroller); // the ring around the chosen wallpaper overflows a little
    const dF = () => { setText(ti, state.details.title); setText(inf, state.details.info); const [x, y] = place(Math.max(0, shelf.indexOf(state.wallpaper))); chosen.set_position(x - RING, y - RING); };
    watch(state, 'wallpaper', () => { dF(); dS3(); }); dF();
    const adj = scroller.vadjustment; // open on the current wallpaper
    const revealChosen = () => { adj.value = Math.max(0, Math.min(adj.upper - adj.page_size, place(Math.max(0, shelf.indexOf(state.wallpaper)))[1] - (adj.page_size - hF) / 2)); };
    adj.connect('changed', revealChosen);
    column.add_child(frame); yield;

    // session: GNOME always asks for confirmation before logging out or powering off
    const s = SystemActions.getDefault();
    const endings = [['lock', tr('Lock'), 'LockScreen'], ['logout', tr('Log out'), 'Logout'], ['redo', tr('Restart'), 'Restart'], ['power', tr('Power off'), 'PowerOff']];
    const exits = row({style: 'spacing:8px', width: INNER}, ...endings.map(([i, t, k]) => button('tile', stack({style: 'spacing:5px', x_align: CENTER, y_align: CENTER}, ic(i, 18), txt(t, {t: 11, p: 600, x_align: CENTER})), () => { state.close(); s[`activate${k}`](); }, {height: 56, x_expand: true, accessible_name: t})));
    const dX = () => { endings.forEach(([, , k], i) => { exits.get_child_at_index(i).visible = s[`can${k}`]; }); reveal(exits, endings.some(x => s[`can${x[2]}`])); };
    for (const [, , k] of endings) watch(s, `notify::can${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`, dX);
    dX(); column.add_child(exits);
    /** Every time it opens: images requested again if missing, session rights read again, sheet placed on the current wallpaper. */
    const views = () => { dS3(); thumbnails.content = engine.images(shelf.map((id, n) => [id, ...place(n), lF, hF]), thumbnails.width, thumbnails.height, 7); };
    column.open = () => { s.forceUpdate(); views(); revealChosen(); }; views();
    /** Small screen: the sheet scrolls. Returns the total height. */
    column.fit = free => {
        const others = column.get_preferred_height(INNER)[1] - frame.height, h = Math.min(heightOf(lines), Math.max(heightOf(2), free - others));
        scroller.height = h; frame.height = h - 2 * RING; column.queue_relayout();
        return others + frame.height;
    };
    return column;
}

export function* history(b, watch) {
    const {state, notifs} = b, column = stack({style: 'spacing:14px'});
    const clearButton = button('link', txt(tr('Clear all'), {t: 13, p: 600}), () => notifs.clear(), {y_align: CENTER});
    column.add_child(row({height: 28, width: INNER}, txt('Notifications', {t: 16, p: 700, x_expand: true}), clearButton));
    const empty = stack({width: INNER, style: 'spacing:12px;padding:22px 0 26px 0'}, ic('bell', 26, T.mut), txt(tr('Nothing new'), {style_class: 'muted', x_align: CENTER}));
    const list = stack({style: 'spacing:8px'}), scroller = new St.ScrollView({child: list, hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.EXTERNAL, width: INNER, style: 'max-height:560px'});
    const fill = () => {
        const l = notifs.list;
        list.destroy_all_children();
        empty.visible = !l.length; clearButton.visible = scroller.visible = l.length > 0;
        for (const n of l) {
            const f = notifs.details(n), textWidth = INNER - 14 - 30 - 13 - 40;
            const text = stack({style: 'spacing:3px', width: textWidth}, txt(f.title, {p: 700, l: textWidth}));
            if (f.text) text.add_child(txt(f.text, {t: 13, l: textWidth, style_class: 'muted', lines: 3}));
            text.add_child(txt([f.app, timeOf(f.date)].filter(x => x).join('  ·  '), {t: 12, l: textWidth, style_class: 'muted', css: 'padding-top:2px'}));
            const line = overlay({style_class: 'card', width: INNER, reactive: true},
                button('', row({style: 'padding:13px 0 13px 14px;spacing:13px', y_align: START}, f.gicon ? new St.Icon({gicon: f.gicon, icon_size: 30, y_align: START}) : ic('bell', 30), text), () => { state.close(); notifs.activate(n); }, {x_expand: true, x_align: START}));
            const x = roundButton('x', () => notifs.close(n), {size: 13, side: 28}); x.x_align = END; x.y_align = START; x.x_expand = x.y_expand = true; x.style = 'margin:6px';
            line.add_child(x); list.add_child(line);
        }
        b.frame.adjust?.();
    };
    watch(notifs, 'change', fill); fill();
    column.add_child(empty); column.add_child(scroller); yield;
    return column;
}

/** Dashboard: time, music, machine. 940 × 250. */
export function dashboard(b, watch) {
    const {state, engine, music} = b, c = (940 - 76 - 72) / 3, view = canvas({width: 940, height: 250});
    const put = (a, x) => { a.set_position(x, 30); view.add_child(a); return a; };

    const h = txt(state.hm, {t: 60, p: 700, n: 1, css: 'letter-spacing:-1.2px'}), jo = txt(state.longDay, {style_class: 'muted'});
    watch(state, 'time', () => { setText(h, state.hm); setText(jo, state.longDay); });
    const bt = (i, t, f) => pill([ic(i), txt(t, {t: 13, p: 600})], {onClick: f});
    put(stack({width: c * 1.05}, h, gap(1, 6), jo, gap(1, 20), row({style: 'spacing:8px'}, bt('cog', tr('Controls'), () => state.toggle('cc')), bt('img', tr('Next wallpaper'), () => { lastTouch.x = .5; state.step(1); }))), 38);

    const lib = caption(''), po = cover(engine, 64, 8), t1 = txt('', {p: 700, l: c - 78}), t2 = txt('', {t: 13, l: c - 78, lines: 2, style_class: 'muted'});
    const eq = musicBars(28, 40, (c - 81) / 28, 3), pr = roundButton('prev', () => music.previous()), le = roundButton('play', () => music.togglePlay()), su = roundButton('next', () => music.next());
    const dM = () => {
        setText(lib, music.present ? tr('Now playing') : tr('Music')); setText(t1, music.title || tr('No player open')); setText(t2, music.present ? music.artist : tr('Play something and it shows up here'));
        po.reveal(music.cover, state.wallpaper); eq.setPlaying(music.playing);
        pr.update('prev', !!music.p?.canGoPrevious); le.update(music.playing ? 'pause' : 'play', music.present); su.update('next', !!music.p?.canGoNext);
    };
    watch(music, 'change', dM); watch(state, 'wallpaper', dM); dM();
    put(stack({width: c}, lib, gap(1, 12), row({style: 'spacing:14px'}, po, stack({style: 'spacing:4px', y_align: CENTER}, t1, t2)), gap(1, 14), eq, gap(1, 10), row({x_align: CENTER, style: 'spacing:12px'}, pr, le, su)), 38 + c * 1.05 + 36);

    const l = c * .95, to = v => v >= 1000 ? tr('{0} TB', num(v / 1000, 1)) : go(v);
    const duration = s => { const x = Math.floor(s / 3600), j = Math.floor(x / 24); const mn = String(Math.floor(s / 60) % 60).padStart(2, '0'); return j ? tr('{0}d {1}h', j, x % 24) : tr('{0}h {1}m', x, mn); };
    const jd = gauge(tr('Disk'), l, T.c[0]), jm = gauge(tr('Memory'), l, T.c[1]), jg = gauge(tr('Graphics card'), l, T.c[2]), al = txt('', {t: 13, style_class: 'muted'});
    const dS = () => {
        const m = state.m;
        jd.update(m.diskMax < 100 ? `${num(m.disk, 1)} / ${go(m.diskMax, 1)}` : `${to(m.disk ?? 0)} / ${to(m.diskMax ?? 0)}`, m.disk / m.diskMax);
        jm.update(`${num(m.ram, 1)} / ${go(m.ramMax, 1)}`, m.ram / m.ramMax);
        jg.visible = (m.watt ?? m.gpuTemp ?? null) !== null; jg.update([(m.watt ?? null) !== null && `${num(m.watt)} W`, (m.gpuTemp ?? null) !== null && `${num(m.gpuTemp)}°`].filter(x => x).join(', '), (m.watt ?? 0) / (m.wattMax || 1));
        setText(al, tr('Up for {0}', duration(m.uptime ?? 0)));
    };
    watch(state, 'readings', dS); dS();
    put(stack({width: l, style: 'spacing:12px'}, caption(tr('System')), jd, jm, jg, al), 940 - 38 - l);
    return view;
}
