// Makes extension/icons.js: each path becomes a series of points, which the extension paints itself without going through an SVG reader.
// usage: gjs -m tools/icons.js > extension/icons.js
import {PATHS} from './icon-paths.js';

const STEP = .35; // target length of a curve segment, on a grid of 24
const r2 = v => Math.round(v * 100) / 100;
function curve(l, x0, y0, x1, y1, x2, y2, x3, y3) {
    const n = Math.max(4, Math.ceil((Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2)) / STEP));
    for (let i = 1; i <= n; ++i) { const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; l.push(a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3); }
}
/** SVG arc (appendix F.6 of the standard), without rotation: the icons have none. */
function arc(l, x0, y0, rx, ry, large, sweep, x, y) {
    const dx = (x0 - x) / 2, dy = (y0 - y) / 2, g = dx * dx / (rx * rx) + dy * dy / (ry * ry);
    if (g > 1) { rx *= Math.sqrt(g); ry *= Math.sqrt(g); }
    const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx) / (rx * rx * dy * dy + ry * ry * dx * dx)));
    const cx1 = k * rx * dy / ry, cy1 = -k * ry * dx / rx, cx = cx1 + (x0 + x) / 2, cy = cy1 + (y0 + y) / 2;
    const a0 = Math.atan2((dy - cy1) / ry, (dx - cx1) / rx); let da = Math.atan2((-dy - cy1) / ry, (-dx - cx1) / rx) - a0;
    if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI;
    const n = Math.max(4, Math.ceil(Math.abs(da) * Math.max(rx, ry) / STEP));
    for (let i = 1; i <= n; ++i) { const a = a0 + da * i / n; l.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a)); }
}
function parse(d) {
    const j = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g), L = []; let i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, px = null, py = null, l = null;
    const n = () => { const v = Number(j[i++]); if (Number.isNaN(v)) throw new Error(`cannot read path: ${d}`); return v; };
    while (i < j.length) {
        if (/[a-zA-Z]/.test(j[i])) c = j[i++]; else if (c === 'M') c = 'L'; else if (c === 'm') c = 'l';
        const rel = c === c.toLowerCase(), X = () => n() + (rel ? x : 0), Y = () => n() + (rel ? y : 0), C = c.toUpperCase(); let qx = null, qy = null;
        if (C !== 'M' && C !== 'Z' && l === null) L.push(l = [x, y]); // starting again after a closed shape
        if (C === 'M') { x = X(); y = Y(); sx = x; sy = y; L.push(l = [x, y]); } else if (C === 'L') { x = X(); y = Y(); l.push(x, y); } else if (C === 'H') { x = X(); l.push(x, y); } else if (C === 'V') { y = Y(); l.push(x, y); } else if (C === 'C' || C === 'S') {
            const [a, b] = C === 'C' ? [X(), Y()] : px === null ? [x, y] : [2 * x - px, 2 * y - py], e = X(), f = Y(), g = X(), h = Y();
            curve(l, x, y, a, b, e, f, g, h); [qx, qy] = [e, f]; x = g; y = h;
        } else if (C === 'A') { const rx = n(), ry = n(); n(); const big = n(), swp = n(), a = X(), b = Y(); arc(l, x, y, rx, ry, !!big, !!swp, a, b); x = a; y = b; } else if (C === 'Z') { l?.push(sx, sy); x = sx; y = sy; l = null; } else throw new Error(`command inconnue ${c}`);
        px = qx; py = qy;
    }
    return L;
}
function rectangle(x, y, w, h, r) {
    return parse(r ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`);
}
let o = '// Made by tools/icons.js from tools/icon-paths.js: do not edit by hand.\nexport const LINES = {\n';
for (const [name, svg] of Object.entries(PATHS)) {
    const L = [];
    for (const [, tag, attrs] of svg.matchAll(/<(\w+)([^>]*)\/>/g)) {
        const a = k => Number(new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(attrs)?.[1] ?? 0);
        if (tag === 'path') L.push(...parse(/\sd="([^"]*)"/.exec(attrs)[1]));
        else if (tag === 'rect') L.push(...rectangle(a('x'), a('y'), a('width'), a('height'), a('rx')));
        else if (tag === 'circle') { const x = a('cx'), y = a('cy'), r = a('r'); L.push(...parse(`M${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}`)); } else throw new Error(`unknown shape ${tag}`);
    }
    o += ` ${JSON.stringify(name)}: ${JSON.stringify(L.map(l => l.map(r2)))},\n`;
}
print(`${o}};`);
