// Makes extension/stylesheet.css from the palettes. usage: gjs -m tools/stylesheet.js > extension/stylesheet.css
import {PALETTES, alpha, mix} from '../extension/palettes.js';
let o = '/* Made by tools/stylesheet.js: do not edit by hand. */\n';
for (const [s, t] of Object.entries(PALETTES)) {
    const r = (sel, ...d) => { o += sel.split(',').map(x => `.b-${s}${x.trim() ? ' ' + x.trim() : ''}`).join(', ') + ` { ${d.join('; ')}; }\n`; };
    const groove = alpha(t.fg, .22), rule = alpha(t.fg, .16), edge = `border: ${t.lw}px solid ${t.ln}`;
    r('', `font-family: "${t.font}"`, 'font-size: 14px', 'font-weight: 500', `color: ${t.fg}`);
    r('.muted', `color: ${t.mut}`);
    // islands
    r('.pill', `background-color: ${t.sf}`, edge, `border-radius: ${Math.min(15, t.rad)}px`, `padding: 0 ${13 - t.lw}px`, 'spacing: 9px', 'transition-duration: 160ms', 'font-size: 13px', 'font-weight: 600');
    r('.pill.square', 'padding: 0');
    r('.pill.clickable:hover', `background-color: ${t.sf2}`);
    r('.pill.on, .pill.clickable:active', `background-color: ${t.on}`, `color: ${t.onf}`);
    r('.pill .panel-button, .end .panel-button', 'padding: 0', `font-family: "${t.digits}"`, `color: ${t.fg}`, 'font-weight: 600', 'font-size: 13px');
    r('.school StLabel', `font-family: "${t.digits}"`, 'font-feature-settings: "tnum"', 'font-weight: 600');
    r('.school .session-time', `color: ${t.mut}`, 'margin-left: 8px');
    r('.school .panel-status-menu-box', 'spacing: 0', 'padding: 0');
    r('.school.upright StLabel', 'font-size: 12px', 'text-align: center');
    r('.school.upright .session-time', 'margin: 3px 0 0 0');
    r('.arrow', 'border-radius: 11px', 'transition-duration: 140ms');
    r('.arrow:hover', `background-color: ${groove}`);
    r('.pill .system-status-icon, .end .system-status-icon', 'icon-size: 15px');
    // notch, panels, bubbles
    r('.body', `background-color: ${t.sf}`, edge, 'border-radius: 20px', 'box-shadow: 0 0 1px 3px rgba(0,0,0,.2)');
    r('.body.small', 'border-radius: 16px');
    r('.panel', `background-color: ${t.sf}`, edge, 'border-radius: 16px');
    r('.bubble', `background-color: ${t.sf}`, edge, 'border-radius: 12px');
    r('.card', `background-color: ${t.sf2}`, 'border-radius: 12px');
    r('.chip', `background-color: ${t.on}`, `border-radius: ${t.r2}px`);
    r('.chip.app', `background-color: ${t.sf2}`);
    // buttons
    r('.round', 'border-radius: 17px', 'background-color: transparent', 'transition-duration: 140ms');
    r('.round:hover', `background-color: ${groove}`);
    r('.round:insensitive', 'opacity: 90');
    r('.tile', `background-color: ${t.sf2}`, 'border-radius: 12px', 'transition-duration: 160ms', 'font-size: 13px', 'font-weight: 600');
    r('.tile:hover', `background-color: ${mix(t.sf2, t.fg, .08)}`);
    r('.tile.on', `background-color: ${t.on}`, `color: ${t.onf}`);
    r('.link', `color: ${t.mut}`, 'font-size: 13px', 'font-weight: 600');
    r('.link:hover', `color: ${t.fg}`);
    r('.line', `border-radius: ${t.r2}px`, 'font-size: 13px', 'font-weight: 600');
    r('.line:hover', `background-color: ${t.on}`, `color: ${t.onf}`);
    r('.cell', `border-radius: ${t.r2}px`, 'font-weight: 600');
    r('.cell.selected', `background-color: ${t.on}`, `color: ${t.onf}`);
    r('.cell.selected .muted', `color: ${t.onf}`);
    r('.key', `border: 1.5px solid ${t.onf}`, 'border-radius: 5px', 'padding: 0 6.5px', 'font-size: 12px');
    r('.chosen', `border: 3px solid ${t.ac}`, 'border-radius: 13px');
    // taskbar
    r('.taskbar', `background-color: ${alpha(t.sf, .72)}`, edge, 'border-radius: 18px');
    r('.solid', `background-color: ${t.sf}`, edge, 'border-radius: 18px');
    r('.hover', `background-color: ${t.fg}`, 'border-radius: 8px');
    r('.end', 'font-size: 13px', 'font-weight: 600');
    r('.preview', `background-color: ${t.sf2}`, 'border-radius: 6px');
    r('.outline', `border: 2px solid ${t.ac}`, 'border-radius: 6px');
    // lines and input
    r('.groove', `background-color: ${groove}`);
    r('.rule', `background-color: ${rule}`);
    r('.field', 'background-color: transparent', 'border: none', 'box-shadow: none', 'padding: 0', 'font-size: 24px', 'font-weight: 600', `color: ${t.fg}`, `caret-color: ${t.ac}`, 'caret-size: 2px', `selection-background-color: ${t.ac}`, `selected-color: ${t.onf}`);
    r('.field StLabel.hint-text', `color: ${t.mut}`, 'font-size: 24px', 'font-weight: 500');
    r('.a-slider', '-barlevel-height: 6px', `-barlevel-background-color: ${groove}`, `-barlevel-active-background-color: ${t.ac}`, '-barlevel-border-width: 0px', '-barlevel-overdrive-color: ' + t.ac, '-barlevel-overdrive-separator-width: 0px', '-slider-handle-radius: 8px', '-slider-handle-border-width: 0px', `color: ${t.fg}`, 'height: 24px');
}
print(o.trimEnd());
