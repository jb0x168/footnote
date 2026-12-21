// Every adjustable thing about a character, with its default. The interface and the randomiser are
// both generated from this file, and saved characters are just the values.

// ---- control helpers: [id, label, min, max, default, options]
const sl = (id, label, min, max, def, o = {}) => ({ id, label, type: 'slider', min, max, def, ...o });
const bi = (id, label, o) => sl(id, label, -1, 1, 0, o);
const un = (id, label, def = 0, o) => sl(id, label, 0, 1, def, o);
const col = (id, label, def, o = {}) => ({ id, label, type: 'color', def, ...o });
const pick = (id, label, options, def = options[0][0], o = {}) => ({ id, label, type: 'choice', options, def, ...o });
const tog = (id, label, def = false, o = {}) => ({ id, label, type: 'toggle', def, ...o });

// Morph sliders carry the MakeHuman targets they drive: `t: 'nose-hump'` means nose-hump-decr/-incr.
const ends = { incr: ['decr', 'incr'], up: ['down', 'up'], out: ['in', 'out'], fwd: ['backward', 'forward'], conv: ['concave', 'convex'] };
const mo = (id, label, t, e = 'incr', o = {}) => {
  const f = suffix => [].concat(t).flatMap(n => n.startsWith('*') ? [`l${n.slice(1)}-${suffix}`, `r${n.slice(1)}-${suffix}`] : [`${n}-${suffix}`]);
  return bi(id, label, { neg: f(ends[e][0]), pos: f(ends[e][1]), ...o });
};

export const BODY = [
  { title: 'Build', controls: [
    un('sex', 'Physique', 0.1, { ends: ['Feminine', 'Masculine'] }),
    sl('age', 'Age', 20, 85, 27, { unit: 'yr', step: 1 }),
    un('height', 'Height', .5, { readout: 'height' }),
    un('weight', 'Weight', .45),
    un('muscle', 'Muscle', .55),
    un('proportions', 'Proportions', .75, { ends: ['Unusual', 'Ideal'] }),
  ] },
  { title: 'Ancestry blend', controls: [un('caucasian', 'European', .5), un('african', 'African', .25), un('asian', 'Asian', .25)] },
  { title: 'Torso', controls: [
    mo('shoulders', 'Shoulder width', 'measure-shoulder-dist'), mo('chest', 'Chest', 'measure-bust-circ'),
    mo('waist', 'Waist', 'measure-waist-circ'), mo('hips', 'Hips', 'measure-hips-circ'),
    mo('torsoLen', 'Torso length', 'torso-scale-vert'), mo('taper', 'V-taper', 'torso-vshape'), mo('belly', 'Stomach tone', 'stomach-tone'),
  ] },
  { title: 'Limbs', controls: [
    mo('neckW', 'Neck', 'measure-neck-circ'), mo('upperarm', 'Upper arms', 'measure-upperarm-circ'),
    mo('thigh', 'Thighs', 'measure-thigh-circ'), mo('calf', 'Calves', 'measure-calf-circ'),
    mo('legLen', 'Leg length', ['upperlegs-height', 'lowerlegs-height']), mo('armLen', 'Arm length', ['measure-upperarm-length', 'measure-lowerarm-length']),
  ] },
];

