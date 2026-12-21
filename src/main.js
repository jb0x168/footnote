// Wires the engine, the state and the interface together.
import { BODY, FACE, HAIR, LOOK, OUTFIT, SCENE, SKIN, TOE_NAMES, newCharacter, upgrade } from './schema.js';
import { ACTIONS } from './pose.js';
import { Engine } from './engine.js';
import { State } from './state.js';
import * as store from './store.js';
import { randomCharacter, randomFoot, randomPart } from './presets.js';
import { group } from './ui/controls.js';
import { FootPanel } from './ui/footpanel.js';
import { Roster } from './ui/roster.js';
import { button, h, icon, toast } from './ui/dom.js';

const $ = id => document.getElementById(id), canvas = $('view'), app = $('app');
const CATS = {
  body: ['Body', 'body', [['body', BODY]]], face: ['Face', 'face', [['face', FACE]]], eyes: ['Eyes', 'face', [['eyes', LOOK]]], hair: ['Hair', 'face', [['hair', HAIR]]],
  skin: ['Skin', 'face', [['skin', SKIN]]], outfit: ['Outfit', 'body', [['outfit', OUTFIT]]], feet: ['Feet', 'foot', []], studio: ['Studio', 'body', [['scene', SCENE]]],
};
const VIEWS = {
  foot: [['hero', 'Overview'], ['top', 'Top'], ['sole', 'Sole'], ['inner', 'Inside'], ['outer', 'Outside'], ['front', 'Front'], ['heel', 'Heel'], ['toes', 'Toes'], ['nails', 'Nails'], ['under', 'Under toes']],
  other: [['front', 'Front'], ['turn', 'Three-quarter'], ['side', 'Side'], ['back', 'Back']],
};
const TAB_VIEW = { looks: 'hero', shape: 'hero', toes: 'toes', nails: 'nails', skin: 'hero', jewelry: 'hero', pose: 'hero' };
const KEYS = { w: 'wiggle', s: 'spread', c: 'scrunch', v: 'wave', p: 'point', f: 'flex', b: 'bigup', t: 'tap', o: 'circle', k: 'piano' };

const state = new State(), engine = new Engine(canvas);
window.footnote = { state, engine };
let cat = 'body', foot, roster, grab = false;

// ---- frame ------------------------------------------------------------------------------------
const rail = h('nav', { class: 'rail', 'aria-label': 'Categories' }), panel = h('section', { class: 'panel', 'aria-label': 'Controls' }), views = h('div', { class: 'views' }), dock = h('div', { class: 'dock' }), tip = h('div', { class: 'tip', hidden: true });
const name = h('input', { class: 'name', 'aria-label': 'Character name', maxlength: '40', spellcheck: 'false' }), dot = h('span', { class: 'unsaved', title: 'Not saved to your characters yet' });
const undo = button('Undo', 'undo', () => state.undo(), { bare: true, class: 'btn round', title: 'Undo (⌘Z)' }), redo = button('Redo', 'redo', () => state.redo(), { bare: true, class: 'btn round', title: 'Redo (⇧⌘Z)' });
app.append(
  h('header', { class: 'bar' }, h('div', { class: 'mark' }, 'Footnote', h('sup', {}, '†')), h('div', { class: 'title' }, name, dot),
    h('div', { class: 'tools' }, undo, redo, button('Randomise everything', 'dice', () => { state.replace(randomCharacter(), { id: null }); toast('Meet ' + state.ch.name, 'Undo', () => state.undo()); }, { bare: true, class: 'btn round' }),
      button('Photo', 'camera', photo, { bare: true, class: 'btn round', title: 'Save a photo' }), button('Characters', 'people', () => roster.open(), { title: 'Saved characters' }), button('Save', 'save', save, { class: 'btn main', title: 'Save (⌘S)' }))),
  rail, panel, views, dock, tip);

const tabs = Object.entries(CATS).map(([id, [label]]) => { const b = h('button', { type: 'button', class: 'cat', onclick: () => open(id) }, icon(id, 24), h('span', {}, label)); rail.append(b); return [id, b]; });

