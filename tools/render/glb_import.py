import bpy, sys, mathutils, json
from paths import HERE, WORK
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[1])
objs=[o for o in bpy.context.scene.objects if o.type=='MESH']
print("meshes",len(objs))
def bb(o):
    pts=[o.matrix_world@mathutils.Vector(c) for c in o.bound_box]
    mn=[min(p[i] for p in pts) for i in range(3)]; mx=[max(p[i] for p in pts) for i in range(3)]
    return mn,mx
rows=[]
for o in objs:
    mn,mx=bb(o)
    rows.append((o.name,[round(v,2) for v in mn],[round(v,2) for v in mx],[m.name for m in o.data.materials if m]))
json.dump(rows,open(WORK/'rows.json','w'))
bpy.ops.wm.save_as_mainfile(filepath=str(WORK/'interior_raw.blend'))