export const FACE = [
  { title: 'Head', controls: [
    pick('headShape', 'Face shape', [['none', 'Natural'], ['oval', 'Oval'], ['round', 'Round'], ['square', 'Square'], ['rectangular', 'Long'], ['triangular', 'Pear'], ['invertedtriangular', 'Heart'], ['diamond', 'Diamond']]),
    un('headShapeAmt', 'Shape strength', .6, { when: f => f.headShape !== 'none' }),
    mo('headW', 'Width', 'head-scale-horiz'), mo('headH', 'Height', 'head-scale-vert'), mo('headFat', 'Fullness', 'head-fat'),
    mo('forehead', 'Forehead', 'forehead-trans', 'fwd'), mo('temple', 'Temples', 'forehead-temple'),
  ] },
  { title: 'Eyes and brows', controls: [
    mo('eyeSize', 'Eye size', '*-eye-scale'), mo('eyeSpace', 'Eye spacing', '*-eye-trans', 'out'), mo('eyeHeight', 'Eye height', '*-eye-trans', 'up'),
    mo('eyeOpen', 'Openness', ['*-eye-height2', '*-eye-height1', '*-eye-height3']), mo('eyeTilt', 'Outer corner', '*-eye-corner2', 'up'),
    mo('eyeFold', 'Eyelid fold', '*-eye-eyefold', 'up'), mo('eyeEpi', 'Inner fold', '*-eye-epicanthus', 'out'), mo('eyeBag', 'Eye bags', '*-eye-bag'),
    mo('browH', 'Brow height', 'eyebrows-trans', 'up'), mo('browA', 'Brow angle', 'eyebrows-angle', 'up'), mo('browF', 'Brow ridge', 'eyebrows-trans', 'fwd'),
  ] },
  { title: 'Nose', controls: [
    mo('noseSize', 'Size', 'nose-volume'), mo('noseLen', 'Length', 'nose-scale-vert'), mo('noseBridge', 'Bridge width', ['nose-width1', 'nose-width2']),
    mo('noseTip', 'Tip width', 'nose-point-width'), mo('noseTipH', 'Tip height', 'nose-point', 'up'), mo('noseNostril', 'Nostrils', ['nose-nostrils-width', 'nose-flaring']),
    mo('noseHump', 'Hump', 'nose-hump'), mo('noseDepth', 'Projection', 'nose-scale-depth'),
  ] },
  { title: 'Mouth', controls: [
    mo('mouthW', 'Width', 'mouth-scale-horiz'), mo('lipUp', 'Upper lip', 'mouth-upperlip-volume'), mo('lipLow', 'Lower lip', 'mouth-lowerlip-volume'),
    mo('lipH', 'Lip height', ['mouth-upperlip-height', 'mouth-lowerlip-height']), mo('cupid', "Cupid's bow", 'mouth-cupidsbow'),
    mo('mouthH', 'Position', 'mouth-trans', 'up'), mo('mouthCorner', 'Corners', 'mouth-angles', 'up'),
    un('smile', 'Smile', .12),
  ] },
  { title: 'Jaw, cheeks and ears', controls: [
    mo('jawW', 'Jaw width', 'chin-bones'), mo('chinW', 'Chin width', 'chin-width'), mo('chinH', 'Chin height', 'chin-height'), mo('chinP', 'Chin projection', 'chin-prominent'),
    mo('cleft', 'Chin cleft', 'chin-cleft'), mo('cheekBone', 'Cheekbones', '*-cheek-bones'), mo('cheekVol', 'Cheek fullness', '*-cheek-volume'),
    mo('earSize', 'Ear size', '*-ear-scale'), mo('earWing', 'Ears out', '*-ear-wing'), mo('earLobe', 'Ear lobes', '*-ear-lobe'),
  ] },
];

export const LOOK = [
  { title: 'Eyes', scope: 'eyes', controls: [
    col('iris', 'Iris', '#5b7f8f', { swatches: ['#3b2314', '#6b4423', '#8a6a35', '#6f7a3a', '#4f7a5a', '#5b7f8f', '#7fa3bd', '#8b929a', '#6a5aa8'] }),
    col('irisRing', 'Inner ring', '#a57a3f', { swatches: ['#5a3417', '#a57a3f', '#c9a55a', '#8fa35a', '#9fc0cf', '#d8dce0'] }),
    un('irisSize', 'Iris size', .5), un('pupil', 'Pupil', .4), un('sclera', 'Redness', .12),
  ] },
  { title: 'Brows and lashes', scope: 'eyes', controls: [
    pick('brow', 'Brow style', [...Array(12)].map((_, i) => [`eyebrow${String(i + 1).padStart(3, '0')}`, `${i + 1}`]), 'eyebrow002', { compact: true }),
    col('browColor', 'Brow colour', '#3a2a20', { swatches: ['#0f0c0a', '#2a1c14', '#3a2a20', '#6b4a30', '#9a7448', '#b0a090'] }),
    pick('lash', 'Lashes', [['eyelashes01', 'Natural'], ['eyelashes02', 'Fine'], ['eyelashes03', 'Full'], ['eyelashes04', 'Long']], 'eyelashes01'),
  ] },
];

