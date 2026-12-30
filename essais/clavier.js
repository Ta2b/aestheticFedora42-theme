// clavier et souris virtuels du GNOME d'essai
const Clutter = (await import('gi://Clutter')).default, seat = Clutter.get_default_backend?.().get_default_seat?.() ?? global.stage.context.get_backend().get_default_seat();
globalThis.kb ??= seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE); globalThis.ms ??= seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
const T = () => GLib.get_monotonic_time(), K = Clutter;
const touches = async (...l) => { for (const k of l) { kb.notify_keyval(T(), k, 1); await dort(12); } for (const k of [...l].reverse()) { kb.notify_keyval(T(), k, 0); await dort(12); } await dort(60); };
const tape = async s => { for (const c of s) await touches(Clutter.unicode_to_keysym(c.codePointAt(0))); };
const souris = async (x, y, b) => { ms.notify_absolute_motion(T(), x, y); await dort(40); if (b) { ms.notify_button(T(), b, 1); await dort(40); ms.notify_button(T(), b, 0); await dort(60); } };
