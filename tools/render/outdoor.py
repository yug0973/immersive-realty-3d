# exec'd inside scene.py : sky, sun, tower storeys below, and a Vadodara-style city at 12th-floor height
GROUND = -40.0
HAZE = {'sunset': (0.62, 0.40, 0.36), 'day': (0.66, 0.76, 0.90), 'night': (0.030, 0.028, 0.045)}[TIME]
SUNS = {'sunset': (68, 7.5, 5.5, (1.0, 0.50, 0.20), 0.8), 'day': (58, 42, 4.5, (1.0, 0.95, 0.88), 0.55),
        'night': (125, 35, 0.06, (0.55, 0.68, 1.0), 0.6)}

arr = np.load(str(WORK/f'sky_{TIME}.npy')); h, w = arr.shape[:2]
img = bpy.data.images.new('sky', w, h, alpha=True, float_buffer=True)
img.pixels.foreach_set(np.dstack([arr, np.ones((h, w), np.float32)]).ravel()); img.pack()
world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
N = world.node_tree.nodes; L = world.node_tree.links; N.clear()
et = N.new('ShaderNodeTexEnvironment'); et.image = img
bg = N.new('ShaderNodeBackground'); bgl = N.new('ShaderNodeBackground'); mx = N.new('ShaderNodeMixShader'); lp = N.new('ShaderNodeLightPath')
L.new(et.outputs[0], bg.inputs[0]); L.new(et.outputs[0], bgl.inputs[0])
bg.inputs[1].default_value = 1.0
bgl.inputs[1].default_value = {'sunset': 1.9, 'day': 2.4, 'night': 1.0}[TIME]  # sky lights the rooms more than it looks
L.new(lp.outputs['Is Camera Ray'], mx.inputs[0]); L.new(bgl.outputs[0], mx.inputs[1]); L.new(bg.outputs[0], mx.inputs[2])
out = N.new('ShaderNodeOutputWorld'); L.new(mx.outputs[0], out.inputs[0])
world.cycles.sampling_method = 'MANUAL'; world.cycles.sample_map_resolution = 1024

az, el, strength, scol, angle = SUNS[TIME]
sd = bpy.data.lights.new('sun', 'SUN'); sd.energy = strength; sd.color = scol; sd.angle = math.radians(angle)
so = bpy.data.objects.new('sun', sd); col.objects.link(so)
a, e = math.radians(az), math.radians(el)
dirv = V((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)))
so.rotation_euler = dirv.to_track_quat('Z', 'Y').to_euler()

def hazed(mat, scale=850.0):
    """aerial perspective: blend a material toward the horizon colour with distance from the flat"""
    N = mat.node_tree.nodes; L = mat.node_tree.links
    out = next(n for n in N if n.type == 'OUTPUT_MATERIAL'); src = out.inputs[0].links[0].from_socket
    geo = N.new('ShaderNodeNewGeometry'); ln = N.new('ShaderNodeVectorMath'); ln.operation = 'LENGTH'
    L.new(geo.outputs['Position'], ln.inputs[0])
    sub = N.new('ShaderNodeMath'); sub.operation = 'SUBTRACT'; sub.inputs[1].default_value = 60; L.new(ln.outputs['Value'], sub.inputs[0])
    dv = N.new('ShaderNodeMath'); dv.operation = 'DIVIDE'; dv.inputs[1].default_value = -scale; L.new(sub.outputs[0], dv.inputs[0])
    ex = N.new('ShaderNodeMath'); ex.operation = 'EXPONENT'; L.new(dv.outputs[0], ex.inputs[0])
    fac = N.new('ShaderNodeMath'); fac.operation = 'SUBTRACT'; fac.use_clamp = True; fac.inputs[0].default_value = 1; L.new(ex.outputs[0], fac.inputs[1])
    em = N.new('ShaderNodeEmission'); em.inputs[0].default_value = (*HAZE, 1)
    mix = N.new('ShaderNodeMixShader'); L.new(fac.outputs[0], mix.inputs[0]); L.new(src, mix.inputs[1]); L.new(em.outputs[0], mix.inputs[2])
    L.new(mix.outputs[0], out.inputs[0]); mat.cycles.emission_sampling = 'NONE'
    return mat

