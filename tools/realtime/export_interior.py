"""usage: export_interior.py <baked.blend> <outdir>  Writes floor.glb, furnish.glb, lightmap.webp."""
import bpy, bmesh, sys, os, numpy as np
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
SRC, OUT = a[0], a[1]
os.makedirs(OUT, exist_ok=True)
VERTEX_SCALE = 8.0    # stored light = real light / scale, so it fits a normalised colour
LM_SCALE = 4.0
bpy.ops.wm.open_mainfile(filepath=SRC)

# ---- lightmap: float EXR -> sRGB-encoded 8-bit, scaled
import subprocess
raw = SRC.replace('.blend', '_lm.exr'); clean = SRC.replace('.blend', '_lm_dn.exr')
subprocess.run([sys.executable, '/root/rt/denoise.py', raw, clean], check=True, capture_output=True)
lm = bpy.data.images.load(clean)
w, h = lm.size
px = np.empty(w * h * 4, np.float32); lm.pixels.foreach_get(px); px = px.reshape(h, w, 4)[::-1, :, :3] / LM_SCALE
px = np.clip(px, 0, 1); srgb = np.where(px <= 0.0031308, px * 12.92, 1.055 * np.power(px, 1 / 2.4) - 0.055)
from PIL import Image
Image.fromarray((srgb * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/lightmap.webp', quality=88, method=6)

keep = {o for o in bpy.data.objects if o.get('cat') and o.type == 'MESH'}
for o in list(bpy.data.objects):
    if o not in keep: bpy.data.objects.remove(o, do_unlink=True)

# ---- split ceilings from walls so the dollhouse view can lift them off
shell = bpy.data.objects['LM_Shell']
for uv in list(shell.data.uv_layers):
    if uv.name != 'lm': shell.data.uv_layers.remove(uv)
bm = bmesh.new(); bm.from_mesh(shell.data)
mats = shell.data.materials
# ceilings and their upward-facing twins; wall tops keep their own material and stay
ceil = [f for f in bm.faces if f.calc_center_median().z > 2.2 and (f.normal.z < -0.5
        or (abs(f.normal.z) > 0.5 and 'ceiling' in (mats[f.material_index].name.lower() if mats[f.material_index] else '')))]
ids = {f.index for f in ceil}
bm.free()
bpy.ops.object.select_all(action='DESELECT'); shell.select_set(True); bpy.context.view_layer.objects.active = shell
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
for p in shell.data.polygons: p.select = p.index in ids
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
ceiling = [o for o in bpy.context.selected_objects if o is not shell][0]
shell.name = 'LM_Walls'; ceiling.name = 'LM_Ceiling'
# The exporter keeps only UV maps a texture uses, so the lightmap UVs ride on a tiny stand-in image.
lmmat = bpy.data.materials.new('LM'); lmmat.use_nodes = True
stub = bpy.data.images.new('lm_stub', 4, 4)
tex = lmmat.node_tree.nodes.new('ShaderNodeTexImage'); tex.image = stub
uvn = lmmat.node_tree.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'lm'
lmmat.node_tree.links.new(uvn.outputs['UV'], tex.inputs['Vector'])
lmmat.node_tree.links.new(tex.outputs['Color'], lmmat.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
for o in (shell, ceiling):
    o.data.materials.clear(); o.data.materials.append(lmmat)

sys.path.insert(0, '/root/rt')
from export_interior_lib import smooth_corners

def clean_dark(o):
    """Removes duplicate wall layers that sit inside the walls (they record no light and show as black)
    and gives metal frames, which store no diffuse light, the light of the frames around them."""
    me = o.data
    at = me.color_attributes['bake']; n = len(at.data)
    c = np.empty(n * 4, np.float32); at.data.foreach_get('color', c); c = c.reshape(n, 4)
    lstart = np.empty(len(me.polygons), np.int64); me.polygons.foreach_get('loop_start', lstart)
    ltotal = np.empty(len(me.polygons), np.int64); me.polygons.foreach_get('loop_total', ltotal)
    mi = np.empty(len(me.polygons), np.int64); me.polygons.foreach_get('material_index', mi)
    names = [m.name if m else '' for m in me.materials]
    light = np.add.reduceat(c[:, :3].mean(1), lstart) / ltotal
    shell = np.array([nm in ('Plaster', 'CeilingWhite') or nm.startswith('ShellPlaster') for nm in names])[mi]
    metal = np.array(['bronze' in nm.lower() or 'steel' in nm.lower() or 'brass' in nm.lower() or 'chrome' in nm.lower() for nm in names])[mi]
    dark = light < 0.015
    lit_metal = metal & ~dark
    fill = np.median(c[np.repeat(lit_metal, ltotal), :3], 0) if lit_metal.any() else np.array([0.3, 0.27, 0.24])
    loops = np.repeat(metal & dark, ltotal)
    c[loops, :3] = fill; at.data.foreach_set('color', c.ravel())
    drop = np.where(shell & dark)[0]
    if len(drop):
        bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in drop], context='FACES')
        bm.to_mesh(me); bm.free(); me.update()
    print('CLEAN', o.name, 'removed', len(drop), 'hidden faces, relit', int((metal & dark).sum()), 'metal faces', flush=True)

for o in keep:
    if o.name.startswith('VB_') and not o.name.startswith('VB_Emit'): clean_dark(o)

# ---- vertex light: scale into 0..1
for o in keep:
    if o.name.startswith('VB_'):
        at = o.data.color_attributes['bake']; n = len(at.data)
        c = np.empty(n * 4, np.float32); at.data.foreach_get('color', c); c = c.reshape(n, 4)
        c[:, :3] = np.clip(smooth_corners(o.data, c[:, :3]) / VERTEX_SCALE, 0, 1); c[:, 3] = 1; at.data.foreach_set('color', c.ravel())

# the browser shows baked light, so normal, metal and roughness maps are dead weight
for m in bpy.data.materials:
    if not m.use_nodes: continue
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            for k in ('Normal', 'Metallic', 'Roughness', 'Coat Normal', 'Specular Tint'):
                for link in list(n.inputs[k].links): m.node_tree.links.remove(link)

def export(names, path, normals):
    bpy.ops.object.select_all(action='DESELECT')
    for n in names:
        if n in bpy.data.objects: bpy.data.objects[n].select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_vertex_color='ACTIVE',
        export_active_vertex_color_when_no_material=True, export_image_format='WEBP', export_image_quality=82,
        export_normals=normals, export_tangents=False, export_yup=True, export_apply=False, export_materials='EXPORT')
export(['LM_Walls', 'LM_Ceiling', 'VB_Envelope', 'GL_Glass'], f'{OUT}/floor.glb', True)
export(['VB_Furnish', 'VB_Emit'], f'{OUT}/furnish.glb', False)
print('EXPORT OK', {f: os.path.getsize(f'{OUT}/{f}') // 1024 for f in os.listdir(OUT)})
