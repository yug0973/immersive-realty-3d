"""usage: denoise.py <in.exr> <out.exr>  Runs Blender's OIDN denoiser over a baked lightmap."""
import bpy, sys
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
img = bpy.data.images.load(a[0]); w, h = img.size
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.device = 'CPU'
sc.use_nodes = True; nt = sc.node_tree
for n in list(nt.nodes): nt.nodes.remove(n)
src = nt.nodes.new('CompositorNodeImage'); src.image = img
dn = nt.nodes.new('CompositorNodeDenoise'); dn.use_hdr = True; dn.prefilter = 'ACCURATE'
out = nt.nodes.new('CompositorNodeComposite')
nt.links.new(src.outputs['Image'], dn.inputs['Image']); nt.links.new(dn.outputs['Image'], out.inputs['Image'])
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'
sc.view_settings.view_transform = 'Standard'; sc.render.filepath = a[1]
bpy.ops.render.render(write_still=True)
print('DENOISED', a[1])