def mesh_from(name, verts, faces, mats, midx=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    for m in mats: me.materials.append(m)
    if midx is not None: me.polygons.foreach_set('material_index', np.array(midx, np.int32))
    me.update(); return me

def link(name, me, loc=(0, 0, 0), rot=0.0, scale=1.0):
    o = bpy.data.objects.new(name, me); o.location = loc; o.rotation_euler = (0, 0, rot); o.scale = (scale,) * 3
    col.objects.link(o); return o

# ground
ground_m = principled('GroundGreen', (0.055, 0.075, 0.032), 1.0)
N = ground_m.node_tree.nodes; L = ground_m.node_tree.links
b = next(n for n in N if n.type == 'BSDF_PRINCIPLED'); geo = N.new('ShaderNodeNewGeometry')
n1 = N.new('ShaderNodeTexNoise'); n1.inputs['Scale'].default_value = 0.035; n1.inputs['Detail'].default_value = 6
L.new(geo.outputs['Position'], n1.inputs['Vector'])
rp = N.new('ShaderNodeValToRGB'); cr = rp.color_ramp
cr.elements[0].position = .38; cr.elements[0].color = (0.020, 0.034, 0.014, 1)
cr.elements[1].position = .66; cr.elements[1].color = (0.16, 0.12, 0.075, 1)
e2 = cr.elements.new(.50); e2.color = (0.052, 0.080, 0.030, 1)
L.new(n1.outputs['Fac'], rp.inputs[0]); L.new(rp.outputs[0], b.inputs['Base Color']); hazed(ground_m)
R = 5000
link('ground', mesh_from('ground', [(-R, -R, GROUND), (R, -R, GROUND), (R, R, GROUND), (-R, R, GROUND)], [(0, 1, 2, 3)], [ground_m]))

asphalt = hazed(principled('Asphalt', (0.035, 0.035, 0.04), 0.85))
ROADS = [(95.0, 'x', 11.0), (265.0, 'x', 8.0), (-150.0, 'y', 9.0), (120.0, 'y', 7.0)]
lampm, N2, L2 = new_mat('StreetLamp'); o_ = N2.new('ShaderNodeOutputMaterial'); em = N2.new('ShaderNodeEmission')
em.inputs[0].default_value = (1.0, 0.55, 0.2, 1); em.inputs[1].default_value = {'night': 40, 'sunset': 9, 'day': 0.0}[TIME]; L2.new(em.outputs[0], o_.inputs[0])
lampm.cycles.emission_sampling = 'NONE'

def box(cx, cy, z0, sx, sy, sz, V_, F_, I_, mi):
    k = len(V_); x0, x1, y0, y1, z1 = cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, z0 + sz
    V_ += [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    F_ += [(k, k + 3, k + 2, k + 1), (k + 4, k + 5, k + 6, k + 7), (k, k + 1, k + 5, k + 4), (k + 1, k + 2, k + 6, k + 5),
           (k + 2, k + 3, k + 7, k + 6), (k + 3, k, k + 4, k + 7)]
    I_ += [mi] * 6

RV, RF, RI = [], [], []; LV, LF, LI = [], [], []
for pos, axis, wdt in ROADS:
    if axis == 'x': box(0, pos, GROUND, 2400, wdt, 0.15, RV, RF, RI, 0)
    else: box(pos, 0, GROUND, wdt, 2400, 0.15, RV, RF, RI, 0)
    for s in range(-800, 801, 24):
        p = (s, pos + wdt / 2 + 1) if axis == 'x' else (pos + wdt / 2 + 1, s)
        box(p[0], p[1], GROUND + 7.5, 0.55, 0.55, 0.35, LV, LF, LI, 0)
link('roads', mesh_from('roads', RV, RF, [asphalt], RI)); link('lamps', mesh_from('lamps', LV, LF, [lampm], LI))

def near_road(x, y, pad):
    return any(abs((y if ax == 'x' else x) - p) < w / 2 + pad for p, ax, w in ROADS)

# buildings with a window grid computed in world space; a random share of windows is lit
def facade(name, wall, lit_share, glass=(0.035, 0.05, 0.07)):
    m, N, L = new_mat(name)
    out = N.new('ShaderNodeOutputMaterial'); geo = N.new('ShaderNodeNewGeometry')
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'], sep.inputs[0])
    def M(op, a, b=None):
        n = N.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L.new(v, n.inputs[i])
        return n.outputs[0]
    u = M('ADD', sep.outputs['X'], sep.outputs['Y'])
    cu = M('DIVIDE', u, 2.4); cv = M('DIVIDE', sep.outputs['Z'], 3.15)
    fu = M('FRACT', cu); fv = M('FRACT', cv)
    win = M('MULTIPLY', M('MULTIPLY', M('GREATER_THAN', fu, 0.22), M('LESS_THAN', fu, 0.80)),
            M('MULTIPLY', M('GREATER_THAN', fv, 0.28), M('LESS_THAN', fv, 0.78)))
    side = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], side.inputs[0])
    win = M('MULTIPLY', win, M('LESS_THAN', M('ABSOLUTE', side.outputs['Z']), 0.5))
    cid = N.new('ShaderNodeCombineXYZ'); L.new(M('FLOOR', cu), cid.inputs[0]); L.new(M('FLOOR', cv), cid.inputs[1])
    wn = N.new('ShaderNodeTexWhiteNoise'); wn.noise_dimensions = '2D'; L.new(cid.outputs[0], wn.inputs['Vector'])
    lit = M('MULTIPLY', win, M('LESS_THAN', wn.outputs['Value'], lit_share))
    base = N.new('ShaderNodeMix'); base.data_type = 'RGBA'; L.new(win, base.inputs[0])
    base.inputs[6].default_value = (*wall, 1); base.inputs[7].default_value = (*glass, 1)
    b = N.new('ShaderNodeBsdfPrincipled'); L.new(base.outputs[2], b.inputs['Base Color'])
    L.new(M('SUBTRACT', 0.85, M('MULTIPLY', win, 0.77)), b.inputs['Roughness'])
    b.inputs['Emission Color'].default_value = (1.0, 0.62, 0.30, 1)
    L.new(M('MULTIPLY', lit, {'night': 3.2, 'sunset': 1.4, 'day': 0.0}[TIME]), b.inputs['Emission Strength'])
    L.new(b.outputs[0], out.inputs[0]); return hazed(m)

