'use strict';

const {effects, byId, createDraft, MAX_EFFECTS} = require('./lite.cjs');
const camera = require('./camera-fx.cjs');
const {post} = require('./layer-stages.cjs');

const visualStages = new Map([
  ['speed', {order: 0, stage: 'visual-base'}],
  ['fb', {order: 1, stage: 'visual-feedback'}],
  ...post.map(({id, index, control}) => [control, {order: index + 2, stage: id}]),
]);

function shuffleChain(look, count, {random = Math.random, previous} = {}) {
  const saved = new Map(look.effects.map(row => [row.id, row]));
  const parameters = new Map(look.effects.map(row => [byId.get(row.id).param, row.id]));
  const pool = effects.filter(effect => effect.source === look.source &&
    (!effect.param || !parameters.has(effect.param) || saved.has(effect.id)));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  if (previous && pool[0]?.id === previous && pool.length > 1) pool.push(pool.shift());

  let room = MAX_EFFECTS - saved.size;
  let temporal = false;
  const selected = [];
  const used = new Set();
  for (const effect of pool) {
    if (selected.length >= count) break;
    if ((effect.param && used.has(effect.param)) || (!saved.has(effect.id) && !room)) continue;
    const usesHistory = camera.byId[effect.effect]?.temporal;
    if (usesHistory && temporal) continue;
    temporal ||= !!usesHistory;
    if (effect.param) used.add(effect.param);
    if (!saved.has(effect.id)) room--;
    const row = saved.get(effect.id);
    selected.push(row?.strength > 0 ? {...row, enabled: true} : createDraft(effect));
  }
  const active = new Set(selected.map(row => row.id));
  return {...look, effects: [...selected, ...look.effects.filter(row => !active.has(row.id))
    .map(row => ({...row, enabled: false}))]};
}

function chainStages(look) {
  const cameraSource = look.source === 'camera';
  const cards = look.effects.filter(row => row.enabled && row.strength > 0).map(row => {
    const effect = byId.get(row.id);
    return {key: row.id, name: effect.name, description: effect.param === 'speed'
      ? 'Changes the animation speed at the source.' : effect.description,
    ...(cameraSource ? {stage: 'fx-lite-' + effect.effect} : visualStages.get(effect.param))};
  });
  if (!cameraSource) cards.sort((a, b) => a.order - b.order);
  return [
    {key: 'input', name: cameraSource ? 'Raw camera' : 'Visual source',
      description: 'The picture entering the chain.', stage: cameraSource ? 'camera-raw' : 'visual-base'},
    ...cards,
    {key: 'output', name: 'Final output', description: 'The picture after every active effect.'},
  ];
}

module.exports = {chainStages, shuffleChain};
