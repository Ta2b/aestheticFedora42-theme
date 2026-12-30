//! Fichiers personnels : index, recherche et derniers fichiers ouverts.
use serde_json::{Value, json};
use std::{cmp::Reverse, collections::{HashMap, VecDeque}, fs, path::{Path, PathBuf}, sync::LazyLock, time::{Duration, Instant, UNIX_EPOCH}};

struct Fichier { plat: String, chemin: PathBuf, date: u64 }
/// Liste relue au plus une fois par minute, et seulement quand on cherche.
#[derive(Default)]
pub struct Index { fichiers: Vec<Fichier>, le: Option<Instant> }

pub fn maison() -> PathBuf { std::env::var_os("HOME").map_or_else(|| "/".into(), PathBuf::from) }
fn dossier(var: &str, defaut: &str) -> PathBuf { std::env::var_os(var).filter(|v| !v.is_empty()).map_or_else(|| maison().join(defaut), PathBuf::from) }
fn date(p: &Path) -> u64 { fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs()) }

/// Minuscules sans accents, une lettre pour une lettre : les positions restent valables dans le texte d'origine.
fn plat(s: &str) -> String {
    s.chars().map(|c| match c.to_lowercase().next().unwrap_or(c) {
        'à' | 'â' | 'ä' | 'á' | 'ã' | 'å' => 'a', 'ç' => 'c', 'é' | 'è' | 'ê' | 'ë' => 'e', 'î' | 'ï' | 'í' | 'ì' => 'i', 'ñ' => 'n',
        'ô' | 'ö' | 'ó' | 'ò' | 'õ' => 'o', 'ù' | 'û' | 'ü' | 'ú' => 'u', 'ÿ' | 'ý' => 'y', '’' => '\'', x => x,
    }).collect()
}
/// Un mot commence par `q`.
fn debut_de_mot(n: &str, q: &str) -> bool { n.match_indices(q).any(|(i, _)| !n[..i].chars().next_back().is_some_and(char::is_alphanumeric)) }
/// 0 commence par, 1 un mot commence par, 2 contient, 9 rien.
fn note(n: &str, q: &str) -> u8 { if n.starts_with(q) { 0 } else if debut_de_mot(n, q) { 1 } else if n.contains(q) { 2 } else { 9 } }
/// Dossiers personnels déclarés par le système (~/.config/user-dirs.dirs).
fn perso(nom: &str) -> Option<PathBuf> {
    let t = fs::read_to_string(dossier("XDG_CONFIG_HOME", ".config").join("user-dirs.dirs")).or_else(|_| fs::read_to_string(maison().join(".config/user-dirs.dirs"))).unwrap_or_default();
    let v = t.lines().find_map(|l| l.strip_prefix(&format!("XDG_{nom}_DIR=")))?.trim_matches('"').replace("$HOME", &maison().to_string_lossy());
    let p = PathBuf::from(v.trim_end_matches('/')); (p != maison() && p.is_dir()).then_some(p)
}
fn fichiers() -> Vec<Fichier> {
    let mut o = vec![];
    for r in ["DESKTOP", "DOCUMENTS", "DOWNLOAD", "PICTURES", "MUSIC", "VIDEOS"].iter().filter_map(|n| perso(n)) {
        let mut pile = VecDeque::from([(r, 0)]);
        // trois niveaux et 20 000 noms au plus : assez pour retrouver un fichier, sans peser
        while let Some((d, niveau)) = pile.pop_front() && o.len() < 20_000 {
            for f in fs::read_dir(&d).into_iter().flatten().flatten() {
                let n = f.file_name().to_string_lossy().into_owned();
                if n.starts_with('.') { continue }
                if niveau < 2 && f.file_type().is_ok_and(|t| t.is_dir()) { pile.push_back((f.path(), niveau + 1)) }
                o.push(Fichier { plat: plat(&n), date: date(&f.path()), chemin: f.path() });
            }
        }
    }
    o
}

