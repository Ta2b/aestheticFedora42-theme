// Extensions that fill the same spot as this one: dock, menu, top bar. They are paused, and "aesthetic stop" gives them back.
import GLib from 'gi://GLib';

const CONFLICTS = ['dash-to-dock@micxgx.gmail.com', 'dash-to-panel@jderose9.github.com', 'ubuntu-dock@ubuntu.com', 'arcmenu@arcmenu.com', 'openbar@neuromorph', 'top-bar-organizer@julian.gse.jsts.xyz', 'rezmon@azz.lol'];
export const BEFORE = GLib.build_filenamev([GLib.get_user_config_dir(), 'aesthetic', 'before.json']);
export const isConflict = u => CONFLICTS.includes(u);

/** The list without conflicts, this extension first: GNOME restarts every extension that comes after the one being turned off. */
export function without(list, self) { return [self, ...list.filter(u => u !== self && !isConflict(u))]; }
/** Remembers the original list, if it holds something to give back. */
export function remember(list, self) {
    if (!list.some(isConflict)) return;
    GLib.mkdir_with_parents(GLib.path_get_dirname(BEFORE), 0o755);
    GLib.file_set_contents(BEFORE, JSON.stringify(list.filter(u => u !== self)));
}
