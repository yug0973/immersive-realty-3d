"""Radial depth per viewpoint (equirect grid, uint16 centimetres) so the browser can rebuild room geometry."""
import bpy, math, numpy as np, mathutils
from paths import HERE, WORK
V = mathutils.Vector
bpy.ops.wm.open_mainfile(filepath=str(WORK/'interior_raw.blend'))
sc = bpy.context.scene
from mathutils.bvhtree import BVHTree
verts, tris, thru = [], [], []
for o in bpy.data.objects:
    if o.type != 'MESH': continue
    me = o.data; me.calc_loop_triangles(); k = len(verts); mw = o.matrix_world
    verts.extend(mw @ v.co for v in me.vertices)
    for t in me.loop_triangles:
        m = me.materials[t.material_index] if me.materials else None
        tris.append([k + i for i in t.vertices]); thru.append(bool(m) and ('architectural glass' in m.name or 'sheer' in m.name.lower()))
# the floor of the storey above closes the balcony ceiling
for o in [o for o in bpy.data.objects if o.type == 'MESH' and '_floor' in o.name.lower()]:
    me = o.data; k = len(verts); M = mathutils.Matrix.Translation((0, 0, 3.69)) @ o.matrix_world
    verts.extend(M @ v.co for v in me.vertices)
    for t in me.loop_triangles: tris.append([k + i for i in t.vertices]); thru.append(False)
bvh = BVHTree.FromPolygons(verts, tris, all_triangles=True)
print('bvh', len(tris), flush=True)
views = dict((s.split(':')[0], [float(v) for v in s.split(':')[1].split(',')]) for s in (HERE/'views.txt').read_text().split())
W, H = 360, 180; FAR = 80.0
(WORK/'out/depth').mkdir(parents=True, exist_ok=True)
def see_through(o):
    return any(s.material and s.material.name in ('ThinGlass', 'Sheer') for s in o.material_slots)
for name, (x, y) in views.items():
    org = V((x, y, 1.55)); out = np.zeros((H + 1, W + 1), np.uint16)
    for j in range(H + 1):
        lat = (0.5 - j / H) * math.pi
        for i in range(W + 1):
            lon = (i / W - 0.5) * 2 * math.pi
            d = V((math.sin(lon) * math.cos(lat), math.cos(lon) * math.cos(lat), math.sin(lat)))
            p = org; total = 0.0
            for _ in range(8):
                loc, nor, idx, dist = bvh.ray_cast(p, d, FAR - total)
                if loc is None: total = FAR; break
                total += dist
                if not thru[idx]: break
                p = loc + d * 0.003; total += 0.003
            out[j, i] = min(int(total * 100), 65535)
    out.tofile(WORK/f'out/depth/{name}.bin'); print(name, out.min(), np.median(out), flush=True)