export const SKIN = [
  { title: 'Tone', controls: [
    un('melanin', 'Skin tone', .28, { gradient: 'skin' }), bi('undertone', 'Undertone', { ends: ['Cool', 'Warm'] }), un('blood', 'Flush', .4),
  ] },
  { title: 'Surface', controls: [
    un('translucency', 'Translucency', .5, { hint: 'How far light travels under the skin' }), un('oil', 'Sheen', .35), un('pores', 'Pores', .5),
    un('freckles', 'Freckles', .1), un('moles', 'Moles', .12), un('blotch', 'Unevenness', .35),
  ] },
  { title: 'Makeup', controls: [
    col('lip', 'Lip colour', '#b0424a', { swatches: ['#c98276', '#b0424a', '#8e1f2f', '#d2577a', '#6d2436', '#e0705a', '#3a1420'] }), un('lipAmt', 'Lipstick', 0), un('lipGloss', 'Lip gloss', .2),
    col('blush', 'Blush colour', '#d9665f', { swatches: ['#d9665f', '#e58a7a', '#c95f86', '#b5533c'] }), un('blushAmt', 'Blush', 0),
    col('shadow', 'Eyeshadow colour', '#6b4a52', { swatches: ['#6b4a52', '#8a5a3a', '#3a3a48', '#7a4a8a', '#3f6a7a', '#c99a6a'] }), un('shadowAmt', 'Eyeshadow', 0), un('liner', 'Eyeliner', 0),
  ] },
];

export const HAIR = [
  { title: 'Style', controls: [
    pick('style', 'Hairstyle', [['none', 'Shaved'], ['short01', 'Crop'], ['short02', 'Tousled'], ['short03', 'Side part'], ['short04', 'Swept'], ['bob01', 'Layered bob'], ['bob02', 'Sleek bob'], ['long01', 'Long'], ['ponytail01', 'Ponytail'], ['braid01', 'Braid'], ['afro01', 'Afro']], 'ponytail01', { grid: true }),
  ] },
  { title: 'Colour', controls: [
    col('color', 'Hair colour', '#4a2f1f', { swatches: ['#0d0a09', '#2a1a12', '#4a2f1f', '#7a4a28', '#a8702f', '#c9a063', '#e3cfa0', '#8a4420', '#b9b4ae', '#ece9e4', '#3c5a8a', '#a84a7a', '#4a7a6a'] }),
    col('tips', 'Tip colour', '#6a4429', { swatches: ['#0d0a09', '#4a2f1f', '#a8702f', '#e3cfa0', '#8e2f1c', '#3c5a8a', '#a84a7a', '#4a7a6a'] }), un('tipAmt', 'Tip blend', .35),
    un('shine', 'Shine', .5), un('stubble', 'Scalp shadow', .7),
  ] },
];

export const OUTFIT = [
  { title: 'Clothes', controls: [
    pick('set', 'Outfit', [['basics', 'Mix and match'], ['female_elegantsuit01', 'Blouse and skirt'], ['male_casualsuit01', 'Double denim'], ['male_casualsuit03', 'Shirt and jeans'], ['male_casualsuit05', 'Jacket and jeans'], ['male_elegantsuit01', 'Suit'], ['male_worksuit01', 'Overalls']], 'basics', { grid: true }),
    col('tint', 'Outfit tint', '#ffffff', { when: o => o.set !== 'basics', swatches: ['#ffffff', '#c9b8a0', '#a0b4c9', '#b9c9a0', '#c9a0a8', '#8a8a92'] }),
    pick('top', 'Top', [['bra', 'Sports top'], ['tank', 'Tank'], ['tee', 'Tee'], ['long', 'Long sleeve']], 'tank', { when: o => o.set === 'basics' }),
    col('topColor', 'Top colour', '#7a8a78', { when: o => o.set === 'basics', swatches: ['#e8e4dc', '#1c1d21', '#7a8a78', '#b3543f', '#3e5877', '#c9a24a', '#8a5a78'] }),
    pick('bottom', 'Bottoms', [['shorts', 'Shorts'], ['bike', 'Bike shorts'], ['capri', 'Capris'], ['leggings', 'Leggings']], 'shorts', { when: o => o.set === 'basics' }),
    col('bottomColor', 'Bottoms colour', '#2b2d33', { when: o => o.set === 'basics', swatches: ['#2b2d33', '#e8e4dc', '#4a5a6a', '#6a4a3a', '#59684f', '#7a2f3a', '#8a8a92'] }),
  ] },
  { title: 'Footwear', note: 'Shoes come off while you edit feet.', controls: [
    pick('shoes', 'Shoes', [['none', 'Barefoot'], ['shoes01', 'Tan derbies'], ['shoes04', 'Black derbies'], ['shoes03', 'Loafers'], ['shoes02', 'Trail'], ['shoes05', 'White trainers'], ['shoes06', 'Blue trainers']], 'none', { grid: true }),
  ] },
];

