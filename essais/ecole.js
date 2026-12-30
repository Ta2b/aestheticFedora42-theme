// Doublure des indicateurs de l'école, avec les mêmes boîtes et les mêmes textes. La vraie extension n'est jamais chargée dans le GNOME d'essai.
const PM = await import('resource:///org/gnome/shell/ui/panelMenu.js'), PopupMenu = await import('resource:///org/gnome/shell/ui/popupMenu.js'), St = (await import('gi://St')).default, Clutter = (await import('gi://Clutter')).default;
const C = Clutter.ActorAlign.CENTER, boite = (p = {}) => new St.BoxLayout({style_class: 'panel-status-menu-box', orientation: Clutter.Orientation.HORIZONTAL, y_align: C, ...p});
const pose = (nom, a) => { const b = new PM.Button(0, nom, false); b.add_child(a); Main.panel.addToStatusArea(nom, b); return b; };
const etat = pose('Notifier-Debugger', new St.Icon({gicon: new Gio.ThemedIcon({name: 'emblem-default'}), style_class: 'system-status-icon'})); etat.menu.addMenuItem(new PopupMenu.PopupMenuItem('Connectivity'));
const h = boite(); h.add_child(new St.Label({text: 'login@c1r2p3.42.fr', y_align: C}));
globalThis.duree = new St.Label({style_class: 'session-time', y_align: C, text: '1h 52m'}); h.add_child(globalThis.duree); const hote = pose('Notifier-Debugger-Hostname', h); hote.menu.addMenuItem(new PopupMenu.PopupMenuItem('Session time 1h 52m'));
const d = boite({x_align: C}), fond = new St.BoxLayout({style_class: 'disk-usage-progress-bg', style: 'width: 50px; height: 16px; border: 1px solid rgba(255,255,255,0.3); border-radius: 8px; margin-right: 8px; background-color: rgba(0,0,0,0.3);', y_align: C, x_align: Clutter.ActorAlign.START});
fond.add_child(new St.Widget({style_class: 'disk-usage-progress-bar', style: 'background-color: #e74c3c; height: 16px; border-radius: 7px; width: 46px;', y_align: Clutter.ActorAlign.START}));
globalThis.disque = new St.Label({text: '---%', y_align: C, style: 'font-weight: bold; min-width: 40px;'}); d.add_child(fond); d.add_child(globalThis.disque); pose('Disk-Usage', d); globalThis.disque.set_text('93%');
await dort(400);
