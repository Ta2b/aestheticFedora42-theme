// Stand-in for the school indicators, with the same boxes and the same texts. The real extension is never loaded in the test GNOME.
const PM = await import('resource:///org/gnome/shell/ui/panelMenu.js'), PopupMenu = await import('resource:///org/gnome/shell/ui/popupMenu.js'), St = (await import('gi://St')).default, Clutter = (await import('gi://Clutter')).default;
const C = Clutter.ActorAlign.CENTER, box = (p = {}) => new St.BoxLayout({style_class: 'panel-status-menu-box', orientation: Clutter.Orientation.HORIZONTAL, y_align: C, ...p});
const add = (name, a) => { const b = new PM.Button(0, name, false); b.add_child(a); Main.panel.addToStatusArea(name, b); return b; };
const status = add('Notifier-Debugger', new St.Icon({gicon: new Gio.ThemedIcon({name: 'emblem-default'}), style_class: 'system-status-icon'})); status.menu.addMenuItem(new PopupMenu.PopupMenuItem('Connectivity'));
const h = box(); h.add_child(new St.Label({text: 'login@c1r2p3.42.fr', y_align: C}));
globalThis.sessionTime = new St.Label({style_class: 'session-time', y_align: C, text: '1h 52m'}); h.add_child(globalThis.sessionTime); const host = add('Notifier-Debugger-Hostname', h); host.menu.addMenuItem(new PopupMenu.PopupMenuItem('Session time 1h 52m'));
const d = box({x_align: C}), groove = new St.BoxLayout({style_class: 'disk-usage-progress-bg', style: 'width: 50px; height: 16px; border: 1px solid rgba(255,255,255,0.3); border-radius: 8px; margin-right: 8px; background-color: rgba(0,0,0,0.3);', y_align: C, x_align: Clutter.ActorAlign.START});
groove.add_child(new St.Widget({style_class: 'disk-usage-progress-bar', style: 'background-color: #e74c3c; height: 16px; border-radius: 7px; width: 46px;', y_align: Clutter.ActorAlign.START}));
globalThis.diskUsage = new St.Label({text: '---%', y_align: C, style: 'font-weight: bold; min-width: 40px;'}); d.add_child(groove); d.add_child(globalThis.diskUsage); add('Disk-Usage', d); globalThis.diskUsage.set_text('93%');
await sleep(400);
