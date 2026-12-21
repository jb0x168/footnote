// The roster: saved characters live in this browser's IndexedDB, with pictures. Files are plain JSON.
const DB = 'footnote', STORE = 'characters';
let opened;
const open = () => opened ??= new Promise((ok, no) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { opened = null; no(r.error); };
});
const run = async (mode, f) => {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(STORE, mode), q = f(t.objectStore(STORE));
    t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error || q?.error);
  });
};
export const newId = () => crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
export const list = async () => (await run('readonly', s => s.getAll())).sort((a, b) => b.updated - a.updated);
export const get = id => run('readonly', s => s.get(id));
export const put = rec => run('readwrite', s => s.put(rec));
export const remove = id => run('readwrite', s => s.delete(id));

export function download(name, blob) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export const fileName = (name, ext) => (name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'character') + ext;
