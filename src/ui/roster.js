// The saved-characters window.
import * as store from '../store.js';
import { upgrade } from '../schema.js';
import { button, h, icon, toast } from './dom.js';

const ago = t => { const m = (Date.now() - t) / 6e4; return m < 1 ? 'just now' : m < 60 ? `${m | 0} min ago` : m < 1440 ? `${m / 60 | 0} h ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };

export class Roster {
  constructor({ state, onLoad, onNew }) {
    this.state = state; this.onLoad = onLoad; this.onNew = onNew;
    this.grid = h('div', { class: 'cards' });
    this.file = h('input', { type: 'file', accept: '.json,application/json', multiple: true, hidden: true, onchange: () => { this.import(this.file.files); this.file.value = ''; } });
    this.el = h('dialog', { class: 'roster', 'aria-label': 'Characters', onclick: e => { if (e.target === this.el) this.el.close(); } },
      h('div', { class: 'inner' }, h('header', {}, h('h2', {}, 'Characters'), h('div', { class: 'tools' },
        button('New', 'plus', () => { this.el.close(); this.onNew(); }), button('Import', 'up', () => this.file.click(), { title: 'Import a character file' }),
        button('Close', 'close', () => this.el.close(), { bare: true, class: 'btn round' }))), this.grid, this.file));
    document.body.append(this.el);
  }
  async open() { this.el.showModal(); await this.fill(); }
  async fill() {
    let all;
    try { all = await store.list(); } catch { this.grid.replaceChildren(h('p', { class: 'empty' }, 'This browser is blocking storage, so characters can’t be kept here. You can still export them as files.')); return; }
    if (!all.length) { this.grid.replaceChildren(h('p', { class: 'empty' }, 'Nobody here yet. Save the character you are working on and they will appear here, ready to pick up again.')); return; }
    this.grid.replaceChildren(...all.map(r => this.card(r)));
  }
  card(r) {
    const here = r.id === this.state.id, del = button('Delete', 'trash', async () => {
      await store.remove(r.id); if (this.state.id === r.id) { this.state.id = null; this.state.saved = false; this.state.draft(); this.state.emit({ scopes: [] }); }
      await this.fill(); toast(`${r.name} deleted`, 'Undo', async () => { await store.put(r); if (this.el.open) this.fill(); });
    }, { bare: true, class: 'btn round' });
    return h('article', { class: 'card' + (here ? ' here' : '') },
      h('button', { type: 'button', class: 'shot', 'aria-label': `Load ${r.name}`, onclick: () => { this.el.close(); this.onLoad(r); } }, r.face && h('img', { src: r.face, alt: '' }), r.foot && h('img', { src: r.foot, alt: '' })),
      h('div', { class: 'meta' }, h('div', {}, h('strong', {}, r.name), h('span', {}, here ? 'Open now' : ago(r.updated))),
        h('div', { class: 'acts' }, button('Duplicate', 'copy', async () => { await store.put({ ...r, id: store.newId(), name: r.name + ' copy', data: { ...r.data, name: r.name + ' copy' }, updated: Date.now() }); this.fill(); }, { bare: true, class: 'btn round' }),
          button('Export', 'down', () => store.download(store.fileName(r.name, '.footnote.json'), new Blob([JSON.stringify(r.data, null, 1)], { type: 'application/json' })), { bare: true, class: 'btn round', title: 'Export as a file' }), del)));
  }
  /** Files are checked and completed by upgrade(), so a damaged one cannot break the editor. */
  async import(files) {
    let last = null, bad = 0;
    for (const f of files) {
      try {
        const raw = JSON.parse(await f.text());
        if (raw?.format !== 'footnote') throw 0;
        const data = upgrade(raw); last = { id: store.newId(), name: data.name, data, updated: Date.now() }; await store.put(last).catch(() => {});
      } catch { bad++; }
    }
    if (bad) toast(bad === 1 ? 'That file is not a Footnote character' : `${bad} files were not Footnote characters`);
    if (last) { if (this.el.open) this.el.close(); this.onLoad(last); if (!bad) toast(`${last.name} imported`); }
  }
}
