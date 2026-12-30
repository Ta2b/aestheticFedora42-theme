//! Fond vivant : ses propres fenêtres Wayland, dessinées par la carte graphique, hors de gnome-shell.
mod rendu;
mod scene;
mod surface;

use smithay_client_toolkit::reexports::calloop::channel::{self, Sender};
use std::sync::OnceLock;

pub use surface::ferme;

pub enum Ordre {
    /// Nouveau fond, qui s'ouvre en cercle depuis (x, y), en fraction de l'écran.
    Choisit { id: String, x: f64, y: f64 },
    Anime(bool),
    /// Une fenêtre couvre tout : on ne dessine plus rien.
    Pause(bool),
    /// Le fond demandé est sur la carte graphique, prêt à être dessiné.
    Prete { id: String, scene: Option<Box<rendu::Active>>, x: f64, y: f64 },
}

static ORDRES: OnceLock<Sender<Ordre>> = OnceLock::new();

pub fn demarre() {
    let (tx, rx) = channel::channel();
    if ORDRES.set(tx).is_err() { return; }
    std::thread::Builder::new().name("fond".into()).spawn(move || {
        if let Err(e) = surface::boucle(rx) { eprintln!("fond : {e}"); }
    }).expect("fil du fond");
}

pub fn ordre(o: Ordre) { if let Some(t) = ORDRES.get() { let _ = t.send(o); } }
