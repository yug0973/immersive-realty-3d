"""Shared locations and device selection for the render scripts."""
import os
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
# Scenes and raw renders are large, so they live in a scratch folder that can be moved elsewhere.
WORK = Path(os.environ.get('RENDER_WORK', HERE / 'work')).resolve()
WORK.mkdir(parents=True, exist_ok=True)


def use_device(scene) -> None:
    """Renders on the GPU when RENDER_DEVICE is OPTIX, CUDA, HIP, ONEAPI or METAL; otherwise on the CPU."""
    kind = os.environ.get('RENDER_DEVICE', 'CPU').upper()
    if kind == 'CPU':
        return
    import bpy

    preferences = bpy.context.preferences.addons['cycles'].preferences
    preferences.compute_device_type = kind
    preferences.get_devices()
    active = [device for device in preferences.devices if device.type == kind]
    if not active:
        raise SystemExit(f'No {kind} device was found. Unset RENDER_DEVICE to render on the CPU.')
    for device in preferences.devices:
        device.use = device.type == kind
    scene.cycles.device = 'GPU'
