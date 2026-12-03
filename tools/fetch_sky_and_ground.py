"""Fetches the free (CC0, Poly Haven) sky and ground pictures used by the tower's surroundings and writes them to
public/tower. Every download is checked against the SHA-256 recorded in the public mirror's manifest.

    python tools/fetch_environment_assets.py

Needs: python 3, numpy, opencv-python and network access to raw.githubusercontent.com."""
import csv, hashlib, io, os, sys, tempfile, urllib.request
import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'tower')
BASE = 'https://raw.githubusercontent.com/zuujis-cc0'


def fetch(repo: str, path: str) -> bytes:
    manifest = urllib.request.urlopen(f'{BASE}/{repo}/HEAD/MANIFEST.tsv', timeout=120).read().decode()
    expected = next(r['sha256'] for r in csv.DictReader(io.StringIO(manifest), delimiter='\t') if r['path'] == path)
    data = urllib.request.urlopen(f'{BASE}/{repo}/HEAD/{path}', timeout=300).read()
    if hashlib.sha256(data).hexdigest() != expected:
        sys.exit(f'Checksum mismatch for {path}')
    return data


def sky(name: str, target: float, out: str) -> None:
    raw = fetch('polyhaven-hdris-pure-skies', f'{name}/{name}_2k.hdr')
    with tempfile.TemporaryDirectory() as scratch:
        tmp = os.path.join(scratch, f'{name}.hdr')
        open(tmp, 'wb').write(raw)
        im = cv2.imread(tmp, cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR)[:, :, ::-1].astype(np.float32)
    h = im.shape[0]
    lum = im @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    k = target / max(float(np.median(lum[: h // 2 - int(h * 0.04)])), 1e-4)
    v = im * k
    v = v / (1 + v / 3.0)
    horizon = v[int(h * 0.47): int(h * 0.5)].mean(axis=(0, 1))
    for y in range(h // 2, h):
        t = min(1, (y - h // 2) / (h * 0.06))
        v[y] = v[y] * (1 - t) + (horizon * 0.55)[None, :] * t
    v = np.clip(v, 0, 1)
    srgb = np.where(v <= 0.0031308, 12.92 * v, 1.055 * np.power(v, 1 / 2.4) - 0.055)
    cv2.imwrite(os.path.join(OUT, out), (srgb[:, :, ::-1] * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 90])
    print('wrote', out)


def copy(repo: str, path: str, out: str) -> None:
    open(os.path.join(OUT, out), 'wb').write(fetch(repo, path))
    print('wrote', out)


os.makedirs(OUT, exist_ok=True)
sky('qwantani_noon_puresky', 0.30, 'sky_day.jpg')
sky('qwantani_sunset_puresky', 0.20, 'sky_evening.jpg')
sky('qwantani_night_puresky', 0.10, 'sky_night.jpg')
copy('polyhaven-textures-ground-and-terrain-2', 'grass_ground/1k/grass_ground_diff_1k.jpg', 'ground.jpg')
copy('polyhaven-textures-stone-2', 'large_grey_tiles/1k/large_grey_tiles_diff_1k.jpg', 'plaza.jpg')
