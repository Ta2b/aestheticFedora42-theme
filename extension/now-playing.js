// What is playing, in one line: bars that dance, the title, then the artist. The same in the top islands and in the solid taskbar, always on the left.
import {tr} from './i18n.js';
import {T, animate, canvas, ic, musicBars, setText, paint, pix, SMOOTH, txt} from './widgets.js';

const BARS = 5, WIDE = BARS * 5 - 2;

/** The bars turn into a pause sign under the pointer: clicking there pauses, clicking the title opens the dashboard, with the cover and the other controls. */
export function nowPlaying(b, {title = true, artist = false} = {}) {
    const {state, music} = b, bars = musicBars(BARS, 14, 3, 2), sign = ic('pause', 16), p = {t: 13, p: 600};
    const zone = canvas({width: WIDE, height: 16, y_align: sign.y_align}, bars, sign); bars.set_position(0, 1); sign.set_position(pix((WIDE - 16) / 2), 0); sign.opacity = 0;
    const ti = title ? txt('', p) : null, ar = title && artist ? txt('', {...p, style_class: 'muted'}) : null, base = [ti, ar].map(x => x?.style ?? '');
    let hover = false, room = Infinity, shown = null;
    const sync = () => {
        const run = music.playing, s = hover || !run; bars.setPlaying(run);
        paint(sign, run ? 'pause' : 'play', hover ? T.fg : T.mut);
        if (s !== shown) { const ms = shown === null ? 0 : 150; shown = s; animate(bars, {opacity: s ? 0 : 255}, ms, SMOOTH); animate(sign, {opacity: s ? 255 : 0}, ms, SMOOTH); }
        if (!title) return;
        setText(ti, music.title); ti.style_class = run ? '' : 'muted'; ti.visible = room > 60 && !!music.title;
        if (ar) { const a = music.artist; setText(ar, a); ar.visible = room > 420 && !!a && !music.title.toLowerCase().includes(a.toLowerCase()); } // videos often repeat the name of the channel
    };
    return {
        parts: [zone, ti, ar].filter(Boolean), sync, name: tr('Now playing'),
        hovered: v => { hover = v; sync(); },
        click: () => { if (!title || !ti.visible || global.get_pointer()[0] < ti.get_transformed_position()[0] - 4) music.togglePlay(); else state.toggle('dash'); },
        /** Never wider than the room there is. */
        fit: v => { if (v === room || !title) return; room = v; ti.style = `${base[0]}max-width:${Math.max(0, Math.min(300, v))}px;`; if (ar) ar.style = `${base[1]}max-width:${Math.max(0, Math.min(160, v - 300))}px;`; sync(); },
    };
}
