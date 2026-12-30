#!/usr/bin/env python3
"""Processeur, carte Intel, carte NVIDIA et mémoire de quelques programmes. usage : mesure.py secondes nom=pid ..."""
import glob, os, re, subprocess, sys, time
T = os.sysconf('SC_CLK_TCK')
def cpu(p):
    s = open(f'/proc/{p}/stat').read().rsplit(')', 1)[1].split(); return (int(s[11]) + int(s[12])) / T
def intel(p):
    v, mem = {}, {}
    for f in glob.glob(f'/proc/{p}/fdinfo/*'):
        try: t = open(f).read()
        except OSError: continue
        if 'i915' not in t and 'driver:\txe' not in t: continue
        c = re.search(r'drm-client-id:\s*(\d+)', t)
        if not c: continue
        c = c[1]
        v[c] = sum(int(x) for x in re.findall(r'drm-engine-(?:render|compute|copy):\s*(\d+) ns', t))
        mem[c] = sum(int(x) for x in re.findall(r'drm-resident-system0:\s*(\d+) KiB', t)) / 1024
    return sum(v.values()) / 1e9, sum(mem.values())
def pss(p): return int(re.search(r'Pss:\s+(\d+)', open(f'/proc/{p}/smaps_rollup').read())[1]) / 1024
d = float(sys.argv[1]); P = [a.split('=') for a in sys.argv[2:]]
a = {n: (cpu(p), intel(p)[0]) for n, p in P}; t = time.time(); nv = []
while time.time() - t < d:
    o = subprocess.run(['nvidia-smi', '--query-gpu=utilization.gpu,memory.used,power.draw,pstate,clocks.gr', '--format=csv,noheader,nounits'], capture_output=True, text=True).stdout.strip(); nv.append(o); time.sleep(.45)
e = time.time() - t
for n, p in P:
    g, m = intel(p); print(f'{n:8} processeur {100*(cpu(p)-a[n][0])/e:5.1f} %   Intel {100*(g-a[n][1])/e:5.1f} %   RAM {pss(p):4.0f} Mo   vidéo Intel {m:4.0f} Mo')
u = [x.split(', ') for x in nv if x]; print(f'NVIDIA   occupation {sum(float(x[0]) for x in u)/len(u):4.1f} %   mémoire {u[-1][1]} Mo   {u[-1][2]} W {u[-1][3]}   soit {sum(float(x[0])*float(x[4]) for x in u)/len(u)/2370:4.1f} % à pleine vitesse')
