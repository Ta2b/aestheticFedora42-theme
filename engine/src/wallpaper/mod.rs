//! Live wallpaper: its own Wayland windows, drawn by the graphics card, outside gnome-shell.
mod render;
mod scene;
mod surface;

use smithay_client_toolkit::reexports::calloop::channel::{self, Sender};
use std::sync::OnceLock;

pub use surface::close;

pub enum Order {
    /// New wallpaper, opening as a circle from (x, y), as a fraction of the screen.
    Pick { id: String, x: f64, y: f64 },
    Animate(bool),
    /// A window covers everything: nothing is drawn any more.
    Pause(bool),
    /// The requested wallpaper is on the graphics card, ready to be drawn.
    Ready { id: String, scene: Option<Box<render::Loaded>>, x: f64, y: f64 },
}

static ORDERS: OnceLock<Sender<Order>> = OnceLock::new();

pub fn start() {
    let (tx, rx) = channel::channel();
    if ORDERS.set(tx).is_err() { return; }
    std::thread::Builder::new().name("wallpaper".into()).spawn(move || {
        if let Err(e) = surface::run(rx) { eprintln!("wallpaper: {e}"); }
    }).expect("wallpaper thread");
}

pub fn order(o: Order) { if let Some(t) = ORDERS.get() { let _ = t.send(o); } }
