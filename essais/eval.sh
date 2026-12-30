#!/usr/bin/env python3
# exécute du JavaScript dans le GNOME d'essai. usage : eval.sh dossier 'code'
import sys, gi
from gi.repository import Gio, GLib
c = Gio.DBusConnection.new_for_address_sync(open(sys.argv[1] + '/bus').read().strip(), Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
print(c.call_sync('essai.Eval', '/essai', 'essai.Eval', 'Eval', GLib.Variant('(s)', (sys.argv[2],)), None, 0, 60000, None).unpack()[0])
