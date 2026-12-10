import chain from '../../lib/lite-chain.cjs';
import lite from '../../lib/lite.cjs';
import {holdCompare} from './hold-compare.js';

const {chainStages, auditionTakes} = chain;
const {byId} = lite;
const $ = id => document.getElementById(id);
const INTERVAL = 120;

function drawCard(canvas, source, mirror) {
  const width = source.videoWidth || source.width;
  const height = source.videoHeight || source.height;
  if (!width || !height) return;
  const ctx = canvas.getContext('2d');
  const scale = Math.max(canvas.width / width, canvas.height / height);
  const w = width * scale;
  const h = height * scale;
  ctx.save();
  if (mirror) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  ctx.restore();
  canvas.dataset.live = 'true';
}

export function mountChain({getLook, preview, keep, rig, cameraFrame, clearCameraFrames, enableCamera, makeSwitch, makeSliders}) {
  const actions = $('liteChainActions');
  const review = $('liteShufflePreview');
  const rail = review.closest('.lite-effect-rail');
  const layerButton = $('liteLayerOpen');
  const view = $('liteLayerView');
  const deck = $('liteLayerDeck');
  const track = $('liteLayerTrack');
  const cameraButton = $('liteLayerCamera');
  const audition = $('liteAudition');
  const takeTrack = $('liteTakeTrack');
  const previewStage = $('liteStage');
  const layerCompare = $('liteLayerCompare');
  let takes = [];
  let takeIndex = 0;
  let swipeOrigin = null;
  let lastSwipe = -Infinity;
  let cards = [];
  let selected = 0;
  let last = -Infinity;
  let touch = null;
  let suppressClick = false;
  let issue = '';
  const targets = new Set();

  const currentLook = () => takes[takeIndex]?.look || getLook();
  const nearby = () => cards.slice(Math.max(0, selected - 1), selected + 2);
  const showingCamera = () => currentLook().source === 'camera';
  const ready = now => view.open && now - last >= INTERVAL;
  const compareTake = holdCompare($('liteChainCompare'), held => {
    audition.classList.toggle('is-comparing', held);
    $('liteChainCompare').textContent = held ? 'Original' : 'Compare';
    preview(held ? getLook() : currentLook());
  });
  const compareLayer = holdCompare(layerCompare, () => { last = -Infinity; });

  function paintTake() {
    $('liteChainNames').textContent = chainStages(currentLook()).slice(1, -1).map(card => card.name).join(' → ');
  }

  function tuneTake(row, change) {
    const take = takes[takeIndex];
    take.look = {...take.look, effects: take.look.effects.map(effect => effect.id === row.id ? {...effect, ...change} : effect)};
    if (!compareTake.held) preview(take.look);
    paintTake();
  }

  function selectTake(index, focus = false) {
    if (!takes.length) return;
    compareTake.release();
    takeIndex = Math.max(0, Math.min(takes.length - 1, index));
    for (const [i, button] of Array.from(takeTrack.children).entries())
      button.setAttribute('aria-pressed', String(i === takeIndex));
    preview(currentLook());
    paintTake();
    const tuning = document.createDocumentFragment();
    for (const id of takes[takeIndex].ids) {
      const row = currentLook().effects.find(effect => effect.id === id);
      const effect = byId.get(row.id);
      const group = document.createElement('div');
      group.className = 'lite-effect-detail lite-take-control';
      const title = document.createElement('strong');
      title.textContent = effect.name;
      const update = change => tuneTake(row, change);
      const header = document.createElement('div');
      header.append(title, makeSwitch(effect, row, update));
      group.append(header, ...makeSliders(effect, row, update));
      tuning.append(group);
    }
    $('liteTuneControls').replaceChildren(tuning);
    if (focus) takeTrack.children[takeIndex].focus({preventScroll: true});
  }

  function roll() {
    compareTake.release();
    takes = auditionTakes(getLook(), Number($('liteChainSize').value), takes);
    takeTrack.replaceChildren(...takes.map(({name}, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.onclick = () => { if (performance.now() - lastSwipe > 300) selectTake(index); };
      return button;
    }));
    review.hidden = false;
    audition.hidden = false;
    rail.classList.add('lite-chain-drafting');
    $('liteShuffle').hidden = true;
    $('liteTuneTake').open = false;
    selectTake(takeIndex);
  }

  function discard({restore = true, focus = false} = {}) {
    if (!takes.length) return;
    compareTake.release();
    takes = [];
    takeIndex = 0;
    review.hidden = true;
    audition.hidden = true;
    rail.classList.remove('lite-chain-drafting');
    $('liteShuffle').hidden = false;
    if (restore) preview(getLook());
    if (focus) $('liteShuffle').focus();
  }

  for (const surface of [previewStage, takeTrack]) {
    surface.addEventListener('pointerdown', event => {
      if (!takes.length || !event.isPrimary || (surface === previewStage && event.target.id !== 'gl')) return;
      swipeOrigin = {surface, pointer: event.pointerId, x: event.clientX, y: event.clientY};
    });
    surface.addEventListener('pointerup', event => {
      if (swipeOrigin?.surface !== surface || swipeOrigin.pointer !== event.pointerId) return;
      const dx = event.clientX - swipeOrigin.x;
      const dy = event.clientY - swipeOrigin.y;
      swipeOrigin = null;
      if (Math.abs(dx) < 34 || Math.abs(dx) < 1.3 * Math.abs(dy)) return;
      lastSwipe = performance.now();
      selectTake(takeIndex + (dx < 0 ? 1 : -1));
    });
    surface.addEventListener('pointercancel', () => { swipeOrigin = null; });
  }
  takeTrack.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    selectTake(takeIndex + (event.key === 'ArrowLeft' ? -1 : 1), true);
  });

  function releaseTargets(visible = []) {
    for (const id of targets) {
      if (!visible.some(card => card.key === id)) {
        rig.release('lite-chain-' + id);
        targets.delete(id);
      }
    }
  }

  function paintInfo() {
    const card = cards[selected];
    if (!card) return;
    const video = showingCamera() && rig.cameraSource().video?.readyState >= 2;
    cameraButton.hidden = !showingCamera() || video;
    const info = $('liteLayerInfo');
    layerCompare.hidden = card.key === 'input' || card.key === 'slow' || (showingCamera() && !video);
    const message = issue || (showingCamera() && !video
      ? 'Turn on the camera to see its live layers.' : compareLayer.held
        ? card.key === 'output' ? 'Original source' : 'Before ' + card.name
        : card.description);
    if (info.textContent !== message) info.textContent = message;
  }

  function select(index, focus = false) {
    const next = Math.max(0, Math.min(cards.length - 1, index));
    if (next === selected && focus) return;
    compareLayer.release();
    selected = next;
    issue = '';
    for (const [i, card] of cards.entries()) {
      const offset = i - selected;
      card.button.hidden = Math.abs(offset) > 1;
      card.button.dataset.position = String(offset);
      card.button.tabIndex = offset === 0 ? 0 : -1;
      card.button.setAttribute('aria-pressed', String(offset === 0));
      card.tab.setAttribute('aria-current', offset === 0 ? 'step' : 'false');
    }
    releaseTargets(nearby());
    $('liteLayerPrev').disabled = selected === 0;
    $('liteLayerNext').disabled = selected === cards.length - 1;
    paintInfo();
    if (focus) cards[selected].button.focus({preventScroll: true});
    const active = cards[selected].tab;
    if (active.offsetLeft < track.scrollLeft) track.scrollLeft = active.offsetLeft;
    if (active.offsetLeft + active.offsetWidth > track.scrollLeft + track.clientWidth)
      track.scrollLeft = active.offsetLeft + active.offsetWidth - track.clientWidth;
    last = -Infinity;
  }

  function open() {
    cards = chainStages(currentLook()).map((card, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'lite-layer-card';
      button.dataset.layer = card.key;
      button.onclick = () => { if (!suppressClick) select(i, true); };
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 150;
      canvas.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.textContent = card.name;
      button.append(canvas, name);

      const tab = document.createElement('button');
      tab.type = 'button';
      tab.textContent = card.name;
      tab.onclick = () => select(i);
      return {...card, button, canvas, tab};
    });
    deck.replaceChildren(...cards.map(card => card.button));
    track.replaceChildren(...cards.map(card => card.tab));
    view.showModal();
    select(cards.length - 1);
  }

  $('liteShuffle').onclick = () => { roll(); $('liteChainAgain').focus(); };
  $('liteChainAgain').onclick = roll;
  $('liteChainSize').onchange = roll;
  $('liteChainCancel').onclick = () => discard({focus: true});
  $('liteChainKeep').onclick = () => {
    if (!takes.length) return;
    const saved = currentLook();
    discard({restore: false, focus: true});
    keep(saved);
  };
  layerButton.onclick = open;
  $('liteLayerClose').onclick = () => view.close();
  $('liteLayerPrev').onclick = () => select(selected - 1);
  $('liteLayerNext').onclick = () => select(selected + 1);
  cameraButton.onclick = async () => {
    cameraButton.disabled = true;
    const started = await enableCamera();
    issue = started ? '' : 'Camera unavailable. Check your camera permission and try again.';
    cameraButton.disabled = false;
    if (view.open) paintInfo();
  };
  view.addEventListener('close', () => {
    compareLayer.release();
    releaseTargets();
    clearCameraFrames();
    deck.replaceChildren();
    track.replaceChildren();
    touch = null;
    layerButton.focus();
  });
  view.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    select(selected + (event.key === 'ArrowLeft' ? -1 : 1), true);
  });
  deck.addEventListener('pointerdown', event => {
    if (event.isPrimary) {
      suppressClick = false;
      touch = {x: event.clientX, y: event.clientY};
    }
  });
  deck.addEventListener('pointerup', event => {
    if (!touch || !event.isPrimary) return;
    const dx = event.clientX - touch.x;
    const dy = event.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) < 35 || Math.abs(dx) < 1.25 * Math.abs(dy)) return;
    suppressClick = true;
    select(selected + (dx < 0 ? 1 : -1));
    setTimeout(() => { suppressClick = false; }, 250);
  });
  deck.addEventListener('pointercancel', () => { touch = null; });

  actions.hidden = false;
  return {
    discard,
    cameraStages(now) {
      if (!ready(now) || !showingCamera()) return undefined;
      const stages = new Set(nearby().map(card => card.stage).filter(stage => stage?.startsWith('fx-lite-')));
      if (compareLayer.held && cards[selected].stage) stages.add('before:' + cards[selected].stage);
      return stages;
    },
    frame(now) {
      if (!ready(now)) return;
      last = now;
      const camera = showingCamera() ? rig.cameraSource() : null;
      if (camera && !(camera.video?.readyState >= 2)) {
        paintInfo();
        return;
      }
      try {
        for (const card of nearby()) {
          let source;
          const before = compareLayer.held && card === cards[selected];
          if (camera) source = cameraFrame(before ? (card.stage ? 'before:' + card.stage : 'camera-raw') : card.stage);
          else {
            targets.add(card.key);
            const useBase = before && (card.key === 'output' || card.stage === 'visual-feedback');
            const stage = useBase ? 'visual-base' : card.stage;
            const compare = before && !useBase;
            source = rig.render('lite-chain-' + card.key, card.canvas.width, card.canvas.height, {stage, compare});
            if (compare) source = source.layerBefore;
          }
          if (source) {
            drawCard(card.canvas, source, camera?.mirror);
            card.canvas.dataset.comparison = before ? 'before' : 'after';
          }
          else issue = 'A live layer preview is unavailable on this device.';
        }
      } catch {
        issue = 'A live layer preview is unavailable on this device.';
      }
      paintInfo();
    },
  };
}
