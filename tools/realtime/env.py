"""usage: env.py <width> <samples>  Renders the surroundings as a 360 degree panorama for the browser backdrop.

The camera sits in the middle of the tower at ENVIRONMENT_HEIGHT. The tower and near trees are hidden
from the camera but still cast their long sunset shadows on the ground, so the real 3D tower placed
on top of this backdrop sits in its own shadow. Writes /root/rt/web/environment.jpg.
"""
import bpy, math, sys, os, numpy as np
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
W, SPP = int(a[0]), int(a[1])
HEIGHT = 38.0
SCALE = 4.0
bpy.ops.wm.open_mainfile(filepath='/root/rt/site.blend')
sc = bpy.context.scene
sc.render.use_simplify = True; sc.cycles.texture_limit_render = '1024'
for name in ('Tower', 'Context'):
    for o in bpy.data.collections[name].all_objects:
        o.visible_camera = False; o.visible_glossy = False
cam = bpy.data.cameras.new('pano'); cam.type = 'PANO'
cam.panorama_type = 'EQUIRECTANGULAR'
co = bpy.data.objects.new('pano', cam); sc.collection.objects.link(co); sc.camera = co
# Facing +x with z up matches three.js's equirectangular convention exactly.
co.location = (0, 9, HEIGHT); co.rotation_euler = (math.radians(90), 0, math.radians(-90))
cam.clip_start = 0.5; cam.clip_end = 20000
cy = sc.cycles
cy.samples = SPP; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.04; cy.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, W // 2, 100
sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'
sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
os.makedirs('/root/rt/web', exist_ok=True)
sc.render.filepath = '/root/rt/env.exr'
bpy.ops.render.render(write_still=True)
img = bpy.data.images.load('/root/rt/env.exr'); w, h = img.size
px = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)[::-1, :, :3]
x = np.clip(px / SCALE, 0, 1); s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)
from PIL import Image
Image.fromarray((s * 255 + 0.5).astype(np.uint8)).save('/root/rt/web/environment.jpg', quality=90, optimize=True, progressive=True)
print('ENV OK', w, h, float(px.mean()))
