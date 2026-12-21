#!/usr/bin/env python3
"""Turns the CC0 MakeHuman base mesh, morph targets, rig and clothes into Footnote's binary assets.

    python3 build_geometry.py <makehuman/data folder> <unpacked asset pack folder> <output folder>

Needs numpy and scipy. Only adult targets are read: the baby and child ones are never touched.
"""
import glob
import json
import os
import re
import sys

import numpy as np
import scipy.sparse as sp
from scipy.spatial import cKDTree

MH, PACK, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)
NBODY = 13380


# ---------------------------------------------------------------- output container
class Bin:
    def __init__(self):
        self.parts, self.size, self.sections = [], 0, {}

    def add(self, name, arr):
        arr = np.ascontiguousarray(arr)
        pad = (-self.size) % 4
        self.parts.append(b'\0' * pad)
        self.size += pad
        self.sections[name] = [arr.dtype.name, self.size, int(arr.size)]
        b = arr.tobytes()
        self.parts.append(b)
        self.size += len(b)

    def save(self, stem, meta):
        with open(os.path.join(OUT, stem + '.bin'), 'wb') as f:
            f.write(b''.join(self.parts))
        meta['sections'] = self.sections
        with open(os.path.join(OUT, stem + '.json'), 'w') as f:
            json.dump(meta, f, separators=(',', ':'))
        print(f'{stem}.bin {self.size / 1e6:.1f} MB')


# ---------------------------------------------------------------- base mesh
V, VT, F, FT, G = [], [], [], [], []
grp = None
for line in open(f'{MH}/3dobjs/base.obj'):
    p = line.split()
    if not p:
        continue
    if p[0] == 'v':
        V.append([float(x) for x in p[1:4]])
    elif p[0] == 'vt':
        VT.append([float(x) for x in p[1:3]])
    elif p[0] == 'g':
        grp = p[1]
    elif p[0] == 'f':
        a = [q.split('/') for q in p[1:]]
        F.append([int(q[0]) - 1 for q in a])
        FT.append([int(q[1]) - 1 for q in a])
        G.append(grp)
V, VT, F, FT, G = np.array(V), np.array(VT), np.array(F), np.array(FT), np.array(G)
NV = len(V)
body = G == 'body'
BF, BFT = F[body], FT[body]


def read_target(path):
    idx, d = [], []
    for line in open(path):
        p = line.split()
        if len(p) == 4 and p[0] != '#':
            idx.append(int(p[0]))
            d.append((float(p[1]), float(p[2]), float(p[3])))
    return np.array(idx, int), np.array(d).reshape(-1, 3)


def dense(path):
    o = np.zeros_like(V)
    i, d = read_target(path)
    o[i] = d
    return o


T = f'{MH}/targets/'
AVG = V + sum(0.5 * dense(T + f'macrodetails/universal-{g}-young-averagemuscle-averageweight.target') +
              0.5 * dense(T + f'macrodetails/caucasian-{g}-young.target') for g in ('female', 'male'))

# ---------------------------------------------------------------- rig
rig = json.load(open(f'{MH}/rigs/default.mhskel'))
wraw = json.load(open(f'{MH}/rigs/default_weights.mhw'))['weights']
FACE = re.compile(r'^(jaw|tongue|levator|oculi|orbicularis|oris|risorius|special|temporalis|eye)')


# Helper bones the poses never turn on their own: their weight goes to the bone that carries them,
# which moves the skin identically and leaves fewer bones competing for the four slots per point.
CARRIED = re.compile(r'^(shoulder01|upperarm02|upperleg02|lowerleg02|pelvis|metacarpal\d)\b')


def carrier(b):
    while CARRIED.match(b):
        b = rig['bones'][b]['parent']
    return b


def top_four(w):
    """Strongest four bones, less the fifth: a point's weights then never jump as bones trade places."""
    t = np.argsort(-w, 1)[:, :5]
    v = np.take_along_axis(w, t, 1)
    v = np.maximum(v[:, :4] - v[:, 4:], 0)
    flat = v.sum(1) < 1e-6
    v[flat] = np.take_along_axis(w, t, 1)[flat, :4]
    return t[:, :4], v / v.sum(1, keepdims=True)


