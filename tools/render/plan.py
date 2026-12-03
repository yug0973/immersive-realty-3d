import bpy, math, mathutils
from paths import WORK, use_device
V = mathutils.Vector
bpy.ops.wm.open_mainfile(filepath=str(WORK/'scene_sunset.blend'))
sc = bpy.context.scene
use_device(sc)
for o in bpy.data.objects:
    if o.type == 'MESH':
        pts = [o.matrix_world @ V(c) for c in o.bound_box]
        lo = [min(p[i] for p in pts) for i in range(3)]; hi = [max(p[i] for p in pts) for i in range(3)]
        n = (o.name + ' ' + (o.parent.name if o.parent else '')).lower()
        outside = lo[0] < -15 or hi[0] > 15 or lo[1] < -1 or hi[1] > 19 or lo[2] < -0.5 or lo[2] > 3.5
        if outside or lo[2] > 2.45 or 'ceiling' in n or 'header' in n or 'drapes' in n or 'sheers' in n:
            o.hide_render = True
    elif o.type == 'LIGHT' and o.data.type == 'AREA':
        o.hide_render = True
cam = bpy.data.cameras.new('top'); cam.type = 'ORTHO'; cam.ortho_scale = 28.8
co = bpy.data.objects.new('top', cam); sc.collection.objects.link(co); sc.camera = co
co.location = (0, 9.0, 30); co.rotation_euler = (0, 0, 0)
sc.render.resolution_x = 1600; sc.render.resolution_y = 1100; sc.cycles.samples = 12
sc.cycles.adaptive_threshold = 0.08; sc.cycles.adaptive_min_samples = 4
sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
w = sc.world.node_tree.nodes
sun = bpy.data.objects['sun']; sun.rotation_euler = (math.radians(35), math.radians(25), 0); sun.data.energy = 2.2; sun.data.color = (1, .93, .85); sun.data.angle = math.radians(20)
sc.view_settings.exposure = 0.1
sc.render.filepath = str(WORK/'out/plan.png'); bpy.ops.render.render(write_still=True); print('PLAN OK')
