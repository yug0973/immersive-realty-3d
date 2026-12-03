# Real-time tower pipeline

Produces everything in `public/tower` with Blender Cycles (via the `bpy` Python package), path-traced
lighting baked into the models so the browser shows it without computing light.

Order: `inventory.py` → `prep_interior.py` → `bake_interior.py 4096 32 interior_baked.blend` →
`rebake_atlas.py 4096 32` → `export_interior.py interior_baked2.blend web` → `optimize.sh web` →
`walkmask.py` → `site.py` → `bake_site.py 32` → `env.py 3072 32`.

The scripts were run in a Linux workspace and still use absolute paths there (`/root/render`, `/root/rt`);
change those to your folders before running them. They start from `tools/render/` outputs
(`scene_sunset.blend`, `interior_raw.blend`, `sky_sunset.npy`). Baking needs about 5 GB of memory;
run one script at a time.
