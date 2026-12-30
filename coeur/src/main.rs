//! Compagnon de l'extension GNOME « Bureau ». Il lit ses ordres sur l'entrée standard, un JSON par ligne,
//! répond sur la sortie standard, et s'arrête dès que l'extension ferme le tuyau.
mod fichiers;
mod fond;
mod images;
mod sondes;

use serde_json::{Value, json};
use std::{io::{BufRead, Write}, path::{Path, PathBuf}, sync::{LazyLock, mpsc}, time::Duration};

/// Dossier des fonds : à côté du programme une fois installé, ou donné par BUREAU_DONNEES.
pub fn donnees() -> &'static Path {
    static D: LazyLock<PathBuf> = LazyLock::new(|| std::env::var_os("BUREAU_DONNEES").map(PathBuf::from)
        .or_else(|| Some(std::env::current_exe().ok()?.parent()?.join("donnees"))).unwrap_or_else(|| "donnees".into()));
    &D
}
/// Dossier où sont les images d'un fond : ceux que la personne a ajoutés sont à part, dans ~/.local/share/bureau.
pub fn lieu(id: &str) -> PathBuf {
    let perso = fichiers::maison().join(".local/share/bureau");
    if perso.join("fonds").join(id).is_dir() { perso } else { donnees().into() }
}
/// Envoie un message à l'extension.
pub fn dis(v: Value) { let mut s = std::io::stdout().lock(); let _ = writeln!(s, "{v}").and_then(|()| s.flush()); }

fn main() {
    fond::demarre();
    let _ = std::thread::Builder::new().name("sondes".into()).spawn(|| { let mut s = sondes::Sondes::new(); s.mesure(); let mut t = 300; loop { std::thread::sleep(Duration::from_millis(t)); t = 2000; dis(json!({"mesures": s.mesure()})); } });
    let (questions, recues) = mpsc::channel::<Value>();
    let _ = std::thread::Builder::new().name("fichiers".into()).spawn(move || {
        let mut x = fichiers::Index::default();
        for v in recues { let nb = v["nb"].as_u64().unwrap_or(4) as usize; dis(json!({"n": v["n"], "r": if v["o"] == "recents" { fichiers::recents(nb) } else { x.cherche(v["q"].as_str().unwrap_or(""), nb) }})); }
    });
    for l in std::io::stdin().lock().lines() {
        let Ok(l) = l else { break };
        let Ok(v) = serde_json::from_str::<Value>(&l) else { continue };
        let n = |k: &str| v[k].as_f64().unwrap_or(0.5);
        match v["o"].as_str().unwrap_or("") {
            "fond" => fond::ordre(fond::Ordre::Choisit { id: v["id"].as_str().unwrap_or("").into(), x: n("x"), y: n("y") }),
            "anime" => fond::ordre(fond::Ordre::Anime(v["v"] == true)),
            "pause" => fond::ordre(fond::Ordre::Pause(v["v"] == true)),
            "cherche" | "recents" => { let _ = questions.send(v); }
            "images" => { let _ = std::thread::Builder::new().name("images".into()).spawn(move || dis(json!({"n": v["n"], "r": images::planche(&v)}))); }
            _ => {}
        }
    }
    fond::ferme();
    unsafe extern "C" { fn _exit(code: i32) -> !; }
    // SAFETY : rien à enregistrer, et les menus travaux de fin des pilotes graphiques sont inutiles.
    unsafe { _exit(0) }
}