// ---- panels -----------------------------------------------------------------------------------
const SCOPES = { body: ['body'], face: ['face'], eyes: ['eyes'], skin: ['skin'], hair: ['hair', 'skin'], outfit: ['outfit'], scene: ['scene'] };
const pages = {};
function page(id) {
  const parts = CATS[id][2].flatMap(([part, groups]) => groups.map((g, i) => group(g, {
    get: k => state.ch[part][k], all: () => state.ch[part], set: (k, v) => { state.ch[part][k] = v; state.commit(k === 'breathe' ? [] : SCOPES[part], part + k); },
    start: () => engine.drag(true), end: () => { engine.drag(false); state.tag = null; }, readout: height,
  }, i < 3)));
  if (id === 'studio') parts.push(quality());
  return { nodes: parts.map(p => p.el), sync: () => parts.forEach(p => p.sync()) };
}
function height() { const m = engine.height(), inch = Math.round(m / .0254); return `${Math.round(m * 100)} cm · ${Math.floor(inch / 12)}′${inch % 12}″`; }
function quality() {
  const c = { id: 'quality', label: 'Render quality', type: 'choice', options: [['fast', 'Fast'], ['high', 'High'], ['ultra', 'Ultra']] };
  return group({ title: 'This computer', note: 'Kept on this device, not with the character.', controls: [c] }, { get: () => engine.pipeline.quality, all: () => ({}), set: (_, v) => { engine.setQuality(v); try { localStorage.setItem('footnote.quality', v); } catch { /* not essential */ } pages.studio?.sync(); }, start() {}, end() {} });
}

function open(id, move = true) {
  cat = id; const isFoot = id === 'feet', [label, mode] = CATS[id];
  tabs.forEach(([k, b]) => b.setAttribute('aria-pressed', k === id));
  document.body.dataset.mode = mode;
  const p = isFoot ? null : pages[id] ??= page(id);
  const dice = button(`Randomise ${label.toLowerCase()}`, 'dice', () => shuffle(id), { bare: true, class: 'btn round' }), back = button(`Reset ${label.toLowerCase()}`, 'reset', () => reset(id), { bare: true, class: 'btn round' });
  panel.replaceChildren(h('div', { class: 'head' }, h('h1', {}, label), id !== 'studio' && dice, back), ...(isFoot ? [foot.head] : []), h('div', { class: 'scroll' }, isFoot ? foot.el : p.nodes));
  drawViews(mode); drawDock(mode);
  if (!isFoot) { setGrab(false); engine.play(null); }
  layout(); engine.setMode(mode, state.side);
  if (isFoot) foot.show(foot.tab, false); else p.sync();
}
function shuffle(id) {
  if (id === 'feet') { state.putFoot(randomFoot(.7)); return; }
  randomPart(state.ch, id); state.commit(SCOPES[id]); sync();
}
function reset(id) {
  if (id === 'feet') { state.resetFoot(); return; }
  const part = CATS[id][2][0][0]; state.ch[part] = newCharacter()[part]; state.commit(SCOPES[part]); sync();
}

// ---- views and actions ------------------------------------------------------------------------
function drawViews(mode) {
  const footy = mode === 'foot', list = footy ? VIEWS.foot : VIEWS.other;
  views.replaceChildren(h('span', { class: 'cap' }, 'View'), ...list.map(([k, label]) => h('button', { type: 'button', class: 'chip', onclick: () => (footy ? engine.frame(k) : engine.face(k)) }, label)));
  if (!footy) return;
  const both = h('button', { type: 'button', class: 'chip tog', title: 'Show the other foot too', 'aria-pressed': !!engine.both, onclick: () => { engine.setBoth(!engine.both); both.setAttribute('aria-pressed', engine.both); } }, icon('pair', 18), 'Both feet');
  views.append(both, grabBtn); grabBtn.setAttribute('aria-pressed', grab);
}
const grabBtn = h('button', { type: 'button', class: 'chip tog', title: 'Pull toes about with the pointer', onclick: () => setGrab(!grab) }, icon('hand', 18), 'Grab toes');
function setGrab(on) { grab = on; grabBtn.setAttribute('aria-pressed', on); document.body.classList.toggle('grabbing', on); }