// ---- feet -------------------------------------------------------------------------------------
export const TOE_NAMES = ['Big toe', 'Second', 'Middle', 'Fourth', 'Little'];
const swNail = ['#b3202c', '#7a1426', '#e0457a', '#f2a7b5', '#f3e3da', '#ffffff', '#111114', '#2f3f8f', '#5bb0c0', '#3f7a55', '#8a6ad0', '#e88a3a', '#f0cf5a', '#c9a24a', '#b8bcc4'];

export const FOOT_SHAPE = [
  { title: 'Proportions', controls: [
    bi('length', 'Foot length', { readout: 'footLength' }), bi('width', 'Overall width'), bi('ballWidth', 'Ball width'), bi('midWidth', 'Midfoot width'), bi('heelWidth', 'Heel width'),
    bi('flesh', 'Fullness', { ends: ['Bony', 'Plump'] }), bi('curve', 'Inward curve', { ends: ['Straight', 'Curved'] }),
  ] },
  { title: 'Arch and instep', controls: [
    sl('arch', 'Arch height', -1, 1, .15, { ends: ['Flat', 'High'], readout: 'arch' }), bi('instep', 'Instep height'),
  ] },
  { title: 'Ball and heel', controls: [
    un('ballPad', 'Ball padding', .5), un('heelPad', 'Heel padding', .3), sl('heelRound', 'Heel curve', -1, 1, .15, { ends: ['Flat', 'Round'] }),
    un('bunion', 'Bunion'), un('bunionette', 'Little-toe bunion'),
  ] },
  { title: 'Ankle', controls: [
    bi('ankleWidth', 'Ankle thickness'), un('malleolusIn', 'Inner ankle bone', .45), un('malleolusOut', 'Outer ankle bone', .5), un('achilles', 'Achilles definition', .4),
    un('tendons', 'Tendons', .22),
  ] },
];

export const FOOT_TYPES = {
  egyptian: ['Egyptian', 'Toes step down from the big toe', [0, -.07, -.10, -.12, -.12]],
  greek: ['Greek', 'Second toe longest', [-.03, .13, .03, -.05, -.1]],
  roman: ['Roman', 'First three toes level', [-.04, .03, .10, .02, -.06]],
  germanic: ['Germanic', 'Big toe long, the rest level', [.1, -.05, .04, .16, .26]],
  celtic: ['Celtic', 'Long second toe, short little toe', [-.03, .17, -.02, -.12, -.28]],
};

export const TOE = [
  sl('length', 'Length', -.4, .6, 0, { fmt: 'pct' }), sl('width', 'Width', -.35, .5, 0, { fmt: 'pct' }), sl('height', 'Thickness', -.35, .5, 0, { fmt: 'pct' }),
  sl('curl', 'Resting curl', -.6, 1, .22, { ends: ['Flexed up', 'Hammer'] }), bi('lift', 'Lift', { ends: ['Down', 'Up'] }), bi('splay', 'Angle', { ends: ['Inward', 'Outward'] }), bi('twist', 'Rotation'),
  sl('tip', 'Tip shape', -1, 1.2, .2, { ends: ['Tapered', 'Bulbous'] }), un('pad', 'Toe pad', .5), un('knuckle', 'Knuckles', .4),
];
export const TOE_GROUP = [
  bi('fan', 'Fan', { ends: ['Together', 'Splayed'] }), un('gap', 'Gap between toes', .04), bi('web', 'Webbing', { ends: ['Webbed', 'Deep clefts'] }),
];

