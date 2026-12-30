// virtual keyboard and mouse of the test GNOME: to paste before the code given to ext.sh
const Clutter = (await import('gi://Clutter')).default, seat = Clutter.get_default_backend?.().get_default_seat?.() ?? global.stage.context.get_backend().get_default_seat();
globalThis.kb ??= seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE); globalThis.ms ??= seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
const T = () => GLib.get_monotonic_time(), K = Clutter;
const press = async (...l) => { for (const k of l) { kb.notify_keyval(T(), k, 1); await sleep(12); } for (const k of [...l].reverse()) { kb.notify_keyval(T(), k, 0); await sleep(12); } await sleep(60); };
const type = async s => { for (const c of s) await press(Clutter.unicode_to_keysym(c.codePointAt(0))); };
const mouse = async (x, y, b) => { ms.notify_absolute_motion(T(), x, y); await sleep(40); if (b) { ms.notify_button(T(), b, 1); await sleep(40); ms.notify_button(T(), b, 0); await sleep(60); } };
