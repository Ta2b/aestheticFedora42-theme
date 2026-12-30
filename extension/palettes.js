// Les trois styles, toujours de nuit.
import {mot} from './langue.js';

export const STYLES = ['encre', 'bandes', 'ciel'];
export const NOMS = {encre: mot('Encre', 'Ink'), bandes: mot('Bandes', 'Bands'), ciel: mot('Ciel', 'Sky')};
export const PALETTES = {
    encre: {police: 'Barlow Semi Condensed', chiffres: 'Barlow Semi Condensed', sf: '#121213', sf2: '#202022', fg: '#eceae4', mut: '#a9a7a1', ln: '#eceae4', lw: 2, on: '#eceae4', onf: '#121212', ac: '#ff7a5c', c: ['#eceae4', '#eceae4', '#eceae4', '#eceae4'], rad: 99, r2: 8, trame: .12},
    bandes: {police: 'Rubik', chiffres: 'Rubik', sf: '#2b2a27', sf2: '#3a3834', fg: '#eee2c7', mut: '#b5ab93', ln: '#77734f', lw: 1.5, on: '#b0ab42', onf: '#1c1b16', ac: '#b0ab42', c: ['#84b97f', '#64a9ab', '#e6a63d', '#e2694a'], rad: 9, r2: 9, trame: 0},
    ciel: {police: 'Zen Maru Gothic', chiffres: 'Rubik', sf: '#16132f', sf2: '#25204a', fg: '#e6e4ff', mut: '#aea8da', ln: '#7f7bd8', lw: 1.5, on: '#ff7ab8', onf: '#1c1029', ac: '#ff7ab8', c: ['#ff7ab8', '#6ee3ff', '#8ff0b8', '#ffd577'], rad: 99, r2: 12, trame: 0},
};
export function rvb(h) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
export function alpha(h, a) { return `rgba(${rvb(h).join(',')},${a})`; }
export function melange(h, g, a) { const x = rvb(h), y = rvb(g); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * a)).join(',')})`; }