def keep(b):
    while FACE.match(b):
        b = rig['bones'][b]['parent']
    return b if not b.startswith('breast') else 'spine02'


bones, order = [k for k in rig['bones'] if keep(k) == k], []
while bones:                                      # parents first
    for b in list(bones):
        p = rig['bones'][b]['parent']
        if p is None or keep(p) in order:
            order.append(b)
            bones.remove(b)
bi = {b: i for i, b in enumerate(order)}
W = np.zeros((NV, len(order)))
for b, ws in wraw.items():
    a = np.array(ws)
    if len(a):
        np.add.at(W, (a[:, 0].astype(int), bi[carrier(keep(b))]), a[:, 1])
none = W.sum(1) == 0
W[none, bi['root']] = 1
W /= W.sum(1, keepdims=True)
jm = {k: v for k, v in rig['joints'].items()}
bones_out = [dict(name=b, parent=bi[keep(rig['bones'][b]['parent'])] if rig['bones'][b]['parent'] else -1,
                  head=jm[rig['bones'][b]['head']], tail=jm[rig['bones'][b]['tail']]) for b in order]
J = {b['name']: (AVG[b['head']].mean(0), AVG[b['tail']].mean(0)) for b in bones_out}

# ---------------------------------------------------------------- relax the modelled toenails
# The base mesh has nails carved into it. Footnote grows its own nail plates, so those carved
# loops are relaxed away with a linear operator that is applied to the base and to every target.
adj = sp.lil_matrix((NV, NV))
for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
    adj[BF[:, a], BF[:, b]] = 1
    adj[BF[:, b], BF[:, a]] = 1
adj = adj.tocsr()
deg = np.asarray(adj.sum(1)).ravel()
P = sp.diags(1 / np.maximum(deg, 1)) @ adj
mask = np.zeros(NV)
for s in 'LR':
    for k in range(1, 6):
        last = f'toe{k}-{2 if k == 1 else 3}.{s}'
        h, t = J[last]
        ln = np.linalg.norm(t - h)
        w = W[:, bi[last]]
        z = (AVG[:, 2] - h[2]) / ln
        up = AVG[:, 1] - h[1]
        r = 0.16 if k == 1 else 0.10
        m = np.clip((z + 0.25) / 0.3, 0, 1) * np.clip((up / r + 0.35) / 0.5, 0, 1) * (w > .3)
        mask = np.maximum(mask, m)
mask[NBODY:] = 0
I = sp.identity(NV, format='csr')
L = P - I
S = I
for it in range(26):
    S = (I + sp.diags(mask * 0.55) @ L) @ S
    S = (I - sp.diags(mask * 0.57) @ L) @ S
S = S.tocsr()
S.data[np.abs(S.data) < 1e-5] = 0
S.eliminate_zeros()


def relax(X):
    return S @ X


V0, AVG = relax(V), relax(AVG)

# ---------------------------------------------------------------- subdivision with stencils
level = np.ones(len(BF), int)
C = AVG[BF].mean(1)
Ymax = AVG[BF][:, :, 1].max(1)
wrist = J['wrist.L'][0]
foot = Ymax < J['foot.L'][0][1] + 0.62
level[foot] = 3
level[np.abs(C[:, 0]) > wrist[0] - 0.12] = 2
head = J['head'][0]
face_region = (C[:, 1] > head[1] - 0.35) & (C[:, 2] > head[2] - 0.35) & (C[:, 1] < head[1] + 1.35)
level[face_region] = 2


