// Interface texts: written in English in the code, translated for French sessions. Any other language gets English.
import GLib from 'gi://GLib';

import FRENCH from './fr.js';

const [, l = 'en', country = l === 'fr' ? 'FR' : 'US'] = /^(fr|en)(?:_([A-Z]{2}))?(?=[.@]|$)/.exec(GLib.get_language_names()[0]) ?? [];
export const FR = l === 'fr';
/** Language of dates, such as "en-US". */
export const LANGUAGE = `${l}-${country}`;
/** The text to show, with {0}, {1}… replaced by the values given. */
export const tr = (text, ...values) => (FR ? FRENCH[text] ?? text : text).replace(/\{(\d)\}/g, (_, i) => values[i]);