export const NAIL_CONTROLS = [
  { title: 'Shape', controls: [
    pick('shape', 'Tip shape', [['round', 'Round'], ['squoval', 'Squoval'], ['square', 'Square'], ['almond', 'Almond'], ['coffin', 'Coffin'], ['pointed', 'Pointed']], 'squoval', { icons: 'nail' }),
    sl('length', 'Free edge', 0, 16, .9, { unit: 'mm', step: .1, curve: 2 }), bi('width', 'Width'), sl('bed', 'Nail bed length', -1, 1, .1),
    sl('curve', 'Side-to-side curve', -1, 1, 0, { ends: ['Flat', 'C-curve'] }), sl('droop', 'Lengthwise curve', -.4, 1, .25, { ends: ['Up', 'Down'] }),
    un('thickness', 'Thickness', .08), un('lift', 'Lift off bed'), un('folds', 'Skin folds', .35),
  ] },
  { title: 'Polish', controls: [
    pick('finish', 'Finish', [['none', 'Bare'], ['cream', 'Cream'], ['gel', 'Gel'], ['matte', 'Matte'], ['jelly', 'Jelly'], ['shimmer', 'Shimmer'], ['glitter', 'Glitter'], ['chrome', 'Chrome'], ['holo', 'Holo']], 'none', { grid: true }),
    col('color', 'Colour', '#b3202c', { when: n => n.finish !== 'none', swatches: swNail }),
    pick('art', 'Design', [['solid', 'Solid'], ['french', 'French tip'], ['ombre', 'Ombre'], ['moon', 'Half moon'], ['stripes', 'Stripes'], ['dots', 'Dots'], ['checker', 'Checker'], ['marble', 'Marble']], 'solid', { grid: true, when: n => n.finish !== 'none' }),
    col('accent', 'Accent', '#ffffff', { when: n => n.finish !== 'none' && n.art !== 'solid', swatches: swNail }),
    un('chips', 'Chipping', 0, { when: n => n.finish !== 'none' }), sl('grow', 'Grown out', 0, 1, .03, { when: n => n.finish !== 'none' }),
  ] },
  { title: 'Natural nail', controls: [
    un('pink', 'Bed colour', .5, { ends: ['Pale', 'Pink'] }), un('lunula', 'Lunula', .4), un('white', 'White tip', .6), un('gloss', 'Buffed shine', .4),
    un('ridges', 'Ridges', .12), un('yellow', 'Yellowing'), un('spots', 'White spots'), un('cuticle', 'Cuticle growth', .2), un('grime', 'Dirt under nail'),
  ] },
];

export const FOOT_SKIN = [
  { title: 'Calluses', controls: [
    un('callus_heel', 'Heel', .15), un('callus_ball', 'Ball of foot', .12), un('callus_outer', 'Outer edge', .08), un('callus_bigToe', 'Big toe', .12), un('callus_tips', 'Toe tips', .05), un('callus_tops', 'Toe tops (corns)', 0),
    un('callusBuild', 'Build-up', .3), un('callusTone', 'Yellowing', .4), un('callusRough', 'Roughness', .4), un('cracks', 'Heel cracks', 0), un('peel', 'Peeling', 0),
  ] },
  { title: 'Lines and texture', controls: [
    un('soleLines', 'Sole creases', .45), un('prints', 'Print ridges', .5), un('knuckleLines', 'Knuckle creases', .5), un('dry', 'Dryness', .12), un('sweat', 'Moisture', 0),
  ] },
  { title: 'Colour', controls: [
    un('solePale', 'Sole contrast', .5), un('toePink', 'Toe flush', .45), un('heelPink', 'Heel flush', .4), un('ballPink', 'Ball flush', .4), un('veins', 'Veins', .3), un('veinColor', 'Vein colour', .4, { ends: ['Faint', 'Blue'] }),
  ] },
  { title: 'Marks', controls: [
    pick('tan', 'Tan lines', [['none', 'None'], ['flipflop', 'Flip-flop'], ['sandal', 'Sandal'], ['sock', 'Ankle sock'], ['ballet', 'Flat shoe']], 'none', { grid: true }), un('tanAmt', 'Tan strength', .5, { when: f => f.tan !== 'none' }),
    un('dirt', 'Dirty soles', 0), un('dust', 'Dust', 0), un('hair', 'Toe hair', 0), un('hairFoot', 'Foot hair', 0), col('hairColor', 'Hair colour', '#2a1c14', { when: f => f.hair > 0 || f.hairFoot > 0, swatches: ['#0f0c0a', '#2a1c14', '#6b4a30', '#a8804a', '#b9b4ae'] }),
  ] },
  { title: 'Ink', controls: [
    pick('ink', 'Tattoo', [['none', 'None'], ['band', 'Ankle bands'], ['vine', 'Vine'], ['mandala', 'Mandala'], ['henna', 'Henna'], ['dots', 'Dotwork']], 'none', { grid: true }),
    col('inkColor', 'Ink colour', '#1c2430', { when: f => f.ink !== 'none', swatches: ['#1c2430', '#5a2414', '#7a1f2a', '#1f4a3a', '#2f3f8f'] }), un('inkFade', 'Fading', .25, { when: f => f.ink !== 'none' }),
  ] },
];

