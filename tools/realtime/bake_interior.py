"""usage: bake_interior.py <atlas_px> <samples> <out.blend>  Bakes Cycles light into the apartment."""
import bpy, sys, time, numpy as np
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
PX, SPP, OUT = int(a[0]), int(a[1]), a[2]
bpy.ops.wm.open_mainfile(filepath='/root/rt/interior_prep.blend')
# distant instanced trees cost gigabytes of memory and add nothing to the light indoors
import math
for o in list(bpy.data.objects):
    if o.data is not None and getattr(o.data, 'name', '').startswith('tree') and math.hypot(o.location.x, o.location.y - 9) > 70:
        bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene; cy = sc.cycles
# texture detail barely changes bounced light, and full-size textures exceed this machine's memory
sc.render.use_simplify = True; cy.texture_limit_render = '512'
cy.samples = SPP; cy.use_denoising = False; cy.use_adaptive_sampling = False
sc.render.bake.margin = 6; sc.render.bake.use_clear = True
shell = bpy.data.objects['LM_Shell']
verts = [o for o in bpy.data.objects if o.get('cat') in ('arch', 'furn', 'emit') and o.type == 'MESH']

# metals and glossy coats carry no diffuse light; for baking they are treated as matte so they record light
saved = []
for m in bpy.data.materials:
    if not m.use_nodes: continue
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            for k in ('Metallic', 'Transmission Weight', 'Coat Weight'):
                inp = n.inputs[k]
                if not inp.is_linked and inp.default_value > 0: saved.append((inp, inp.default_value)); inp.default_value = 0.0

def select(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.hide_render = False; o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

# ---- lightmap atlas for walls, floors and ceilings (full colour: light x surface)
img = bpy.data.images.new('LM', PX, PX, float_buffer=True)
for slot in shell.material_slots:
    m = slot.material
    if not m or not m.use_nodes: continue
    node = m.node_tree.nodes.new('ShaderNodeTexImage'); node.image = img; node.name = 'BAKE'
    m.node_tree.nodes.active = node
t = time.time(); select([shell])
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}, target='IMAGE_TEXTURES', uv_layer='lm', margin=6)
print('BAKE atlas', round(time.time() - t), 's', flush=True)
img.filepath_raw = OUT.replace('.blend', '_lm.exr'); img.file_format = 'OPEN_EXR'; img.save()
for slot in shell.material_slots:
    if slot.material and 'BAKE' in slot.material.node_tree.nodes: slot.material.node_tree.nodes.remove(slot.material.node_tree.nodes['BAKE'])

# ---- per-vertex light for everything else (light only; the textures stay sharp in the browser)
for o in verts:
    for at in list(o.data.color_attributes): o.data.color_attributes.remove(at)
    at = o.data.color_attributes.new('bake', 'FLOAT_COLOR', 'CORNER')
    o.data.color_attributes.active_color = at; o.data.color_attributes.render_color_index = 0
t = time.time(); select(verts)
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, target='VERTEX_COLORS', margin=0)
print('BAKE verts', round(time.time() - t), 's', len(verts), 'objects', flush=True)
for inp, v in saved: inp.default_value = v
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('BAKE OK')
