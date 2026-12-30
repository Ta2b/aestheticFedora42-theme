//! Personal files: index, search and recently opened files.
use serde_json::{Value, json};
use std::{cmp::Reverse, collections::{HashMap, VecDeque}, fs, path::{Path, PathBuf}, sync::LazyLock, time::{Duration, Instant, UNIX_EPOCH}};

struct Entry { fold: String, path: PathBuf, date: u64 }
/// List read again at most once a minute, and only when searching.
#[derive(Default)]
pub struct Index { files: Vec<Entry>, read_at: Option<Instant> }

pub fn home() -> PathBuf { std::env::var_os("HOME").map_or_else(|| "/".into(), PathBuf::from) }
fn folder(var: &str, default: &str) -> PathBuf { std::env::var_os(var).filter(|v| !v.is_empty()).map_or_else(|| home().join(default), PathBuf::from) }
fn date(p: &Path) -> u64 { fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs()) }

/// Lowercase without accents, one letter for one letter: positions stay valid in the original text.
fn fold(s: &str) -> String {
    s.chars().map(|c| match c.to_lowercase().next().unwrap_or(c) {
        'à' | 'â' | 'ä' | 'á' | 'ã' | 'å' => 'a', 'ç' => 'c', 'é' | 'è' | 'ê' | 'ë' => 'e', 'î' | 'ï' | 'í' | 'ì' => 'i', 'ñ' => 'n',
        'ô' | 'ö' | 'ó' | 'ò' | 'õ' => 'o', 'ù' | 'û' | 'ü' | 'ú' => 'u', 'ÿ' | 'ý' => 'y', '’' => '\'', x => x,
    }).collect()
}
/// A word starts with `q`.
fn word_start(n: &str, q: &str) -> bool { n.match_indices(q).any(|(i, _)| !n[..i].chars().next_back().is_some_and(char::is_alphanumeric)) }
/// 0 starts with, 1 a word starts with, 2 contains, 9 nothing.
fn score(n: &str, q: &str) -> u8 { if n.starts_with(q) { 0 } else if word_start(n, q) { 1 } else if n.contains(q) { 2 } else { 9 } }
/// Personal folders declared by the system (~/.config/user-dirs.dirs).
fn user_dir(name: &str) -> Option<PathBuf> {
    let t = fs::read_to_string(folder("XDG_CONFIG_HOME", ".config").join("user-dirs.dirs")).or_else(|_| fs::read_to_string(home().join(".config/user-dirs.dirs"))).unwrap_or_default();
    let v = t.lines().find_map(|l| l.strip_prefix(&format!("XDG_{name}_DIR=")))?.trim_matches('"').replace("$HOME", &home().to_string_lossy());
    let p = PathBuf::from(v.trim_end_matches('/')); (p != home() && p.is_dir()).then_some(p)
}
fn files() -> Vec<Entry> {
    let mut o = vec![];
    for r in ["DESKTOP", "DOCUMENTS", "DOWNLOAD", "PICTURES", "MUSIC", "VIDEOS"].iter().filter_map(|n| user_dir(n)) {
        let mut queue = VecDeque::from([(r, 0)]);
        // three levels and 20,000 names at most: enough to find a file, without slowing anything down
        while let Some((d, level)) = queue.pop_front() && o.len() < 20_000 {
            for f in fs::read_dir(&d).into_iter().flatten().flatten() {
                let n = f.file_name().to_string_lossy().into_owned();
                if n.starts_with('.') { continue }
                if level < 2 && f.file_type().is_ok_and(|t| t.is_dir()) { queue.push_back((f.path(), level + 1)) }
                o.push(Entry { fold: fold(&n), date: date(&f.path()), path: f.path() });
            }
        }
    }
    o
}

impl Index {
    pub fn search(&mut self, raw: &str, max: usize) -> Value {
        let q = fold(raw.trim());
        if q.chars().count() < 2 { return json!([]) }
        if self.read_at.is_none_or(|t| t.elapsed() > Duration::from_secs(60)) { self.files = files(); self.read_at = Some(Instant::now()); }
        let mut r: Vec<_> = self.files.iter().filter_map(|f| { let s = score(&f.fold, &q); (s < 3).then_some((s, Reverse(f.date), &f.path)) }).collect();
        r.sort();
        r.iter().filter(|x| x.2.exists()).take(max).map(|x| details(x.2)).collect()
    }
}
/// Recently opened files, from the list shared by all applications.
pub fn recent(n: usize) -> Value {
    let t = fs::read_to_string(folder("XDG_DATA_HOME", ".local/share").join("recently-used.xbel")).or_else(|_| fs::read_to_string(home().join(".local/share/recently-used.xbel"))).unwrap_or_default();
    let mut l: Vec<_> = t.split("<bookmark ").skip(1).filter_map(|b| {
        let b = b.split('>').next()?;
        let a = |k: &str| b.split_once(&format!("{k}=\"")).and_then(|(_, r)| r.split('"').next());
        Some((a("modified")?, decode(&a("href")?.strip_prefix("file://")?.replace("&amp;", "&").replace("&apos;", "'"))))
    }).collect();
    l.sort(); l.reverse();
    l.iter().map(|x| Path::new(&x.1)).filter(|p| !p.starts_with("/tmp") && p.is_file()).take(n).map(details).collect()
}
fn decode(s: &str) -> String {
    let (b, mut o, mut i) = (s.as_bytes(), vec![], 0);
    while i < b.len() {
        match (b[i], b.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok())) { (b'%', Some(v)) => { o.push(v); i += 3 } (c, _) => { o.push(c); i += 1 } }
    }
    String::from_utf8_lossy(&o).into_owned()
}
fn encode(s: &str, keep: &[u8]) -> String { s.bytes().map(|c| if c.is_ascii_alphanumeric() || keep.contains(&c) { (c as char).to_string() } else { format!("%{c:02X}") }).collect() }
pub fn url(p: &Path) -> String { format!("file://{}", encode(&p.to_string_lossy(), b"/-_.~")) }

/// (exact icon, family icon) of a file, from its extension.
fn icon(p: &Path) -> (String, String) {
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
fn details(p: &Path) -> Value {
    let (ic, ic2) = icon(p); let n = |p: &Path| p.file_name().unwrap_or_default().to_string_lossy().into_owned();
    json!({"t": n(p), "ic": ic, "ic2": ic2, "sub": p.parent().map(n), "url": url(p), "kind": "file"})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn scores() { assert_eq!([score("edit some text", "edi"), score("edit some text", "text"), score("firefox", "fox"), score("firefox", "xyz")], [0, 1, 2, 9]); assert_eq!(fold("Été À"), "ete a"); }
    #[test] fn urls() { let p = Path::new("/a b/é#1.txt"); assert_eq!(url(p), "file:///a%20b/%C3%A9%231.txt"); assert_eq!(decode(&url(p)[7..]), "/a b/é#1.txt"); }
}
