// The character being edited: every change goes through here, so undo, autosave and the view agree.
import { newCharacter, newFoot, upgrade } from './schema.js';

const DRAFT = 'footnote.draft';
const other = s => (s === 'L' ? 'R' : 'L');
// foot skin values that change the surface itself, not just how it is painted
const RELIEF = /^(callus_|callusBuild|veins$)/, HAIRY = /^hair/, POLISH = new Set(['finish', 'color', 'art', 'accent', 'chips', 'grow', 'pink', 'lunula', 'white', 'gloss', 'ridges', 'yellow', 'spots', 'cuticle', 'grime']);

export class State {
  constructor() {
    this.side = 'R'; this.toes = [0, 1, 2, 3, 4];           // which foot and toes the controls act on
    this.listeners = new Set(); this.past = []; this.future = []; this.tag = null;
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(DRAFT)); } catch { /* a damaged draft is ignored */ }
    this.ch = draft?.data ? upgrade(draft.data) : newCharacter(); this.id = draft?.id || null; this.saved = draft ? !!draft.saved : false;
    this.fresh = !draft;
    this.last = JSON.stringify(this.ch);
  }
  on(f) { this.listeners.add(f); }
  emit(what) { for (const f of this.listeners) f(what); }

  /** Record an edit. Edits with the same tag in quick succession undo as one. */
  commit(scopes, tag = null) {
    const now = performance.now(), json = JSON.stringify(this.ch);
    if (json !== this.last) {
      if (!tag || tag !== this.tag || now - this.when > 900) { this.past.push(this.last); if (this.past.length > 120) this.past.shift(); }
      this.future = []; this.tag = tag; this.when = now; this.last = json; this.saved = false;
      clearTimeout(this.timer); this.timer = setTimeout(() => this.draft(), 400);
    }
    this.emit({ scopes });
  }
  draft() { try { localStorage.setItem(DRAFT, JSON.stringify({ id: this.id, saved: this.saved, data: this.ch })); } catch { /* storage may be full or blocked */ } }

  step(from, to) {
    if (!from.length) return false;
    to.push(this.last); this.last = from.pop(); this.ch = JSON.parse(this.last); this.tag = null; this.saved = false; this.draft();
    this.emit({ replaced: true });
    return true;
  }
  undo() { return this.step(this.past, this.future); }
  redo() { return this.step(this.future, this.past); }

  /** Swap in another character. Loading starts a new history; other replacements can be undone. */
  replace(ch, { id = this.id, saved = false, keepHistory = true } = {}) {
    if (keepHistory) this.past.push(this.last); else this.past = [];
    this.future = []; this.ch = ch; this.last = JSON.stringify(ch); this.id = id; this.saved = saved; this.tag = null; this.draft();
    this.emit({ replaced: true });
  }

  // ---- feet
  get foot() { return this.ch.feet[this.side]; }
  sides() { return this.ch.feet.linked ? ['L', 'R'] : [this.side]; }
  link(on) { this.ch.feet.linked = on; if (on) this.ch.feet[other(this.side)] = structuredClone(this.foot); this.commit(on ? ['foot' + other(this.side)] : []); }
  setFoot(part, key, value, tag) {
    for (const s of this.sides()) this.ch.feet[s][part][key] = structuredClone(value);
    const each = p => this.sides().map(s => p + s);
    this.commit(part === 'shape' || (part === 'skin' && RELIEF.test(key)) ? each('foot') : part === 'skin' ? (HAIRY.test(key) ? [...each('jewel'), 'footSkin'] : ['footSkin']) : part === 'jewelry' ? each('jewel') : ['pose'], tag || part + key);
  }
  /** Toe and nail sliders move the selected toes together, keeping their differences. */
  setToes(part, key, value, range, tag) {
    const list = this.toes, mean = this.meanToe(part, key), delta = typeof value === 'number' && list.length > 1 ? value - mean : null;
    for (const s of this.sides()) for (const i of list) {
      const t = this.ch.feet[s][part][i];
      t[key] = delta === null ? value : Math.min(range[1], Math.max(range[0], t[key] + delta));
    }
    this.commit(part === 'nails' && POLISH.has(key) ? ['nails'] : this.sides().map(s => 'foot' + s), tag || part + key);
  }
  meanToe(part, key) { const v = this.toes.map(i => this.foot[part][i][key]); return typeof v[0] === 'number' ? v.reduce((a, b) => a + b, 0) / v.length : v[0]; }
  mixed(part, key) { const v = this.toes.map(i => this.foot[part][i][key]); return v.some(q => q !== v[0]); }
  putFoot(foot, sides = this.sides()) { for (const s of sides) this.ch.feet[s] = structuredClone(foot); this.commit([...sides.map(s => 'foot' + s), 'pose']); this.emit({ refresh: true }); }
  resetFoot() { this.putFoot(newFoot()); }
}
