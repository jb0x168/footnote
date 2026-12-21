// The foot editor: side and link switch, toe map, sub-tabs, and the generated controls.
import { FOOT_JEWELRY, FOOT_POSE, FOOT_SHAPE, FOOT_SKIN, FOOT_TYPES, NAIL_CONTROLS, TOE, TOE_GROUP, TOE_NAMES } from '../schema.js';
import { FOOT_LOOKS, footLook } from '../presets.js';
import { control, group } from './controls.js';
import { h, icon } from './dom.js';

const TABS = [['looks', 'Looks'], ['shape', 'Shape'], ['toes', 'Toes'], ['nails', 'Nails'], ['skin', 'Skin'], ['jewelry', 'Jewelry'], ['pose', 'Pose']];
// controls whose effect is on a side you may not be looking at
const UNDER = new Set(['callus_heel', 'callus_ball', 'callus_outer', 'callus_bigToe', 'callus_tips', 'callusBuild', 'callusTone', 'callusRough', 'peel', 'soleLines', 'prints', 'solePale', 'heelPink', 'ballPink', 'dirt', 'ballPad', 'heelPad']);
const ABOVE = new Set(['callus_tops', 'knuckleLines', 'veins', 'veinColor', 'hair', 'hairFoot', 'hairColor', 'tan', 'tanAmt', 'dust', 'ink', 'inkColor', 'inkFade', 'tendons']);
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, at, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); e.append(...kids); return e; };

/** A small map of the toes that mirrors their real proportions and polish. Click to choose which to edit. */
class ToeMap {
  constructor(state, pick) {
    this.state = state;
    this.toes = TOE_NAMES.map((name, i) => {
      const skin = svg('rect', { class: 'toe' }), nail = svg('rect', { class: 'nail' }), g = svg('g', { tabindex: 0, role: 'button', 'aria-label': name }, skin, nail);
      const go = e => pick(i, this.several || e.shiftKey || e.metaKey || e.ctrlKey);
      g.addEventListener('click', go); g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
      return { g, skin, nail };
    });
    this.svg = svg('svg', { viewBox: '0 0 132 104' }, svg('path', { class: 'sole', d: 'M20 74C30 63 46 58 64 57c18-1 34 1 41 8 6 7 4 22 2 39H26c-3-11-8-22-6-30z' }), ...this.toes.map(t => t.g));
    this.all = h('button', { type: 'button', class: 'opt', onclick: () => pick(null) }, 'All toes'); this.label = h('span', { class: 'who' });
    this.several = false;
    this.el = h('div', { class: 'toemap' }, this.svg, h('div', { class: 'pick' }, this.label, this.all, this.multi = h('button', { type: 'button', class: 'opt', title: 'Add toes one by one. Shift-click does the same.', 'aria-pressed': false, onclick: () => { this.several = !this.several; this.multi.setAttribute('aria-pressed', this.several); } }, 'Pick several')));
  }
  sync() {
    const { state } = this, f = state.foot, base = [[93, 68, 21, 37], [70.5, 62, 14.5, 33], [54.5, 63, 13.5, 30], [40, 67, 13, 27], [27, 74, 12.5, 24]];
    this.svg.style.transform = state.side === 'R' ? 'scaleY(-1)' : 'scale(-1, -1)';           // toes towards you, as in the 3D view
    const drift = [0, 0, 0, 0, 0].map((_, i) => (i - 2) * -f.shape.fan * 1.5);
    this.toes.forEach((t, i) => {
      const [x, y, w, l] = base[i], T = f.toes[i], N = f.nails[i], ww = w * (1 + T.width * .5), ll = l * (1 + T.length * .85), on = state.toes.includes(i), free = Math.min(12, N.length * .9), nw = ww * .58 * (1 + .2 * N.width);
      const at = (e, o) => { for (const k in o) e.setAttribute(k, o[k]); };
      at(t.skin, { x: x - ww / 2, y: y - ll, width: ww, height: ll + 12, rx: ww / 2 }); at(t.nail, { x: x - nw / 2, y: y - ll + 2.5 - free + 1, width: nw, height: ll * .30 + free, rx: nw * .28 });
      t.nail.style.fill = N.finish === 'none' ? '#f0cdbd' : N.color; at(t.g, { transform: `rotate(${(drift[i] + [3, 1, -2, -6, -11][i]).toFixed(1)} ${x} ${y})`, 'aria-pressed': on, class: on ? 'on' : '' });
    });
    const n = state.toes.length; this.label.textContent = n === 5 ? 'Editing all toes' : n === 1 ? TOE_NAMES[state.toes[0]] : `${n} toes`; this.all.setAttribute('aria-pressed', n === 5);
  }
}

