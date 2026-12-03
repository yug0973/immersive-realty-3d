# Panorama render pipeline

Produces every image in `public/tour` from `public/models/Interior_asset_optimized.glb` using
Blender Cycles. Blender itself does not need to be installed or opened.

Needs Python 3.11 (the version `bpy` 4.5 is built for) and about 8 GB of free memory.

```powershell
cd tools\render
py -3.11 -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
$env:RENDER_DEVICE = "OPTIX"   # NVIDIA RTX. Use CUDA, HIP (AMD) or ONEAPI, or leave unset for CPU.
.\.venv\Scripts\python build.py --width 4096 --samples 64
```

Existing frames in `work/out/final` are skipped. Delete that folder to render again at new settings.

| File | Job |
| --- | --- |
| `views.txt` | Camera position of every room. Keep in step with `src/immersive/tourData.ts`. |
| `scene.py`, `decor.py` | Materials, lights, floors, artwork and render settings. |
| `sky.py`, `outdoor.py` | Sky, city, landscape and tower around the residence. |
| `render.py` | 360 degree renders. |
| `depth.py` | Per-room depth maps that give the walkthrough its sense of space. |
| `plan.py` | Top-down floor plan. |
| `assemble.py` | Seam clean-up and export to `public/tour`. |