const actBtns = Object.entries(ACTIONS).map(([id, label]) => [id, h('button', { type: 'button', class: 'chip', title: `${label} (${Object.keys(KEYS).find(k => KEYS[k] === id)?.toUpperCase()})`, onclick: () => act(id) }, label)]);
const dial = (label, value, set) => { const r = h('input', { type: 'range', min: '0.2', max: '1.6', step: '0.05', 'aria-label': label }); r.value = value; const paint = () => { r.style.setProperty('--a', 0); r.style.setProperty('--b', (r.value - .2) / 1.4); }; paint(); r.addEventListener('input', () => { set(+r.value); paint(); }); return h('label', { class: 'dial' }, h('span', {}, label), r); };
const dials = [dial('Strength', engine.strength, v => { engine.strength = v; }), dial('Speed', engine.speed, v => { engine.speed = v; })];
function drawDock(mode) { dock.hidden = mode !== 'foot'; if (mode === 'foot') { dock.replaceChildren(h('div', { class: 'acts' }, actBtns.map(a => a[1])), h('div', { class: 'dials' }, dials)); showAct(); } }
function act(id) { engine.play(id); showAct(); }
function showAct() { actBtns.forEach(([k, b]) => b.setAttribute('aria-pressed', engine.action === k)); }

// ---- pointer on the 3D view: hover names a toe, a click picks it, grab pulls it ---------------
let press = null;
canvas.addEventListener('pointerdown', e => {
  if (engine.mode !== 'foot' || e.button) return;
  const hit = engine.pickToe(e.clientX, e.clientY); press = { x: e.clientX, y: e.clientY, hit, moved: false };
  if (hit && grab) { engine.view.release(e.pointerId); engine.grab = { ...hit, curl: 0, splay: 0 }; press.pull = true; }
});
canvas.addEventListener('pointermove', e => {
  if (press) {
    const dx = e.clientX - press.x, dy = e.clientY - press.y; if (Math.hypot(dx, dy) > 5) press.moved = true;
    if (press.pull) { const k = engine.pull(press.hit.side); engine.grab.curl = Math.max(-1.1, Math.min(1.1, dy * k.curl / 90)); engine.grab.splay = Math.max(-1.6, Math.min(1.6, dx * k.splay / 60)); }
    tip.hidden = true; return;
  }
  if (engine.mode !== 'foot' || e.pointerType === 'touch') { tip.hidden = true; return; }
  const hit = engine.pickToe(e.clientX, e.clientY); tip.hidden = !hit; canvas.style.cursor = hit ? (grab ? 'grab' : 'pointer') : '';
  if (hit) { tip.textContent = TOE_NAMES[hit.toe] + (hit.toe ? ' toe' : ''); tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`; }
});
const lift = () => {
  if (press?.hit && !press.moved && !press.pull) {
    if (press.hit.side !== state.side) foot.side(press.hit.side);
    if (!['toes', 'nails'].includes(foot.tab)) foot.show('toes', false);
    state.toes = []; foot.pick(press.hit.toe);
  }
  engine.grab = null; press = null; tip.hidden = true;
};
addEventListener('pointerup', lift); addEventListener('pointercancel', () => { engine.grab = null; press = null; });
canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
canvas.addEventListener('dblclick', e => { if (engine.mode !== 'foot' || !engine.pickToe(e.clientX, e.clientY)) engine.frame(); });

// ---- saving -----------------------------------------------------------------------------------
async function save() {
  const id = state.id || store.newId(), data = structuredClone(state.ch), shot = m => engine.capture(m, 360, 420, 20).toDataURL('image/webp', .86);
  try {
    await store.put({ id, name: data.name, data, face: shot('face'), foot: shot('foot'), updated: Date.now() });
    state.id = id; state.saved = true; state.draft(); sync(); toast(`${data.name} saved`);
  } catch (e) { console.error(e); toast('Couldn’t save here. Export a file instead?', 'Export', () => store.download(store.fileName(data.name, '.footnote.json'), new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }))); }
}
async function photo() {
  toast('Developing…'); await new Promise(r => setTimeout(r, 60));
  const blob = await engine.photo(); store.download(store.fileName(state.ch.name, '.png'), blob); toast('Photo saved to your downloads');
}
const load = r => { state.replace(upgrade(r.data), { id: r.id, saved: true, keepHistory: false }); toast(`${r.name} loaded`); };
const fresh = () => { state.replace(newCharacter(), { id: null }); toast('New character', 'Undo', () => state.undo()); };

// ---- keep everything in step ------------------------------------------------------------------
function sync() {
  name.value = state.ch.name; dot.hidden = state.saved; undo.disabled = !state.past.length; redo.disabled = !state.future.length;
  if (cat === 'feet') foot.sync(); else pages[cat]?.sync();
}
state.on(e => {
  if (e.replaced) engine.setCharacter(state.ch); else if (e.scopes?.length) engine.invalidate(...e.scopes);
  if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; sync(); }); }
});
let queued = false;
name.addEventListener('input', () => { state.ch.name = name.value || 'Untitled'; state.commit([], 'name'); });
name.addEventListener('keydown', e => { if (e.key === 'Enter') name.blur(); });

addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range', mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
  if (document.querySelector('dialog[open]')) return;
  if (mod && key === 's') { e.preventDefault(); save(); }
  else if (mod && key === 'z' && !typing) { e.preventDefault(); e.shiftKey ? state.redo() : state.undo(); }
  else if (mod && key === 'y' && !typing) { e.preventDefault(); state.redo(); }
  else if (!mod && !typing && !e.altKey && engine.mode === 'foot') {
    if (KEYS[key]) act(KEYS[key]); else if (key === 'escape') { engine.play(null); showAct(); setGrab(false); } else if (key === 'g') setGrab(!grab);
    else if (/^\d$/.test(key)) { const v = VIEWS.foot[(+key + 9) % 10]; if (v) engine.frame(v[0]); }
  }
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) roster.import(e.dataTransfer.files); });

function layout() {
  const box = el => el.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  if (matchMedia('(max-width: 820px)').matches) engine.inset = { l: 0, r: 0, t: 56, b: H - box(panel).top + (engine.mode === 'foot' ? 0 : 0) };
  else engine.inset = { l: box(panel).right, r: W - box(views).left, t: 60, b: dock.hidden ? 0 : H - box(dock).top };
  engine.insetView();
}
const watch = new ResizeObserver(() => { engine.resize(); layout(); engine.frame(undefined, true); });

// ---- start ------------------------------------------------------------------------------------
try {
  if (!document.createElement('canvas').getContext('webgl2')) throw new Error('This browser can’t show 3D graphics (WebGL 2 is missing or turned off).');
  await engine.load((p, text) => { $('boot-bar').style.width = `${p * 100}%`; $('boot-text').textContent = text; });
  try { const q = localStorage.getItem('footnote.quality'); if (q) engine.pipeline.quality = q; } catch { /* defaults are fine */ }
  foot = new FootPanel({ state, engine, onTab: t => engine.frame(TAB_VIEW[t]) }); roster = new Roster({ state, onLoad: load, onNew: fresh });
  engine.resize(); engine.setCharacter(state.ch); engine.flush(); engine.poser.apply(state.ch.feet);
  open('body'); engine.frame(undefined, true); sync();
  watch.observe(canvas); engine.run();
  $('boot').classList.add('done'); document.body.classList.remove('loading'); setTimeout(() => $('boot').remove(), 700);
} catch (e) {
  console.error(e); $('boot').classList.add('failed'); $('boot-text').textContent = e.message?.includes('WebGL') ? e.message : 'Something went wrong while loading. Check that the server is still running, then reload.';
}
