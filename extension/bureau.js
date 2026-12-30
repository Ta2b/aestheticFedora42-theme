// Installe, arrête, relance ou retire Bureau. Tout reste dans le dossier personnel, sans droits d'administration.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {AVANT, note, sans} from './doublons.js';
import {PERSO, ajoute, miens, oublie} from './fonds.js';
import {mot} from './langue.js';

const UUID = 'bureau@ta2b', ICI = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const DATA = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'share']), CONFIG = GLib.build_filenamev([GLib.get_user_config_dir(), 'bureau']);
const CIBLE = `${DATA}/gnome-shell/extensions/${UUID}`, POLICES = `${DATA}/fonts/bureau`, LIEN = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'bureau']);
const la = f => GLib.file_test(f, GLib.FileTest.EXISTS), dit = s => print(s);
const lance = (...a) => { const p = Gio.Subprocess.new(a, Gio.SubprocessFlags.NONE); p.wait(null); if (!p.get_successful()) throw new Error(mot(`${a[0]} a échoué`, `${a[0]} failed`)); };
const S = () => new Gio.Settings({schema_id: 'org.gnome.shell'});
const lit = s => s.get_strv('enabled-extensions');
function pose(s, l) { if (!s.set_strv('enabled-extensions', l)) throw new Error(mot('GNOME refuse de changer la liste des extensions', 'GNOME refuses to change the list of extensions')); Gio.Settings.sync(); }

/** Copie dans un dossier voisin, puis échange : une mise à jour coupée en route ne laisse rien de cassé. */
function installe() {
    const source = la(`${ICI}/../coeur/Cargo.toml`) ? GLib.path_get_dirname(ICI) : null;
    if (!source) throw new Error(mot('à lancer depuis le dossier du projet : ./install.sh', 'run it from the project folder: ./install.sh'));
    const coeur = [`${source}/bureau-coeur`, `${source}/coeur/target/release/bureau-coeur`].find(la);
    if (!coeur) throw new Error(mot('programme des fonds introuvable : il faut le compiler (voir README.md)', 'wallpaper program not found: it has to be compiled (see README.md)'));
    const neuf = `${CIBLE}.neuf`;
    lance('mkdir', '-p', GLib.path_get_dirname(CIBLE), GLib.path_get_dirname(LIEN), POLICES);
    lance('rm', '-rf', neuf);
    try {
        lance('cp', '-r', ICI, neuf); lance('cp', '-r', `${source}/donnees`, `${neuf}/donnees`); lance('cp', coeur, `${neuf}/bureau-coeur`);
        lance('glib-compile-schemas', '--strict', `${neuf}/schemas`);
    } catch (e) { lance('rm', '-rf', neuf); throw e; }
    lance('rm', '-rf', CIBLE); lance('mv', neuf, CIBLE);
    lance('cp', '-r', `${source}/polices/.`, POLICES); lance('fc-cache', POLICES);
    if (!la(LIEN) || GLib.file_test(LIEN, GLib.FileTest.IS_SYMLINK)) lance('ln', '-sfn', `${CIBLE}/bureau`, LIEN);
    active();
}
function connu() {
    try { return Gio.DBus.session.call_sync('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions', 'GetExtensionInfo', new GLib.Variant('(s)', [UUID]), null, Gio.DBusCallFlags.NONE, 2000, null).deepUnpack()[0].uuid !== undefined; } catch { return false; }
}
function active() {
    if (!la(`${CIBLE}/metadata.json`)) throw new Error(mot("Bureau n'est pas installé", 'Bureau is not installed'));
    const s = S(), l = lit(s), non = s.get_strv('disabled-extensions');
    if (non.includes(UUID)) s.set_strv('disabled-extensions', non.filter(u => u !== UUID));
    // GNOME connaît déjà Bureau : tout change d'un coup. Sinon la session ouverte reste telle quelle, et Bureau s'occupera des doublons à la prochaine.
    if (connu()) { note(l, UUID); pose(s, sans(l, UUID)); } else pose(s, [UUID, ...l.filter(u => u !== UUID)]);
    if (s.get_boolean('disable-user-extensions')) dit(mot('Attention : les extensions sont coupées dans GNOME (application Extensions).', 'Warning: extensions are turned off in GNOME (Extensions app).'));
    dit(mot("Bureau est prêt. S'il n'apparaît pas tout de suite, ferme ta session et rouvre-la.", 'Bureau is ready. If it does not show up right away, log out and back in.'));
}
/** Bureau s'en va, et les extensions qu'il avait mises en pause reviennent. */
function arrete() {
    const s = S(), l = lit(s).filter(u => u !== UUID); let avant = [];
    try { avant = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(AVANT)[1])); } catch { /* rien n'avait été mis en pause */ }
    pose(s, [...avant, ...l.filter(u => !avant.includes(u))]);
    if (la(AVANT)) GLib.unlink(AVANT);
    dit(mot('GNOME est revenu comme avant.', 'GNOME is back to how it was.'));
}
function retire() {
    arrete(); GLib.usleep(800000); // le temps que GNOME referme l'extension
    lance('rm', '-rf', CIBLE, POLICES, CONFIG, PERSO);
    if (GLib.file_test(LIEN, GLib.FileTest.IS_SYMLINK) && GLib.file_read_link(LIEN) === `${CIBLE}/bureau`) GLib.unlink(LIEN);
    lance('fc-cache', `${DATA}/fonts`);
    dit(mot('Bureau est entièrement retiré.', 'Bureau has been completely removed.'));
}
function etat() {
    const l = lit(S());
    dit(`${mot('installé :', 'installed:')} ${la(`${CIBLE}/metadata.json`) ? mot('oui', 'yes') : mot('non', 'no')}\n${mot('activé :', 'enabled:')} ${l.includes(UUID) ? mot('oui', 'yes') : mot('non', 'no')}\n${mot('extensions mises en pause :', 'paused extensions:')} ${la(AVANT) ? JSON.parse(new TextDecoder().decode(GLib.file_get_contents(AVANT)[1])).filter(u => !l.includes(u)).join(', ') || mot('aucune', 'none') : mot('aucune', 'none')}`);
}

