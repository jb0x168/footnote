// Loads the binary assets written by tools/build_geometry.py.
const TYPES = { float32: Float32Array, uint32: Uint32Array, uint16: Uint16Array, int16: Int16Array, uint8: Uint8Array };

async function loadPack(stem, onProgress) {
  const [meta, res] = await Promise.all([fetch(`assets/${stem}.json`).then(r => r.json()), fetch(`assets/${stem}.bin`)]);
  const total = +res.headers.get('content-length') || 1;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(stem, got, total);
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  const arrays = {};
  for (const [name, [type, offset, count]] of Object.entries(meta.sections)) arrays[name] = new TYPES[type](buf.buffer, offset, count);
  return { ...meta, arrays };
}

export async function loadAssets(onProgress = () => {}) {
  const seen = {};
  const report = (stem, got, total) => {
    seen[stem] = [got, total];
    const v = Object.values(seen);
    onProgress(v.reduce((a, b) => a + b[0], 0) / Math.max(41e6, v.reduce((a, b) => a + b[1], 0)));
  };
  const [human, targets, fitted, tex] = await Promise.all([
    loadPack('human', report), loadPack('targets', report), loadPack('fitted', report),
    fetch('assets/tex/textures.json').then(r => r.json()),
  ]);
  return { human, targets, fitted, tex };
}