LIT = {'night': 0.42, 'sunset': 0.16, 'day': 0.0}[TIME]
walls = [(0.68, 0.62, 0.52), (0.58, 0.40, 0.30), (0.72, 0.70, 0.66), (0.45, 0.47, 0.50), (0.66, 0.52, 0.36)]
fmats = [facade(f'F{i}', c, LIT) for i, c in enumerate(walls)]
BV, BF, BI = [], [], []; foot = []
def free(x, y, r):
    return all((x - a) ** 2 + (y - b) ** 2 > (r + c) ** 2 for a, b, c in foot)
def building(x, y, sx, sy, hgt, mi):
    box(x, y, GROUND, sx, sy, hgt, BV, BF, BI, mi)
    for k in range(int(hgt // 3.15)):  # floor slabs / chajja lines give facades depth
        if math.hypot(x, y) < 330: box(x, y, GROUND + k * 3.15 + 3.0, sx + 0.7, sy + 0.7, 0.18, BV, BF, BI, 2)
    box(x, y, GROUND + hgt, sx * 0.9, sy * 0.9, 0.6, BV, BF, BI, mi)
    for _ in range(3):
        box(x + random.uniform(-.3, .3) * sx, y + random.uniform(-.3, .3) * sy, GROUND + hgt + 0.6, 1.8, 1.8, random.uniform(1, 2.6), BV, BF, BI, 3)
    foot.append((x, y, max(sx, sy) * 0.72))
# a handful of designed towers to give the skyline shape
for ang, dist, hg in [(52, 520, 70), (60, 545, 88), (66, 575, 60), (96, 430, 54), (102, 455, 66), (28, 330, 48), (140, 390, 58),
                      (175, 600, 75), (10, 640, 68), (215, 480, 52), (320, 520, 60), (80, 820, 95), (86, 850, 74)]:
    a = math.radians(ang); building(dist * math.cos(a), dist * math.sin(a), 22, 18, hg, random.randrange(5))
tries = 0; placed = 0
while placed < 1400 and tries < 40000:
    tries += 1
    d = 75 + (random.random() ** 0.8) * 1500; a = random.random() * math.tau
    x, y = d * math.cos(a), d * math.sin(a)
    sx, sy = random.uniform(9, 24), random.uniform(9, 20)
    hg = random.choice([7, 9.5, 9.5, 12.6, 12.6, 16, 22]) * random.uniform(.9, 1.1)
    if d < 190: hg = min(hg, 14)
    if near_road(x, y, max(sx, sy) / 2 + 2) or not free(x, y, max(sx, sy) * 0.85): continue
    building(x, y, sx, sy, hg, random.randrange(5)); placed += 1
link('city', mesh_from('city', BV, BF, fmats, BI))

# trees: leaf-card crowns instanced thousands of times
bark = hazed(principled('Bark', (0.09, 0.055, 0.03), 0.95))
leafm = []
for i, c in enumerate([(0.045, 0.095, 0.022), (0.075, 0.125, 0.028), (0.035, 0.075, 0.030)]):
    m = principled(f'Leaf{i}', c, 0.65)
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = {'night': 0.01, 'sunset': 0.10, 'day': 0.06}[TIME]
    leafm.append(hazed(m))

def tree_mesh(idx):
    V_, F_, I_ = [], [], []
    trunk_h = random.uniform(2.8, 4.0); crown = random.uniform(2.7, 3.6)
    box(0, 0, 0, 0.35, 0.35, trunk_h + 1.0, V_, F_, I_, 1)
    centres = [(random.uniform(-.7, .7) * crown, random.uniform(-.7, .7) * crown, trunk_h + crown * random.uniform(.25, .95)) for _ in range(11)]
    centres.append((0, 0, trunk_h + crown * 1.1))
    for cx, cy, cz in centres:
        r = crown * random.uniform(.32, .52)
        for _ in range(110):
            while True:
                p = V((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
                if p.length <= 1: break
            p = p.normalized() * r * random.uniform(.65, 1.0) + V((cx, cy, cz))
            t = V((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, 1))).normalized(); s = t.orthogonal().normalized()
            q = 0.27; k = len(V_)
            V_ += [tuple(p + t * q), tuple(p + s * q * .55), tuple(p - t * q), tuple(p - s * q * .55)]
            F_.append((k, k + 1, k + 2, k + 3)); I_.append(0)
    return mesh_from(f'tree{idx}', V_, F_, [leafm[idx % 3], bark], I_)

trees = [tree_mesh(i) for i in range(5)]
cnt = 0; tries = 0
while cnt < 5200 and tries < 40000:
    tries += 1
    d = 24 + (random.random() ** 1.15) * 620; a = random.random() * math.tau
    x, y = d * math.cos(a), d * math.sin(a)
    if near_road(x, y, 2.5) or not free(x, y, 2.5) or (abs(x) < 34 and -20 < y < 52): continue
    link('t', random.choice(trees), (x, y, GROUND), random.random() * math.tau, random.uniform(.7, 1.25)); cnt += 1

# landscaped podium with pool, visible from the balcony
deck = principled('Deck', (0.42, 0.35, 0.27), 0.7); water = principled('Pool', (0.02, 0.22, 0.28), 0.04)
wb = next(n for n in water.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
wb.inputs['Emission Color'].default_value = (0.05, 0.55, 0.65, 1); wb.inputs['Emission Strength'].default_value = {'night': 1.6, 'sunset': 0.35, 'day': 0.05}[TIME]
PV, PF, PI = [], [], []
box(0, 31, GROUND + 0.1, 56, 34, 0.4, PV, PF, PI, 0); box(-6, 33, GROUND + 0.45, 24, 9, 0.12, PV, PF, PI, 1); box(14, 37, GROUND + 0.45, 7, 7, 0.12, PV, PF, PI, 1)
for x in range(-26, 27, 4):
    for y in (15, 47): box(x, y, GROUND + 0.5, 0.35, 0.35, 0.7, PV, PF, PI, 2)
link('podium', mesh_from('podium', PV, PF, [deck, water, lampm], PI))

# the tower itself: repeat slabs, balconies and glazing for the storeys above and below this flat
STOREY = 3.69
keys = ('terrace', 'glass', 'sliders', 'glazing', '_floor', 'wall header', 'wall_header')
shell = [o for o in bpy.data.objects if o.type == 'MESH' and any(k in (o.name + ' ' + (o.parent.name if o.parent else '')).lower() for k in keys)
         and 'shower' not in o.name.lower() and 'table' not in o.name.lower() and 'chair' not in o.name.lower() and 'lounge_chair' not in o.name.lower()]
for k in (-10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 1):
    for o in shell:
        if k == 1 and not ('_floor' in o.name.lower()): continue
        c = o.copy(); c.parent = None; c.matrix_world = mathutils.Matrix.Translation((0, 0, k * STOREY)) @ o.matrix_world; col.objects.link(c)
core = principled('Core', (0.62, 0.55, 0.46), 0.85)
CV, CF, CI = [], [], []
box(0, 7.0, GROUND, 22.0, 11.0, -GROUND - 0.3, CV, CF, CI, 0)
link('core', mesh_from('core', CV, CF, [core], CI))