def edges_of(faces):
    e = np.stack([faces, np.roll(faces, -1, 1)], -1).reshape(-1, 2)
    e.sort(1)
    n = faces.max() + 1
    key = e[:, 0].astype(np.int64) * n + e[:, 1]
    u, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
    return np.stack([u // n, u % n], 1), inv.reshape(faces.shape), cnt, u, n


def cc_step(faces, nv):
    """One Catmull-Clark step as a sparse matrix. New order: old verts, edge points, face points."""
    e, fe, cnt, keys, kn = edges_of(faces)
    ne, nf = len(e), len(faces)
    Fp = sp.csr_matrix((np.full(nf * 4, .25), (np.repeat(np.arange(nf), 4), faces.ravel())), (nf, nv))
    Em = sp.csr_matrix((np.full(ne * 2, .5), (np.repeat(np.arange(ne), 2), e.ravel())), (ne, nv))
    inner = (cnt == 2).astype(float)
    E2F = sp.csr_matrix((np.ones(nf * 4), (fe.ravel(), np.repeat(np.arange(nf), 4))), (ne, nf))
    Ep = sp.diags(1 - inner) @ Em + sp.diags(inner) @ (0.5 * Em + 0.25 * E2F @ Fp)
    V2F = sp.csr_matrix((np.ones(nf * 4), (faces.ravel(), np.repeat(np.arange(nf), 4))), (nv, nf))
    V2E = sp.csr_matrix((np.ones(ne * 2), (e.ravel(), np.repeat(np.arange(ne), 2))), (nv, ne))
    val = np.asarray(V2E.sum(1)).ravel()
    bnd = np.asarray((V2E @ (1 - inner))).ravel() > 0
    n = np.maximum(val, 1)
    vin = sp.diags(1 / n ** 2) @ (V2F @ Fp) + sp.diags(2 / n ** 2) @ (V2E @ Em) + sp.diags((n - 3) / n)
    be = V2E @ sp.diags(1 - inner) @ Em                      # mean of the two boundary midpoints
    vb = 0.25 * be + 0.5 * sp.identity(nv)
    Vp = sp.diags((~bnd).astype(float)) @ vin + sp.diags(bnd.astype(float)) @ vb
    M = sp.vstack([Vp, Ep, Fp]).tocsr()
    a, ei = faces, nv + fe
    fi = (nv + ne + np.arange(nf))[:, None]
    child = np.stack([np.stack([a[:, i], ei[:, i], fi[:, 0], ei[:, i - 1]], 1) for i in range(4)], 1)
    return M, child.reshape(-1, 4), nv + ne + nf, (keys, kn, nv, nv + ne)


def limit(faces, nv):
    e, fe, cnt, _, _ = edges_of(faces)
    ne, nf = len(e), len(faces)
    bnde = cnt != 2
    val = np.bincount(e.ravel(), minlength=nv).astype(float)
    isb = np.zeros(nv, bool)
    isb[e[bnde].ravel()] = True
    A = sp.csr_matrix((np.ones(ne * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (nv, nv))
    opp = sp.csr_matrix((np.ones(nf * 4), (faces.ravel(), np.roll(faces, 2, 1).ravel())), (nv, nv))
    n = np.maximum(val, 1)
    c = 1 / (n * (n + 5))
    inn = sp.diags(n * n * c) + sp.diags(4 * c) @ A + sp.diags(c) @ opp
    eb = e[bnde]
    Ab = sp.csr_matrix((np.ones(len(eb) * 2), (np.r_[eb[:, 0], eb[:, 1]], np.r_[eb[:, 1], eb[:, 0]])), (nv, nv))
    b = (Ab + 4 * sp.identity(nv)) / 6
    return (sp.diags((~isb).astype(float)) @ inn + sp.diags(isb.astype(float)) @ b).tocsr()


def lin_step(faces, nv):
    """Linear subdivision with the same child order, for UVs."""
    e, fe, _, _, _ = edges_of(faces)
    ne, nf = len(e), len(faces)
    fi = nv + ne + np.arange(nf)
    child = np.stack([np.stack([faces[:, i], nv + fe[:, i], fi, nv + fe[:, i - 1]], 1) for i in range(4)], 1)
    return child.reshape(-1, 4), e, faces, nv + ne + nf


Fs, Ms, edgeinfo = [BF], [], []
nv = NBODY
for l in range(3):
    M, nf_, nv, info = cc_step(Fs[-1], nv)
    Fs.append(nf_)
    Ms.append(M)
    edgeinfo.append(info)
UVF, uvs = [BFT], [VT]
for l in range(3):
    f2, e, old, _ = lin_step(UVF[-1], len(uvs[-1]))
    uv = uvs[-1]
    uvs.append(np.vstack([uv, uv[e].mean(1), uv[old].mean(1)]))
    UVF.append(f2)

# faces at their level, with extra points where a neighbour is finer
e0, fe0, cnt0, _, _ = edges_of(BF)
edge_level = np.zeros(len(e0), int)
np.maximum.at(edge_level, fe0.ravel(), np.repeat(level, 4))


def midpoint(l, a, b):
    keys, kn, nv0, _ = edgeinfo[l]
    k = min(a, b) * kn + max(a, b)
    i = np.searchsorted(keys, k)
    return nv0 + i if i < len(keys) and keys[i] == k else None


uvtot = uvs[3]
tris, tuv, tcf = [], [], []           # fine-vertex triangles, uv ids, cage face
extra_uv = []


def emit_quads(q, quv, cf):
    for a, b, c in ((0, 1, 2), (0, 2, 3)):
        tris.append(np.stack([q[:, a], q[:, b], q[:, c]], 1))
        tuv.append(np.stack([quv[:, a], quv[:, b], quv[:, c]], 1))
        tcf.append(cf)


uvlist = [uvtot]
uvcount = len(uvtot)
for l in (1, 2, 3):
    cf = np.where(level == l)[0]
    k = 4 ** l
    ids = (cf[:, None] * k + np.arange(k)[None]).ravel()
    q, quv, qcf = Fs[l][ids], UVF[l][ids], np.repeat(cf, k)
    if l == 3:
        emit_quads(q, quv, qcf)
        continue
    # which cage faces touch finer ones
    touch = (edge_level[fe0[qcf]] > l).any(1)
    emit_quads(q[~touch], quv[~touch], qcf[~touch])
    fine_edges = set()
    for c in np.unique(qcf[touch]):
        for j in range(4):
            if edge_level[fe0[c, j]] > l:
                fine_edges.add((c, j))
    # the sub-edges of cage edge j: children j (edge 0) and j+1 (edge 3) recursively
    qq, qu, qc = q[touch], quv[touch], qcf[touch]
    for f, u, c in zip(qq, qu, qc):
        ring, ruv = [], []
        split = False
        for i in range(4):
            a, b = int(f[i]), int(f[(i + 1) % 4])
            ua, ub = uvtot[u[i]], uvtot[u[(i + 1) % 4]]
            pts = [(0.0, a), (1.0, b)]
            # is this sub-edge on a cage edge whose neighbour is finer?
            m = midpoint(l, a, b)
            on = False
            for j in range(4):
                if (c, j) in fine_edges:
                    chain = {int(BF[c, j]), int(BF[c, (j + 1) % 4])}
                    seg = [int(BF[c, j]), int(BF[c, (j + 1) % 4])]
                    for ll in range(l):
                        s2 = []
                        for x, y in zip(seg[:-1], seg[1:]):
                            s2 += [x, midpoint(ll, x, y)]
                        seg = s2 + [seg[-1]]
                    if a in seg and b in seg and abs(seg.index(a) - seg.index(b)) == 1:
                        on, target = True, edge_level[fe0[c, j]]
            if on:
                split = True
                for ll in range(l, target):
                    np2 = [pts[0]]
                    for (t0, x), (t1, y) in zip(pts[:-1], pts[1:]):
                        np2 += [((t0 + t1) / 2, midpoint(ll, x, y)), (t1, y)]
                    pts = np2
            for t, v in pts[:-1]:
                ring.append(v)
                ruv.append(ua * (1 - t) + ub * t)
        if not split:
            emit_quads(f[None], u[None], np.array([c]))
            continue
        # fan around the face point, which exists one level deeper
        fk = {tuple(sorted(f))}
        base = edgeinfo[l][3]
        fid = base + int(np.where((Fs[l][c * 4 ** l:(c + 1) * 4 ** l] == f).all(1))[0][0]) + c * 4 ** l
        cu = uvtot[u].mean(0)
        uvlist.append(np.vstack([ruv, cu]))
        n = len(ring)
        r = np.arange(n)
        tris.append(np.stack([np.full(n, fid), np.array(ring), np.roll(ring, -1)], 1))
        tuv.append(np.stack([np.full(n, uvcount + n), uvcount + r, uvcount + np.roll(r, -1)], 1))
        tcf.append(np.full(n, c))
        uvcount += n + 1
tris, tuv, tcf = np.vstack(tris), np.vstack(tuv), np.concatenate(tcf)
UVall = np.vstack(uvlist)

# order: body verts, left foot verts, right foot verts; same for triangles
isfoot = foot[tcf]
side = C[tcf][:, 0] > 0                 # +x is the character's left
part = np.where(isfoot, np.where(side, 1, 2), 0)
o = np.argsort(part, kind='stable')
tris, tuv, tcf, part = tris[o], tuv[o], tcf[o], part[o]
used = np.unique(tris)
vp = np.full(nv, 9)
np.minimum.at(vp, tris.ravel(), np.repeat(part, 3))
used = used[np.argsort(vp[used], kind='stable')]
new = np.full(nv, -1)
new[used] = np.arange(len(used))
tris = new[tris]
nfine = len(used)
vcount = [int((vp[used] == i).sum()) for i in range(3)]
tcount = [int((part == i).sum()) for i in range(3)]
print('fine verts', nfine, vcount, 'tris', len(tris), tcount)

M = limit(Fs[3], nv)[used] @ Ms[2] @ Ms[1] @ Ms[0]
M = M.tocsr()
M.data[M.data < 1.2e-3] = 0
M.eliminate_zeros()
M = sp.diags(1 / np.asarray(M.sum(1)).ravel()) @ M
M = M.tocsr()
M.sort_indices()
rc = np.diff(M.indptr)
print('stencil', M.nnz, 'mean', rc.mean(), 'max', rc.max())

# unique (vertex, uv) pairs; the first uv of a vertex keeps its slot, others are appended
uvq = np.round(UVall * 65535).astype(np.int64)
cv, cu = tris.ravel(), tuv.ravel()
key = cv.astype(np.int64) << 32 | uvq[cu, 0] << 16 | uvq[cu, 1]
uk, first, inv = np.unique(key, return_index=True, return_inverse=True)
kv = (uk >> 32).astype(int)
is_first = np.r_[True, kv[1:] != kv[:-1]]
slot = np.zeros(len(uk), int)
slot[is_first] = kv[is_first]
slot[~is_first] = nfine + np.arange((~is_first).sum())
index = slot[inv].reshape(-1, 3)
dup = kv[~is_first]
uvr = np.zeros((nfine + len(dup), 2))
uvr[slot] = np.stack([(uk >> 16) & 0xffff, uk & 0xffff], 1) / 65535
print('uv seam copies', len(dup))

# skin weights: top four
Wf = np.asarray(M @ W[:NBODY])
top, tw = top_four(Wf)

# local thickness by shrinking balls (diameter of the inscribed sphere touching each point)
Pf = np.asarray(M @ AVG[:NBODY])
n = np.zeros_like(Pf)
fn = np.cross(Pf[tris[:, 1]] - Pf[tris[:, 0]], Pf[tris[:, 2]] - Pf[tris[:, 0]])
for i in range(3):
    np.add.at(n, tris[:, i], fn)
n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
tree = cKDTree(Pf[::2])
r = np.full(nfine, 0.8)
for it in range(9):
    c = Pf - n * r[:, None]
    _, q = tree.query(c, workers=4)
    d = Pf - Pf[::2][q]
    dd = (d * d).sum(1)
    den = 2 * (n * d).sum(1)
    nr = np.where((den > 1e-7) & (dd > 1e-5), dd / np.maximum(den, 1e-7), r)
    r = np.clip(np.minimum(r, nr), 0.004, 0.8)
thick = r * 2

b = Bin()
b.add('cage', V0.astype(np.float32))
b.add('stencilCount', rc.astype(np.uint8))
b.add('stencilIndex', M.indices.astype(np.uint16))
b.add('stencilWeight', np.round(M.data * 65535).astype(np.uint16))
b.add('index', index.astype(np.uint32))
b.add('triCageFace', tcf.astype(np.uint16))
b.add('cageFaces', BF.astype(np.uint16))
b.add('dup', dup.astype(np.uint32))
b.add('uv', np.round(uvr * 65535).astype(np.uint16))
b.add('skinIndex', top.astype(np.uint8))
b.add('skinWeight', np.round(tw * 65535).astype(np.uint16))
b.add('thickness', np.round(thick / 1.6 * 65535).astype(np.uint16))
ct, cw = top_four(W)
b.add('cageSkinIndex', ct.astype(np.uint8))
b.add('cageSkinWeight', np.round(cw * 65535).astype(np.uint16))
eyeL = np.unique(F[G == 'helper-l-eye'])
eyeR = np.unique(F[G == 'helper-r-eye'])
b.save('human', dict(
    nCage=NV, nBody=NBODY, nFine=nfine, partVerts=vcount, partTris=tcount, bones=bones_out,
    eyeL=eyeL.tolist(), eyeR=eyeR.tolist(), thicknessScale=1.6))

# ---------------------------------------------------------------- targets
names = {}
for d in 'armslegs buttocks cheek chin ears eyebrows eyes forehead head hip measure mouth neck nose pelvis stomach torso'.split():
    for p in glob.glob(T + d + '/*.target'):
        nm = os.path.basename(p)[:-7]
        if not nm.startswith('bulge'):
            names[nm] = p
for g in ('female', 'male'):
    for a in ('young', 'old'):
        for r_ in ('caucasian', 'african', 'asian'):
            names[f'{r_}-{g}-{a}'] = f'{T}macrodetails/{r_}-{g}-{a}.target'
        for m in ('min', 'average', 'max'):
            for w in ('min', 'average', 'max'):
                nm = f'universal-{g}-{a}-{m}muscle-{w}weight'
                names[nm] = f'{T}macrodetails/{nm}.target'
        for x in ('minheight', 'maxheight'):
            names[f'{g}-{a}-{x}'] = f'{T}macrodetails/height/{g}-{a}-averagemuscle-averageweight-{x}.target'
        for x in ('idealproportions', 'uncommonproportions'):
            names[f'{g}-{a}-{x}'] = f'{T}macrodetails/proportions/{g}-{a}-averagemuscle-averageweight-{x}.target'
for x in ('mouth-corner-puller', 'mouth-elevation', 'mouth-pursing', 'mouth-compression', 'eye-left-closure', 'eye-right-closure',
          'eyebrows-left-up', 'eyebrows-right-up', 'eyebrows-left-down', 'eyebrows-right-down', 'eye-left-slit', 'eye-right-slit'):
    names['expr-' + x] = f'{T}expression/units/caucasian/{x}.target'
b = Bin()
idxs, dels, meta, oi = [], [], {}, 0
for nm in sorted(names):
    i, d = read_target(names[nm])
    full = np.zeros((NV, 3))
    full[i] = d
    full = relax(full)
    keepv = np.abs(full).max(1) > 4e-4
    i = np.where(keepv)[0]
    d = full[i]
    if not len(i):
        continue
    sc = np.abs(d).max() / 32767
    idxs.append(i.astype(np.uint16))
    dels.append(np.round(d / sc).astype(np.int16))
    meta[nm] = [oi, len(i), float(sc)]
    oi += len(i)
b.add('index', np.concatenate(idxs))
b.add('delta', np.concatenate(dels))
b.save('targets', dict(targets=meta))
print(len(meta), 'targets')


# ---------------------------------------------------------------- things fitted to the body
def read_mhclo(path):
    refs, scale, dele, mode, obj = [], {}, [], None, None
    for line in open(path):
        p = line.split()
        if not p or p[0] == '#':
            continue
        if p[0] in ('x_scale', 'y_scale', 'z_scale'):
            scale[p[0][0]] = (int(p[1]), int(p[2]), float(p[3]))
        elif p[0] == 'obj_file':
            obj = p[1]
        elif p[0] == 'verts':
            mode = 'v'
        elif p[0] == 'delete_verts':
            mode = 'd'
        elif mode == 'd' and re.match(r'^\d', p[0]):
            s = ' '.join(p).replace(' - ', '-').split()
            for t in s:
                a = t.split('-')
                dele += range(int(a[0]), int(a[-1]) + 1)
        elif re.match(r'^\d+$', p[0]) and mode == 'v':
            if len(p) == 1:
                refs.append([int(p[0])] * 3 + [1, 0, 0, 0, 0, 0])
            else:
                x = [float(q) for q in p] + [0, 0, 0]
                refs.append(x[:9])
        elif p[0] == 'material':
            continue
    return np.array(refs), scale, dele, obj


def read_obj(path):
    v, vt, f, ft = 0, [], [], []
    for line in open(path):
        p = line.split()
        if not p:
            continue
        if p[0] == 'v':
            v += 1
        elif p[0] == 'vt':
            vt.append([float(p[1]), float(p[2])])
        elif p[0] == 'f':
            a = [q.split('/') for q in p[1:]]
            a = [(int(q[0]) - 1, int(q[1]) - 1) for q in a]
            for i in range(1, len(a) - 1):
                f.append([a[0][0], a[i][0], a[i + 1][0]])
                ft.append([a[0][1], a[i][1], a[i + 1][1]])
    return v, np.array(vt), np.array(f), np.array(ft)


FIT = {'hair': sorted(glob.glob(PACK + '/hair/*/*.mhclo')),
       'brow': sorted(glob.glob(PACK + '/eyebrows/*/*.mhclo')),
       'lash': sorted(glob.glob(PACK + '/eyelashes/*/*.mhclo')),
       'outfit': [f'{PACK}/clothes/{n}/{n}.mhclo' for n in (
           'female_elegantsuit01', 'male_casualsuit01',
           'male_casualsuit03', 'male_casualsuit05', 'male_elegantsuit01', 'male_worksuit01')],
       'shoes': sorted(glob.glob(PACK + '/clothes/shoes*/*.mhclo'))}
b = Bin()
items = {}
for kind, paths in FIT.items():
    for p in paths:
        nm = os.path.basename(p)[:-6]
        refs, scale, dele, obj = read_mhclo(p)
        nvtx, vt, f, ft = read_obj(os.path.join(os.path.dirname(p), obj))
        assert len(refs) >= nvtx, (nm, len(refs), nvtx)
        refs = refs[:nvtx]
        key = f.ravel().astype(np.int64) << 32 | ft.ravel()
        uk, inv = np.unique(key, return_inverse=True)
        vid = (uk >> 32).astype(int)
        uv = vt[(uk & 0xffffffff).astype(int)]
        b.add(nm + '.ref', refs[:, :3].astype(np.uint16))
        b.add(nm + '.w', refs[:, 3:6].astype(np.float32))
        b.add(nm + '.off', refs[:, 6:9].astype(np.float32))
        b.add(nm + '.vid', vid.astype(np.uint16))
        b.add(nm + '.uv', uv.astype(np.float32))
        b.add(nm + '.index', inv.reshape(-1, 3).astype(np.uint16))
        hide = np.zeros(NV, bool)
        hide[[d for d in dele if d < NV]] = True
        hf = np.where(hide[BF].all(1))[0]
        b.add(nm + '.hide', hf.astype(np.uint16))
        items[nm] = dict(kind=kind, scale=scale, n=nvtx, r=len(vid), t=len(f))
b.save('fitted', dict(items=items))
np.savez(os.path.join(os.environ.get('PREVIEW', '/tmp'), 'preview.npz'), P=Pf, tris=tris, part=part, thick=thick, n=n, tw=tw, top=top)
print({k: v['r'] for k, v in items.items()})
