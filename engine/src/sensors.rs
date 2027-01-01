//! Machine readings: CPU, memory, disk, and GPU (NVML for NVIDIA, sysfs for AMD, RC6 for Intel).
//! Reuses a single `String` scratch buffer to avoid heap allocations on every poll tick.
use serde_json::{Value, json};
use std::{
    ffi::{CStr, c_char, c_int, c_uint, c_void},
    fs::{self, File},
    io::Read,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

fn read_into<'a>(p: impl AsRef<Path>, buf: &'a mut String) -> Option<&'a str> {
    buf.clear();
    File::open(p).ok()?.read_to_string(buf).ok()?;
    Some(buf.as_str())
}

fn number_into(p: impl AsRef<Path>, buf: &mut String) -> Option<f64> {
    read_into(p, buf)?.trim().parse().ok()
}

type Device = *mut c_void;
type Getter = unsafe extern "C" fn(Device, *mut c_uint) -> c_int;

struct Nvml {
    _lib: libloading::Library,
    device: Device,
    usage: unsafe extern "C" fn(Device, *mut [c_uint; 2]) -> c_int,
    memory: unsafe extern "C" fn(Device, *mut [u64; 3]) -> c_int,
    temp: unsafe extern "C" fn(Device, c_uint, *mut c_uint) -> c_int,
    watt: Getter,
    max: Getter,
}

impl Nvml {
    fn open() -> Option<Self> {
        unsafe {
            let l = libloading::Library::new("libnvidia-ml.so.1").ok()?;
            macro_rules! f {
                ($n:literal) => {
                    *l.get(concat!($n, "\0").as_bytes()).ok()?
                };
            }
            let init: unsafe extern "C" fn() -> c_int = f!("nvmlInit_v2");
            let by_index: unsafe extern "C" fn(c_uint, *mut Device) -> c_int =
                f!("nvmlDeviceGetHandleByIndex_v2");
            let name: unsafe extern "C" fn(Device, *mut c_char, c_uint) -> c_int =
                f!("nvmlDeviceGetName");
            let mut device = std::ptr::null_mut();
            let mut b = [0 as c_char; 96];
            if init() != 0
                || by_index(0, &mut device) != 0
                || name(device, b.as_mut_ptr(), 96) != 0
                || CStr::from_ptr(b.as_ptr()).is_empty()
            {
                return None;
            }
            Some(Self {
                device,
                usage: f!("nvmlDeviceGetUtilizationRates"),
                memory: f!("nvmlDeviceGetMemoryInfo"),
                temp: f!("nvmlDeviceGetTemperature"),
                watt: f!("nvmlDeviceGetPowerUsage"),
                max: f!("nvmlDeviceGetEnforcedPowerLimit"),
                _lib: l,
            })
        }
    }
    fn value(&self, f: Getter) -> Option<f64> {
        let mut v = 0;
        (unsafe { f(self.device, &mut v) } == 0).then_some(f64::from(v))
    }
    fn usage(&self) -> Option<f64> {
        let mut v = [0; 2];
        (unsafe { (self.usage)(self.device, &mut v) } == 0).then_some(f64::from(v[0]))
    }
    fn memory(&self) -> Option<(f64, f64)> {
        let mut v = [0; 3];
        (unsafe { (self.memory)(self.device, &mut v) } == 0)
            .then_some((v[2] as f64 / 1_073_741_824., v[0] as f64 / 1_073_741_824.))
    }
    fn temp(&self) -> Option<f64> {
        let mut v = 0;
        (unsafe { (self.temp)(self.device, 0, &mut v) } == 0).then_some(f64::from(v))
    }
}

struct AmdGpu {
    busy: PathBuf,
    vram_used: Option<PathBuf>,
    vram_total: Option<PathBuf>,
    temp: Option<PathBuf>,
    power: Option<PathBuf>,
    power_cap: Option<PathBuf>,
}

impl AmdGpu {
    fn discover() -> Option<Self> {
        for e in fs::read_dir("/sys/class/drm").into_iter().flatten().flatten() {
            let dev = e.path().join("device");
            let busy = dev.join("gpu_busy_percent");
            if !busy.exists() {
                continue;
            }
            let opt = |p: PathBuf| p.exists().then_some(p);
            let hwmon = fs::read_dir(dev.join("hwmon"))
                .into_iter()
                .flatten()
                .flatten()
                .map(|x| x.path())
                .next();
            let temp = hwmon.as_ref().and_then(|h| opt(h.join("temp1_input")));
            let power = hwmon.as_ref().and_then(|h| {
                opt(h.join("power1_average")).or_else(|| opt(h.join("power1_input")))
            });
            let power_cap = hwmon.as_ref().and_then(|h| opt(h.join("power1_cap")));
            return Some(Self {
                busy,
                vram_used: opt(dev.join("mem_info_vram_used")),
                vram_total: opt(dev.join("mem_info_vram_total")),
                temp,
                power,
                power_cap,
            });
        }
        None
    }
}

pub struct Sensors {
    cpu: Option<PathBuf>,
    nv: Option<Nvml>,
    amd: Option<AmdGpu>,
    idle: Option<PathBuf>,
    cpu_before: (u64, u64),
    idle_before: Option<(f64, Instant)>,
    disk_cache: Option<(Option<(f64, f64)>, Instant)>,
    buf: String,
    home: PathBuf,
}

