//! Mesures de la machine : processeur, mémoire, disque, et carte NVIDIA par sa propre bibliothèque, sans lancer de programme.
use serde_json::{Value, json};
use std::{ffi::{c_char, c_int, c_uint, c_void, CStr}, fs, path::{Path, PathBuf}, time::Instant};

fn nombre(p: impl AsRef<Path>) -> Option<f64> { fs::read_to_string(p).ok()?.trim().parse().ok() }

type Carte = *mut c_void;
type Lit = unsafe extern "C" fn(Carte, *mut c_uint) -> c_int;
/// Les quelques appels de NVML utiles ici. Tout échec donne « pas de mesure ».
struct Nvml { _lib: libloading::Library, carte: Carte, usage: unsafe extern "C" fn(Carte, *mut [c_uint; 2]) -> c_int, memoire: unsafe extern "C" fn(Carte, *mut [u64; 3]) -> c_int, temp: unsafe extern "C" fn(Carte, c_uint, *mut c_uint) -> c_int, watt: Lit, max: Lit }
impl Nvml {
    fn ouvre() -> Option<Self> {
        // SAFETY: signatures de nvml.h, bibliothèque gardée ouverte aussi longtemps que ses fonctions.
        unsafe {
            let l = libloading::Library::new("libnvidia-ml.so.1").ok()?;
            macro_rules! f { ($n:literal) => { *l.get(concat!($n, "\0").as_bytes()).ok()? } }
            let init: unsafe extern "C" fn() -> c_int = f!("nvmlInit_v2");
            let prend: unsafe extern "C" fn(c_uint, *mut Carte) -> c_int = f!("nvmlDeviceGetHandleByIndex_v2");
            let nom: unsafe extern "C" fn(Carte, *mut c_char, c_uint) -> c_int = f!("nvmlDeviceGetName");
            let mut carte = std::ptr::null_mut(); let mut b = [0 as c_char; 96];
            if init() != 0 || prend(0, &mut carte) != 0 || nom(carte, b.as_mut_ptr(), 96) != 0 || CStr::from_ptr(b.as_ptr()).is_empty() { return None }
            Some(Self { carte, usage: f!("nvmlDeviceGetUtilizationRates"), memoire: f!("nvmlDeviceGetMemoryInfo"), temp: f!("nvmlDeviceGetTemperature"), watt: f!("nvmlDeviceGetPowerUsage"), max: f!("nvmlDeviceGetEnforcedPowerLimit"), _lib: l })
        }
    }
    fn un(&self, f: Lit) -> Option<f64> { let mut v = 0; (unsafe { f(self.carte, &mut v) } == 0).then_some(f64::from(v)) }
    fn usage(&self) -> Option<f64> { let mut v = [0; 2]; (unsafe { (self.usage)(self.carte, &mut v) } == 0).then_some(f64::from(v[0])) }
    /// (utilisée, totale) en Gio
    fn memoire(&self) -> Option<(f64, f64)> { let mut v = [0; 3]; (unsafe { (self.memoire)(self.carte, &mut v) } == 0).then_some((v[2] as f64 / 1_073_741_824., v[0] as f64 / 1_073_741_824.)) }
    fn temp(&self) -> Option<f64> { let mut v = 0; (unsafe { (self.temp)(self.carte, 0, &mut v) } == 0).then_some(f64::from(v)) }
}

pub struct Sondes { cpu: Option<PathBuf>, nv: Option<Nvml>, repos: Option<PathBuf>, cpu_avant: (u64, u64), repos_avant: Option<(f64, Instant)> }
impl Sondes {
    pub fn new() -> Self {
        let l = |d: &str| fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).collect::<Vec<_>>();
        let cpu = l("/sys/class/hwmon").into_iter().find(|p| fs::read_to_string(p.join("name")).is_ok_and(|x| ["coretemp", "k10temp", "zenpower"].contains(&x.trim())));
        let nv = Nvml::ouvre();
        // sans carte dédiée : temps de repos de la puce Intel
        let repos = if nv.is_some() { None } else { l("/sys/class/drm").into_iter().map(|p| p.join("gt/gt0/rc6_residency_ms")).find(|p| p.exists()) };
        Self { cpu, nv, repos, cpu_avant: (0, 0), repos_avant: None }
    }
    pub fn mesure(&mut self) -> Value {
        let stat = fs::read_to_string("/proc/stat").unwrap_or_default();
        let c: Vec<u64> = stat.lines().next().unwrap_or("").split_whitespace().skip(1).take(8).filter_map(|x| x.parse().ok()).collect();
        let (tot, libre) = (c.iter().sum::<u64>(), c.get(3).unwrap_or(&0) + c.get(4).unwrap_or(&0));
        let (dt, dl) = (tot.saturating_sub(self.cpu_avant.0), libre.saturating_sub(self.cpu_avant.1)); self.cpu_avant = (tot, libre);
        let mem = fs::read_to_string("/proc/meminfo").unwrap_or_default();
        let m = |k: &str| mem.lines().find_map(|l| l.strip_prefix(k)?.split_whitespace().next()?.parse::<f64>().ok()).unwrap_or(0.) / 1_048_576.;
        let gpu = self.nv.as_ref().map_or_else(|| {
            let (r, t) = (nombre(self.repos.as_ref()?)?, Instant::now());
            let a = self.repos_avant.replace((r, t))?;
            let d = t.duration_since(a.1).as_secs_f64() * 1000.; (d > 0.).then(|| (100. * (1. - (r - a.0) / d)).clamp(0., 100.))
        }, Nvml::usage);
        let nv = self.nv.as_ref(); let vram = nv.and_then(Nvml::memoire);
        let d = rustix::fs::statvfs(&crate::fichiers::maison()).ok();
        json!({
            "cpu": if dt > 0 { 100. * (1. - dl as f64 / dt as f64) } else { 0. }, "ram": m("MemTotal:") - m("MemAvailable:"), "ramMax": m("MemTotal:"),
            "gpu": gpu, "vram": vram.map(|v| v.0), "vramMax": vram.map(|v| v.1), "tempGpu": nv.and_then(Nvml::temp),
            "watt": nv.and_then(|n| n.un(n.watt)).map(|v| v / 1000.), "wattMax": nv.and_then(|n| n.un(n.max)).map(|v| v / 1000.),
            "temp": self.cpu.as_ref().and_then(|p| nombre(p.join("temp1_input"))).map(|v| v / 1000.),
            "disque": d.as_ref().map(|d| (d.f_blocks - d.f_bavail) as f64 * d.f_frsize as f64 / 1e9), "disqueMax": d.as_ref().map(|d| d.f_blocks as f64 * d.f_frsize as f64 / 1e9),
            "duree": fs::read_to_string("/proc/uptime").ok().and_then(|s| s.split(' ').next()?.parse::<f64>().ok()),
        })
    }
}
