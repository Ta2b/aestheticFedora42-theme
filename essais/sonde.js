// sonde d'images : à coller devant un code donné à b.sh. mesure(nom, ms, f) lance f et rend la fluidité pendant ms.
const lisGpu = () => { const o = {}; for (const i of Gio.File.new_for_path('/proc/self/fdinfo').enumerate_children('standard::name', 0, null)) { let t; try { t = new TextDecoder().decode(GLib.file_get_contents(`/proc/self/fdinfo/${i.get_name()}`)[1]); } catch { continue; } const c = /drm-client-id:\s*(\d+)/.exec(t), r = /drm-engine-render:\s*(\d+) ns/.exec(t); if (c && r) o[c[1]] = Number(r[1]); } return Object.values(o).reduce((a, b) => a + b, 0) / 1e6; };
const lisCpu = () => { const s = new TextDecoder().decode(GLib.file_get_contents('/proc/self/stat')[1]).split(') ')[1].split(' '); return (Number(s[11]) + Number(s[12])) * 10; };
globalThis.longs ??= [];
const mesure = async (nom, ms, f) => {
    const S = global.stage, t = GLib.get_monotonic_time, F = []; let a = 0;
    const ids = [S.connect('before-update', () => { a = t(); }), S.connect('after-update', () => { F.push([a, t()]); })];
    const g0 = lisGpu(), c0 = lisCpu(), d = t(); await f?.(); const pris = (t() - d) / 1000; await dort(Math.max(0, ms - pris));
    const g1 = lisGpu(), c1 = lisCpu(), dt = (t() - d) / 1000; for (const i of ids) S.disconnect(i);
    for (const x of F) if (x[1] - x[0] > 6000) globalThis.longs.push([nom, x[0], x[1]]); F.forEach((x, i) => { if (i && x[0] - F[i - 1][1] > 22000) globalThis.longs.push([`${nom} (trou)`, F[i - 1][1], x[0]]); }); if (pris > 4) globalThis.longs.push([`${nom} (appel)`, d, d + pris * 1000]);
    const e = F.slice(1).map((x, i) => (x[0] - F[i][0]) / 1000), c = F.map(x => (x[1] - x[0]) / 1000).sort((x, y) => x - y), q = p => c.length ? Math.round(c[Math.min(c.length - 1, Math.floor(p * c.length))] * 10) / 10 : 0, r = x => Math.round(x * 10) / 10;
    return `${nom.padEnd(22)} img ${String(F.length).padStart(4)} sur ${Math.round(dt / 16.67)}  sautées ${e.reduce((s, x) => s + Math.max(0, Math.round(x / 16.67) - 1), 0)}  pire trou ${r(Math.max(0, ...e))}  calcul méd ${q(.5)} p95 ${q(.95)} max ${q(1)}  1er appel ${r(pris)}  processeur ${r((c1 - c0) / dt * 100)} %  puce ${r((g1 - g0) / Math.max(1, F.length))} ms/img`;
};