const metals = [['gold', 'Gold'], ['rose', 'Rose gold'], ['silver', 'Silver'], ['black', 'Black']];
export const FOOT_JEWELRY = [
  { title: 'Anklet', controls: [
    pick('anklet', 'Style', [['none', 'None'], ['chain', 'Fine chain'], ['beads', 'Beads'], ['cord', 'Braided cord'], ['cuff', 'Cuff']], 'none', { grid: true }),
    pick('ankletMetal', 'Metal', metals, 'gold', { when: j => ['chain', 'cuff'].includes(j.anklet) }), col('ankletColor', 'Colour', '#2f7f86', { when: j => ['beads', 'cord'].includes(j.anklet), swatches: ['#2f7f86', '#b3543f', '#c9a24a', '#1c1d21', '#e8e4dc', '#7a4a8a'] }),
    sl('ankletPos', 'Height', 0, 1, .35, { when: j => j.anklet !== 'none' }),
  ] },
  { title: 'Toe rings', controls: [
    { id: 'rings', label: 'Rings on', type: 'toes', def: [0, 0, 0, 0, 0] },
    pick('ringStyle', 'Style', [['band', 'Band'], ['double', 'Double'], ['stone', 'Stone']], 'band'), pick('ringMetal', 'Metal', metals, 'gold'),
  ] },
];

export const FOOT_POSE = [
  { title: 'Toes', controls: [
    sl('spread', 'Spread', -.4, 1, 0, { ends: ['Pinch', 'Spread'] }), sl('curl', 'Curl', -1, 1, 0, { ends: ['Lift', 'Scrunch'] }), sl('big', 'Big toe', -1, 1, 0, { ends: ['Down', 'Up'] }),
  ] },
  { title: 'Ankle', controls: [
    sl('point', 'Point and flex', -1, 1, 0, { ends: ['Flex', 'Point'] }), sl('roll', 'Roll', -1, 1, 0, { ends: ['In', 'Out'] }), sl('turn', 'Turn', -1, 1, 0, { ends: ['In', 'Out'] }),
  ] },
];

export const SCENE = [
  { title: 'Studio', controls: [
    pick('light', 'Lighting', [['studio', 'Studio'], ['window', 'Window'], ['golden', 'Golden hour'], ['dramatic', 'Dramatic'], ['clinical', 'Clinical']], 'studio', { grid: true }),
    sl('lightAngle', 'Light direction', -180, 180, 0, { unit: '°', step: 1 }), sl('exposure', 'Exposure', -1.5, 1.5, 0, { unit: 'EV', step: .05 }),
    col('backdrop', 'Backdrop', '#4a4846', { swatches: ['#4a4846', '#8a857e', '#c8bfb2', '#2a2c31', '#5a6a72', '#7a5a50', '#56604f'] }), un('dof', 'Depth of field', .0),
  ] },
  { title: 'Body pose', controls: [
    pick('pose', 'Pose', [['relaxed', 'Relaxed'], ['contrapposto', 'Hip shift'], ['hips', 'Hands on hips'], ['tiptoe', 'Tiptoe'], ['seated', 'Seated'], ['apose', 'Neutral']], 'relaxed', { grid: true }),
    tog('breathe', 'Breathing', true),
  ] },
];

