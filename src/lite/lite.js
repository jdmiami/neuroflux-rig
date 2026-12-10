import lite from '../../lib/lite.cjs';
import camera from '../../lib/camera-fx.cjs';
import {CameraRenderer} from '../camera/renderer.js';
import {MotionController} from '../performance/motion.js';
import {holdSliders} from '../performance/hold-slider.js';
import {mountWalkthrough} from './walkthrough.js';
import {mountChain} from './chain.js';

const {effects, byId, presets, normalizeLook, createDraft, MAX_EFFECTS} = lite;
const guided = new URLSearchParams(location.search).get('mode') === 'guided';
const storageKey = guided ? 'neuroflux.guided.looks.v1' : 'neuroflux.lite.looks.v1';
const $ = id => document.getElementById(id);
const rig = window.NFXRig;
const motion = window.NFXMotion = new MotionController();
motion.simPlaying = true;

function savedLooks() {
  try { return JSON.parse(localStorage.getItem(storageKey)) || {}; }
  catch { return {}; }
}

const saved = savedLooks();
const looks = {
  visual: normalizeLook({...saved.visual, source: 'visual'}),
  camera: normalizeLook({...saved.camera, source: 'camera'}),
};
let look = saved.source === 'camera' ? looks.camera : looks.visual;
let baseline = null;
let expanded = new Set();
let cameraLive = false;
let cameraRequest = false;
let request = null;

const canvas = $('gl');
$('liteStage').prepend(canvas);
new ResizeObserver(() => rig.takeLayout()).observe($('liteStage'));
rig.takeLayout();

// Keep the engine's native frame path and use only the camera nodes in this look.
const cameraBridge = {
  stack: camera.empty(),
  frame(now) {
    const {video, level, bpm} = rig.cameraSource();
    this.lastFrame = now;
    this.cameraFrame = null;
    if (video?.readyState < 2 || !video || !this.stack.nodes.some(n => !n.bypass && n.wet > 0)) {
      if (this.active) this.renderer.release();
      this.active = false;
      chainControls?.frame(now);
      return;
    }
    try {
      if (this.failedStack === this.stack) return;
      this.renderer ??= new CameraRenderer();
      this.active = true;
      this.cameraFrame = this.renderer.render(video, this.stack, {
        now, clock: motion.clock, held: motion.held, level, bpm, previewStages: chainControls?.cameraStages(now),
      });
    } catch {
      this.failedStack = this.stack;
      say('Camera effects are unavailable on this device. The live feed is still visible.');
    } finally {
      chainControls?.frame(now);
    }
  },
};
window.NFXPerformance = cameraBridge;

function applyLook(rendered = look) {
  const values = Object.fromEntries(effects.filter(effect => effect.source === 'visual')
    .map(effect => [effect.param, effect.neutral]));
  const cameraNodes = [];
  for (const row of rendered.effects) {
    const effect = byId.get(row.id);
    if (effect.source === 'visual' && row.enabled) {
      values[effect.param] = effect.detail
        ? Math.round((row.count - 1) * row.strength)
        : effect.neutral + (effect.max - effect.neutral) * row.strength;
    }
    if (effect.source === 'camera') {
      const node = camera.node(effect.effect, 'fx-lite-' + effect.effect);
      node.bypass = !row.enabled;
      node.wet = row.strength;
      if (row.count != null) node.params.count = row.count;
      if (effect.animate) node.params.autoplay = true;
      if (['exposure', 'contrast', 'saturation', 'temperature-tint'].includes(effect.effect)) node.params.amount = 0.65;
      cameraNodes.push(node);
    }
  }
  cameraBridge.stack = {version: 1, enabled: true, nodes: cameraNodes};
  Object.assign(values, {mode: rendered.mode, pal: rendered.palette, camMix: 1, camEdge: 0, rHigh: 0, fish: 0});
  for (const [id, value] of Object.entries(values)) rig.setParam(id, value, 'silent');
  if (look.source === 'visual' && cameraLive) {
    cameraLive = false;
    void rig.liteCamera(false);
  }
  renderSource();
}

