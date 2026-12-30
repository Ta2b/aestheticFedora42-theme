// The three styles, always at night.
import {tr} from './i18n.js';

export const STYLES = ['ink', 'bands', 'sky'];
export const NAMES = {ink: tr('Ink'), bands: tr('Bands'), sky: tr('Sky')};
export const PALETTES = {
    ink: {font: 'Barlow Semi Condensed', digits: 'Barlow Semi Condensed', sf: '#121213', sf2: '#202022', fg: '#eceae4', mut: '#a9a7a1', ln: '#eceae4', lw: 2, on: '#eceae4', onf: '#121212', ac: '#ff7a5c', c: ['#eceae4', '#eceae4', '#eceae4', '#eceae4'], rad: 99, r2: 8, dots: .12},
    bands: {font: 'Rubik', digits: 'Rubik', sf: '#2b2a27', sf2: '#3a3834', fg: '#eee2c7', mut: '#b5ab93', ln: '#77734f', lw: 1.5, on: '#b0ab42', onf: '#1c1b16', ac: '#b0ab42', c: ['#84b97f', '#64a9ab', '#e6a63d', '#e2694a'], rad: 9, r2: 9, dots: 0},
    sky: {font: 'Zen Maru Gothic', digits: 'Rubik', sf: '#16132f', sf2: '#25204a', fg: '#e6e4ff', mut: '#aea8da', ln: '#7f7bd8', lw: 1.5, on: '#ff7ab8', onf: '#1c1029', ac: '#ff7ab8', c: ['#ff7ab8', '#6ee3ff', '#8ff0b8', '#ffd577'], rad: 99, r2: 12, dots: 0},
};
export function rgb(h) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
export function alpha(h, a) { return `rgba(${rgb(h).join(',')},${a})`; }
export function mix(h, g, a) { const x = rgb(h), y = rgb(g); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * a)).join(',')})`; }
