"""Computes where a visitor can stand inside the apartment. Writes /root/rt/web/walk.json.

A cell is walkable when the floor under it is clear up to head height and nothing stands within a body
radius around it. Glass sliders are not obstacles, so visitors can step out onto the terraces.
"""
import bpy, json, math, os, numpy as np, mathutils
from mathutils.bvhtree import BVHTree
V = mathutils.Vector
CELL, RADIUS, START = 0.08, 0.26, (6.4, 7.0)
bpy.ops.wm.open_mainfile(filepath='/root/rt/interior_prep.blend')
verts, faces = [], []
for o in bpy.data.objects:
    if o.type != 'MESH' or not o.get('cat') or o.get('cat') == 'glass': continue
    if o.hide_render: continue
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    k = len(verts); mw = o.matrix_world
    verts += [mw @ v.co for v in me.vertices]
    faces += [tuple(k + i for i in p.vertices) for p in me.polygons]
bvh = BVHTree.FromPolygons(verts, faces, all_triangles=False, epsilon=0.0)
x0, y0, x1, y1 = -13.9, -0.3, 13.9, 18.4
cols, rows = int((x1 - x0) / CELL), int((y1 - y0) / CELL)
free = np.zeros((rows, cols), bool); low = np.zeros((rows, cols), bool)
dirs = [V((math.cos(a), math.sin(a), 0)) for a in np.linspace(0, math.tau, 12, endpoint=False)]
down, up = V((0, 0, -1)), V((0, 0, 1))
for r in range(rows):
    for c in range(cols):
        x, y = x0 + (c + 0.5) * CELL, y0 + (r + 0.5) * CELL
        hit, normal, _, _ = bvh.ray_cast(V((x, y, 1.95)), down, 2.4)
        if hit is None or hit.z > 0.16 or hit.z < -0.25 or normal.z < 0.5: continue
        ceiling, n2, _, _ = bvh.ray_cast(V((x, y, hit.z + 0.08)), up, 2.0)
        if ceiling is not None and (ceiling.z < hit.z + 1.95 or n2.z > 0): continue
        if any(bvh.ray_cast(V((x, y, hit.z + h)), d, RADIUS)[0] is not None for h in (0.35, 1.0, 1.6) for d in dirs): continue
        free[r, c] = True
# keep only the part connected to where the visitor enters
from collections import deque
seen = np.zeros_like(free)
sr, sc_ = int((START[1] - y0) / CELL), int((START[0] - x0) / CELL)
q = deque([(sr, sc_)]) if free[sr, sc_] else deque()
while q:
    r, c = q.popleft()
    if r < 0 or c < 0 or r >= rows or c >= cols or seen[r, c] or not free[r, c]: continue
    seen[r, c] = True
    q.extend([(r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)])
print('WALK cells', int(free.sum()), 'reachable', int(seen.sum()), 'area m2', round(seen.sum() * CELL * CELL, 1))
os.makedirs('/root/rt/web', exist_ok=True)
json.dump({'originX': x0, 'originY': y0, 'cell': CELL, 'cols': cols, 'rows': rows,
           'cells': ''.join('1' if v else '0' for v in seen.ravel())}, open('/root/rt/web/walk.json', 'w'))
from PIL import Image
Image.fromarray((seen[::-1] * 255).astype(np.uint8)).save('/root/rt/walkmask_preview.png')