function say(message) {
  $(guided ? 'liteGuidedStatus' : 'liteStatus').textContent = message;
}

function renderSource() {
  const wantsCamera = look.source === 'camera';
  for (const button of document.querySelectorAll('.lite-sources button'))
    button.setAttribute('aria-pressed', String(button.dataset.source === look.source));
  const label = $('liteSourceLabel');
  label.firstElementChild.classList.toggle('is-live', !wantsCamera || cameraLive);
  label.lastChild.textContent = wantsCamera ? (cameraLive ? ' Live camera' : ' Camera off') : ' Live visuals';
  $('liteCameraGate').hidden = !wantsCamera || cameraLive;
}

async function openCamera() {
  if (cameraRequest) return false;
  const button = $('liteCamera');
  cameraRequest = true;
  button.disabled = true;
  $('liteCameraStatus').textContent = 'Waiting for camera access…';
  try {
    const live = await rig.liteCamera(true);
    if (look.source !== 'camera') {
      await rig.liteCamera(false);
      return false;
    }
    cameraLive = live;
    renderSource();
    if (!live) {
      $('liteCameraStatus').textContent = 'Camera unavailable. Check this site’s camera permission and try again.';
      return false;
    }
    rig.cameraSource().video?.srcObject?.getVideoTracks()[0]?.addEventListener('ended', () => {
      cameraLive = false;
      void rig.liteCamera(false);
      renderSource();
      $('liteCameraStatus').textContent = 'The camera disconnected. Tap to reconnect.';
    }, {once: true});
    document.querySelector('[data-source=camera]').focus();
    return true;
  } finally {
    button.disabled = false;
    cameraRequest = false;
  }
}

function remember() {
  if (baseline) return false;
  looks[look.source] = look;
  try {
    localStorage.setItem(storageKey, JSON.stringify({...looks, source: look.source}));
    return true;
  } catch { return false; }
}

function cancelRequest() {
  if (!request) return;
  request.abort();
  request = null;
  $('liteAsk').disabled = false;
  say('');
}

function updateLook(next, {preview = false, retainExpanded = false} = {}) {
  if (preview) baseline ??= look;
  look = normalizeLook(next, look);
  if (!retainExpanded) expanded = new Set();
  remember();
  applyLook();
  renderEffects();
}

function updateRow(id, change) {
  cancelRequest();
  look = {...look, effects: look.effects.map(row => row.id === id ? {...row, ...change} : row)};
  remember();
  applyLook();
}

function slider(name, value, limits, onInput) {
  const label = document.createElement('label');
  const title = document.createElement('span');
  const output = document.createElement('output');
  const input = document.createElement('input');
  title.textContent = name;
  input.type = 'range';
  input.min = limits.min;
  input.max = limits.max;
  input.step = 1;
  input.value = value;
  input.setAttribute('aria-label', name);
  const update = () => {
    output.value = input.value + (limits.max === 100 ? '%' : '');
  };
  input.addEventListener('input', () => {
    update();
    onInput(Number(input.value));
  });
  update();
  label.append(title, output, input);
  return label;
}

function effectSwitch(effect, row, update) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lite-switch';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-label', effect.name);
  button.setAttribute('aria-checked', String(row.enabled));
  button.innerHTML = '<span class="lite-track" aria-hidden="true"></span>';
  button.onclick = () => {
    const enabled = button.getAttribute('aria-checked') !== 'true';
    button.setAttribute('aria-checked', String(enabled));
    update({enabled});
  };
  return button;
}

function effectSliders(effect, row, update) {
  const sliders = [];
  if (!effect.detail || effect.source === 'camera')
    sliders.push(slider('Strength', Math.round(row.strength * 100), {min: 0, max: 100},
      value => update({strength: value / 100})));
  if (effect.detail)
    sliders.push(slider(effect.detail, row.count, {min: 1, max: 16},
      count => update(effect.source === 'visual' ? {count, strength: 1} : {count})));
  return sliders;
}

