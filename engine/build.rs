//! Optional build-time SPIR-V compiler:
//! - If `glslc` is available and a shader source is newer than its `.spv`, compiles with
//!   `glslc -O --target-env=vulkan1.1` and optimizes with `spirv-opt -O` (when installed).
//! - If `glslc` is not installed (e.g. 42 student workstation), reuses committed `shaders/*.spv`.
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
    time::SystemTime,
};

const SHADERS: [(&str, &str); 6] = [
    ("layer.vert", "vertex"),
    ("layer.frag", "fragment"),
    ("mist.vert", "vertex"),
    ("mist.frag", "fragment"),
    ("particles.vert", "vertex"),
    ("particles.frag", "fragment"),
];

fn mtime(p: &Path) -> Option<SystemTime> {
    fs::metadata(p).and_then(|m| m.modified()).ok()
}

fn has_tool(name: &str) -> bool {
    Command::new(name)
        .arg("--version")
        .output()
        .is_ok_and(|o| o.status.success())
}

fn main() {
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let dir = manifest.join("shaders");
    println!("cargo::rerun-if-changed=shaders");

    let glslc = has_tool("glslc");
    let spirv_opt = has_tool("spirv-opt");

    for (file, stage) in SHADERS {
        let src = dir.join(file);
        let out = dir.join(format!("{file}.spv"));
        let need_build = match (mtime(&src), mtime(&out)) {
            (Some(s), Some(o)) => s > o,
            (Some(_), None) => true,
            _ => false,
        };
        if !need_build {
            continue;
        }
        if !glslc {
            assert!(
                out.exists(),
                "missing precompiled {} and glslc is not installed",
                out.display()
            );
            continue;
        }
        let raw = dir.join(format!("{file}.raw.spv"));
        let st = Command::new("glslc")
            .args([
                "--target-env=vulkan1.1",
                &format!("-fshader-stage={stage}"),
                "-O",
            ])
            .arg(&src)
            .arg("-o")
            .arg(&raw)
            .status()
            .expect("failed to execute glslc");
        assert!(st.success(), "glslc failed on {}", src.display());

        if spirv_opt {
            let opt = Command::new("spirv-opt")
                .args(["-O", "--target-env=vulkan1.1"])
                .arg(&raw)
                .arg("-o")
                .arg(&out)
                .status();
            if opt.is_ok_and(|s| s.success()) {
                let _ = fs::remove_file(&raw);
                continue;
            }
        }
        fs::rename(&raw, &out).expect("rename spv");
    }
}
