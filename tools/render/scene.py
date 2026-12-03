"""Builds the lit apartment scene from the GLB import. usage: scene.py <sunset|day|night>"""
import bpy, bmesh, mathutils, math, random, sys
import numpy as np
from paths import HERE, WORK
V = mathutils.Vector
TIME = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[1]
random.seed(7); np.random.seed(7)
bpy.ops.wm.open_mainfile(filepath=str(WORK/'interior_raw.blend'))
scene = bpy.context.scene
col = scene.collection

def bbox(o):
    pts = [o.matrix_world @ V(c) for c in o.bound_box]
    return V([min(p[i] for p in pts) for i in range(3)]), V([max(p[i] for p in pts) for i in range(3)])

def new_mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, m.node_tree.nodes, m.node_tree.links

def principled(name, color, rough, metal=0.0, bump=0.0, bump_scale=40.0, var=0.0):
    m, N, L = new_mat(name)
    out = N.new('ShaderNodeOutputMaterial'); b = N.new('ShaderNodeBsdfPrincipled')
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    L.new(b.outputs[0], out.inputs[0])
    if bump or var:
        geo = N.new('ShaderNodeNewGeometry'); noise = N.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = bump_scale; noise.inputs['Detail'].default_value = 4
        L.new(geo.outputs['Position'], noise.inputs['Vector'])
        if bump:
            bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = 0.004
            L.new(noise.outputs['Fac'], bp.inputs['Height']); L.new(bp.outputs[0], b.inputs['Normal'])
        if var:
            big = N.new('ShaderNodeTexNoise'); big.inputs['Scale'].default_value = 1.3; L.new(geo.outputs['Position'], big.inputs['Vector'])
            mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = .3; mr.inputs['From Max'].default_value = .7
            mr.inputs['To Min'].default_value = 1 - var; mr.inputs['To Max'].default_value = 1 + var
            L.new(big.outputs['Fac'], mr.inputs['Value'])
            hsv = N.new('ShaderNodeHueSaturation'); hsv.inputs['Color'].default_value = (*color, 1)
            L.new(mr.outputs[0], hsv.inputs['Value']); L.new(hsv.outputs[0], b.inputs['Base Color'])
    return m

# ---------------- walls: drop the duplicated unlit shells and give them real plaster ----------------
plaster = principled('Plaster', (0.74, 0.69, 0.61), 0.86, bump=0.25, bump_scale=55, var=0.025)
ceil_white = principled('CeilingWhite', (0.80, 0.77, 0.72), 0.92, bump=0.08, bump_scale=80)
seen = set()
for o in sorted([o for o in bpy.data.objects if o.type == 'MESH'], key=lambda o: o.name):
    if not any(s.material and s.material.name == 'Material_3' for s in o.material_slots):
        continue
    c = sum((o.matrix_world @ v.co for v in o.data.vertices), V()) / len(o.data.vertices)
    key = (o.parent.name if o.parent else '', tuple(round(x, 3) for x in c), len(o.data.vertices))
    if key in seen:
        bpy.data.objects.remove(o); continue
    seen.add(key)
    mat = ceil_white if 'Ceiling' in key[0] else plaster
    for s in o.material_slots: s.material = mat

