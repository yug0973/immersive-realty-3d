"""Prepares the apartment for light baking: decimate heavy props, make meshes single-user, split long edges,
join the large architectural surfaces into one lightmapped mesh. Saves interior_prep.blend."""
import bpy, bmesh, json, math, mathutils
V = mathutils.Vector
bpy.ops.wm.open_mainfile(filepath='/root/render/scene_sunset.blend')
cats = json.load(open('/root/rt/cats.json'))
objs = {n: bpy.data.objects[n] for n in cats if n in bpy.data.objects}
for o in objs.values(): o['cat'] = cats[o.name]

# single-user data so each copy can carry its own baked light
for o in objs.values():
    if o.data.users > 1: o.data = o.data.copy()

def apply_decimate(o, target):
    n = len(o.data.polygons)
    if n <= target: return
    m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = max(target / n, 0.04); m.use_collapse_triangulate = True
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
        bpy.ops.object.modifier_apply(modifier=m.name)

for o in objs.values():
    if o['cat'] in ('furn', 'arch'):
        apply_decimate(o, 7000 if o['cat'] == 'furn' else 4000)

def split_long(o, limit):
    bm = bmesh.new(); bm.from_mesh(o.data)
    s = o.matrix_world.to_scale(); k = max(abs(s.x), abs(s.y), abs(s.z))
    for _ in range(8):
        # only wide faces need more vertices; thin rails and trims carry light fine along their length
        wide = [f for f in bm.faces if f.calc_area() * k * k / max(max(e.calc_length() for e in f.edges) * k, 1e-6) > 0.08]
        long = list({e for f in wide for e in f.edges if e.calc_length() * k > limit})
        if not long: break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=False)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(o.data); bm.free(); o.data.update()

for o in objs.values():
    if o['cat'] in ('furn', 'arch', 'emit'): split_long(o, 0.22)

# join the large surfaces (walls, floors, ceilings) into one lightmapped mesh
surf = [o for o in objs.values() if o['cat'] == 'surf']
for o in surf:
    o.parent = None if not o.parent else o.parent
bpy.ops.object.select_all(action='DESELECT')
for o in surf:
    mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw; o.select_set(True)
bpy.context.view_layer.objects.active = surf[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.join()
shell = bpy.context.view_layer.objects.active; shell.name = 'LM_Shell'; shell['cat'] = 'surf'
area = sum(p.area for p in shell.data.polygons)
uv = shell.data.uv_layers.new(name='lm'); shell.data.uv_layers.active = uv
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.pack_islands(margin=0.0015, rotate=True)
bpy.ops.object.mode_set(mode='OBJECT')
# group everything else into a few meshes so the bake runs in one pass and the browser draws few objects
import re
ENVELOPE = re.compile(r'(mullion|_rail|header|pier|balustrade|terrace|curved_glass|sliders|glazing|waterfront)', re.I)
SKIP = re.compile(r'(track|glider|drape|sheer|shower|chair|sofa|daybed|table|lounge_chair|planter|olive|tree|pot)', re.I)
def join(objs, name, cat):
    objs = [o for o in objs if o.type == 'MESH']
    if not objs: return None
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw; o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join(); j = bpy.context.view_layer.objects.active; j.name = name; j['cat'] = cat
    return j
rest = [o for o in bpy.data.objects if o.get('cat') in ('arch', 'furn', 'emit')]
env = [o for o in rest if o['cat'] == 'arch' and ENVELOPE.search(o.name) and not SKIP.search(o.name + ' ' + (o.parent.name if o.parent else ''))]
envs = set(env)
emit = [o for o in rest if o['cat'] == 'emit']
furn = [o for o in rest if o not in envs and o['cat'] != 'emit']
join(env, 'VB_Envelope', 'arch'); join(emit, 'VB_Emit', 'emit'); join(furn, 'VB_Furnish', 'furn')
glass = [o for o in bpy.data.objects if o.get('cat') == 'glass']
join(glass, 'GL_Glass', 'glass')
counts = {}
for o in bpy.data.objects:
    c = o.get('cat')
    if c: counts[c] = counts.get(c, 0) + len(o.data.polygons)
print('PREP', counts, 'shell area m2', round(area), 'polys', len(shell.data.polygons), flush=True)
bpy.ops.wm.save_as_mainfile(filepath='/root/rt/interior_prep.blend')
