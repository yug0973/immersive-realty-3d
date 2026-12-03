"""Turns raw renders into the web assets in public/tour. Safe to run again after any re-render."""
import json
import shutil

import numpy as np
from PIL import Image

from paths import HERE, REPO, WORK

TARGET = REPO / 'public' / 'tour'
TIMES = ('sunset', 'night')
# Exposure lift applied to the finished frames. Night rooms need more than the renderer's own setting.
LIFT = {'sunset': 1.0, 'night': 2.3}
# The open decks have no lamps of their own, so at night they get a stronger lift than the rooms.
DECKS = ('balcony', 'terrace')


def gain_for(room: str, time: str) -> float:
    return 4.0 if time == 'night' and room in DECKS else LIFT[time]


def brighten(image: Image.Image, gain: float) -> Image.Image:
    """Raises shadows and mid-tones in linear light while white stays white, so lamps do not clip."""
    if gain == 1.0:
        return image
    level = np.arange(256, dtype=np.float64) / 255
    linear = np.where(level <= 0.04045, level / 12.92, ((level + 0.055) / 1.055) ** 2.4)
    linear = linear * gain / (1 + linear * (gain - 1))
    encoded = np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)
    table = (np.clip(encoded, 0, 1) * 255 + 0.5).astype(np.uint8).tolist()
    return image.convert('RGB').point(table * 3)


def heal_seam(image: Image.Image) -> Image.Image:
    """
    The denoiser treats the left and right edges of a 360 degree image as unrelated, which leaves a
    faint vertical line. The step between the two edges is measured per row and feathered away.
    """
    pixels = np.asarray(image.convert('RGB'), np.float32).copy()
    height, width = pixels.shape[:2]
    step = pixels[:, :3].mean(axis=1) - pixels[:, -3:].mean(axis=1)
    # Smooth along the seam so real detail crossing it is not smeared sideways.
    radius = 6
    kernel = np.exp(-0.5 * (np.arange(-radius, radius + 1) / 3.0) ** 2)
    kernel /= kernel.sum()
    padded = np.pad(step, ((radius, radius), (0, 0)), mode='edge')
    step = np.stack([np.convolve(padded[:, c], kernel, mode='valid') for c in range(3)], axis=1)
    step = np.clip(step, -24, 24)
    band = width // 32
    falloff = (1.0 - np.arange(band, dtype=np.float32) / band) ** 2
    correction = step[:, None, :] * falloff[None, :, None] * 0.5
    pixels[:, :band] -= correction
    pixels[:, -band:] += correction[:, ::-1]
    return Image.fromarray(np.clip(pixels + 0.5, 0, 255).astype(np.uint8))


def main() -> None:
    rooms = [entry.split(':')[0] for entry in (HERE / 'views.txt').read_text().split()]
    for folder in ('pano', 'depth'):
        (TARGET / folder).mkdir(parents=True, exist_ok=True)

    complete = []
    for time in TIMES:
        sources = {room: WORK / 'out' / 'final' / f'{room}_{time}.jpg' for room in rooms}
        missing = [room for room, path in sources.items() if not path.exists()]
        if missing:
            print(f'{time}: not offered, still missing {", ".join(missing)}')
            continue
        for room, path in sources.items():
            brighten(heal_seam(Image.open(path)), gain_for(room, time)).save(
                TARGET / 'pano' / f'{room}_{time}.jpg', quality=92, subsampling=0, optimize=True, progressive=True
            )
        complete.append(time)
        print(f'{time}: {len(sources)} panoramas written')

    for room in rooms:
        depth = WORK / 'out' / 'depth' / f'{room}.bin'
        if depth.exists():
            shutil.copyfile(depth, TARGET / 'depth' / depth.name)

    plan = WORK / 'out' / 'plan.png'
    if plan.exists():
        Image.open(plan).save(TARGET / 'plan.webp', quality=90, method=6)

    (TARGET / 'manifest.json').write_text(json.dumps({'times': complete}) + '\n')


if __name__ == '__main__':
    main()
