// frame probe: to paste before the code given to ext.sh. measure(name, ms, f) runs f and reports how smooth the next ms were.
const readGpu = () => { const o = {}; for (const i of Gio.File.new_for_path('/proc/self/fdinfo').enumerate_children('standard::name', 0, null)) { let t; try { t = new TextDecoder().decode(GLib.file_get_contents(`/proc/self/fdinfo/${i.get_name()}`)[1]); } catch { continue; } const c = /drm-client-id:\s*(\d+)/.exec(t), r = /drm-engine-render:\s*(\d+) ns/.exec(t); if (c && r) o[c[1]] = Number(r[1]); } return Object.values(o).reduce((a, b) => a + b, 0) / 1e6; };
const readCpu = () => { const s = new TextDecoder().decode(GLib.file_get_contents('/proc/self/stat')[1]).split(') ')[1].split(' '); return (Number(s[11]) + Number(s[12])) * 10; };
globalThis.slow ??= [];
const measure = async (name, ms, f) => {
    const S = global.stage, t = GLib.get_monotonic_time, F = []; let a = 0;
    const ids = [S.connect('before-update', () => { a = t(); }), S.connect('after-update', () => { F.push([a, t()]); })];
    const g0 = readGpu(), c0 = readCpu(), d = t(); await f?.(); const took = (t() - d) / 1000; await sleep(Math.max(0, ms - took));
    const g1 = readGpu(), c1 = readCpu(), dt = (t() - d) / 1000; for (const i of ids) S.disconnect(i);
    for (const x of F) if (x[1] - x[0] > 6000) globalThis.slow.push([name, x[0], x[1]]); F.forEach((x, i) => { if (i && x[0] - F[i - 1][1] > 22000) globalThis.slow.push([`${name} (gap)`, F[i - 1][1], x[0]]); }); if (took > 4) globalThis.slow.push([`${name} (call)`, d, d + took * 1000]);
    const e = F.slice(1).map((x, i) => (x[0] - F[i][0]) / 1000), c = F.map(x => (x[1] - x[0]) / 1000).sort((x, y) => x - y), q = p => c.length ? Math.round(c[Math.min(c.length - 1, Math.floor(p * c.length))] * 10) / 10 : 0, r = x => Math.round(x * 10) / 10;
    return `${name.padEnd(22)} frames ${String(F.length).padStart(4)} of ${Math.round(dt / 16.67)}  skipped ${e.reduce((s, x) => s + Math.max(0, Math.round(x / 16.67) - 1), 0)}  worst gap ${r(Math.max(0, ...e))}  computing median ${q(.5)} p95 ${q(.95)} max ${q(1)}  first call ${r(took)}  CPU ${r((c1 - c0) / dt * 100)} %  GPU ${r((g1 - g0) / Math.max(1, F.length))} ms/frame`;
};
