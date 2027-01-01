//! Companion of the GNOME extension. It reads its orders from standard input, one JSON per line,
//! replies on standard output, and stops as soon as the extension closes the pipe.
mod files;
mod sensors;
mod simd;
mod thumbnails;
mod wallpaper;

use serde_json::{Value, json};
use std::{
    io::{BufRead, Write},
    path::{Path, PathBuf},
    sync::{LazyLock, mpsc},
    time::Duration,
};

/// Assets folder: next to the program once installed, or given by AESTHETIC_ASSETS.
pub fn assets() -> &'static Path {
    static D: LazyLock<PathBuf> = LazyLock::new(|| {
        std::env::var_os("AESTHETIC_ASSETS")
            .map(PathBuf::from)
            .or_else(|| Some(std::env::current_exe().ok()?.parent()?.join("assets")))
            .unwrap_or_else(|| "assets".into())
    });
    &D
}

/// Folder holding the images of a wallpaper: those added by the user are kept apart, in ~/.local/share/aesthetic.
pub fn folder_of(id: &str) -> PathBuf {
    let personal = files::home().join(".local/share/aesthetic");
    if personal.join("wallpapers").join(id).is_dir() {
        personal
    } else {
        assets().into()
    }
}

/// Sends a message to the extension.
pub fn send(v: Value) {
    let mut s = std::io::stdout().lock();
    let _ = writeln!(s, "{v}").and_then(|()| s.flush());
}

fn main() {
    wallpaper::start();
    let _ = std::thread::Builder::new().name("sensors".into()).spawn(|| {
        let mut s = sensors::Sensors::new();
        s.measure();
        let mut t = 300;
        loop {
            std::thread::sleep(Duration::from_millis(t));
            t = 2000;
            send(json!({ "readings": s.measure() }));
        }
    });
    let (questions, received) = mpsc::channel::<Value>();
    let _ = std::thread::Builder::new().name("files".into()).spawn(move || {
        let mut x = files::Index::default();
        for v in received {
            let max = v["max"].as_u64().unwrap_or(4) as usize;
            let r = if v["o"] == "recent" {
                files::recent(max)
            } else {
                x.search(v["q"].as_str().unwrap_or(""), max)
            };
            send(json!({ "n": v["n"], "r": r }));
        }
    });
    for l in std::io::stdin().lock().lines() {
        let Ok(l) = l else { break };
        let Ok(v) = serde_json::from_str::<Value>(&l) else {
            continue;
        };
        let n = |k: &str| v[k].as_f64().unwrap_or(0.5);
        match v["o"].as_str().unwrap_or("") {
            "wallpaper" => wallpaper::order(wallpaper::Order::Pick {
                id: v["id"].as_str().unwrap_or("").into(),
                x: n("x"),
                y: n("y"),
            }),
            "animated" => wallpaper::order(wallpaper::Order::Animate(v["v"] == true)),
            "pause" => wallpaper::order(wallpaper::Order::Pause(v["v"] == true)),
            "search" | "recent" => {
                let _ = questions.send(v);
            }
            "images" => {
                let _ = std::thread::Builder::new().name("images".into()).spawn(move || {
                    send(json!({ "n": v["n"], "r": thumbnails::sheet(&v) }));
                });
            }
            _ => {}
        }
    }
    wallpaper::close();
    unsafe extern "C" {
        fn _exit(code: i32) -> !;
    }
    // SAFETY: nothing left to save, and driver teardown on exit adds latency for no benefit.
    unsafe { _exit(0) }
}
