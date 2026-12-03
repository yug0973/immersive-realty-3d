"""Builds the tower, its landscape and the city at ground level. Saves /root/rt/site.blend.

Collections:
  Env      city, roads, distant trees, ground, plaza, pool   (rendered into the backdrop panorama)
  Tower    FloorCommon (slab, cladding, fins for one storey), Site (lobby, canopy, crown, near trees)
  Context  the apartment envelope stacked on every floor, for shadows while baking
"""
import bpy, bmesh, math, random, sys
import mathutils
import numpy as np
from shapely.geometry import Polygon, LineString
from shapely.ops import unary_union

V = mathutils.Vector
TIME = 'sunset'
random.seed(11); np.random.seed(11)
STOREY, PODIUM, LEVELS = 3.69, 7.4, 14
base = lambda level: PODIUM + (level - 1) * STOREY
ROOF = base(LEVELS + 1)

bpy.ops.wm.open_mainfile(filepath='/root/render/interior_raw.blend')
scene = bpy.context.scene
apartment = [o for o in bpy.data.objects if o.type == 'MESH']
# the import carries unlit duplicate wall shells; give every one a plain plaster finish instead
_plaster = bpy.data.materials.new('ShellPlaster'); _plaster.use_nodes = True
_plaster.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.74, 0.69, 0.61, 1)
for o in apartment:
    for slot in o.material_slots:
        if slot.material and slot.material.name.startswith('Material_3'): slot.material = _plaster

def collection(name):
    c = bpy.data.collections.new(name); scene.collection.children.link(c); return c
ENV, TOWER, CONTEXT = collection('Env'), collection('Tower'), collection('Context')

# ---------------------------------------------------------------- helpers shared with the room renders
def new_mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.node_tree.nodes.clear()
    return m, m.node_tree.nodes, m.node_tree.links

def principled(name, color, rough, metal=0.0, bump=0.0, bump_scale=40.0, var=0.0, emit=None):
    m, N, L = new_mat(name)
    out = N.new('ShaderNodeOutputMaterial'); b = N.new('ShaderNodeBsdfPrincipled')
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*emit[0], 1); b.inputs['Emission Strength'].default_value = emit[1]
    L.new(b.outputs[0], out.inputs[0])
    if var:
        geo = N.new('ShaderNodeNewGeometry'); big = N.new('ShaderNodeTexNoise'); big.inputs['Scale'].default_value = bump_scale
        L.new(geo.outputs['Position'], big.inputs['Vector'])
        mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = .3; mr.inputs['From Max'].default_value = .7
        mr.inputs['To Min'].default_value = 1 - var; mr.inputs['To Max'].default_value = 1 + var
        L.new(big.outputs['Fac'], mr.inputs['Value'])
        hsv = N.new('ShaderNodeHueSaturation'); hsv.inputs['Color'].default_value = (*color, 1)
        L.new(mr.outputs[0], hsv.inputs['Value']); L.new(hsv.outputs[0], b.inputs['Base Color'])
    return m

