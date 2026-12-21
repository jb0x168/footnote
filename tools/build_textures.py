#!/usr/bin/env python3
"""Prepares Footnote's textures from the CC0 MakeHuman asset pack, and synthesises the skin relief tile.

    python3 build_textures.py <unpacked asset pack folder> <output folder> [name ...]

Names limit the run to matching textures (relief, light_f, long01, shoes02), which is much quicker.

Needs numpy, scipy and pillow.
"""
import glob
import json
import os
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

PACK, OUT = sys.argv[1:3]
ONLY = sys.argv[3:]
SK = {'light_f': 'young_caucasian_female', 'light_m': 'young_caucasian_male', 'dark_f': 'young_african_female',
      'dark_m': 'young_african_male', 'old_f': 'old_caucasian_female', 'old_m': 'old_caucasian_male'}


def lin(a):
    return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)


def skin(job):
    name, folder = job
    p = glob.glob(f'{PACK}/skins/{folder}/*.png')[0]
    im = Image.open(p).convert('RGB').resize((2048, 2048), Image.LANCZOS)
    # Characters are always dressed, so anatomy that clothes cover is smoothed out of the texture.
    s = 2048 / 500
    m = Image.new('L', im.size, 0)
    d = ImageDraw.Draw(m)
    for cx, cy, rx, ry in ((160, 149, 17, 17), (219, 149, 17, 17), (190, 272, 44, 46), (190, 330, 30, 22)):
        d.ellipse([(cx - rx) * s, (cy - ry) * s, (cx + rx) * s, (cy + ry) * s], fill=255)
    a = np.asarray(im).astype(float)
    k = (np.asarray(m) > 0).astype(float)
    w = 1 - k
    fill = np.zeros_like(a)
    done = np.zeros(k.shape)
    for sig in (24, 60, 140):
        ws = gaussian_filter(w, sig)
        for c in range(3):
            f = gaussian_filter(a[..., c] * w, sig) / np.maximum(ws, 1e-6)
            fill[..., c] = np.where((done == 0) & (ws > .02), f, fill[..., c])
        done = np.where(ws > .02, 1, done)
    soft = gaussian_filter(k, 9)[..., None]
    grain = np.random.default_rng(1).normal(0, 1.6, k.shape)[..., None]
    a = a * (1 - np.clip(soft * 1.6, 0, 1)) + (fill + grain) * np.clip(soft * 1.6, 0, 1)
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f'{OUT}/skin_{name}.webp', quality=90, method=4)
    body = lin(a[int(100 * s):int(230 * s), int(130 * s):int(250 * s)] / 255).reshape(-1, 3).mean(0)
    face = lin(a[int(205 * s):int(300 * s), int(405 * s):int(480 * s)] / 255).reshape(-1, 3)
    return name, dict(body=body.round(4).tolist(), face=np.median(face, 0).round(4).tolist())


def hair(p):
    name = os.path.basename(os.path.dirname(p))
    im = Image.open(p).convert('RGBA').resize((1536, 1536), Image.LANCZOS)
    a = np.asarray(im).astype(float) / 255
    A = a[..., 3]
    lum = a[..., :3] @ [.3, .55, .15]
    # keep strand contrast, drop the large painted light and dark areas
    wt = gaussian_filter(A, 40) + 1e-4
    low = gaussian_filter(lum * A, 40) / wt
    v = np.clip(.5 * (lum + .03) / (low + .03), 0, 1)
    out = np.dstack([v, v, v, A])
    Image.fromarray((out * 255).astype(np.uint8)).save(f'{OUT}/hair_{name}.webp', quality=88, method=4)
    return None


def alpha(p):
    name = os.path.basename(os.path.dirname(p))
    im = Image.open(p).convert('RGBA')
    A = np.asarray(im)[..., 3]
    Image.fromarray(np.dstack([np.full_like(A, 255)] * 3 + [A])).save(f'{OUT}/card_{name}.webp', lossless=True)
    return None


