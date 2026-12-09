const $ = id => document.getElementById(id);

export function mountWalkthrough({rail, createDraft, makeSwitch, makeSliders, preview, unlock}) {
  const panel = $('liteWalkthrough');
  const title = $('liteWalkTitle');
  const hint = $('liteWalkHint');
  const filter = $('liteWalkFilter');
  const options = $('liteWalkOptions');
  const controls = $('liteWalkControls');
  const next = $('liteWalkNext');
  const steps = Array.from(panel.querySelectorAll('.lite-steps li'));
  let catalog = [];
  let source = '';
  let step = 0;
  let effect = null;
  let row = null;

  function drawOptions() {
    const query = filter.value.toLowerCase().trim();
    const visible = catalog.filter(entry => entry.name.toLowerCase().includes(query));
    options.replaceChildren(...visible.map(entry => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = entry.name;
      button.dataset.guideEffect = entry.id;
      return button;
    }));
    $('liteWalkEmpty').hidden = visible.length > 0;
  }

  function changeDraft(change) {
    row = {...row, ...change};
    preview(row);
  }

  function showStep(index) {
    step = index;
    steps.forEach((item, i) => {
      if (i === index) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    $('liteWalkPick').hidden = index !== 0;
    controls.hidden = index === 0;
    $('liteWalkBack').hidden = index === 0;
    next.hidden = index === 0;
    if (index === 0) {
      title.textContent = 'Choose an effect';
      hint.textContent = source === 'camera' ? 'Choose an effect for your camera.' : 'Choose an effect for your visuals.';
      controls.replaceChildren();
      drawOptions();
    } else {
      title.textContent = (index === 1 ? 'Try ' : 'Unlock ') + effect.name;
      hint.textContent = index === 1
        ? effect.description + ' Flip its switch to compare.'
        : 'Adjust it to your liking, then add it to your menu.';
      const compare = document.createElement('div');
      compare.className = 'lite-walk-compare';
      const label = document.createElement('span');
      label.textContent = effect.name;
      compare.append(label, makeSwitch(effect, row, changeDraft));
      controls.replaceChildren(compare);
      if (index === 2) controls.append(...makeSliders(effect, row, changeDraft));
      next.textContent = index === 1 ? 'Next' : 'Unlock effect';
    }
    title.focus();
  }

  function close({restoreFocus = true} = {}) {
    if (panel.hidden) return;
    panel.hidden = true;
    rail.hidden = false;
    preview(null);
    if (restoreFocus) $('liteUnlock').focus();
  }

  filter.addEventListener('input', drawOptions);
  options.onclick = event => {
    const id = event.target.closest('[data-guide-effect]')?.dataset.guideEffect;
    const selected = catalog.find(entry => entry.id === id);
    if (!selected) return;
    effect = selected;
    row = createDraft(effect);
    preview(row);
    showStep(1);
  };
  $('liteWalkCancel').onclick = () => close();
  $('liteWalkBack').onclick = () => {
    if (step === 1) preview(null);
    showStep(step - 1);
  };
  next.onclick = () => {
    if (step === 1) {
      showStep(2);
      return;
    }
    close({restoreFocus: false});
    unlock(row);
  };
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (event.target !== filter || !filter.value)) {
      event.preventDefault();
      close();
    }
  });

  return {
    get active() { return !panel.hidden; },
    open(available, selectedSource) {
      if (!available.length) return;
      catalog = available;
      source = selectedSource;
      filter.value = '';
      panel.hidden = false;
      rail.hidden = true;
      showStep(0);
    },
    close,
  };
}