impl Sensors {
    pub fn new() -> Self {
        let mut tmp = String::with_capacity(64);
        let cpu = fs::read_dir("/sys/class/hwmon")
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .find(|p| {
                read_into(p.join("name"), &mut tmp)
                    .is_some_and(|x| ["coretemp", "k10temp", "zenpower"].contains(&x.trim()))
            });
        let nv = Nvml::open();
        let amd = if nv.is_none() {
            AmdGpu::discover()
        } else {
            None
        };
        let idle = if nv.is_none() && amd.is_none() {
            fs::read_dir("/sys/class/drm")
                .into_iter()
                .flatten()
                .flatten()
                .map(|e| e.path().join("gt/gt0/rc6_residency_ms"))
                .find(|p| p.exists())
        } else {
            None
        };
        Self {
            cpu,
            nv,
            amd,
            idle,
            cpu_before: (0, 0),
            idle_before: None,
            disk_cache: None,
            buf: String::with_capacity(4096),
            home: crate::files::home(),
        }
    }

    pub fn measure(&mut self) -> Value {
        let (dt, dl) = if let Some(stat) = read_into("/proc/stat", &mut self.buf) {
            let line = stat.lines().next().unwrap_or("");
            let mut tot = 0u64;
            let mut free = 0u64;
            for (i, tok) in line.split_whitespace().skip(1).take(8).enumerate() {
                if let Ok(v) = tok.parse::<u64>() {
                    tot += v;
                    if i == 3 || i == 4 {
                        free += v;
                    }
                }
            }
            let d = (
                tot.saturating_sub(self.cpu_before.0),
                free.saturating_sub(self.cpu_before.1),
            );
            self.cpu_before = (tot, free);
            d
        } else {
            (0, 0)
        };

        let (mut mem_total, mut mem_avail) = (0.0f64, 0.0f64);
        if let Some(mem) = read_into("/proc/meminfo", &mut self.buf) {
            for l in mem.lines() {
                if let Some(r) = l.strip_prefix("MemTotal:") {
                    mem_total = r.split_whitespace().next().and_then(|x| x.parse::<f64>().ok()).unwrap_or(0.) / 1_048_576.;
                } else if let Some(r) = l.strip_prefix("MemAvailable:") {
                    mem_avail = r.split_whitespace().next().and_then(|x| x.parse::<f64>().ok()).unwrap_or(0.) / 1_048_576.;
                }
                if mem_total > 0. && mem_avail > 0. {
                    break;
                }
            }
        }

        let (gpu, vram, gpu_temp, watt, watt_max) = if let Some(nv) = &self.nv {
            (
                nv.usage(),
                nv.memory(),
                nv.temp(),
                nv.value(nv.watt).map(|v| v / 1000.),
                nv.value(nv.max).map(|v| v / 1000.),
            )
        } else if let Some(amd) = &self.amd {
            let busy = number_into(&amd.busy, &mut self.buf);
            let vu = amd
                .vram_used
                .as_ref()
                .and_then(|p| number_into(p, &mut self.buf))
                .map(|b| b / 1_073_741_824.);
            let vt = amd
                .vram_total
                .as_ref()
                .and_then(|p| number_into(p, &mut self.buf))
                .map(|b| b / 1_073_741_824.);
            let gt = amd
                .temp
                .as_ref()
                .and_then(|p| number_into(p, &mut self.buf))
                .map(|v| v / 1000.);
            let pw = amd
                .power
                .as_ref()
                .and_then(|p| number_into(p, &mut self.buf))
                .map(|v| v / 1_000_000.);
            let pm = amd
                .power_cap
                .as_ref()
                .and_then(|p| number_into(p, &mut self.buf))
                .map(|v| v / 1_000_000.);
            (busy, vu.zip(vt), gt, pw, pm)
        } else {
            let intel_gpu = self.idle.as_ref().and_then(|p| {
                let r = number_into(p, &mut self.buf)?;
                let t = Instant::now();
                let a = self.idle_before.replace((r, t))?;
                let d = t.duration_since(a.1).as_secs_f64() * 1000.;
                (d > 0.).then(|| (100. * (1. - (r - a.0) / d)).clamp(0., 100.))
            });
            (intel_gpu, None, None, None, None)
        };

        let cpu_temp = self
            .cpu
            .as_ref()
            .and_then(|p| number_into(p.join("temp1_input"), &mut self.buf))
            .map(|v| v / 1000.);
        let uptime = read_into("/proc/uptime", &mut self.buf)
            .and_then(|s| s.split(' ').next()?.parse::<f64>().ok());
        // Throttle statvfs($HOME) to once every 30s to avoid constant NFS RPCs on 42 workstations
        let disk = match self.disk_cache {
            Some((cached, at)) if at.elapsed() < Duration::from_secs(30) => cached,
            _ => {
                let fresh = rustix::fs::statvfs(&self.home).ok().map(|d| {
                    let used = d.f_blocks.saturating_sub(d.f_bavail) as f64 * d.f_frsize as f64 / 1e9;
                    let total = d.f_blocks as f64 * d.f_frsize as f64 / 1e9;
                    (used, total)
                });
                self.disk_cache = Some((fresh, Instant::now()));
                fresh
            }
        };

        json!({
            "cpu": if dt > 0 { 100. * (1. - dl as f64 / dt as f64) } else { 0. },
            "ram": mem_total - mem_avail,
            "ramMax": mem_total,
            "gpu": gpu,
            "vram": vram.map(|v| v.0),
            "vramMax": vram.map(|v| v.1),
            "gpuTemp": gpu_temp,
            "watt": watt,
            "wattMax": watt_max,
            "temp": cpu_temp,
            "disk": disk.map(|d| d.0),
            "diskMax": disk.map(|d| d.1),
            "uptime": uptime,
        })
    }
}