function effectRow(row) {
  const effect = byId.get(row.id);
  const section = document.createElement('article');
  section.className = 'lite-effect';
  section.dataset.effect = row.id;
  section.innerHTML = `<div class="lite-effect-row">
    <button type="button"><span data-name></span><span class="lite-chevron" aria-hidden="true">⌄</span></button>
  </div><div class="lite-effect-detail"><p></p></div>`;
  const toggleDetail = section.querySelector('button');
  const update = change => updateRow(row.id, change);
  const detail = section.querySelector('.lite-effect-detail');
  const updateExpanded = () => {
    detail.hidden = !expanded.has(row.id);
    toggleDetail.setAttribute('aria-expanded', String(!detail.hidden));
  };
  detail.id = 'lite-detail-' + row.id;
  toggleDetail.setAttribute('aria-controls', detail.id);
  section.querySelector('[data-name]').textContent = effect.name;
  detail.firstElementChild.textContent = effect.description;
  section.querySelector('.lite-effect-row').append(effectSwitch(effect, row, update));
  toggleDetail.onclick = () => {
    if (expanded.has(row.id)) expanded.delete(row.id);
    else expanded.add(row.id);
    updateExpanded();
  };
  detail.append(...effectSliders(effect, row, update));
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'lite-text-button';
  remove.textContent = guided ? 'Remove from menu' : 'Remove effect';
  remove.onclick = () => {
    cancelRequest();
    expanded.delete(row.id);
    updateLook({...look, effects: look.effects.filter(item => item.id !== row.id)}, {retainExpanded: true});
    if (guided) {
      say(effect.name + ' removed from your menu.');
      $('liteUnlock').focus();
    } else $('liteLibrary').querySelector('summary').focus();
  };
  detail.append(remove);
  updateExpanded();
  return section;
}

function availableEffects(target = look) {
  if (target.effects.length >= MAX_EFFECTS) return [];
  return effects.filter(effect => effect.source === target.source && !target.effects.some(row =>
    row.id === effect.id || (effect.param && byId.get(row.id).param === effect.param)));
}

function renderEffects() {
  const available = availableEffects();
  $('liteEffects').replaceChildren(...look.effects.map(effectRow));
  $('liteReset').hidden = guided || look.effects.length === 0;
  $('liteEmpty').hidden = look.effects.length > 0;
  if (guided) {
    $('liteUnlock').hidden = !available.length && !availableEffects(looks[look.source === 'visual' ? 'camera' : 'visual']).length;
    $('liteLibrary').hidden = true;
    return;
  }
  $('liteReview').hidden = !baseline;
  const select = $('liteEffectSelect');
  const previous = select.value;
  select.replaceChildren(...available.map(effect => new Option(effect.name, effect.id)));
  if (available.some(effect => effect.id === previous)) select.value = previous;
  $('liteLibrary').hidden = !available.length;
}

async function ask(event) {
  event.preventDefault();
  const prompt = $('litePrompt').value.trim();
  if (!prompt) return;
  cancelRequest();
  const controller = new AbortController();
  request = controller;
  $('liteAsk').disabled = true;
  say('Building your look…');
  try {
    const response = await fetch('/api/ai?action=lite', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({prompt, look}),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(55000)]),
    });
    const result = await response.json();
    if (!response.ok || !result.ok || !result.look) throw Error('Unavailable');
    if (request !== controller) return;
    updateLook(result.look, {preview: true, retainExpanded: look.source === result.look.source});
    if ($('litePrompt').value.trim() === prompt) $('litePrompt').value = '';
    const attribution = result.model ? (result.fallback ? 'Flash fallback · ' : '') + result.model : '';
    say([result.say, attribution].filter(Boolean).join(' · '));
  } catch {
    if (request === controller) say('AI is unavailable right now. Try a starting look or add an effect.');
  } finally {
    if (request === controller) {
      request = null;
      $('liteAsk').disabled = false;
    }
  }
}

function switchSource(source) {
  chainControls?.discard({restore: false});
  cancelRequest();
  $('liteCameraStatus').textContent = '';
  updateLook(looks[source]);
  say('');
}

