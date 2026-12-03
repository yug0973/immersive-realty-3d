"""usage: bake_site.py <samples>  Bakes sunset light into the tower's slabs, cladding, lobby, crown and
near trees (full colour, per vertex) and writes /root/rt/web/tower.glb."""
import bpy, bmesh, sys, time, os, numpy as np
sys.path.insert(0, '/root/rt')
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
SPP = int(a[0])
VERTEX_SCALE = 8.0
bpy.ops.wm.open_mainfile(filepath='/root/rt/site.blend')
sc = bpy.context.scene
sc.render.use_simplify = True; sc.cycles.texture_limit_render = '1024'
sc.cycles.samples = SPP; sc.cycles.use_adaptive_sampling = False; sc.cycles.use_denoising = False
tower = [o for o in bpy.data.collections['Tower'].objects if o.type == 'MESH']
bake = [o for o in tower if o.name.startswith('VB_') and not o.name.startswith('VB_Emit')]

def refine(o, limit):
    if o.data.users > 1: o.data = o.data.copy()
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for _ in range(7):
        long = [e for e in bm.edges if e.calc_length() > limit]
        if not long: break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=False)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(o.data); bm.free()

for o in bake:
    if not o.name.startswith('VB_Tree'): refine(o, 0.6)
    elif o.data.users > 1: o.data = o.data.copy()
    for at in list(o.data.color_attributes): o.data.color_attributes.remove(at)
    at = o.data.color_attributes.new('bake', 'FLOAT_COLOR', 'CORNER')
    o.data.color_attributes.active_color = at; o.data.color_attributes.render_color_index = 0
bpy.ops.object.select_all(action='DESELECT')
for o in bake: o.select_set(True)
bpy.context.view_layer.objects.active = bake[0]
t = time.time()
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}, target='VERTEX_COLORS', margin=0)
print('BAKE site', round(time.time() - t), 's', sum(len(o.data.polygons) for o in bake), 'faces', flush=True)

from export_interior_lib import smooth_corners
white = bpy.data.materials.new('Baked'); white.use_nodes = True
white.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (1, 1, 1, 1)
for o in bake:
    at = o.data.color_attributes['bake']; n = len(at.data)
    c = np.empty(n * 4, np.float32); at.data.foreach_get('color', c); c = c.reshape(n, 4)
    c[:, :3] = np.clip(smooth_corners(o.data, c[:, :3]) / VERTEX_SCALE, 0, 1); c[:, 3] = 1; at.data.foreach_set('color', c.ravel())
    o.data.materials.clear(); o.data.materials.append(white)

common = bpy.data.objects['VB_FloorCommon']; common.location.z = 0
root_site = bpy.data.objects.new('Site', None); root_floor = bpy.data.objects.new('FloorCommon', None)
for r in (root_site, root_floor): bpy.data.collections['Tower'].objects.link(r)
for o in tower:
    o.parent = root_floor if o is common else root_site
bpy.ops.object.select_all(action='DESELECT')
for o in tower + [root_site, root_floor]: o.select_set(True)
os.makedirs('/root/rt/web', exist_ok=True)
bpy.ops.export_scene.gltf(filepath='/root/rt/web/tower.glb', export_format='GLB', use_selection=True, export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True, export_normals=True, export_yup=True, export_materials='EXPORT', export_image_format='NONE')
print('SITE EXPORT OK', os.path.getsize('/root/rt/web/tower.glb') // 1024, 'KB')
