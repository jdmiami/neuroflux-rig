'use strict';

const cameraFX = require('./camera-fx.cjs');

const visual = [
  ['glow', 'Glow', 'A soft halo around bright areas.', 'bloom', 0, 1.35],
  ['trails', 'Trails', 'Let motion leave a fading trace.', 'fb', 0, 0.94],
  ['grain', 'Grain', 'Add fine film texture.', 'grain', 0, 0.68],
  ['color-drift', 'Color drift', 'Separate the edges into colors.', 'chroma', 0, 0.85],
  ['scanlines', 'Scanlines', 'Fine horizontal lines like an old screen.', 'scan', 0, 0.85],
  ['mono', 'Black & white', 'Remove color from the picture.', 'sat', 1, 0],
  ['saturation', 'Saturation', 'Make the colors more intense.', 'sat', 1, 2],
  ['contrast', 'Contrast', 'Deepen shadows and brighten highlights.', 'contrast', 1, 2],
  ['vignette', 'Vignette', 'Darken the edges of the picture.', 'vig', 0, 1.35],
  ['pixel', 'Pixelate', 'Turn fine detail into blocks.', 'pixel', 0, 0.65],
  ['mirror', 'Kaleidoscope', 'Fold the picture into repeating wedges.', 'mirror', 0, 15, 'Splits'],
  ['swirl', 'Swirl', 'Twist the picture around its center.', 'swirl', 0, 0.9],
  ['ripple', 'Ripple', 'Bend the picture in waves.', 'ripple', 0, 0.85],
  ['slow', 'Slow motion', 'Ease the tempo of the live visual.', 'speed', 1, 0.08],
  ['glitch', 'Glitch', 'Tear and offset the picture.', 'glitch', 0, 0.8],
].map(([id, name, description, param, neutral, max, detail]) => ({
  id, name, description, source: 'visual', param, neutral, max, detail,
}));

const cameraNames = {
  bloom: 'Glow', 'rgb-separation': 'Color drift', monochrome: 'Black & white',
  'camera-trails': 'Trails', 'temperature-tint': 'Warmth', 'sliding-tiles': 'Sliding tiles',
};

const camera = cameraFX.effects.filter(effect => !effect.requirements.length)
  .map(effect => ({
    id: 'cam-' + effect.id,
    source: 'camera',
    name: cameraNames[effect.id] || effect.name,
    description: effect.description.replace(/^Camera-only /, ''),
    effect: effect.id,
    detail: ['mirror', 'clone', 'tunnel', 'puzzle', 'geometry'].includes(effect.family)
      ? effect.id === 'kaleidoscope' ? 'Splits' : 'Count' : null,
    animate: effect.id === 'sliding-tiles' || effect.id === 'rotating-kaleidoscope',
  }));

const effects = [...visual, ...camera];
const byId = new Map(effects.map(effect => [effect.id, effect]));
const MAX_EFFECTS = 12;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function createDraft(effect) {
  return {id: effect.id, enabled: true, strength: effect.detail && effect.source === 'visual' ? 1 : 0.55,
    ...(effect.detail && {count: 6})};
}

function normalizeLook(raw, backup = {}) {
  const source = ['camera', 'visual'].includes(raw?.source) ? raw.source : backup.source || 'visual';
  const integer = (key, highest, fallback) => Number.isInteger(raw?.[key])
    ? clamp(raw[key], 0, highest) : backup[key] ?? fallback;
  const rows = Array.isArray(raw?.effects) ? raw.effects : [];
  const seen = new Set();
  const params = new Set();
  const selected = [];
  for (const row of rows) {
    const effect = byId.get(row?.id);
    if (!effect || effect.source !== source || seen.has(effect.id) ||
        (effect.param && params.has(effect.param)) || selected.length >= MAX_EFFECTS) continue;
    seen.add(effect.id);
    if (effect.param) params.add(effect.param);
    selected.push({
      id: effect.id,
      enabled: row.enabled !== false,
      strength: Number.isFinite(row.strength) ? clamp(row.strength, 0, 1) : 0.55,
      ...(effect.detail && { count: Number.isFinite(row.count) ? clamp(Math.round(row.count), 1, 16) : 6 }),
    });
  }
  return {source, mode: integer('mode', 8, 3), palette: integer('palette', 5, 4), effects: selected};
}

const presets = [
  {name: 'Dreamy VHS', source: 'camera', blurb: 'Soft glow, fine grain, and a little color drift.',
    effects: [{id: 'cam-bloom', strength: 0.55}, {id: 'cam-grain', strength: 0.26}, {id: 'cam-rgb-separation', strength: 0.23}]},
  {name: 'Slow color waves', source: 'visual', mode: 3, palette: 3, blurb: 'Cool colors, slow motion, and soft trails.',
    effects: [{id: 'slow', strength: 0.77}, {id: 'trails', strength: 0.68}, {id: 'glow', strength: 0.4}]},
];

module.exports = {effects, byId, presets, normalizeLook, createDraft, MAX_EFFECTS};
