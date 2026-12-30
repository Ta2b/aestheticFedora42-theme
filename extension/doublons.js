// Extensions qui tiennent la même place que Bureau : dock, menu, barre du haut. Il les met en pause, et « bureau arrete » les rend.
import GLib from 'gi://GLib';

const DOUBLONS = ['dash-to-dock@micxgx.gmail.com', 'dash-to-panel@jderose9.github.com', 'ubuntu-dock@ubuntu.com', 'arcmenu@arcmenu.com', 'openbar@neuromorph', 'top-bar-organizer@julian.gse.jsts.xyz', 'rezmon@azz.lol'];
export const AVANT = GLib.build_filenamev([GLib.get_user_config_dir(), 'bureau', 'avant.json']);
export const double = u => DOUBLONS.includes(u);

/** La liste sans doublons, Bureau en tête : GNOME relance toutes les extensions placées après celle qu'on coupe. */
export function sans(liste, moi) { return [moi, ...liste.filter(u => u !== moi && !double(u))]; }
/** Note la liste d'origine, si elle contient quelque chose à rendre. */
export function note(liste, moi) {
    if (!liste.some(double)) return;
    GLib.mkdir_with_parents(GLib.path_get_dirname(AVANT), 0o755);
    GLib.file_set_contents(AVANT, JSON.stringify(liste.filter(u => u !== moi)));
}