def cloth(name):
    d = f'{PACK}/clothes/{name}/'
    im = Image.open(d + name + '_diffuse.png').convert('RGBA').resize((1024, 1024), Image.LANCZOS)
    a = np.asarray(im).astype(float)
    ao = d + name + '_ao.png'
    if os.path.exists(ao):
        o = np.asarray(Image.open(ao).convert('L').resize((1024, 1024), Image.LANCZOS)).astype(float) / 255
        a[..., :3] *= (.35 + .65 * o)[..., None]
    alpha_used = (a[..., 3] < 128).mean() > .001
    out = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    (out if alpha_used else out.convert('RGB')).save(f'{OUT}/cloth_{name}.webp', quality=86, method=4)
    n = d + name + '_normal.png'
    if os.path.exists(n):
        Image.open(n).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(f'{OUT}/cloth_{name}_n.webp', quality=90, method=4)
    return None


def relief(_):
    """Skin glyphics: polygons bounded by furrows at two scales, with pores where furrows meet."""
    N = 1024
    rng = np.random.default_rng(7)

    def worley(cells, jitter=.42, stretch=1.0):
        g = np.stack(np.meshgrid(np.arange(cells), np.arange(cells), indexing='ij'), -1).reshape(-1, 2)
        p = ((g + .5 + rng.uniform(-jitter, jitter, g.shape)) / cells) % 1
        t = cKDTree(p, boxsize=1)
        y, x = np.mgrid[0:N, 0:N] / N
        dist, idx = t.query(np.stack([y.ravel(), x.ravel()], 1), k=3, workers=2)
        f = dist * cells
        return [f[:, i].reshape(N, N) for i in range(3)], idx[:, 0].reshape(N, N), rng.uniform(0, 1, len(p))

    (a1, a2, a3), i1, h1 = worley(34)
    (b1, b2, b3), i2, h2 = worley(82)
    (c1, c2, _), _, _ = worley(20, .48)
    edge1 = 1 - np.exp(-((a2 - a1) / .16) ** 1.3)
    edge2 = 1 - np.exp(-((b2 - b1) / .2) ** 1.3)
    dome1 = np.clip(1 - a1 ** 2, 0, 1)
    pores = np.exp(-((c1 / .13) ** 2))
    grain = gaussian_filter(rng.normal(0, 1, (N, N)), 1.2, mode='wrap') * .5
    lump = gaussian_filter(rng.normal(0, 1, (N, N)), 18, mode='wrap')
    lump /= lump.std()
    h = .52 * edge1 * (.55 + .45 * h1[i1]) + .3 * edge2 * (.6 + .4 * h2[i2]) + .14 * dome1 - .55 * pores + .05 * grain + .05 * lump
    h = gaussian_filter(h, .8, mode='wrap')
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .5
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .5
    k = np.percentile(np.abs(gx), 99.7)
    hh = (h - h.min()) / (h.max() - h.min())
    enc = lambda g: np.clip(g / k * .5 + .5, 0, 1)
    img = np.dstack([enc(gx), enc(gy), hh])
    Image.fromarray((img * 255).round().astype(np.uint8)).save(f'{OUT}/relief.png', optimize=False)
    return 'relief', dict(gradScale=float(k), cells=34)


def run(j):
    return globals()[j[0]](j[1])


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    jobs = [('relief', 0)] + [('skin', kv) for kv in SK.items()]
    jobs += [('hair', p) for p in glob.glob(PACK + '/hair/*/*_diffuse.png')]
    jobs += [('alpha', p) for p in glob.glob(PACK + '/eyebrows/*/*.png') + glob.glob(PACK + '/eyelashes/*/*.png')]
    jobs += [('cloth', n) for n in ('female_elegantsuit01', 'male_casualsuit01',
             'male_casualsuit03', 'male_casualsuit05', 'male_elegantsuit01', 'male_worksuit01',
             'shoes01', 'shoes02', 'shoes03', 'shoes04', 'shoes05', 'shoes06')]
    if ONLY:
        jobs = [j for j in jobs if any(o in (j[0] if j[0] == 'relief' else str(j[1])) for o in ONLY)]
    meta = f'{OUT}/textures.json'
    known = json.load(open(meta)) if os.path.exists(meta) else {}
    with Pool(6) as p:
        known.update(r for r in p.imap_unordered(run, jobs) if r)
    known['normals'] = sorted(os.path.basename(f)[6:-7] for f in glob.glob(f'{OUT}/cloth_*_n.webp'))
    json.dump(known, open(meta, 'w'), indent=1)
    print(len(jobs), 'textures')
