import numpy as np

def smooth_corners(me, colour):
    """Averages baked corner light across faces that meet smoothly, then relaxes it along the surface.
    Hard edges keep separate values, so cabinet corners stay crisp while sample noise evens out."""
    n = len(me.loops)
    vert = np.empty(n, np.int64); me.loops.foreach_get('vertex_index', vert)
    normal = np.empty(n * 3, np.float32); me.corner_normals.foreach_get('vector', normal); normal = normal.reshape(n, 3)
    q = np.round(normal * 3).astype(np.int64) + 3
    key = vert * 343 + q[:, 0] * 49 + q[:, 1] * 7 + q[:, 2]
    _, group = np.unique(key, return_inverse=True)
    groups = group.max() + 1
    count = np.bincount(group, minlength=groups).astype(np.float32)
    mean = np.stack([np.bincount(group, colour[:, k], groups) for k in range(3)], 1) / count[:, None]
    # neighbours: consecutive corners of each polygon
    start = np.empty(len(me.polygons), np.int64); me.polygons.foreach_get('loop_start', start)
    total = np.empty(len(me.polygons), np.int64); me.polygons.foreach_get('loop_total', total)
    nxt = np.arange(n) + 1
    ends = start + total
    nxt[ends - 1] = start
    a, b = group, group[nxt]
    keep = (normal * normal[nxt]).sum(1) > 0.92
    a, b = a[keep], b[keep]
    for _ in range(2):
        acc = mean.copy(); cnt = np.ones(groups, np.float32)
        for k in range(3):
            acc[:, k] += np.bincount(a, mean[b, k], groups) + np.bincount(b, mean[a, k], groups)
        cnt += np.bincount(a, minlength=groups) + np.bincount(b, minlength=groups)
        mean = acc / cnt[:, None]
    return mean[group]

