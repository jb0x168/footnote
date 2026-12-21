// Small helpers for building the interface.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(q => q !== null && q !== undefined && q !== false));
  return el;
}
const P = {
  body: '<circle cx="12" cy="5" r="2.6"/><path d="M7 21l1.6-7L6 11.5C7.3 9.6 9.4 9 12 9s4.7.6 6 2.5L15.4 14 17 21M12 14v3"/>',
  face: '<path d="M6 9.5C6 5.8 8.5 3.5 12 3.5s6 2.3 6 6c0 5.5-2.6 11-6 11s-6-5.5-6-11z"/><path d="M9.2 10.5h.01M14.8 10.5h.01M10.2 15.6c1.1.8 2.5.8 3.6 0"/>',
  eyes: '<path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.8"/>',
  hair: '<path d="M5 20c0-4-1-6-1-9.5C4 6 7.5 3.5 12 3.5s8 2.5 8 7c0 3.5-1 5.5-1 9.5"/><path d="M8 20c0-3-.5-5-.5-7.5C11 12.5 14 11 15 8.5c.3 2 1 3 1.5 4 0 2.5-.5 4.5-.5 7.5"/>',
  skin: '<path d="M12 3.5c3 3.7 5.5 6.7 5.5 10.2a5.5 5.5 0 0 1-11 0c0-3.5 2.5-6.5 5.5-10.2z"/><path d="M9.3 14.2a2.8 2.8 0 0 0 2.4 2.7"/>',
  outfit: '<path d="M8.5 4L3.5 7l2 4 2-1v10h9V10l2 1 2-4-5-3c-.6 1.4-1.9 2.2-3.5 2.2S9.1 5.4 8.5 4z"/>',
  feet: '<path d="M8.2 21c-2.2 0-3.4-1.7-3-4 .3-1.8.9-3 .8-5-.1-1.7-.7-2.6-.3-4.2C6.2 5.9 8 5 10 5.6c3 .9 5 3.4 5 6.2 0 2.4-1.8 3.4-2.6 5.3C11.6 19 10.6 21 8.2 21z"/><circle cx="6.3" cy="3.7" r="1.5"/><circle cx="10.3" cy="2.9" r="1.050"/><circle cx="13.3" cy="4.2" r="1"/><circle cx="15.7" cy="6.3" r=".95"/><circle cx="17.2" cy="9" r=".9"/>',
  studio: '<path d="M12 3v2M12 19v2M4.2 7.5l1.7 1M18.1 15.5l1.7 1M4.2 16.5l1.7-1M18.1 8.5l1.7-1"/><circle cx="12" cy="12" r="4"/>',
  undo: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5 5 0 0 1 0 10h-3"/>', redo: '<path d="M16 5l4 4-4 4"/><path d="M20 9H10a5 5 0 0 0 0 10h3"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.7 8.7h.01M15.3 8.7h.01M12 12h.01M8.7 15.3h.01M15.3 15.3h.01"/>',
  reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4"/><path d="M4 4.5v4h4"/>', camera: '<path d="M4 8h3.2L9 5.5h6L16.8 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8.5 4v5h6V4M8 20v-6h8v6"/>', people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.4-4 2.7-6 6-6s5.6 2 6 6M15.5 5.2a3.2 3.2 0 0 1 0 5.7M17.5 14.4c2 .7 3.2 2.6 3.5 5.6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', down: '<path d="M12 4v11M7.5 11l4.5 4.5L16.5 11M5 20h14"/>', up: '<path d="M12 16V5M7.5 9.5L12 5l4.5 4.5M5 20h14"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>', trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>',
  hand: '<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11V4.5a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v8c0 4-2 6.5-5.5 6.5-3 0-4.3-1.3-5.5-3.5l-2.2-4a1.5 1.5 0 0 1 2.6-1.5z"/>', pair: '<path d="M7.5 20c-2 0-3-1.6-2.7-3.6C5.2 14 6 13 5.6 10.5 5.3 8 6.3 5 8.3 5s2.9 2.6 2.5 5.3C10.4 13 10 14 10 16.5c0 2-.8 3.5-2.5 3.5zM16.5 20c2 0 3-1.6 2.7-3.6-.4-2.4-1.2-3.4-.8-5.9.3-2.5-.7-5.5-2.7-5.5s-2.9 2.6-2.5 5.3c.4 2.7.8 3.7.8 6.2 0 2 .8 3.5 2.5 3.5z"/>',
};
export const icon = (name, size = 20) => { const s = h('span', { class: 'ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${P[name]}</svg>`; return s; };
export const button = (label, ico, onclick, o = {}) => h('button', { type: 'button', class: o.class || 'btn', title: o.title || label, 'aria-label': o.bare ? label : undefined, onclick }, ico && icon(ico, o.size), !o.bare && h('span', {}, label));

let bar;
export function toast(text, action, run) {
  bar ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const t = h('div', { class: 'toast' }, h('span', {}, text), action && h('button', { type: 'button', onclick: () => { run(); t.remove(); } }, action));
  bar.replaceChildren(t);
  setTimeout(() => t.classList.add('gone'), action ? 6000 : 2600); setTimeout(() => t.remove(), action ? 6400 : 3000);
}
