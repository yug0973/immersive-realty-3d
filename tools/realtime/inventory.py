import bpy, mathutils, re, json
V=mathutils.Vector
bpy.ops.wm.open_mainfile(filepath='/root/render/scene_sunset.blend')
def bb(o):
    pts=[o.matrix_world@V(c) for c in o.bound_box]
    return [min(p[i] for p in pts) for i in range(3)],[max(p[i] for p in pts) for i in range(3)]
SURF=re.compile(r'(floor|ceiling|wall|soffit|fascia|inset|header|pier|backsplash|filler)',re.I)
cats={'surf':[0,0],'arch':[0,0],'furn':[0,0],'glass':[0,0],'emit':[0,0]}
mats=set(); out={}
for o in bpy.data.objects:
    if o.type!='MESH': continue
    lo,hi=bb(o)
    if not (lo[0]>-14.6 and hi[0]<14.6 and lo[1]>-1.5 and hi[1]<19.5 and lo[2]>-0.6 and hi[2]<3.65): continue
    ms=[s.material.name if s.material else '' for s in o.material_slots]
    n=len(o.data.polygons); full=o.name+' '+(o.parent.name if o.parent else '')
    if any(m in ('ThinGlass',) or 'glass' in m.lower() and 'architectural' in m.lower() for m in ms): c='glass'
    elif any('LED' in m or 'diffuser' in m.lower() for m in ms) or 'diffuser' in o.name.lower(): c='emit'
    elif SURF.search(o.name) and n<5000 and not 'drape' in full.lower(): c='surf'
    elif all(m.startswith('Web |') or m in ('Sheer','ThinGlass','Plaster','Ceiling') or m.startswith(('OakFloor','TeakDeck','Art','Frame','Canvas','Material_3')) for m in ms): c='arch'
    else: c='furn'
    cats[c][0]+=1; cats[c][1]+=n; out[o.name]=c
    mats.update(ms)
print(cats); print(sorted(mats))
json.dump(out,open('/root/rt/cats.json','w'))
