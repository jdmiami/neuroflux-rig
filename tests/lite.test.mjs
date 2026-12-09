import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {normalizeLook} = require('../lib/lite.cjs');

test('Lite keeps valid effects for its source and bounds values', () => {
  assert.deepEqual(normalizeLook({
    source: 'visual', mode: 99, palette: -2,
    effects: [
      {id: 'cam-bloom'}, {id: 'power'}, {id: 'mono', strength: 8},
      {id: 'saturation'}, {id: 'mirror', count: 100, enabled: false}, {id: 'mirror'},
    ],
  }), {
    source: 'visual', mode: 8, palette: 0,
    effects: [{id: 'mono', enabled: true, strength: 1},
      {id: 'mirror', enabled: false, strength: 0.55, count: 16}],
  });
});

test('Lite requests Gemini 4 Hydrogen first and labels a validated Flash fallback', async t => {
  process.env.GEMINI_API_KEY = 'mock-neuroflux-lite-test-key';
  delete process.env.GEMINI_LITE_MODEL;
  delete process.env.GEMINI_GUIDE_MODEL;
  const handler = require('../api/ai.js');
  const models = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const model = /models\/(.*):generateContent/.exec(url)[1];
    models.push(model);
    const body = JSON.parse(options.body);
    assert.match(body.systemInstruction.parts[0].text, /cam-bloom/);
    assert.equal(JSON.parse(body.contents[0].parts[0].text).request, 'A more dreamy camera');
    if (model !== 'gemini-3.5-flash') return new Response('{}', {status: 404});
    const look = {source: 'camera', effects: [{id: 'cam-bloom', strength: 0.4}, {id: 'glow'}],
      say: 'A soft halo around bright areas.'};
    return Response.json({candidates: [{content: {parts: [{text: JSON.stringify(look)}]}}]});
  });

  let data;
  const response = {setHeader() {}, end(body) { data = JSON.parse(body); }};
  await handler({method: 'POST', url: '/api/ai?action=lite', headers: {},
    body: {prompt: 'A more dreamy camera', look: {source: 'camera'}}}, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(models, ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash']);
  assert.equal(data.model, 'gemini-3.5-flash');
  assert.equal(data.fallback, true);
  assert.deepEqual(data.look.effects, [{id: 'cam-bloom', enabled: true, strength: 0.4}]);
});
