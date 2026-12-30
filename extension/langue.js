// Textes de l'interface en français ou en anglais, selon la langue de la session. Toute autre langue donne l'anglais.
import GLib from 'gi://GLib';

const [, l = 'en', pays = l === 'fr' ? 'FR' : 'US'] = /^(fr|en)(?:_([A-Z]{2}))?(?=[.@]|$)/.exec(GLib.get_language_names()[0]) ?? [];
export const FR = l === 'fr';
/** Langue des dates, comme « en-US ». */
export const LANGUE = `${l}-${pays}`;
/** Le texte à montrer. */
export const mot = FR ? fr => fr : (_, en) => en;
