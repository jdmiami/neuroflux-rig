import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {chainStages, shuffleChain} = require('../lib/lite-chain.cjs');
const {byId, effects, normalizeLook, MAX_EFFECTS} = require('../lib/lite.cjs');

test('Shuffle preserves unlocked rows and their values without exceeding the menu cap', () => {
  const visual = effects.filter(effect => effect.source === 'visual');
  const look = normalizeLook({source: 'visual', effects: visual.map(effect => ({id: effect.id, strength: 0.25}))});
  const shuffled = shuffleChain(look, 6);
  assert.equal(shuffled.effects.length, MAX_EFFECTS);
  assert.deepEqual(new Set(shuffled.effects.map(row => row.id)), new Set(look.effects.map(row => row.id)));
  assert.equal(shuffled.effects.filter(row => row.enabled).length, 6);
  assert.ok(shuffled.effects.every(row => row.strength === 0.25));
  assert.ok(look.effects.every(row => row.enabled));
});

test('Visual cards follow render order and camera cards follow stack order', () => {
  const visual = normalizeLook({source: 'visual', effects: ['grain', 'glow', 'slow', 'ripple', 'trails'].map(id => ({id}))});
  assert.deepEqual(chainStages(visual).map(card => card.key),
    ['input', 'slow', 'trails', 'ripple', 'glow', 'grain', 'output']);
  const camera = normalizeLook({source: 'camera', effects: [{id: 'cam-grain'}, {id: 'cam-bloom'}, {id: 'cam-swirl', enabled: false}]});
  assert.deepEqual(chainStages(camera).map(card => card.stage), ['camera-raw', 'fx-lite-grain', 'fx-lite-bloom', undefined]);
  const shuffled = shuffleChain(camera, 4, {random: () => 0.4});
  assert.equal(shuffled.effects.filter(row => row.enabled).length, 4);
  assert.ok(shuffled.effects.every(row => byId.get(row.id).source === 'camera'));
});
