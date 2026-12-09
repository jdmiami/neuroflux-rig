import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const finder = require('../lib/effect-finder.cjs');
const available = {visual: ['glow', 'trails', 'grain', 'ripple', 'cam-bloom'], camera: ['cam-bloom', 'cam-grain']};

test('Recommendations are restricted to available effects and the selected complexity', () => {
  const input = finder.readRequest({mode: 'search', source: 'visual', query: 'nostalgic', available});
  const reply = finder.validateReply({kind: 'matches', source: 'visual', complexity: 'simple',
    ids: ['cam-bloom', 'fake', 'glow', 'glow', 'trails', 'grain', 'ripple']}, input);
  assert.deepEqual(reply.ids, ['glow', 'trails', 'grain']);
  assert.equal(finder.validateReply({kind: 'matches', source: 'camera', ids: ['glow']}, input), null);
  assert.equal(finder.readRequest({mode: 'search', source: 'visual', query: ' ', available}), null);
});

test('The wizard rejects repeated questions and must return matches after four answers', () => {
  const turn = {topic: 'look', kind: 'custom', question: 'What should it look like?', answer: 'Moonlight on a lake'};
  const input = finder.readRequest({mode: 'wizard', source: 'visual', available, answers: [turn]});
  const question = {kind: 'question', topic: 'look', question: turn.question, choices: ['Soft', 'Sharp']};
  assert.equal(finder.validateReply(question, input), null);
  const final = finder.readRequest({mode: 'wizard', source: 'visual', available, answers: Array(4).fill(turn)});
  assert.equal(finder.responseSchema(final).properties.kind.enum[0], 'matches');
  assert.equal(finder.validateReply({...question, question: 'Do you want more controls?'}, final), null);
});

test('The gateway submits the Hydrogen schema and includes custom answers for follow-up', async t => {
  process.env.GEMINI_API_KEY = 'mock-neuroflux-finder-test-key';
  delete process.env.GEMINI_LITE_MODEL;
  const handler = require('../api/ai.js');
  const question = {kind: 'question', topic: 'complexity', question: 'How much control do you want over the ripples?',
    choices: ['Just a few switches', 'More fine tuning']};
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /gemini-4-hydrogen:generateContent$/);
    const payload = JSON.parse(options.body);
    assert.ok(payload.generationConfig.responseJsonSchema.anyOf);
    const input = JSON.parse(payload.contents[0].parts[0].text);
    assert.equal(input.answers[0].kind, 'custom');
    assert.equal(input.answers[0].answer, 'Water ripples like liquid glass');
    assert.ok(input.available.visual.some(effect => effect.id === 'ripple'));
    return Response.json({candidates: [{content: {parts: [{text: JSON.stringify(question)}]}}]});
  });
  let data;
  const response = {setHeader() {}, end(body) { data = JSON.parse(body); }};
  await handler({method: 'POST', url: '/api/ai?action=effect-finder', headers: {}, body: {
    mode: 'wizard', source: 'visual', available, answers: [
      {topic: 'look', kind: 'custom', question: 'What look do you want?', answer: 'Water ripples like liquid glass'},
    ],
  }}, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(data, {ok: true, ...question, model: 'gemini-4-hydrogen', fallback: false});
});
