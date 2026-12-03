"""
Re-renders the whole tour: python build.py [--width 4096] [--samples 64] [--times sunset night]

Existing frames in work/out/final are kept, so an interrupted run resumes where it stopped.
Delete that folder first to re-render everything at new settings.
"""
import argparse
import subprocess
import sys

from paths import HERE, REPO, WORK

MODEL = REPO / 'public' / 'models' / 'Interior_asset_optimized.glb'


def run(script: str, *args: str) -> None:
    # One Blender process at a time: each loads the full scene and needs several gigabytes of memory.
    print(f'> {script} {" ".join(args)}', flush=True)
    subprocess.run([sys.executable, str(HERE / script), *args], check=True, cwd=HERE)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--width', type=int, default=4096, help='panorama width; height is half of it')
    parser.add_argument('--samples', type=int, default=64, help='higher is cleaner and slower')
    parser.add_argument('--times', nargs='+', default=['sunset', 'night'], choices=['sunset', 'night'])
    options = parser.parse_args()

    if not (WORK / 'interior_raw.blend').exists():
        run('glb_import.py', str(MODEL))
    run('sky.py')
    views = (HERE / 'views.txt').read_text().split()
    for time in options.times:
        run('scene.py', time)
        run('render.py', time, str(options.width), str(options.samples), str(WORK / 'out' / 'final'), *views)
    run('depth.py')
    if 'sunset' in options.times:
        run('plan.py')
    run('assemble.py')


if __name__ == '__main__':
    main()
