"""usage: render.py <time> <width> <samples> <outdir> name:x,y[,z] ..."""
import bpy, sys, math, os, time as T
from pathlib import Path
from paths import WORK, use_device
a = sys.argv[1:]
tm, W, S, outdir = a[0], int(a[1]), int(a[2]), a[3]
# Fewer samples than this leave so much noise that the denoiser smears ceilings and floors into blotches.
S = max(S, 256)
NOISE = 0.015
SETTINGS = f'{W} {S} {NOISE}'
bpy.ops.wm.open_mainfile(filepath=str(WORK/f'scene_{tm}.blend'))
sc = bpy.context.scene
use_device(sc)
cam = bpy.data.cameras.new('pano'); cam.type = 'PANO'; cam.panorama_type = 'EQUIRECTANGULAR'; cam.clip_end = 6000
co = bpy.data.objects.new('pano', cam); sc.collection.objects.link(co); sc.camera = co
co.rotation_euler = (math.radians(90), 0, 0)
sc.render.resolution_x = W; sc.render.resolution_y = W // 2; sc.cycles.samples = S
sc.cycles.adaptive_threshold = NOISE; sc.cycles.adaptive_min_samples = 48; sc.render.use_persistent_data = True
sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 97
os.makedirs(outdir, exist_ok=True)
for spec in a[4:]:
    name, p = spec.split(':'); p = [float(v) for v in p.split(',')]
    co.location = (p[0], p[1], p[2] if len(p) > 2 else 1.55)
    f = f'{outdir}/{name}_{tm}.jpg'
    # A frame is only reused if it was finished with these same settings.
    stamp = Path(f + '.settings')
    if os.path.exists(f) and stamp.exists() and stamp.read_text() == SETTINGS: continue
    t = T.time(); sc.render.filepath = f
    base = {'sunset': 0.35, 'night': 0.75, 'day': 0.05}[tm]
    sc.view_settings.exposure = base - (0.55 if name in ('balcony', 'terrace') and tm != 'night' else 0.0) + (0.35 if name in ('foyer', 'gallery', 'kitchen') else 0.0)
    bpy.ops.render.render(write_still=True)
    stamp.write_text(SETTINGS)
    print(f'DONE {name} {tm} {T.time()-t:.0f}s', flush=True)
