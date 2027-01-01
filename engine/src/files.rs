//! Personal files: parallel index skipping heavy build/cache dirs, search and recently opened files.
use serde_json::{Value, json};
use std::{
    cmp::Reverse,
    collections::{HashMap, VecDeque},
    fs,
    path::{Path, PathBuf},
    sync::LazyLock,
    time::{Duration, Instant, UNIX_EPOCH},
};

struct Entry {
    fold: String,
    path: PathBuf,
}

/// List read again at most once a minute, and only when searching.
#[derive(Default)]
pub struct Index {
    files: Vec<Entry>,
    read_at: Option<Instant>,
}

const SKIP_DIRS: [&str; 9] = [
    "node_modules",
    "target",
    ".git",
    "__pycache__",
    "build",
    "dist",
    "venv",
    ".venv",
    ".cache",
];

pub fn home() -> PathBuf {
    std::env::var_os("HOME").map_or_else(|| "/".into(), PathBuf::from)
}
fn folder(var: &str, default: &str) -> PathBuf {
    std::env::var_os(var)
        .filter(|v| !v.is_empty())
        .map_or_else(|| home().join(default), PathBuf::from)
}

/// Lowercase without accents, one letter for one letter: positions stay valid in the original text.
fn fold(s: &str) -> String {
    s.chars()
        .map(|c| match c.to_lowercase().next().unwrap_or(c) {
            'à' | 'â' | 'ä' | 'á' | 'ã' | 'å' => 'a',
            'ç' => 'c',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' | 'í' | 'ì' => 'i',
            'ñ' => 'n',
            'ô' | 'ö' | 'ó' | 'ò' | 'õ' => 'o',
            'ù' | 'û' | 'ü' | 'ú' => 'u',
            'ÿ' | 'ý' => 'y',
            '’' => '\'',
            x => x,
        })
        .collect()
}

fn word_start(n: &str, q: &str) -> bool {
    n.match_indices(q)
        .any(|(i, _)| !n[..i].chars().next_back().is_some_and(char::is_alphanumeric))
}

fn score(n: &str, q: &str) -> u8 {
    if n.starts_with(q) {
        0
    } else if word_start(n, q) {
        1
    } else if n.contains(q) {
        2
    } else {
        9
    }
}

/// Read `user-dirs.dirs` once and collect all valid XDG personal folders.
fn user_dirs() -> Vec<PathBuf> {
    let h = home();
    let h_str = h.to_string_lossy();
    let t = fs::read_to_string(folder("XDG_CONFIG_HOME", ".config").join("user-dirs.dirs"))
        .or_else(|_| fs::read_to_string(h.join(".config/user-dirs.dirs")))
        .unwrap_or_default();
    let mut dirs = Vec::new();
    for name in ["DESKTOP", "DOCUMENTS", "DOWNLOAD", "PICTURES", "MUSIC", "VIDEOS"] {
        let prefix = format!("XDG_{name}_DIR=");
        if let Some(raw) = t.lines().find_map(|l| l.strip_prefix(&prefix)) {
            let v = raw.trim_matches('"').replace("$HOME", &h_str);
            let p = PathBuf::from(v.trim_end_matches('/'));
            if p != h && p.is_dir() && !dirs.contains(&p) {
                dirs.push(p);
            }
        }
    }
    dirs
}

fn scan_dir(root: PathBuf, cap: usize) -> Vec<Entry> {
    let mut o = Vec::new();
    let mut queue = VecDeque::from([(root, 0usize)]);
    while let Some((d, level)) = queue.pop_front()
        && o.len() < cap
    {
        for f in fs::read_dir(&d).into_iter().flatten().flatten() {
            if o.len() >= cap {
                break;
            }
            let n = f.file_name().to_string_lossy().into_owned();
            if n.starts_with('.') || SKIP_DIRS.contains(&n.as_str()) {
                continue;
            }
            let ftype = f.file_type();
            if level < 2 && ftype.as_ref().is_ok_and(|t| t.is_dir()) {
                queue.push_back((f.path(), level + 1));
            }
            // Defer metadata()/lstat until search matches to avoid thousands of NFS stat RPCs
            o.push(Entry {
                fold: fold(&n),
                path: f.path(),
            });
        }
    }
    o
}

fn files() -> Vec<Entry> {
    let roots = user_dirs();
    if roots.is_empty() {
        return Vec::new();
    }
    let per_root_cap = (20_000 / roots.len()).max(2_000);
    let mut all = Vec::new();
    std::thread::scope(|s| {
        let handles: Vec<_> = roots
            .into_iter()
            .map(|r| s.spawn(move || scan_dir(r, per_root_cap)))
            .collect();
        for h in handles {
            if let Ok(mut part) = h.join() {
                all.append(&mut part);
            }
        }
    });
    all.truncate(20_000);
    all
}

