// Controls generated from the schema. Each returns { el, sync } and talks through get and set.
import { clamp, lerp } from '../util.js';
import { skinTone } from '../engine.js';
import { h, icon } from './dom.js';

const css = rgb => `rgb(${rgb.map(v => Math.round(255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055))).join(' ')})`;
const show = (c, v) => c.unit ? `${+v.toFixed(c.step === 1 ? 0 : c.step === .05 ? 2 : 1)}` : `${Math.round(v * 100)}`;

/** api: get(id), set(id, value), start(), end(), mixed(id), readout(kind) */
export function control(c, api) {
  const made = { slider, color, choice, toggle, toes }[c.type](c, api);
  made.el.dataset.id = c.id;
  return { ...made, c };
}

function slider(c, api) {
  const bi = c.min < 0 && c.max > 0 && !c.unit, k = c.curve || 1, to = v => ((v - c.min) / (c.max - c.min)) ** (1 / k), from = t => lerp(c.min, c.max, t ** k), zero = bi ? to(0) : 0;
  const id = 'c-' + c.id + '-' + Math.random().toString(36).slice(2, 7);
  const range = h('input', { type: 'range', id, min: '0', max: '1', step: '0.001', class: c.gradient ? 'skin' : '' });
  const num = h('input', { class: 'num', type: 'text', inputmode: 'decimal', 'aria-label': `${c.label} value`, spellcheck: 'false' });
  const unit = h('span', { class: 'unit' }, c.unit || ''), read = c.readout && h('span', { class: 'read' });
  const paint = v => { const t = to(v), a = Math.min(t, zero), b = Math.max(t, zero); range.value = t; range.style.setProperty('--a', a); range.style.setProperty('--b', b); range.setAttribute('aria-valuetext', show(c, v) + (c.unit ? ' ' + c.unit : '')); if (document.activeElement !== num) num.value = show(c, v); if (read) read.textContent = api.readout(c.readout); };
  range.addEventListener('input', () => { let v = from(+range.value); if (bi && Math.abs(v) < .025) v = 0; if (c.step) v = Math.round(v / c.step) * c.step; api.start(); api.set(c.id, v); paint(v); });
  range.addEventListener('change', () => api.end());
  const reset = () => { api.set(c.id, api.def ? api.def(c.id, c.def) : c.def); api.end(); };
  num.addEventListener('focus', () => num.select());
  const take = () => { const v = parseFloat(num.value.replace(',', '.')); if (Number.isFinite(v)) { api.set(c.id, clamp(c.unit ? v : v / 100, c.min, c.max)); api.end(); } };
  num.addEventListener('change', take);
  num.addEventListener('keydown', e => { if (e.key === 'Enter') num.blur(); });
  if (c.gradient) { const stops = Array.from({ length: 9 }, (_, i) => css(skinTone(i / 8))); range.style.setProperty('--grad', `linear-gradient(90deg, ${stops.join(',')})`); }
  const el = h('div', { class: 'ctl slider', title: c.hint }, h('div', { class: 'top' }, h('label', { for: id, ondblclick: reset, title: 'Double-click to reset' }, c.label), read, h('span', { class: 'val' }, num, unit)), range,
    c.ends && h('div', { class: 'ends', 'aria-hidden': 'true' }, h('span', {}, c.ends[0]), h('span', {}, c.ends[1])));
  return { el, sync() { el.classList.toggle('mixed', !!api.mixed?.(c.id)); paint(api.get(c.id)); } };
}

function color(c, api) {
  const pick = h('input', { type: 'color', 'aria-label': `${c.label}, custom` }), wrap = h('label', { class: 'custom', title: 'Custom colour' }, pick);
  const dots = (c.swatches || []).map(v => h('button', { type: 'button', class: 'dot', style: `--c:${v}`, title: v, 'aria-label': `${c.label} ${v}`, onclick: () => { api.set(c.id, v); api.end(); } }));
  pick.addEventListener('input', () => { api.start(); api.set(c.id, pick.value); }); pick.addEventListener('change', () => api.end());
  const el = h('div', { class: 'ctl color', role: 'group', 'aria-label': c.label }, h('div', { class: 'top' }, h('span', { class: 'name' }, c.label)), h('div', { class: 'dots' }, dots, wrap));
  return { el, sync() { const v = api.get(c.id); let hit = false; dots.forEach((d, i) => { const on = c.swatches[i].toLowerCase() === v.toLowerCase(); hit ||= on; d.setAttribute('aria-pressed', on); }); pick.value = v; wrap.style.setProperty('--c', v); wrap.classList.toggle('on', !hit); } };
}

const NAIL_PATH = { round: 'M5 22V11a7 7 0 0 1 14 0v11', squoval: 'M5 22V8q0-4 4-4h6q4 0 4 4v14', square: 'M5 22V4h14v18', almond: 'M5 22V13C5 7 9 2.5 12 2.5S19 7 19 13v9', coffin: 'M5 22V12L8.5 3h7L19 12v10', pointed: 'M5 22V13L12 1.5 19 13v9' };
function choice(c, api) {
  const items = c.options.map(([v, label]) => h('button', { type: 'button', class: 'opt', title: label, onclick: () => { api.set(c.id, v); api.end(); } },
    c.icons === 'nail' ? h('span', { class: 'ico', html: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="${NAIL_PATH[v]}"/></svg>` }) : null, h('span', {}, label)));
  const el = h('div', { class: `ctl choice ${c.icons ? 'icons' : c.compact ? 'compact' : c.grid ? 'grid' : 'row'}`, role: 'group', 'aria-label': c.label }, h('div', { class: 'top' }, h('span', { class: 'name' }, c.label)), h('div', { class: 'opts' }, items));
  return { el, sync() { const v = api.mixed?.(c.id) ? null : api.get(c.id); items.forEach((b, i) => b.setAttribute('aria-pressed', c.options[i][0] === v)); } };
}

function toggle(c, api) {
  const b = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-label': c.label, onclick: () => { api.set(c.id, !api.get(c.id)); api.end(); } }, h('i'));
  return { el: h('div', { class: 'ctl toggle' }, h('span', { class: 'name' }, c.label), b), sync() { b.setAttribute('aria-checked', !!api.get(c.id)); } };
}

function toes(c, api) {
  const names = ['Big', '2nd', 'Mid', '4th', 'Little'];
  const items = names.map((n, i) => h('button', { type: 'button', class: 'opt', onclick: () => { const v = [...api.get(c.id)]; v[i] = v[i] ? 0 : 1; api.set(c.id, v); api.end(); } }, n));
  return { el: h('div', { class: 'ctl choice row', role: 'group', 'aria-label': c.label }, h('div', { class: 'top' }, h('span', { class: 'name' }, c.label)), h('div', { class: 'opts' }, items)), sync() { api.get(c.id).forEach((v, i) => items[i].setAttribute('aria-pressed', !!v)); } };
}

/** A titled, folding group of controls. `sync` also hides controls that do not apply right now. */
export function group(g, api, open = true) {
  const list = g.controls.map(c => control(c, api));
  const el = h('details', { class: 'group', open }, h('summary', {}, h('span', {}, g.title), h('span', { class: 'chev', 'aria-hidden': 'true' })), h('div', { class: 'stack' }, g.note && h('p', { class: 'note' }, g.note), list.map(l => l.el)));
  return { el, sync() { for (const l of list) { const on = !l.c.when || l.c.when(api.all()); l.el.hidden = !on; if (on) l.sync(); } } };
}