const chainControls = guided ? mountChain({
  getLook: () => look,
  preview: applyLook,
  keep: value => {
    updateLook(value, {retainExpanded: true});
    say('Chain kept.');
  },
  rig,
  cameraFrame: stage => {
    if (stage === 'camera-raw') return rig.cameraSource().video;
    if (stage) return cameraBridge.renderer?.previews.get(stage);
    return cameraBridge.cameraFrame || (!cameraBridge.stack.nodes.some(node => !node.bypass && node.wet) && rig.cameraSource().video);
  },
  clearCameraFrames: () => cameraBridge.renderer?.clearPreviews(),
  enableCamera: openCamera,
  makeSwitch: effectSwitch,
  makeSliders: effectSliders,
}) : null;

const walkthrough = guided ? mountWalkthrough({
  rail: $('liteEffectsTitle').closest('section'),
  createDraft,
  makeSwitch: effectSwitch,
  makeSliders: effectSliders,
  getContext: () => ({
    source: look.source,
    available: {visual: availableEffects(looks.visual), camera: availableEffects(looks.camera)},
  }),
  selectSource: switchSource,
  preview: row => applyLook(row ? {...look, effects: [...look.effects, row]} : look),
  unlock: (row, {focus}) => {
    updateLook({...look, effects: [...look.effects, row]}, {retainExpanded: true});
    say(byId.get(row.id).name + ' unlocked.');
    if (focus) $('liteEffects').lastElementChild?.querySelector('button').focus();
  },
}) : null;

if (guided) {
  document.title = 'Neuroflux Guided';
  $('nfxLite').classList.add('lite-guided');
  const brand = document.querySelector('.lite-brand');
  brand.querySelector('em').textContent = 'Guided';
  brand.setAttribute('aria-label', 'Neuroflux Guided, back to cover');
  document.querySelector('.lite-workbench').setAttribute('aria-label', 'Your guided effects menu');
  $('liteEffectsTitle').textContent = 'Your menu';
  $('liteEmpty').textContent = 'The effects you unlock appear here.';
  $('liteGuidedStatus').hidden = false;
  $('liteUnlock').onclick = () => {
    say('');
    walkthrough.open();
  };
} else {
  document.querySelector('.lite-assistant').hidden = false;
  $('litePromptForm').addEventListener('submit', ask);
  for (const preset of presets) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = preset.name;
    button.onclick = () => {
      cancelRequest();
      updateLook(preset, {preview: true});
      say(preset.blurb);
    };
    $('litePresets').append(button);
  }
}
$('liteCamera').addEventListener('click', openCamera);
for (const button of document.querySelectorAll('.lite-sources button')) {
  button.onclick = () => {
    if (look.source === button.dataset.source) return;
    const wasGuiding = walkthrough?.active;
    walkthrough?.close({restoreFocus: false});
    switchSource(button.dataset.source);
    if (wasGuiding) walkthrough.open();
  };
}

$('liteAddForm').onsubmit = event => {
  event.preventDefault();
  const id = $('liteEffectSelect').value;
  if (!byId.has(id) || look.effects.length >= MAX_EFFECTS) return;
  cancelRequest();
  updateLook({...look, effects: [...look.effects, createDraft(byId.get(id))]},
    {retainExpanded: true});
  $('liteLibrary').open = false;
  $('liteEffects').lastElementChild?.querySelector('button').focus();
};

$('liteReset').onclick = () => {
  cancelRequest();
  updateLook({...look, effects: []}, {preview: true});
  say('Effects cleared in the preview.');
  $('liteKeep').focus();
};

$('liteKeep').onclick = () => {
  cancelRequest();
  baseline = null;
  const savedOnDevice = remember();
  renderEffects();
  say(savedOnDevice ? 'Look kept on this device.' : 'Look kept for this session.');
  $('litePrompt').focus();
};

$('liteUndo').onclick = () => {
  cancelRequest();
  const previous = baseline;
  baseline = null;
  updateLook(previous);
  say('Previous look restored.');
  $('litePrompt').focus();
};

applyLook();
renderEffects();
holdSliders($('nfxLite'));
window.addEventListener('pagehide', () => {
  if (!cameraLive && !cameraRequest) return;
  cameraLive = false;
  void rig.liteCamera(false);
  renderSource();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', {updateViaCache: 'none'}).catch(() => {});