impl Index {
    pub fn search(&mut self, raw: &str, max: usize) -> Value {
        let q = fold(raw.trim());
        if q.chars().count() < 2 {
            return json!([]);
        }
        if self.read_at.is_none_or(|t| t.elapsed() > Duration::from_secs(60)) {
            self.files = files();
            self.read_at = Some(Instant::now());
        }
        let mut matches: Vec<_> = self
            .files
            .iter()
            .filter_map(|f| {
                let s = score(&f.fold, &q);
                (s < 3).then_some((s, &f.path))
            })
            .collect();
        // Bound stat calls on broad 2-letter queries while keeping best score buckets first
        if matches.len() > 256 {
            matches.select_nth_unstable_by_key(255, |x| x.0);
            matches.truncate(256);
        }
        let mut r: Vec<_> = matches
            .into_iter()
            .filter_map(|(s, p)| {
                let m = fs::metadata(p).ok()?;
                let mtime = m
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_secs());
                Some((s, Reverse(mtime), p))
            })
            .collect();
        r.sort_unstable();
        r.into_iter().take(max).map(|x| details(x.2)).collect()
    }
}

pub fn recent(n: usize) -> Value {
    let t = fs::read_to_string(folder("XDG_DATA_HOME", ".local/share").join("recently-used.xbel"))
        .or_else(|_| fs::read_to_string(home().join(".local/share/recently-used.xbel")))
        .unwrap_or_default();
    let mut l: Vec<_> = t
        .split("<bookmark ")
        .skip(1)
        .filter_map(|b| {
            let b = b.split('>').next()?;
            let a = |k: &str| b.split_once(&format!("{k}=\"")).and_then(|(_, r)| r.split('"').next());
            Some((
                a("modified")?,
                decode(
                    &a("href")?
                        .strip_prefix("file://")?
                        .replace("&amp;", "&")
                        .replace("&apos;", "'")
                        .replace("&quot;", "\"")
                        .replace("&lt;", "<")
                        .replace("&gt;", ">"),
                ),
            ))
        })
        .collect();
    l.sort();
    l.reverse();
    l.iter()
        .map(|x| Path::new(&x.1))
        .filter(|p| !p.starts_with("/tmp") && p.is_file())
        .take(n)
        .map(details)
        .collect()
}

fn decode(s: &str) -> String {
    let (b, mut o, mut i) = (s.as_bytes(), vec![], 0);
    while i < b.len() {
        match (
            b[i],
            b.get(i + 1..i + 3)
                .and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok()),
        ) {
            (b'%', Some(v)) => {
                o.push(v);
                i += 3;
            }
            (c, _) => {
                o.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&o).into_owned()
}

fn encode(s: &str, keep: &[u8]) -> String {
    s.bytes()
        .map(|c| {
            if c.is_ascii_alphanumeric() || keep.contains(&c) {
                (c as char).to_string()
            } else {
                format!("%{c:02X}")
            }
        })
        .collect()
}

pub fn url(p: &Path) -> String {
    format!("file://{}", encode(&p.to_string_lossy(), b"/-_.~"))
}

fn icon(p: &Path) -> (String, String) {
    static EXT: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
        let mut m = HashMap::new();
        for l in fs::read_to_string("/usr/share/mime/globs2")
            .unwrap_or_default()
            .lines()
        {
            let mut c = l.split(':');
            let (Some(_), Some(t), Some(g)) = (c.next(), c.next(), c.next()) else {
                continue;
            };
            if let Some(e) = g.strip_prefix("*.") {
                m.entry(e.to_lowercase()).or_insert_with(|| t.to_owned());
            }
        }
        m
    });
    if p.is_dir() {
        return ("folder".into(), "folder".into());
    }
    let n = p.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    let t = n
        .match_indices('.')
        .find_map(|(i, _)| EXT.get(&n[i + 1..]))
        .map_or("application/octet-stream", String::as_str);
    let f = t.split('/').next().unwrap_or("");
    (
        t.replace('/', "-"),
        match f {
            "image" | "audio" | "video" | "text" | "font" => format!("{f}-x-generic"),
            _ => "text-x-generic".into(),
        },
    )
}

fn details(p: &Path) -> Value {
    let (ic, ic2) = icon(p);
    let n = |p: &Path| p.file_name().unwrap_or_default().to_string_lossy().into_owned();
    json!({ "t": n(p), "ic": ic, "ic2": ic2, "sub": p.parent().map(n), "url": url(p), "kind": "file" })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scores() {
        assert_eq!(
            [
                score("edit some text", "edi"),
                score("edit some text", "text"),
                score("firefox", "fox"),
                score("firefox", "xyz")
            ],
            [0, 1, 2, 9]
        );
        assert_eq!(fold("Été À"), "ete a");
    }
    #[test]
    fn urls() {
        let p = Path::new("/a b/é#1.txt");
        assert_eq!(url(p), "file:///a%20b/%C3%A9%231.txt");
        assert_eq!(decode(&url(p)[7..]), "/a b/é#1.txt");
    }
}