for m in list(bpy.data.materials):
    n = m.name
    if not m.use_nodes: continue
    b = next((x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'), None)
    if not b: continue
    if n.startswith(('766_', 'wood ', 'cup', '20535_')):
        b.inputs['Metallic'].default_value = 0.0; b.inputs['Roughness'].default_value = 0.6
    if n.startswith('Web | Warm ivory plaster'):
        b.inputs['Base Color'].default_value = (0.76, 0.72, 0.65, 1)
    if 'Taupe drapes' in n:
        b.inputs['Sheen Weight'].default_value = 0.4; b.inputs['Roughness'].default_value = 0.95
    if 'travertine' in n:
        b.inputs['Roughness'].default_value = 0.22; b.inputs['Coat Weight'].default_value = 0.15; b.inputs['Coat Roughness'].default_value = 0.08

def replace(match, mat):
    for o in bpy.data.objects:
        if o.type != 'MESH': continue
        for s in o.material_slots:
            if s.material and match in s.material.name and s.material is not mat: s.material = mat

# thin architectural glass: clear for light, faint reflection, no caustic noise
gm, N, L = new_mat('ThinGlass')
out = N.new('ShaderNodeOutputMaterial'); mix = N.new('ShaderNodeMixShader')
tr = N.new('ShaderNodeBsdfTransparent'); tr.inputs[0].default_value = (0.93, 0.96, 0.95, 1)
gl = N.new('ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = 0.0
fr = N.new('ShaderNodeFresnel'); fr.inputs['IOR'].default_value = 1.35
lp = N.new('ShaderNodeLightPath'); mul = N.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
inv = N.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1
# Only the face the ray enters through reflects. The exit face of a pane would otherwise be treated as
# total internal reflection and turn glass black when seen at a steep angle, such as down past a railing.
geo = N.new('ShaderNodeNewGeometry'); skip = N.new('ShaderNodeMath'); skip.operation = 'MAXIMUM'
L.new(lp.outputs['Is Shadow Ray'], skip.inputs[0]); L.new(geo.outputs['Backfacing'], skip.inputs[1])
L.new(skip.outputs[0], inv.inputs[1]); L.new(fr.outputs[0], mul.inputs[0]); L.new(inv.outputs[0], mul.inputs[1])
L.new(mul.outputs[0], mix.inputs[0]); L.new(tr.outputs[0], mix.inputs[1]); L.new(gl.outputs[0], mix.inputs[2]); L.new(mix.outputs[0], out.inputs[0])
replace('Clear architectural glass', gm)

sm, N, L = new_mat('Sheer')
out = N.new('ShaderNodeOutputMaterial'); mix = N.new('ShaderNodeMixShader'); inner = N.new('ShaderNodeMixShader')
tr = N.new('ShaderNodeBsdfTransparent'); df = N.new('ShaderNodeBsdfDiffuse'); tl = N.new('ShaderNodeBsdfTranslucent')
df.inputs[0].default_value = tl.inputs[0].default_value = (0.86, 0.82, 0.74, 1)
inner.inputs[0].default_value = 0.65; L.new(df.outputs[0], inner.inputs[1]); L.new(tl.outputs[0], inner.inputs[2])
mix.inputs[0].default_value = 0.42; L.new(tr.outputs[0], mix.inputs[1]); L.new(inner.outputs[0], mix.inputs[2]); L.new(mix.outputs[0], out.inputs[0])
replace('Ivory sheer curtains', sm)

# ---------------- practical lights ----------------
def kelvin(k):
    return {2400: (1.0, 0.50, 0.19), 2700: (1.0, 0.58, 0.28), 3000: (1.0, 0.66, 0.38), 4000: (1.0, 0.82, 0.64)}[k]
LAMP = {'sunset': 0.70, 'night': 1.0, 'day': 0.35}[TIME]
led = bpy.data.materials['Web | Warm LED diffuser']
lb = next(x for x in led.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
lb.inputs['Emission Color'].default_value = (*kelvin(3000), 1)
lb.inputs['Emission Strength'].default_value = 14.0 * LAMP

def add_light(kind, loc, energy, color, size=0.05, spot=None, rot=(0, 0, 0)):
    d = bpy.data.lights.new(kind, kind); d.energy = energy * LAMP; d.color = color
    if kind == 'POINT': d.shadow_soft_size = size
    if kind == 'SPOT': d.shadow_soft_size = size; d.spot_size = spot; d.spot_blend = 0.8
    o = bpy.data.objects.new(kind, d); o.location = loc; o.rotation_euler = rot; col.objects.link(o)
    o.visible_camera = False
    return o

for o in list(bpy.data.objects):
    if o.type != 'MESH': continue
    low = o.name.lower()
    mn, mx = bbox(o); c = (mn + mx) / 2
    if 'downlight' in low and 'diffuser' in low:
        add_light('SPOT', (c.x, c.y, mn.z - 0.03), 55, kelvin(4000), 0.035, math.radians(105))
for name, k, e in [('Ring Pendant Chandelier', 2700, 45), ('Modern Multi-Arm Cone Chandelier', 2700, 40),
                   ('Glass Cylinder Pendant Light 1', 2400, 22), ('Glass Cylinder Pendant Light 2', 2400, 22)]:
    root = bpy.data.objects.get(name)
    if not root: continue
    kids = [root] + list(root.children_recursive)
    meshes = [x for x in kids if x.type == 'MESH']
    lo = V([min(bbox(x)[0][i] for x in meshes) for i in range(3)]); hi = V([max(bbox(x)[1][i] for x in meshes) for i in range(3)])
    c = (lo + hi) / 2
    add_light('POINT', (c.x, c.y, lo.z - 0.04), e, kelvin(k), 0.12)

# soft ceiling bounce for rooms that have fixtures but no window
for loc, e in [((-5.8, 4.6, 3.0), 30), ((-2.9, 4.9, 3.0), 22), ((0.0, 4.8, 3.0), 35), ((-1.5, 7.2, 3.1), 25), ((-9.8, 4.5, 3.0), 18)]:
    a = add_light('AREA', loc, e, kelvin(3000)); a.data.size = 0.9


exec(compile((HERE/'decor.py').read_text(), 'decor', 'exec'))

# ---------------- daylight portals: soft sky light entering through every exterior pane ----------------
SKYFILL = {'sunset': ((1.0, 0.82, 0.68), 8.0), 'day': ((0.82, 0.90, 1.0), 28.0), 'night': ((0.30, 0.40, 0.75), 0.8)}[TIME]
for o in list(bpy.data.objects):
    if o.type != 'MESH' or 'transparent_pane' not in o.name.lower() or 'shower' in o.name.lower(): continue
    mn, mx = bbox(o); c = (mn + mx) / 2
    poly = max(o.data.polygons, key=lambda p: p.area)
    n = (o.matrix_world.to_3x3() @ poly.normal).normalized(); n.z = 0; n.normalize()
    if n.dot(V((0, 9.0, c.z)) - c) < 0: n = -n
    width = math.hypot(mx.x - mn.x, mx.y - mn.y); height = mx.z - mn.z
    d = bpy.data.lights.new('portal', 'AREA'); d.shape = 'RECTANGLE'; d.size = max(width, .1); d.size_y = height
    d.color = SKYFILL[0]; d.energy = SKYFILL[1] * width * height; d.spread = math.radians(150)
    lo = bpy.data.objects.new('portal', d); lo.location = c + n * 0.09; lo.rotation_euler = (-n).to_track_quat('Z', 'Y').to_euler()
    lo.visible_camera = False; lo.visible_glossy = False; col.objects.link(lo)

exec(compile((HERE/'outdoor.py').read_text(), 'outdoor', 'exec'))

# ---------------- render settings ----------------
scene.render.engine = 'CYCLES'
cy = scene.cycles
cy.device = 'CPU'
cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.025; cy.adaptive_min_samples = 16
cy.max_bounces = 7; cy.diffuse_bounces = 3; cy.glossy_bounces = 4; cy.transmission_bounces = 6; cy.transparent_max_bounces = 24
cy.caustics_reflective = False; cy.caustics_refractive = False
cy.sample_clamp_indirect = 8.0; cy.blur_glossy = 0.8
cy.use_light_tree = True
cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
cy.use_fast_gi = False
scene.render.use_persistent_data = True
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = {'sunset': 0.35, 'night': 0.75, 'day': 0.05}[TIME]
bpy.ops.wm.save_as_mainfile(filepath=str(WORK/f'scene_{TIME}.blend'))
print('SCENE OK', TIME)
