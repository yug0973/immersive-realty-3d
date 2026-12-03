# exec'd inside scene.py: warm oak plank floors, stone terrace, framed art
def plank_floor(name, tone, plank_w=0.19, plank_l=1.6, rough=0.28):
    m, N, L = new_mat(name)
    out = N.new('ShaderNodeOutputMaterial'); b = N.new('ShaderNodeBsdfPrincipled'); geo = N.new('ShaderNodeNewGeometry')
    br = N.new('ShaderNodeTexBrick'); br.inputs['Scale'].default_value = 1.0
    br.inputs['Brick Width'].default_value = plank_l; br.inputs['Row Height'].default_value = plank_w
    br.inputs['Mortar Size'].default_value = 0.0018; br.inputs['Bias'].default_value = 0.0; br.offset = 0.37
    br.inputs['Color1'].default_value = (*[c * 0.80 for c in tone], 1); br.inputs['Color2'].default_value = (*[c * 1.15 for c in tone], 1)
    br.inputs['Mortar'].default_value = (*[c * 0.35 for c in tone], 1)
    rot = N.new('ShaderNodeMapping'); rot.inputs['Rotation'].default_value = (0, 0, math.radians(90)); L.new(geo.outputs['Position'], rot.inputs[0])
    L.new(rot.outputs[0], br.inputs['Vector'])
    stretch = N.new('ShaderNodeMapping'); stretch.inputs['Scale'].default_value = (2.2, 38, 1); L.new(rot.outputs[0], stretch.inputs[0])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1; nz.inputs['Detail'].default_value = 7; nz.inputs['Distortion'].default_value = 0.7
    L.new(stretch.outputs[0], nz.inputs['Vector'])
    mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = .32; mr.inputs['From Max'].default_value = .70
    mr.inputs['To Min'].default_value = .72; mr.inputs['To Max'].default_value = 1.22; L.new(nz.outputs['Fac'], mr.inputs['Value'])
    mul = N.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'; L.new(br.outputs['Color'], mul.inputs[0]); L.new(mr.outputs[0], mul.inputs['Scale'])
    L.new(mul.outputs[0], b.inputs['Base Color'])
    bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.12; bp.inputs['Distance'].default_value = 0.002
    L.new(nz.outputs['Fac'], bp.inputs['Height']); L.new(bp.outputs[0], b.inputs['Normal'])
    b.inputs['Roughness'].default_value = rough; b.inputs['Coat Weight'].default_value = 0.2; b.inputs['Coat Roughness'].default_value = 0.12
    L.new(b.outputs[0], out.inputs[0]); return m

oak = plank_floor('OakPlank', (0.30, 0.200, 0.118), rough=0.30)
deckm = plank_floor('TeakDeck', (0.20, 0.105, 0.048), 0.12, 2.2, 0.5)
for o in bpy.data.objects:
    if o.type != 'MESH': continue
    n = o.name.lower()
    if n in ('living_dining_floor', 'master_bedroom_floor', 'bedroom_floor', 'family_lounge_floor', 'gallery_floor', 'connector_floor_0'):
        for s in o.material_slots: s.material = oak
    if n.endswith('terrace_floor'):
        for s in o.material_slots: s.material = deckm

def artwork(name, centre, normal, w, h, seed, palette):
    rng = np.random.default_rng(seed); W, H = 512, int(512 * h / w)
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    img_ = np.ones((H, W, 3)) * np.array(palette[0])
    for i in range(6):
        c = np.array(palette[1 + i % (len(palette) - 1)])
        cx, cy = rng.uniform(.2, .8) * W, rng.uniform(.15, .85) * H; r = rng.uniform(.12, .34) * min(W, H)
        if i % 3 == 0: mask = ((xx - cx) ** 2 + (yy - cy) ** 2 < r * r)
        elif i % 3 == 1: mask = (((xx - cx) ** 2 + (yy - cy) ** 2 < r * r) & (yy > cy)) | ((np.abs(xx - cx) < r) & (yy <= cy) & (yy > cy - r * 1.4))
        else: mask = (np.abs(xx - cx) < r * .12) & (np.abs(yy - cy) < r * 1.5)
        img_[mask] = img_[mask] * 0.12 + c * 0.88
    img_ += rng.normal(0, .018, (H, W, 1)); img_ = np.clip(img_, 0, 1)
    bi = bpy.data.images.new(name, W, H, alpha=True)
    bi.pixels.foreach_set(np.dstack([img_[::-1], np.ones((H, W))]).astype(np.float32).ravel()); bi.pack()
    am, N, L = new_mat(name); out = N.new('ShaderNodeOutputMaterial'); b = N.new('ShaderNodeBsdfPrincipled'); t = N.new('ShaderNodeTexImage'); t.image = bi
    L.new(t.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.8; L.new(b.outputs[0], out.inputs[0])
    n = V(normal).normalized(); side = V((0, 0, 1)).cross(n).normalized(); up = V((0, 0, 1))
    c = V(centre) + n * 0.045
    pts = [c - side * w / 2 - up * h / 2, c + side * w / 2 - up * h / 2, c + side * w / 2 + up * h / 2, c - side * w / 2 + up * h / 2]
    me = mesh_art = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in pts], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new()
    for i, q in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]): uv.data[i].uv = q
    me.materials.append(am); col.objects.link(bpy.data.objects.new(name, me))
    fm = principled(name + 'frame', (0.05, 0.032, 0.018), 0.35)
    for off, sw, sh in [(up * (h / 2 + .018), w + .07, .035), (-up * (h / 2 + .018), w + .07, .035), (side * (w / 2 + .018), .035, h), (-side * (w / 2 + .018), .035, h)]:
        q = c + off; ax = side * sw / 2; ay = up * sh / 2; d = n * 0.025
        vs = [q - ax - ay - n * .04, q + ax - ay - n * .04, q + ax + ay - n * .04, q - ax + ay - n * .04, q - ax - ay + d, q + ax - ay + d, q + ax + ay + d, q - ax + ay + d]
        fc = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        fme = bpy.data.meshes.new('frm'); fme.from_pydata([tuple(p) for p in vs], [], fc); fme.materials.append(fm); col.objects.link(bpy.data.objects.new('frm', fme))

def hang(name, origin, direction, w, h, seed, palette):
    """ray-cast from inside a room to the first wall in `direction` and hang a picture there"""
    dg = bpy.context.evaluated_depsgraph_get()
    hit, loc, nor, *_ = scene.ray_cast(dg, V(origin), V(direction).normalized())
    if not hit: return
    nor.z = 0; nor.normalize()
    if nor.dot(V(direction)) > 0: nor = -nor
    artwork(name, loc, nor, w, h, seed, palette)

WARM = [(0.86, 0.81, 0.72), (0.62, 0.27, 0.14), (0.80, 0.55, 0.30), (0.16, 0.19, 0.20), (0.45, 0.42, 0.32)]
COOL = [(0.84, 0.82, 0.77), (0.12, 0.22, 0.28), (0.34, 0.46, 0.44), (0.75, 0.52, 0.28), (0.10, 0.09, 0.09)]
hang('art_family', (0.0, 11.3, 1.75), (1, 0, 0), 1.9, 1.25, 3, WARM)
hang('art_dining', (5.0, 9.0, 1.75), (-1, 0, 0), 1.7, 1.15, 5, WARM)
hang('art_bed', (-4.8, 11.4, 1.9), (-1, 0, 0), 1.5, 1.0, 9, COOL)
hang('art_kitchen', (6.0, 3.6, 1.7), (-1, 0, 0), 0.9, 1.2, 12, COOL)