impl Index {
    pub fn cherche(&mut self, brut: &str, max: usize) -> Value {
        let q = plat(brut.trim());
        if q.chars().count() < 2 { return json!([]) }
        if self.le.is_none_or(|t| t.elapsed() > Duration::from_secs(60)) { self.fichiers = fichiers(); self.le = Some(Instant::now()); }
        let mut r: Vec<_> = self.fichiers.iter().filter_map(|f| { let s = note(&f.plat, &q); (s < 3).then_some((s, Reverse(f.date), &f.chemin)) }).collect();
        r.sort();
        r.iter().filter(|x| x.2.exists()).take(max).map(|x| fiche(x.2)).collect()
    }
}
/// Derniers fichiers ouverts, d'après la liste partagée par toutes les applications.
pub fn recents(n: usize) -> Value {
    let t = fs::read_to_string(dossier("XDG_DATA_HOME", ".local/share").join("recently-used.xbel")).or_else(|_| fs::read_to_string(maison().join(".local/share/recently-used.xbel"))).unwrap_or_default();
    let mut l: Vec<_> = t.split("<bookmark ").skip(1).filter_map(|b| {
        let b = b.split('>').next()?;
        let a = |k: &str| b.split_once(&format!("{k}=\"")).and_then(|(_, r)| r.split('"').next());
        Some((a("modified")?, decode(&a("href")?.strip_prefix("file://")?.replace("&amp;", "&").replace("&apos;", "'"))))
    }).collect();
    l.sort(); l.reverse();
    l.iter().map(|x| Path::new(&x.1)).filter(|p| !p.starts_with("/tmp") && p.is_file()).take(n).map(fiche).collect()
}
fn decode(s: &str) -> String {
    let (b, mut o, mut i) = (s.as_bytes(), vec![], 0);
    while i < b.len() {
        match (b[i], b.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok())) { (b'%', Some(v)) => { o.push(v); i += 3 } (c, _) => { o.push(c); i += 1 } }
    }
    String::from_utf8_lossy(&o).into_owned()
}
fn encode(s: &str, garde: &[u8]) -> String { s.bytes().map(|c| if c.is_ascii_alphanumeric() || garde.contains(&c) { (c as char).to_string() } else { format!("%{c:02X}") }).collect() }
pub fn url(p: &Path) -> String { format!("file://{}", encode(&p.to_string_lossy(), b"/-_.~")) }

/// (icône précise, icône de la famille) d'un fichier, d'après son extension.
fn icone(p: &Path) -> (String, String) {
    static EXT: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
        let mut m = HashMap::new();
        for l in fs::read_to_string("/usr/share/mime/globs2").unwrap_or_default().lines() {
            let mut c = l.split(':'); let (Some(_), Some(t), Some(g)) = (c.next(), c.next(), c.next()) else { continue };
            if let Some(e) = g.strip_prefix("*.") { m.entry(e.to_lowercase()).or_insert_with(|| t.to_owned()); }
        }
        m
    });
    if p.is_dir() { return ("folder".into(), "folder".into()) }
    let n = p.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    let t = n.match_indices('.').find_map(|(i, _)| EXT.get(&n[i + 1..])).map_or("application/octet-stream", String::as_str);
    let f = t.split('/').next().unwrap_or("");
    (t.replace('/', "-"), match f { "image" | "audio" | "video" | "text" | "font" => format!("{f}-x-generic"), _ => "text-x-generic".into() })
}
fn fiche(p: &Path) -> Value {
    let (ic, ic2) = icone(p); let n = |p: &Path| p.file_name().unwrap_or_default().to_string_lossy().into_owned();
    json!({"t": n(p), "ic": ic, "ic2": ic2, "sous": p.parent().map(n), "url": url(p), "genre": "fichier"})
}


#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn notes() { assert_eq!([note("editeur de texte", "edi"), note("editeur de texte", "texte"), note("firefox", "fox"), note("firefox", "xyz")], [0, 1, 2, 9]); assert_eq!(plat("Été À"), "ete a"); }
    #[test] fn adresses() { let p = Path::new("/a b/é#1.txt"); assert_eq!(url(p), "file:///a%20b/%C3%A9%231.txt"); assert_eq!(decode(&url(p)[7..]), "/a b/é#1.txt"); }
}