const STYLES = {encre: 'encre', ink: 'encre', bandes: 'bandes', bands: 'bandes', ciel: 'ciel', sky: 'ciel'};
/** bureau ajoute image.jpg [autres images] [style] : sans style, celui qui est affiché. */
function ajoutes() {
    const l = ARGV.slice(1); let style = !la(l.at(-1) ?? '') && STYLES[l.at(-1)?.toLowerCase()];
    if (style) l.pop(); else try { style = STYLES[JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${CONFIG}/reglages.json`)[1])).style]; } catch { /* première fois */ }
    if (!l.length) throw new Error(mot('quelle image ? Par exemple : bureau ajoute ~/Images/plage.jpg ciel', 'which image? For example: bureau add ~/Pictures/beach.jpg sky'));
    for (const f of l) dit(mot('Fond ajouté : ', 'Wallpaper added: ') + ajoute(f, style || 'encre'));
}
/** bureau oublie titre : retire un fond ajouté. Sans titre, donne la liste. */
function oublies() {
    const t = ARGV.slice(1).join(' '), l = Object.values(miens().fonds).map(f => f.titre);
    if (!t) { dit(l.length ? l.join('\n') : mot('Aucun fond ajouté.', 'No wallpaper added.')); return; }
    if (!oublie(t)) throw new Error(mot(`aucun fond ajouté ne s'appelle « ${t} »`, `no added wallpaper is called “${t}”`));
    dit(mot('Fond retiré.', 'Wallpaper removed.'));
}

const f = {installe, active, arrete, retire, etat, install: installe, start: active, stop: arrete, remove: retire, status: etat, ajoute: ajoutes, add: ajoutes, oublie: oublies, forget: oublies}[ARGV[0]]; // chaque commande a son nom anglais
if (!f) { print(mot('usage : bureau active | arrete | retire | etat | ajoute image.jpg [encre|bandes|ciel] | oublie [titre]', 'usage: bureau start | stop | remove | status | add image.jpg [ink|bands|sky] | forget [title]')); System.exit(2); }
try { f(); } catch (e) { printerr(`bureau : ${e.message}`); System.exit(1); }