def mesh_from(name, verts, faces, mats, midx=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    for m in mats: me.materials.append(m)
    if midx is not None: me.polygons.foreach_set('material_index', np.array(midx, np.int32))
    me.update(); return me

col = ENV
def link(name, me, loc=(0, 0, 0), rot=0.0, scale=1.0, into=None):
    o = bpy.data.objects.new(name, me); o.location = loc; o.rotation_euler = (0, 0, rot); o.scale = (scale,) * 3
    (into or col).objects.link(o); return o

def box(cx, cy, z0, sx, sy, sz, V_, F_, I_, mi):
    k = len(V_); x0, x1, y0, y1, z1 = cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, z0 + sz
    V_ += [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        F_.append(tuple(k + i for i in f)); I_.append(mi)

def prism(poly, z0, z1, V_, F_, I_, mi, top=True, bottom=True):
    """Extrudes a shapely polygon (exterior only) between two heights."""
    pts = list(poly.exterior.coords)[:-1]
    if Polygon(pts).exterior.is_ccw is False: pts = pts[::-1]
    k = len(V_); n = len(pts)
    V_ += [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    for i in range(n):
        j = (i + 1) % n; F_.append((k + i, k + j, k + n + j, k + n + i)); I_.append(mi)
    if top: F_.append(tuple(k + n + i for i in range(n))); I_.append(mi)
    if bottom: F_.append(tuple(k + i for i in reversed(range(n)))); I_.append(mi)

def oriented_box(a, b, z0, z1, depth, out, V_, F_, I_, mi, offset=0.0):
    """Box along segment a-b, pushed `offset` outward along unit normal `out`, `depth` thick."""
    a, b, out = V((*a, 0)), V((*b, 0)), V((*out, 0))
    p = [a + out * offset, b + out * offset, b + out * (offset + depth), a + out * (offset + depth)]
    k = len(V_)
    V_ += [(q.x, q.y, z0) for q in p] + [(q.x, q.y, z1) for q in p]
    for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        F_.append(tuple(k + i for i in f)); I_.append(mi)

# ---------------------------------------------------------------- the city around the site, at ground level
src = open('/root/render/outdoor.py').read()
src = src.replace('GROUND = -40.0', 'GROUND = 0.0').replace("f'/root/render/sky_{TIME}.npy'", "'/root/render/sky_sunset.npy'")
src = src.replace('(abs(x) < 34 and -20 < y < 52)', '(math.hypot(x, y - 9) < 78)')
src = src.split('# landscaped podium')[0]
exec(compile(src, 'outdoor', 'exec'))

# outdoor.py brings its own link() without a target collection; restore ours
def link(name, me, loc=(0, 0, 0), rot=0.0, scale=1.0, into=None):
    o = bpy.data.objects.new(name, me); o.location = loc; o.rotation_euler = (0, 0, rot); o.scale = (scale,) * 3
    (into or ENV).objects.link(o); return o

# ---------------------------------------------------------------- floor outline from the apartment's own floors
def footprint(match):
    polys = []
    for o in apartment:
        name = (o.name + ' ' + (o.parent.name if o.parent else '')).lower()
        if not match(name): continue
        mw = o.matrix_world
        for p in o.data.polygons:
            n = (mw.to_3x3() @ p.normal).normalized()
            if n.z < 0.9: continue
            pts = [(mw @ o.data.vertices[i].co) for i in p.vertices]
            if max(q.z for q in pts) > 0.35 or min(q.z for q in pts) < -0.3: continue
            poly = Polygon([(q.x, q.y) for q in pts])
            if poly.is_valid and poly.area > 1e-4: polys.append(poly)
    return unary_union(polys).buffer(0.12, join_style=2).buffer(-0.12, join_style=2)

floors = footprint(lambda n: 'floor' in n or 'deck' in n or 'terrace' in n)
rooms_raw = footprint(lambda n: 'floor' in n and 'terrace' not in n and 'deck' not in n)
largest = lambda g: max(g.geoms, key=lambda p: p.area) if g.geom_type == 'MultiPolygon' else g
plate = largest(floors.buffer(0.35, join_style=2)).simplify(0.03)
rooms = largest(rooms_raw.buffer(0.6, join_style=2).buffer(-0.45, join_style=2)).simplify(0.04)
print('FOOTPRINT plate', round(plate.area), 'm2 rooms', round(rooms.area), 'm2', plate.bounds, flush=True)

glass_points = []
for o in apartment:
    name = (o.name + ' ' + (o.parent.name if o.parent else '')).lower()
    if 'shower' in name or 'balustrade' in name: continue
    if any(s.material and 'glass' in s.material.name.lower() for s in o.material_slots):
        mw = o.matrix_world
        glass_points += [(mw @ v.co).xy[:] for v in o.data.vertices]
glass_points = np.array(glass_points) if glass_points else np.zeros((0, 2))

def glazed(p, q):
    if len(glass_points) == 0: return False
    m = (np.array(p) + np.array(q)) / 2
    return bool((np.hypot(*(glass_points - m).T) < 0.9).any())

# ---------------------------------------------------------------- materials for the tower
slab_m = principled('VB_Slab', (0.80, 0.78, 0.74), 0.7, var=0.04, bump_scale=3)
stone_m = principled('VB_Stone', (0.60, 0.50, 0.39), 0.75, var=0.07, bump_scale=1.6)
bronze_m = principled('VB_Bronze', (0.20, 0.135, 0.075), 0.45, metal=0.0)
dark_m = principled('VB_Dark', (0.05, 0.05, 0.05), 0.6)
lobbyfloor_m = principled('VB_LobbyFloor', (0.62, 0.58, 0.52), 0.3, var=0.05, bump_scale=2)
glow_m = principled('VB_EmitWarm', (1, 0.8, 0.6), 0.5, emit=((1.0, 0.72, 0.45), 6.0))
crown_m = principled('VB_EmitCrown', (1, 0.85, 0.7), 0.5, emit=((1.0, 0.78, 0.55), 14.0))
glass_m = bpy.data.materials.get('Clear architectural glass') or principled('GL_Glass', (0.1, 0.12, 0.13), 0.05)
for m in (glow_m, crown_m): m.cycles.emission_sampling = 'NONE'

# ---------------------------------------------------------------- one storey of slab, cladding and fins
def ring_segments(poly):
    pts = list(poly.exterior.coords)
    ccw = poly.exterior.is_ccw
    for a, b in zip(pts[:-1], pts[1:]):
        d = V((b[0] - a[0], b[1] - a[1], 0))
        if d.length < 0.3: continue
        out = V((d.y, -d.x, 0)).normalized() if ccw else V((-d.y, d.x, 0)).normalized()
        yield a, b, d.length, (out.x, out.y)

FV, FF, FI = [], [], []
prism(plate, -0.24, -0.01, FV, FF, FI, 0)                 # slab with its crisp white edge
top = STOREY - 0.24
for a, b, length, out in ring_segments(rooms):
    if glazed(a, b):
        # slender bronze fins in front of the glazing, every 3.6 m
        for k in range(1, int(length // 3.6) + 1):
            t = k * 3.6 / length
            if t >= 0.98: break
            p = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            d = (b[0] - a[0]) / length * 0.04, (b[1] - a[1]) / length * 0.04
            oriented_box((p[0] - d[0], p[1] - d[1]), (p[0] + d[0], p[1] + d[1]), 0.0, top, 0.34, out, FV, FF, FI, 2, offset=0.32)
        continue
    # stone panels with real joints, then deeper bronze fins every 2.4 m
    panels = max(1, round(length / 1.2)); w = length / panels
    for k in range(panels):
        t0, t1 = (k * w + 0.008) / length, ((k + 1) * w - 0.008) / length
        p0 = (a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0)
        p1 = (a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1)
        oriented_box(p0, p1, 0.0, top, 0.07, out, FV, FF, FI, 1, offset=0.02)
    for k in range(int(length // 2.4) + 1):
        t = min(k * 2.4 / length, 1)
        p = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        d = (b[0] - a[0]) / length * 0.05, (b[1] - a[1]) / length * 0.05
        oriented_box((p[0] - d[0], p[1] - d[1]), (p[0] + d[0], p[1] + d[1]), -0.24, top, 0.42, out, FV, FF, FI, 2, offset=0.09)
common = link('VB_FloorCommon', mesh_from('VB_FloorCommon', FV, FF, [slab_m, stone_m, bronze_m], FI), into=TOWER)
common['part'] = 'FloorCommon'

# ---------------------------------------------------------------- lobby, entrance, crown
SV, SF, SI = [], [], []          # opaque site parts, full colour baked
GV, GF, GI = [], [], []          # glass
EV, EF, EI = [], [], []          # glowing parts
lobby = rooms.buffer(-0.9, join_style=2)
prism(lobby.buffer(1.5, join_style=2), -0.02, 0.45, SV, SF, SI, 4)             # stone plinth
prism(lobby, 0.45, 0.5, SV, SF, SI, 5, bottom=False)                            # polished lobby floor
prism(lobby, 0.5, PODIUM - 0.24, GV, GF, GI, 0, top=False, bottom=False)       # double-height glass
for a, b, length, out in ring_segments(lobby):
    for k in range(int(length // 1.8) + 1):
        t = min(k * 1.8 / length, 1)
        p = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        d = (b[0] - a[0]) / length * 0.035, (b[1] - a[1]) / length * 0.035
        oriented_box((p[0] - d[0], p[1] - d[1]), (p[0] + d[0], p[1] + d[1]), 0.5, PODIUM - 0.24, 0.16, out, SV, SF, SI, 2, offset=-0.04)
    oriented_box(a, b, 3.66, 3.76, 0.12, out, SV, SF, SI, 2, offset=-0.04)        # transom
core = lobby.buffer(-4.5, join_style=2)
if not core.is_empty:
    core = largest(core)
    prism(core.buffer(-max(0, (core.area ** 0.5 - 9) / 2), join_style=2), 0.5, PODIUM - 0.24, SV, SF, SI, 1)  # stone feature core
prism(lobby.buffer(-0.3, join_style=2), PODIUM - 0.40, PODIUM - 0.24, EV, EF, EI, 0, top=False)               # glowing coffer
minx, miny, maxx, maxy = lobby.bounds
box((minx + maxx) / 2 - 4, miny - 3.2, 4.4, 15, 6.6, 0.32, SV, SF, SI, 0)          # entrance canopy (south)
box((minx + maxx) / 2 - 4, miny - 3.2, 4.38, 13.6, 5.4, 0.02, EV, EF, EI, 0)       # canopy downlight soffit
for x in (-10.5, 2.5):
    box((minx + maxx) / 2 - 4 + x * 0.55, miny - 6.0, 0.0, 0.3, 0.3, 4.4, SV, SF, SI, 2)
# crown: roof slab, glass parapet, glowing frame and a rooftop pavilion
prism(plate, ROOF - 0.24, ROOF + 0.25, SV, SF, SI, 0)
prism(plate.buffer(-0.1, join_style=2), ROOF + 0.25, ROOF + 1.35, GV, GF, GI, 0, top=False, bottom=False)
pav = rooms.buffer(-7.5, join_style=2)
pav = largest(pav) if not pav.is_empty else rooms.buffer(-5)
prism(pav, ROOF + 0.25, ROOF + 4.0, GV, GF, GI, 0, top=False, bottom=False)
prism(pav.buffer(0.6, join_style=2), ROOF + 4.0, ROOF + 4.35, SV, SF, SI, 0)
prism(pav.buffer(-0.2, join_style=2), ROOF + 3.85, ROOF + 4.0, EV, EF, EI, 0, top=False)
for a, b, length, out in ring_segments(rooms):
    if glazed(a, b): continue
    for k in range(int(length // 2.4) + 1):
        t = min(k * 2.4 / length, 1)
        p = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        d = (b[0] - a[0]) / length * 0.05, (b[1] - a[1]) / length * 0.05
        oriented_box((p[0] - d[0], p[1] - d[1]), (p[0] + d[0], p[1] + d[1]), ROOF - 0.24, ROOF + 5.2, 0.42, out, SV, SF, SI, 2, offset=0.09)
ring = plate.buffer(0.5, join_style=2).exterior
for a, b in zip(list(ring.coords)[:-1], list(ring.coords)[1:]):
    d = V((b[0] - a[0], b[1] - a[1], 0))
    if d.length < 0.2: continue
    out = V((d.y, -d.x, 0)).normalized() if Polygon(ring).exterior.is_ccw else V((-d.y, d.x, 0)).normalized()
    oriented_box(a, b, ROOF + 5.2, ROOF + 5.32, 0.5, (out.x, out.y), EV, EF, EI, 0, offset=-0.5)  # crown halo
site_opaque = link('VB_Site', mesh_from('VB_Site', SV, SF, [slab_m, stone_m, bronze_m, dark_m, stone_m, lobbyfloor_m], SI), into=TOWER)
site_glass = link('GL_Site', mesh_from('GL_Site', GV, GF, [glass_m], GI), into=TOWER)
site_emit = link('VB_EmitSite', mesh_from('VB_EmitSite', EV, EF, [glow_m], EI), into=TOWER)
crown_parts = [o for o in (site_emit,)]

# lobby furniture glimpsed through the glass: reception desk and a long bench
LV, LF, LI = [], [], []
cx, cy = (minx + maxx) / 2, (miny + maxy) / 2
box(cx - 3, miny + 3.0, 0.5, 5.0, 1.0, 1.05, LV, LF, LI, 0)
box(cx + 6, miny + 2.4, 0.5, 6.0, 0.7, 0.45, LV, LF, LI, 1)
link('VB_LobbyFurniture', mesh_from('VB_LobbyFurniture', LV, LF, [bronze_m, stone_m], LI), into=TOWER)

# ---------------------------------------------------------------- near trees as real 3D (the rest live in the backdrop)
near = []
for i in range(26):
    for _ in range(60):
        ang = random.random() * math.tau; d = random.uniform(24, 46)
        x, y = d * math.cos(ang), 9 + d * math.sin(ang) * 0.85
        if plate.buffer(8).contains(Polygon([(x - .5, y - .5), (x + .5, y - .5), (x + .5, y + .5), (x - .5, y + .5)])): continue
        if 22 < y < 50 and -22 < x < 22: continue            # leave the pool lawn open
        if all(math.hypot(x - a, y - b) > 6.5 for a, b in near): break
    near.append((x, y))
tree_objs = []
for i, (x, y) in enumerate(near):
    t = link(f'VB_Tree{i}', trees[i % len(trees)], (x, y, 0), random.random() * math.tau, random.uniform(0.85, 1.2), into=TOWER)
    tree_objs.append(t)

# ---------------------------------------------------------------- flat landscaping (part of the backdrop)
pave = principled('Paving', (0.46, 0.42, 0.36), 0.8, var=0.06, bump_scale=0.8)
lawn = principled('Lawn', (0.07, 0.11, 0.035), 0.95, var=0.12, bump_scale=0.3)
water = principled('Pool', (0.02, 0.20, 0.26), 0.03, emit=((0.05, 0.5, 0.6), 0.35))
road = principled('Drive', (0.05, 0.05, 0.055), 0.8)
PV, PF, PI = [], [], []
box(0, 9, -0.05, 150, 150, 0.06, PV, PF, PI, 1)                    # lawn around the tower
box(0, 9, 0.0, 70, 58, 0.03, PV, PF, PI, 0)                        # plaza paving
box(0, 38, 0.03, 34, 16, 0.02, PV, PF, PI, 1)                      # pool lawn
box(-2, 38, 0.06, 22, 7, 0.01, PV, PF, PI, 2)                      # pool
box(0, -16, 0.031, 64, 7, 0.01, PV, PF, PI, 3)                     # drop-off drive
box(0, -40, 0.031, 9, 46, 0.01, PV, PF, PI, 3)                     # entry road to the main road
link('Landscape', mesh_from('Landscape', PV, PF, [pave, lawn, water, road], PI), into=ENV)

# ---------------------------------------------------------------- stacked apartment envelope for shadows
keys = ('terrace', 'glass', 'sliders', 'glazing', 'floor', 'wall', 'mullion', 'rail', 'header', 'pier', 'ceiling')
shell = [o for o in apartment if any(k in (o.name + ' ' + (o.parent.name if o.parent else '')).lower() for k in keys)]
for level in range(1, LEVELS + 1):
    for o in shell:
        c = o.copy(); c.parent = None
        c.matrix_world = mathutils.Matrix.Translation((0, 0, base(level))) @ o.matrix_world
        CONTEXT.objects.link(c)
    if level != 7:
        c = common.copy(); c.location.z = base(level); CONTEXT.objects.link(c)
common.location.z = base(7)                    # baked in the middle of the stack, shared by every floor
# the original apartment sat at ground level; only its stacked copies stay
for o in apartment:
    for c in list(o.users_collection): c.objects.unlink(o)

sc = scene; cy = sc.cycles
sc.render.engine = 'CYCLES'; cy.device = 'CPU'
cy.max_bounces = 6; cy.diffuse_bounces = 3; cy.glossy_bounces = 2; cy.transmission_bounces = 6
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
bpy.ops.wm.save_as_mainfile(filepath='/root/rt/site.blend')
print('SITE OK', 'solid', sum(1 for a, b, l, o in ring_segments(rooms) if not glazed(a, b)), 'of', sum(1 for _ in ring_segments(rooms)), 'edges', len(FF), 'common faces', len(SF), 'site faces', len(near), 'trees', flush=True)
