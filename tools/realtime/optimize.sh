#!/bin/bash
# usage: optimize.sh <dir>   compresses floor.glb and furnish.glb in place for the web
set -e
cd /root/gltf
for f in floor furnish; do
  npx gltf-transform optimize "$1/$f.glb" "$1/$f.opt.glb" --compress meshopt --texture-compress webp --texture-size 1024 --simplify false --instance false --flatten false --join false --palette false >/dev/null
  mv "$1/$f.opt.glb" "$1/$f.glb"
done
ls -la "$1"
