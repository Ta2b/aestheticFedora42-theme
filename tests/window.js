// Test window. usage: gjs -m window.js id title [max]
import Gtk from 'gi://Gtk?version=4.0';
import Gio from 'gi://Gio';
const [id, title, max] = ARGV;
const a = new Gtk.Application({application_id: id, flags: Gio.ApplicationFlags.NON_UNIQUE});
a.connect('activate', () => { const w = new Gtk.ApplicationWindow({application: a, title, default_width: 900, default_height: 560, child: new Gtk.Label({label: `<span size="30000">${title}</span>`, use_markup: true})}); if (max) w.maximize(); w.present(); });
a.run([]);