// ---- defaults ---------------------------------------------------------------------------------
const defaults = groups => Object.fromEntries(groups.flatMap(g => g.controls).map(c => [c.id, structuredClone(c.def)]));
const flat = (list) => Object.fromEntries(list.map(c => [c.id, c.def]));

export function newFoot() {
  const toes = TOE_NAMES.map((_, i) => ({ ...flat(TOE), length: FOOT_TYPES.egyptian[2][i], curl: [.06, .34, .42, .5, .56][i], lift: [.0, .02, 0, 0, 0][i] }));
  return {
    type: 'egyptian',
    shape: { ...defaults(FOOT_SHAPE), ...flat(TOE_GROUP) }, toes,
    nails: TOE_NAMES.map((_, i) => ({ ...defaults(NAIL_CONTROLS), length: [1.1, .8, .8, .7, .6][i] })),
    skin: defaults(FOOT_SKIN), jewelry: defaults(FOOT_JEWELRY), pose: defaults(FOOT_POSE),
  };
}

export function newCharacter() {
  const look = {};
  for (const g of LOOK) Object.assign(look[g.scope] ??= {}, defaults([g]));
  return {
    format: 'footnote', version: 1, name: 'Untitled',
    body: defaults(BODY), face: defaults(FACE), ...look, skin: defaults(SKIN), hair: defaults(HAIR), outfit: defaults(OUTFIT),
    feet: { linked: true, L: newFoot(), R: newFoot() }, scene: defaults(SCENE),
  };
}

const rules = groups => Object.fromEntries(groups.flatMap(g => g.controls).map(c => [c.id, c]));
/** A value fit for its control, or the fallback: sliders are clamped, choices must exist, colours must parse. */
function fit(c, v, fallback) {
  if (c.type === 'slider') return typeof v === 'number' && Number.isFinite(v) ? Math.min(c.max, Math.max(c.min, v)) : fallback;
  if (c.type === 'choice') return c.options.some(o => o[0] === v) ? v : fallback;
  if (c.type === 'color') return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
  if (c.type === 'toggle') return typeof v === 'boolean' ? v : fallback;
  return Array.isArray(fallback) ? fallback.map((f, i) => (v?.[i] ? 1 : 0)) : fallback;
}
const fill = (groups, base, data) => { const r = rules(groups); return Object.fromEntries(Object.keys(base).map(k => [k, r[k] ? fit(r[k], data?.[k], base[k]) : base[k]])); };

/** Complete an older, hand-edited or damaged file: whatever is missing or impossible takes its default. */
export function upgrade(data) {
  const base = newCharacter(), d = data && typeof data === 'object' ? data : {};
  const foot = (b, f) => ({
    type: FOOT_TYPES[f?.type] ? f.type : b.type,
    shape: fill([...FOOT_SHAPE, { controls: TOE_GROUP }], b.shape, f?.shape), toes: b.toes.map((t, i) => fill([{ controls: TOE }], t, f?.toes?.[i])), nails: b.nails.map((n, i) => fill(NAIL_CONTROLS, n, f?.nails?.[i])),
    skin: fill(FOOT_SKIN, b.skin, f?.skin), jewelry: fill(FOOT_JEWELRY, b.jewelry, f?.jewelry), pose: fill(FOOT_POSE, b.pose, f?.pose),
  });
  const L = d.feet?.L ?? d.feet?.R, R = d.feet?.R ?? L;
  return {
    format: 'footnote', version: 1, name: typeof d.name === 'string' && d.name.trim() ? d.name.slice(0, 40) : base.name,
    body: fill(BODY, base.body, d.body), face: fill(FACE, base.face, d.face), eyes: fill(LOOK, base.eyes, d.eyes), skin: fill(SKIN, base.skin, d.skin),
    hair: fill(HAIR, base.hair, d.hair), outfit: fill(OUTFIT, base.outfit, d.outfit),
    feet: { linked: d.feet?.linked !== false, L: foot(base.feet.L, L), R: foot(base.feet.R, R) }, scene: fill(SCENE, base.scene, d.scene),
  };
}
