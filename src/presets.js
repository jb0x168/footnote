// Ready-made feet, and the randomiser.
import { BODY, FACE, FOOT_JEWELRY, FOOT_SHAPE, FOOT_SKIN, FOOT_TYPES, HAIR, LOOK, NAIL_CONTROLS, OUTFIT, SKIN, TOE, newCharacter, newFoot } from './schema.js';
import { clamp } from './util.js';

const nails = (f, o, each) => f.nails.forEach((n, i) => Object.assign(n, o, each?.(i)));
const toes = (f, each) => f.toes.forEach((t, i) => Object.assign(t, each(i, t)));

export const FOOT_LOOKS = {
  natural: ['Natural', 'Everyday bare feet', () => {}],
  pedicure: ['Fresh pedicure', 'Buffed, moisturised, crimson gel', f => {
    nails(f, { finish: 'gel', color: '#8e1526', cuticle: 0, folds: .3, grow: 0 }, i => ({ length: i ? 1.4 : 1.8 }));
    Object.assign(f.skin, { dry: 0, sweat: .12, callus_heel: 0, callus_ball: 0, callus_outer: 0, callus_bigToe: 0, callus_tips: 0, toePink: .5 });
  }],
  runner: ['Trail runner', 'Sock tan, tough skin, tired nails', f => {
    f.type = 'greek'; toes(f, i => ({ length: FOOT_TYPES.greek[2][i], knuckle: .6 }));
    Object.assign(f.shape, { flesh: -.35, tendons: .5, bunionette: .35, arch: .3 });
    Object.assign(f.skin, { tan: 'sock', tanAmt: .85, callus_heel: .55, callus_ball: .7, callus_outer: .5, callus_bigToe: .75, callus_tips: .5, callus_tops: .4, callusBuild: .6, callusTone: .5, callusRough: .6, dry: .35, veins: .7, peel: .12, hair: .25 });
    nails(f, { yellow: .3, ridges: .4, thickness: .3, white: .4, gloss: .1 }, i => ({ length: .3, ...(i === 1 ? { finish: 'jelly', color: '#2a1626' } : {}) }));
  }],
  wanderer: ['Barefoot wanderer', 'Wide, splayed and dusty', f => {
    Object.assign(f.shape, { width: .3, ballWidth: .55, gap: .32, fan: .55, arch: .25, heelPad: .7 });
    toes(f, i => ({ curl: [.02, .16, .2, .24, .3][i], width: .1 }));
    Object.assign(f.skin, { dirt: .8, dust: .55, dry: .6, callus_heel: .95, callus_ball: .9, callus_outer: .8, callus_bigToe: .7, callus_tips: .7, callusBuild: .85, callusTone: .6, callusRough: .8, cracks: .55, soleLines: .75, hair: .3, hairFoot: .25, tan: 'none' });
    nails(f, { grime: .75, yellow: .25, ridges: .4, cuticle: .6, white: .3, gloss: .05 }, () => ({ length: .8 + Math.random() }));
  }],
  dancer: ['Dancer', 'High arch, strong tendons, bunions', f => {
    Object.assign(f.shape, { arch: .95, instep: .55, bunion: .55, bunionette: .25, flesh: -.55, tendons: .85, ballWidth: .2, malleolusOut: .8, malleolusIn: .7, achilles: .8 });
    toes(f, i => ({ curl: [.1, .5, .55, .6, .62][i], knuckle: .85 }));
    Object.assign(f.skin, { callus_bigToe: .9, callus_ball: .75, callus_tips: .8, callus_tops: .75, callusBuild: .6, callusTone: .4, callusRough: .4, toePink: .75, veins: .6, knuckleLines: .7 });
    nails(f, { ridges: .25, thickness: .25 }, () => ({ length: .2 }));
  }],
  elder: ['Well travelled', 'Eighty years of walking', f => {
    Object.assign(f.shape, { flesh: -.5, tendons: .8, bunion: .7, bunionette: .3, arch: -.35, ballWidth: .3, ankleWidth: .1 });
    toes(f, i => ({ curl: [.12, .85, .8, .75, .7][i], knuckle: .9, twist: [.15, 0, 0, -.1, -.25][i] }));
    Object.assign(f.skin, { veins: 1, veinColor: .85, dry: .75, cracks: .5, callus_heel: .8, callus_ball: .5, callus_tops: .6, callusBuild: .6, callusTone: .65, callusRough: .65, knuckleLines: .95, soleLines: .85, prints: .3 });
    nails(f, { yellow: .75, ridges: .9, thickness: .8, curve: .35, white: .3, gloss: .1, lunula: .1, spots: .2 }, i => ({ length: i ? 1 : 2 }));
  }],
  beach: ['Beach week', 'Flip-flop tan, coral, turquoise beads', f => {
    Object.assign(f.skin, { tan: 'flipflop', tanAmt: .9, sweat: .15, dust: .12 });
    nails(f, { finish: 'cream', color: '#f0705a', cuticle: .05 }, i => ({ length: i ? 1 : 1.4 }));
    Object.assign(f.jewelry, { anklet: 'beads', ankletColor: '#2f9aa0', rings: [0, 1, 0, 0, 0], ringMetal: 'silver' });
  }],
  festival: ['Festival', 'Henna, glitter and rings', f => {
    Object.assign(f.skin, { ink: 'henna', inkColor: '#5a2414', inkFade: .1 });
    nails(f, { finish: 'glitter', color: '#c9a24a', shape: 'almond' }, i => ({ length: i ? 2.6 : 3.4, ...(i % 2 ? { finish: 'chrome', color: '#b8bcc4' } : {}) }));
    Object.assign(f.jewelry, { anklet: 'chain', rings: [1, 1, 0, 1, 0], ringStyle: 'stone' });
  }],
  creature: ['Swamp thing', 'Long toes, deep webs, talons', f => {
    f.type = 'roman'; toes(f, i => ({ length: [.3, .45, .55, .5, .45][i], curl: [.25, .5, .5, .55, .55][i], width: -.05, tip: .8, knuckle: .9 }));
    Object.assign(f.shape, { fan: .8, web: -.9, gap: .5, flesh: -.7, tendons: 1, arch: .6, length: .35 });
    Object.assign(f.skin, { veins: 1, veinColor: 1, sweat: .7, dirt: .35, knuckleLines: 1, soleLines: .9 });
    nails(f, { shape: 'pointed', curve: .8, droop: .8, thickness: .6, yellow: .45, ridges: .6, grime: .5, finish: 'none', gloss: .5 }, i => ({ length: i ? 8 : 11 }));
  }],
};
export function footLook(name) { const f = newFoot(); FOOT_LOOKS[name][2](f); return f; }