export class FootPanel {
  constructor({ state, engine, onTab }) {
    this.state = state; this.engine = engine; this.onTab = onTab; this.tab = 'looks';
    this.map = new ToeMap(state, (i, more) => this.pick(i, more));
    this.sides = ['L', 'R'].map(s => h('button', { type: 'button', class: 'opt', onclick: () => this.side(s) }, s === 'L' ? 'Left' : 'Right'));
    this.linkBtn = h('button', { type: 'button', class: 'link', onclick: () => this.link() }, icon('link', 18), h('span', {}));
    this.tabs = TABS.map(([id, label]) => h('button', { type: 'button', role: 'tab', class: 'tab', onclick: () => this.show(id) }, label));
    this.body = h('div', { class: 'stack' });
    this.head = h('div', { class: 'foothead' }, h('div', { class: 'which' }, h('div', { class: 'seg' }, this.sides), this.linkBtn), h('div', { class: 'tabs', role: 'tablist' }, this.tabs));
    this.el = h('div', { class: 'foot' }, this.body);
    this.pages = {};
  }

  api(part) {
    const { state, engine } = this, toes = part === 'toes' || part === 'nails', src = part === 'toes' ? TOE : NAIL_CONTROLS.flatMap(g => g.controls);
    const base = { start: () => engine.drag(true), end: () => { engine.drag(false); state.tag = null; }, readout: k => this.readout(k) };
    if (toes) return { ...base, get: id => state.meanToe(part, id), mixed: id => state.mixed(part, id), all: () => state.foot[part][state.toes[0]], set: (id, v) => { const c = src.find(q => q.id === id); state.setToes(part, id, v, [c.min, c.max]); } };
    return { ...base, get: id => state.foot[part][id], all: () => state.foot[part], set: (id, v) => { this.look(id); state.setFoot(part, id, v); } };
  }
  /** Turn the foot over when the thing being changed is out of sight; otherwise leave the view alone. */
  look(id) {
    const { engine } = this, below = engine.view.goal.el < -.2, at = engine.viewName;
    if (UNDER.has(id) && !below) engine.frame('sole');
    else if (ABOVE.has(id) && below) engine.frame('hero');
    else if (id === 'cracks' && !below && at !== 'heel') engine.frame('heel');
    else if (id === 'arch' && (at === 'hero' || at === 'top')) engine.frame('inner');
  }
  readout(k) {
    const i = this.engine.human.info[this.state.side]; if (!i) return '';
    if (k === 'arch') return `${Math.round(i.arch * 1000)} mm`;
    const mm = i.length * 1000, eu = Math.round((mm + 15) * .15);
    return `${Math.round(mm)} mm · EU ${eu}`;
  }

