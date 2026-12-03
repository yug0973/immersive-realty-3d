"""Generates HDR sky panoramas (sunset/day/night) as .npy, Blender equirect convention."""
import numpy as np
from paths import HERE, WORK
W, H = 3072, 1536
rng = np.random.default_rng(11)

def vnoise(x, y, seed):
    def h(i, j):
        n = (i * 374761393 + j * 668265263 + seed * 2246822519) & 0xffffffff
        n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
        return ((n ^ (n >> 16)) & 0xffffff) / 0xffffff
    xi = np.floor(x).astype(np.int64); yi = np.floor(y).astype(np.int64)
    fx = x - xi; fy = y - yi
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    a = h(xi, yi); b = h(xi + 1, yi); c = h(xi, yi + 1); d = h(xi + 1, yi + 1)
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy

def fbm(x, y, seed, octaves=6):
    s = 0; amp = 0.5
    for o in range(octaves):
        s = s + amp * vnoise(x, y, seed + o * 17); x = x * 2.03 + 11.7; y = y * 2.03 + 5.3; amp *= 0.5
    return s

u = (np.arange(W) + 0.5) / W; v = (np.arange(H) + 0.5) / H
U, Vv = np.meshgrid(u, v)
phi = -(U - 0.5) * 2 * np.pi; el = (Vv - 0.5) * np.pi
D = np.stack([np.cos(el) * np.cos(phi), np.cos(el) * np.sin(phi), np.sin(el)], -1)

def sundir(az, elev):
    a = np.radians(az); e = np.radians(elev)
    return np.array([np.cos(e) * np.cos(a), np.cos(e) * np.sin(a), np.sin(e)])

def lerp(a, b, t):
    return a + (b - a) * t[..., None]

SUNS = {'sunset': (68, 7.5), 'day': (58, 42), 'night': (125, 35)}
for name in ('sunset', 'day', 'night'):
    sd = sundir(*SUNS[name])
    z = np.clip(D[..., 2], 0, 1)
    cosang = np.clip(D @ sd, -1, 1)
    hd = D[..., :2] / np.maximum(np.linalg.norm(D[..., :2], axis=-1, keepdims=True), 1e-6)
    toward = np.clip((hd @ (sd[:2] / np.linalg.norm(sd[:2]))) * 0.5 + 0.5, 0, 1)
    C = lambda *c: np.broadcast_to(np.array(c, float), D.shape).copy()
    if name == 'sunset':
        horizon = lerp(C(0.62, 0.42, 0.52), C(1.9, 0.78, 0.26), toward ** 2.2)
        mid = lerp(C(0.36, 0.42, 0.70), C(0.95, 0.62, 0.48), toward ** 2)
        zen = C(0.085, 0.16, 0.40)
        cloud_lit = lerp(C(0.78, 0.40, 0.42), C(2.6, 1.05, 0.40), toward ** 1.6); cloud_dark = C(0.22, 0.19, 0.30)
        glow = (np.array([2.6, 1.15, 0.35]), 22, np.array([30.0, 15.0, 5.0]))
        cov = 0.50
    elif name == 'day':
        horizon = C(0.92, 1.02, 1.12); mid = C(0.40, 0.60, 0.98); zen = C(0.14, 0.30, 0.78)
        cloud_lit = C(1.65, 1.66, 1.68); cloud_dark = C(0.78, 0.84, 0.95)
        glow = (np.array([0.5, 0.45, 0.35]), 40, np.array([12.0, 11.0, 9.0])); cov = 0.55
    else:
        horizon = lerp(C(0.055, 0.050, 0.075), C(0.075, 0.060, 0.085), toward)
        mid = C(0.012, 0.020, 0.048); zen = C(0.003, 0.006, 0.020)
        cloud_lit = C(0.035, 0.038, 0.058); cloud_dark = C(0.010, 0.012, 0.024)
        glow = (np.array([0.02, 0.025, 0.04]), 60, np.array([1.6, 1.8, 2.2])); cov = 0.58
    t1 = np.clip(z / 0.22, 0, 1) ** 0.75; t2 = np.clip((z - 0.18) / 0.65, 0, 1) ** 0.9
    sky = lerp(lerp(horizon, mid, t1), zen, t2)
    # clouds on a virtual ceiling plane, thinning toward the horizon
    denom = np.maximum(D[..., 2], 0) + 0.11
    px = D[..., 0] / denom; py = D[..., 1] / denom
    wx = fbm(px * 0.6, py * 0.6, 3, 4); wy = fbm(px * 0.6, py * 0.6, 9, 4)
    n = fbm(px * 0.85 + wx * 1.8, py * 1.9 + wy * 1.8, 21, 7)
    dens = np.clip((n - cov + 0.06) / 0.28, 0, 1)
    dens *= np.clip((D[..., 2] - 0.012) / 0.07, 0, 1)
    shade = np.clip((fbm(px * 0.85 + wx * 1.8 + 0.12, py * 1.9 + wy * 1.8 + 0.2, 21, 7) - n) * 7 + 0.55, 0, 1)
    ccol = lerp(cloud_dark, cloud_lit, shade)
    sky = lerp(sky, ccol, dens * 0.9)
    gcol, gpow, disc = glow
    sky += gcol * (np.clip(cosang, 0, 1) ** gpow)[..., None] * 0.9
    ang = np.degrees(np.arccos(cosang))
    disk = np.clip((1.1 - ang) / 0.25, 0, 1) * (1 - dens * 0.75)
    sky += disc * disk[..., None]
    if name == 'night':
        stars = (rng.random((H, W)) > 0.9993) * rng.random((H, W)) ** 3 * (D[..., 2] > 0.12) * (1 - dens)
        sky += (stars * 1.4)[..., None]
    below = np.clip(-D[..., 2] / 0.05, 0, 1)
    sky = lerp(sky, horizon * 0.55, below)
    np.save(str(WORK/f'sky_{name}.npy'), sky.astype(np.float32))
    print(name, 'ok', sky.mean(axis=(0, 1)))