// ---- chance -----------------------------------------------------------------------------------
const R = Math.random, gauss = () => (R() + R() + R() + R() - 2) / 2 * 1.4, any = a => a[Math.floor(R() * a.length)], maybe = p => R() < p;
/** Nudge a group of controls about their defaults. */
function shuffle(groups, out, spread = .5, rare = {}) {
  for (const c of groups.flatMap(g => g.controls)) {
    if (c.type === 'slider') { const span = c.max - c.min, lowly = c.def === c.min; out[c.id] = clamp(lowly ? (maybe(rare[c.id] ?? .2) ? R() ** 1.6 * span * .8 + c.min : c.min) : c.def + gauss() * span * .5 * spread, c.min, c.max); if (c.step === 1) out[c.id] = Math.round(out[c.id]); }
    else if (c.type === 'choice') out[c.id] = any(c.options)[0];
    else if (c.type === 'color') out[c.id] = any(c.swatches || [c.def]);
  }
  return out;
}

export function randomFoot(wild = .5) {
  const f = newFoot(), type = any(Object.keys(FOOT_TYPES)), size = gauss() * .1, w = gauss() * .12;
  f.type = type;
  shuffle(FOOT_SHAPE, f.shape, wild * .8, { bunion: .2, bunionette: .15 });
  f.shape.fan = clamp(gauss() * .5, -1, 1); f.shape.gap = R() ** 3 * .5; f.shape.web = gauss() * .3;
  f.toes.forEach((t, i) => { for (const c of TOE) if (!['length', 'curl', 'lift', 'splay', 'twist'].includes(c.id)) t[c.id] = clamp(c.def + gauss() * (c.max - c.min) * .14, c.min, c.max); t.length = clamp(FOOT_TYPES[type][2][i] + size + gauss() * .03, -.4, .6); t.width = clamp(w + gauss() * .04, -.35, .5); t.curl = clamp(t.curl + gauss() * .14, -.6, 1); t.splay = gauss() * .1; t.twist = i === 4 ? -R() * .3 : 0; });
  const n = shuffle(NAIL_CONTROLS, {}, wild * .5, { yellow: .15, spots: .15, grime: .12, lift: .02, chips: .25 }), polish = maybe(.5);
  Object.assign(n, { finish: polish ? any(NAIL_CONTROLS[1].controls[0].options.slice(1))[0] : 'none', art: maybe(.3) ? n.art : 'solid', shape: any(['round', 'squoval', 'squoval', 'square', 'almond']) });
  const len = polish && maybe(.3) ? 2 + R() * 3 : .3 + R() * 1.4;
  f.nails = f.nails.map((_, i) => ({ ...n, length: len * [1.15, 1, .95, .85, .7][i] }));
  shuffle(FOOT_SKIN, f.skin, wild * .55, { cracks: .15, peel: .1, sweat: .2, dirt: .15, dust: .15, callus_tops: .25, hair: .3, hairFoot: .15 });
  if (maybe(.7)) f.skin.tan = 'none'; if (maybe(.8)) f.skin.ink = 'none';
  shuffle(FOOT_JEWELRY, f.jewelry); if (maybe(.65)) f.jewelry.anklet = 'none'; f.jewelry.rings = [0, 1, 2, 3, 4].map(() => (maybe(.1) ? 1 : 0));
  return f;
}