  page(id) {
    const { state } = this, parts = [];
    const add = (groups, part) => groups.forEach((g, i) => parts.push(group(g, this.api(part), i < 3)));
    const nodes = [];
    if (id === 'looks') {
      const cards = Object.entries(FOOT_LOOKS).map(([k, [name, hint]]) => h('button', { type: 'button', class: 'look', onclick: () => state.putFoot(footLook(k)) }, h('strong', {}, name), h('span', {}, hint)));
      nodes.push(h('p', { class: 'note' }, 'Start from one of these, then change anything. Undo brings your own back.'), h('div', { class: 'looks' }, cards));
    }
    if (id === 'shape') {
      const types = Object.entries(FOOT_TYPES).map(([k, [name, hint, len]]) => {
        const bars = svg('svg', { viewBox: '0 0 44 30', 'aria-hidden': 'true' }, ...len.map((v, i) => svg('rect', { x: 34 - i * 8, y: 30 - (22 - [0, 2, 4, 6.5, 9][i]) * (1 + v * 1.1), width: i ? 6 : 9, height: 40, rx: 3 })));
        return { k, el: h('button', { type: 'button', class: 'opt type', title: hint, onclick: () => this.type(k, len) }, bars, h('span', {}, name)) };
      });
      const el = h('details', { class: 'group', open: true }, h('summary', {}, h('span', {}, 'Foot type'), h('span', { class: 'chev' })), h('div', { class: 'stack' }, h('div', { class: 'types' }, types.map(t => t.el))));
      parts.push({ el, sync: () => types.forEach(t => t.el.setAttribute('aria-pressed', state.foot.type === t.k)) }); add(FOOT_SHAPE, 'shape');
    }
    if (id === 'toes') { add([{ title: 'Selected toes', controls: TOE }], 'toes'); add([{ title: 'All together', controls: TOE_GROUP }], 'shape'); }
    if (id === 'nails') add(NAIL_CONTROLS, 'nails');
    if (id === 'skin') add(FOOT_SKIN, 'skin');
    if (id === 'jewelry') add(FOOT_JEWELRY, 'jewelry');
    if (id === 'pose') { add(FOOT_POSE, 'pose'); nodes.push(h('p', { class: 'note' }, 'This is how the foot rests. For movement, use the buttons under the foot, or turn on Grab and pull a toe.')); }
    nodes.push(...parts.map(p => p.el));
    return { nodes, sync: () => parts.forEach(p => p.sync()) };
  }
  show(id, move = true) {
    this.tab = id; const p = this.pages[id] ??= this.page(id), map = id === 'toes' || id === 'nails';
    this.body.replaceChildren(...(map ? [this.map.el] : []), ...p.nodes); this.tabs.forEach((t, i) => t.setAttribute('aria-selected', TABS[i][0] === id));
    this.tabs[TABS.findIndex(t => t[0] === id)].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.sync(); if (move) this.onTab(id);
  }
  sync() {
    const { state } = this, linked = state.ch.feet.linked;
    this.sides.forEach((b, i) => b.setAttribute('aria-pressed', state.side === 'LR'[i]));
    this.linkBtn.setAttribute('aria-pressed', linked); this.linkBtn.lastChild.textContent = linked ? 'Feet match' : 'Separate'; this.linkBtn.title = linked ? 'Changes go to both feet. Click to edit them separately.' : 'Each foot is its own. Click to copy this foot to the other and keep them matched.';
    this.map.sync(); this.pages[this.tab]?.sync();
  }
  side(s) { this.state.side = s; this.engine.setMode('foot', s); this.sync(); }
  link() { this.state.link(!this.state.ch.feet.linked); }
  type(k, len) { const { state } = this; for (const s of state.sides()) { const f = state.ch.feet[s]; f.type = k; f.toes.forEach((t, i) => { t.length = len[i]; }); } state.commit(state.sides().map(s => 'foot' + s)); }
  pick(i, more) {
    const { state } = this;
    if (i === null) state.toes = [0, 1, 2, 3, 4];
    else if (more) { const q = state.toes.length === 5 ? [] : [...state.toes], at = q.indexOf(i); if (at >= 0) q.splice(at, 1); else q.push(i); state.toes = q.length ? q.sort() : [0, 1, 2, 3, 4]; }
    else state.toes = state.toes.length === 1 && state.toes[0] === i ? [0, 1, 2, 3, 4] : [i];
    if (state.toes.length === 1) this.engine.frameToe(state.toes[0]); else if (!more) this.engine.frame(this.tab === 'nails' ? 'nails' : 'toes');
    this.sync();
  }
}
