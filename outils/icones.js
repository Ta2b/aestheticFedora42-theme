// Fabrique extension/icones.js : chaque tracé devient une suite de points, que l'extension peint elle-même sans passer par un lecteur de SVG.
// usage : gjs -m outils/icones.js > extension/icones.js
import {TRACES} from './traces.js';

const PAS = .35; // longueur visée d'un segment de courbe, sur une grille de 24
const r2 = v => Math.round(v * 100) / 100;
function courbe(l, x0, y0, x1, y1, x2, y2, x3, y3) {
    const n = Math.max(4, Math.ceil((Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2)) / PAS));
    for (let i = 1; i <= n; ++i) { const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; l.push(a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3); }
}
/** Arc SVG (annexe F.6 de la norme), sans rotation : les icônes n'en ont pas. */
function arc(l, x0, y0, rx, ry, grand, sens, x, y) {
    const dx = (x0 - x) / 2, dy = (y0 - y) / 2, g = dx * dx / (rx * rx) + dy * dy / (ry * ry);
    if (g > 1) { rx *= Math.sqrt(g); ry *= Math.sqrt(g); }
    const k = (grand === sens ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx) / (rx * rx * dy * dy + ry * ry * dx * dx)));
    const cx1 = k * rx * dy / ry, cy1 = -k * ry * dx / rx, cx = cx1 + (x0 + x) / 2, cy = cy1 + (y0 + y) / 2;
    const a0 = Math.atan2((dy - cy1) / ry, (dx - cx1) / rx); let da = Math.atan2((-dy - cy1) / ry, (-dx - cx1) / rx) - a0;
    if (sens && da < 0) da += 2 * Math.PI; if (!sens && da > 0) da -= 2 * Math.PI;
    const n = Math.max(4, Math.ceil(Math.abs(da) * Math.max(rx, ry) / PAS));
    for (let i = 1; i <= n; ++i) { const a = a0 + da * i / n; l.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a)); }
}
function trace(d) {
    const j = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g), L = []; let i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, px = null, py = null, l = null;
    const n = () => { const v = Number(j[i++]); if (Number.isNaN(v)) throw new Error(`tracé illisible : ${d}`); return v; };
    while (i < j.length) {
        if (/[a-zA-Z]/.test(j[i])) c = j[i++]; else if (c === 'M') c = 'L'; else if (c === 'm') c = 'l';
        const rel = c === c.toLowerCase(), X = () => n() + (rel ? x : 0), Y = () => n() + (rel ? y : 0), C = c.toUpperCase(); let qx = null, qy = null;
        if (C !== 'M' && C !== 'Z' && l === null) L.push(l = [x, y]); // reprise après une fermeture
        if (C === 'M') { x = X(); y = Y(); sx = x; sy = y; L.push(l = [x, y]); } else if (C === 'L') { x = X(); y = Y(); l.push(x, y); } else if (C === 'H') { x = X(); l.push(x, y); } else if (C === 'V') { y = Y(); l.push(x, y); } else if (C === 'C' || C === 'S') {
            const [a, b] = C === 'C' ? [X(), Y()] : px === null ? [x, y] : [2 * x - px, 2 * y - py], e = X(), f = Y(), g = X(), h = Y();
            courbe(l, x, y, a, b, e, f, g, h); [qx, qy] = [e, f]; x = g; y = h;
        } else if (C === 'A') { const rx = n(), ry = n(); n(); const gr = n(), se = n(), a = X(), b = Y(); arc(l, x, y, rx, ry, !!gr, !!se, a, b); x = a; y = b; } else if (C === 'Z') { l?.push(sx, sy); x = sx; y = sy; l = null; } else throw new Error(`commande inconnue ${c}`);
        px = qx; py = qy;
    }
    return L;
}
function rectangle(x, y, w, h, r) {
    return trace(r ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`);
}
let o = '// Fabriqué par outils/icones.js à partir de outils/traces.js : ne pas modifier à la main.\nexport const LIGNES = {\n';
for (const [nom, svg] of Object.entries(TRACES)) {
    const L = [];
    for (const [, balise, attrs] of svg.matchAll(/<(\w+)([^>]*)\/>/g)) {
        const a = k => Number(new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(attrs)?.[1] ?? 0);
        if (balise === 'path') L.push(...trace(/\sd="([^"]*)"/.exec(attrs)[1]));
        else if (balise === 'rect') L.push(...rectangle(a('x'), a('y'), a('width'), a('height'), a('rx')));
        else if (balise === 'circle') { const x = a('cx'), y = a('cy'), r = a('r'); L.push(...trace(`M${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}`)); } else throw new Error(`forme inconnue ${balise}`);
    }
    o += ` ${JSON.stringify(nom)}: ${JSON.stringify(L.map(l => l.map(r2)))},\n`;
}
print(`${o}};`);