export function randomPart(ch, cat) {
  if (cat === 'body') {
    shuffle(BODY, ch.body, .45); ch.body.sex = maybe(.5) ? R() * .3 : .7 + R() * .3; ch.body.age = Math.round(20 + R() ** 1.7 * 62); ch.body.proportions = .5 + R() * .45;
    const a = [R() ** 2.5, R() ** 2.5, R() ** 2.5], s = a[0] + a[1] + a[2] + 1e-6; [ch.body.caucasian, ch.body.african, ch.body.asian] = a.map(v => v / s);
  }
  if (cat === 'face') { shuffle(FACE, ch.face, .5, { smile: .6 }); ch.face.smile = R() * .5; ch.face.headShapeAmt = R() * .6; }
  if (cat === 'eyes') { shuffle(LOOK, ch.eyes, .4); }
  if (cat === 'skin') {
    shuffle(SKIN, ch.skin, .5, { lipAmt: .25, blushAmt: .25, shadowAmt: .2, liner: .25 }); ch.skin.melanin = clamp(.06 + R() ** 1.15 * .86);
  }
  if (cat === 'hair') { shuffle(HAIR, ch.hair, .4); if (maybe(.8)) ch.hair.color = any(HAIR[1].controls[0].swatches.slice(0, 9)); ch.hair.tips = maybe(.7) ? ch.hair.color : ch.hair.tips; }
  if (cat === 'outfit') { shuffle(OUTFIT, ch.outfit, .4); if (maybe(.55)) ch.outfit.set = 'basics'; if (maybe(.5)) ch.outfit.shoes = 'none'; ch.outfit.tint = maybe(.6) ? '#ffffff' : ch.outfit.tint; }
}

export function randomCharacter() {
  const ch = newCharacter();
  for (const c of ['body', 'face', 'eyes', 'skin', 'hair', 'outfit']) randomPart(ch, c);
  // ancestry nudges skin and hair towards plausible, with plenty of overlap
  const b = ch.body; ch.skin.melanin = clamp(.10 + .16 * b.caucasian * R() + b.african * (.42 + .4 * R()) + b.asian * (.14 + .22 * R()), .04, .95);
  if (ch.skin.melanin > .5 && maybe(.85)) { ch.hair.color = any(['#0d0a09', '#2a1a12']); ch.hair.tips = ch.hair.color; }
  if (b.age > 58 && maybe(.8)) { ch.hair.color = any(['#b9b4ae', '#ece9e4', '#8a857e']); ch.hair.tips = ch.hair.color; }
  ch.eyes.browColor = shade(ch.hair.color, .7);
  if (b.sex < .5 && ['male_casualsuit01', 'male_elegantsuit01'].includes(ch.outfit.set) && maybe(.5)) ch.outfit.set = 'basics';
  if (b.sex > .5 && ch.outfit.set === 'female_elegantsuit01') ch.outfit.set = 'male_casualsuit03';
  const f = randomFoot(); if (b.age > 60) { f.skin.veins = Math.max(f.skin.veins, .6); f.skin.dry = Math.max(f.skin.dry, .35); }
  if (b.sex < .5) f.skin.hair = f.skin.hairFoot = 0; f.skin.hairColor = ch.hair.color;
  ch.feet.L = f; ch.feet.R = structuredClone(f);
  ch.name = any(['Marlow', 'Juno', 'Ines', 'Theo', 'Wren', 'Okoye', 'Sami', 'Petra', 'Lior', 'Dara', 'Mika', 'Anselm', 'Noor', 'Cleo', 'Bas', 'Tamsin', 'Rafi', 'Yuki', 'Oren', 'Imani']);
  return ch;
}
const shade = (h, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
