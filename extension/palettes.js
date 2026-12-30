// The three styles, always at night. For the terminal, "ansi" holds its 16 colors and "glass" its opacity.
import {tr} from './i18n.js';

export const STYLES = ['ink', 'bands', 'sky'];
export const NAMES = {ink: tr('Ink'), bands: tr('Bands'), sky: tr('Sky')};
export const PALETTES = {
    ink: {font: 'Barlow Semi Condensed', digits: 'Barlow Semi Condensed', sf: '#121213', sf2: '#202022', fg: '#eceae4', mut: '#a9a7a1', ln: '#eceae4', lw: 2, on: '#eceae4', onf: '#121212', ac: '#ff7a5c', c: ['#eceae4', '#eceae4', '#eceae4', '#eceae4'], rad: 99, r2: 8, dots: .12, glass: .9,
        ansi: ['#202022', '#ff7a5c', '#b9c7a3', '#e3c58f', '#a9b8c9', '#d3abb0', '#a9c4be', '#c9c6be', '#7d7b75', '#ff9a80', '#d0dcbc', '#f1dab0', '#c6d2df', '#e6c6ca', '#c6dbd6', '#eceae4']},
    bands: {font: 'Rubik', digits: 'Rubik', sf: '#2b2a27', sf2: '#3a3834', fg: '#eee2c7', mut: '#b5ab93', ln: '#77734f', lw: 1.5, on: '#b0ab42', onf: '#1c1b16', ac: '#b0ab42', c: ['#84b97f', '#64a9ab', '#e6a63d', '#e2694a'], rad: 9, r2: 9, dots: 0, glass: .95,
        ansi: ['#3a3834', '#ec7a5b', '#9cc27a', '#e6a63d', '#7fb0cb', '#d39abb', '#74b9b6', '#cfc3a9', '#968e78', '#f59a7e', '#b5d695', '#f3c06a', '#a0c8de', '#e4b6d0', '#97d0cd', '#eee2c7']},
    sky: {font: 'Zen Maru Gothic', digits: 'Rubik', sf: '#16132f', sf2: '#25204a', fg: '#e6e4ff', mut: '#aea8da', ln: '#7f7bd8', lw: 1.5, on: '#ff7ab8', onf: '#1c1029', ac: '#ff7ab8', c: ['#ff7ab8', '#6ee3ff', '#8ff0b8', '#ffd577'], rad: 99, r2: 12, dots: 0, glass: .9,
        ansi: ['#25204a', '#ff7391', '#8ff0b8', '#ffd577', '#90a6ff', '#ff7ab8', '#6ee3ff', '#c5c1ec', '#7f79bd', '#ff9bb0', '#b4f7d0', '#ffe3a3', '#b3c2ff', '#ffa6d0', '#a3eeff', '#e6e4ff']},
};
export function rgb(h) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
export function alpha(h, a) { return `rgba(${rgb(h).join(',')},${a})`; }
export function mix(h, g, a) { const x = rgb(h), y = rgb(g); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * a)).join(',')})`; }
