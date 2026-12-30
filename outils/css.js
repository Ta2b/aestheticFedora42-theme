// Fabrique extension/stylesheet.css à partir des palettes. usage : gjs -m outils/css.js > extension/stylesheet.css
import {PALETTES, alpha, melange} from '../extension/palettes.js';
let o = '/* Fabriqué par outils/css.js : ne pas modifier à la main. */\n';
for (const [s, t] of Object.entries(PALETTES)) {
    const r = (sel, ...d) => { o += sel.split(',').map(x => `.b-${s}${x.trim() ? ' ' + x.trim() : ''}`).join(', ') + ` { ${d.join('; ')}; }\n`; };
    const creux = alpha(t.fg, .22), filet = alpha(t.fg, .16), bord = `border: ${t.lw}px solid ${t.ln}`;
    r('', `font-family: "${t.police}"`, 'font-size: 14px', 'font-weight: 500', `color: ${t.fg}`);
    r('.mut', `color: ${t.mut}`);
    // îlots
    r('.pil', `background-color: ${t.sf}`, bord, `border-radius: ${Math.min(15, t.rad)}px`, `padding: 0 ${13 - t.lw}px`, 'spacing: 9px', 'transition-duration: 160ms', 'font-size: 13px', 'font-weight: 600');
    r('.pil.carre', 'padding: 0');
    r('.pil.clq:hover', `background-color: ${t.sf2}`);
    r('.pil.act, .pil.clq:active', `background-color: ${t.on}`, `color: ${t.onf}`);
    r('.pil .panel-button, .bout .panel-button', 'padding: 0', `color: ${t.fg}`, 'font-weight: 600', 'font-size: 13px');
    r('.ecole StLabel', `font-family: "${t.chiffres}"`, 'font-feature-settings: "tnum"', 'font-weight: 600');
    r('.ecole .session-time', `color: ${t.mut}`, 'margin-left: 8px');
    r('.ecole .panel-status-menu-box', 'spacing: 0', 'padding: 0');
    r('.ecole.debout StLabel', 'font-size: 12px', 'text-align: center');
    r('.ecole.debout .session-time', 'margin: 3px 0 0 0');
    r('.fleche', 'border-radius: 11px', 'transition-duration: 140ms');
    r('.fleche:hover', `background-color: ${creux}`);
    r('.pil .system-status-icon, .bout .system-status-icon', 'icon-size: 15px');
    // encoche, volets, bulles
    r('.corps', `background-color: ${t.sf}`, bord, 'border-radius: 20px', 'box-shadow: 0 0 1px 3px rgba(0,0,0,.2)');
    r('.corps.petit', 'border-radius: 16px');
    r('.volet', `background-color: ${t.sf}`, bord, 'border-radius: 16px');
    r('.bulle', `background-color: ${t.sf}`, bord, 'border-radius: 12px');
    r('.carte', `background-color: ${t.sf2}`, 'border-radius: 12px');
    r('.puce', `background-color: ${t.on}`, `border-radius: ${t.r2}px`);
    r('.puce.appli', `background-color: ${t.sf2}`);
    // boutons
    r('.rond', 'border-radius: 17px', 'background-color: transparent', 'transition-duration: 140ms');
    r('.rond:hover', `background-color: ${creux}`);
    r('.rond:insensitive', 'opacity: 90');
    r('.tuile', `background-color: ${t.sf2}`, 'border-radius: 12px', 'transition-duration: 160ms', 'font-size: 13px', 'font-weight: 600');
    r('.tuile:hover', `background-color: ${melange(t.sf2, t.fg, .08)}`);
    r('.tuile.act', `background-color: ${t.on}`, `color: ${t.onf}`);
    r('.lien', `color: ${t.mut}`, 'font-size: 13px', 'font-weight: 600');
    r('.lien:hover', `color: ${t.fg}`);
    r('.ligne', `border-radius: ${t.r2}px`, 'font-size: 13px', 'font-weight: 600');
    r('.ligne:hover', `background-color: ${t.on}`, `color: ${t.onf}`);
    r('.case', `border-radius: ${t.r2}px`, 'font-weight: 600');
    r('.case.sel', `background-color: ${t.on}`, `color: ${t.onf}`);
    r('.case.sel .mut', `color: ${t.onf}`);
    r('.touche', `border: 1.5px solid ${t.onf}`, 'border-radius: 5px', 'padding: 0 6.5px', 'font-size: 12px');
    r('.choisi', `border: 3px solid ${t.ac}`, 'border-radius: 13px');
    // barre
    r('.barre', `background-color: ${alpha(t.sf, .72)}`, bord, 'border-radius: 18px');
    r('.pleine', `background-color: ${t.sf}`, bord, 'border-radius: 18px');
    r('.survol', `background-color: ${t.fg}`, 'border-radius: 8px');
    r('.bout', 'font-size: 13px', 'font-weight: 600');
    r('.apercu', `background-color: ${t.sf2}`, 'border-radius: 6px');
    r('.contour', `border: 2px solid ${t.ac}`, 'border-radius: 6px');
    // traits et saisie
    r('.creux', `background-color: ${creux}`);
    r('.filet', `background-color: ${filet}`);
    r('.champ', 'background-color: transparent', 'border: none', 'box-shadow: none', 'padding: 0', 'font-size: 24px', 'font-weight: 600', `color: ${t.fg}`, `caret-color: ${t.ac}`, 'caret-size: 2px', `selection-background-color: ${t.ac}`, `selected-color: ${t.onf}`);
    r('.champ StLabel.hint-text', `color: ${t.mut}`, 'font-size: 24px', 'font-weight: 500');
    r('.glissiere', '-barlevel-height: 6px', `-barlevel-background-color: ${creux}`, `-barlevel-active-background-color: ${t.ac}`, '-barlevel-border-width: 0px', '-barlevel-overdrive-color: ' + t.ac, '-barlevel-overdrive-separator-width: 0px', '-slider-handle-radius: 8px', '-slider-handle-border-width: 0px', `color: ${t.fg}`, 'height: 24px');
}
print(o.trimEnd());
