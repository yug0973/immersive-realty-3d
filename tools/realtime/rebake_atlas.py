"""usage: rebake_atlas.py <px> <spp>  Flips lightmapped faces that baked black (their normal points into the
wall) and bakes the wall, floor and ceiling lightmap again. Furniture light is kept from the first bake."""
import bpy, bmesh, sys, time, math, numpy as np
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
PX, SPP = int(a[0]), int(a[1])
bpy.ops.wm.open_mainfile(filepath='/root/rt/interior_baked.blend')
for o in list(bpy.data.objects):
    if o.data is not None and getattr(o.data, 'name', '').startswith('tree') and math.hypot(o.location.x, o.location.y - 9) > 70:
        bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene; cy = sc.cycles
sc.render.use_simplify = True; cy.texture_limit_render = '512'
cy.samples = SPP; cy.use_denoising = False; cy.use_adaptive_sampling = False
shell = bpy.data.objects['LM_Shell']; me = shell.data
# The import's duplicate wall layers sit just in front of the real walls and floors and block their light.
fur = bpy.data.objects['VB_Furnish']
bm = bmesh.new(); bm.from_mesh(fur.data)
names = [m.name if m else '' for m in fur.data.materials]
drop = [f for f in bm.faces if names[f.material_index] in ('Plaster', 'CeilingWhite')]
bmesh.ops.delete(bm, geom=drop, context='FACES'); bm.to_mesh(fur.data); bm.free(); fur.data.update()
print('REMOVED SHELL LAYERS', len(drop), flush=True)
# Walls and floors were modelled as single surfaces facing either way, and a bake lights only the side a
# face points to. Every face gets a twin facing the other way, 0.5 mm behind it, with its own lightmap space.
bm = bmesh.new(); bm.from_mesh(me)
orig = bm.faces[:]
dup = bmesh.ops.duplicate(bm, geom=orig)['geom']
twins = [g for g in dup if isinstance(g, bmesh.types.BMFace)]
bmesh.ops.reverse_faces(bm, faces=twins)
bm.normal_update()
for f in twins:
    for v in f.verts: v.co += f.normal * 0.0005
bm.to_mesh(me); bm.free(); me.update()
print('DOUBLED', len(me.polygons), 'faces', flush=True)
bpy.ops.object.select_all(action='DESELECT'); shell.select_set(True); bpy.context.view_layer.objects.active = shell
me.uv_layers.active = me.uv_layers['lm']
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.001, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.pack_islands(margin=0.0008, rotate=True, shape_method='CONCAVE', scale=True)
bpy.ops.object.mode_set(mode='OBJECT')
saved = []
for m in bpy.data.materials:
    if not m.use_nodes: continue
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            for k in ('Metallic', 'Transmission Weight', 'Coat Weight'):
                inp = n.inputs[k]
                if not inp.is_linked and inp.default_value > 0: saved.append((inp, inp.default_value)); inp.default_value = 0.0
img = bpy.data.images.new('LM2', PX, PX, float_buffer=True)
for slot in shell.material_slots:
    m = slot.material
    if not m or not m.use_nodes: continue
    node = m.node_tree.nodes.new('ShaderNodeTexImage'); node.image = img; node.name = 'BAKE'; m.node_tree.nodes.active = node
bpy.ops.object.select_all(action='DESELECT'); shell.select_set(True); bpy.context.view_layer.objects.active = shell
t = time.time()
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}, target='IMAGE_TEXTURES', uv_layer='lm', margin=6)
print('BAKE atlas', round(time.time() - t), 's', flush=True)
img.filepath_raw = '/root/rt/interior_baked2_lm.exr'; img.file_format = 'OPEN_EXR'; img.save()
for slot in shell.material_slots:
    if slot.material and 'BAKE' in slot.material.node_tree.nodes: slot.material.node_tree.nodes.remove(slot.material.node_tree.nodes['BAKE'])
for inp, v in saved: inp.default_value = v
bpy.ops.wm.save_as_mainfile(filepath='/root/rt/interior_baked2.blend')
print('REBAKE OK', flush=True)
