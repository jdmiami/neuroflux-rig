const $ = id => document.getElementById(id);

export function mountWalkthrough({rail, createDraft, makeSwitch, makeSliders, preview, unlock}) {
  const panel = $('liteWalkthrough');
  const title = $('liteWalkTitle');
  const filter = $('liteWalkFilter');
  const options = $('liteWalkOptions');
  let catalog = [];
  let trial = null;

  function clearTrial() {
    if (!trial) return;
    trial.power.setAttribute('aria-checked', 'false');
    trial.details.replaceChildren();
    trial.details.hidden = true;
    trial = null;
    preview(null);
  }

  function showTrial(effect) {
    const {details} = trial;
    const update = change => {
      trial.row = {...trial.row, ...change};
      preview(trial.row);
    };
    const description = document.createElement('p');
    description.textContent = effect.description;
    const sliders = makeSliders(effect, trial.row, update);
    details.append(description);
    if (sliders.length > 1) {
      const folder = document.createElement('details');
      folder.className = 'lite-walk-folder';
      const summary = document.createElement('summary');
      summary.textContent = 'Settings';
      folder.append(summary, ...sliders);
      details.append(folder);
    } else {
      details.append(...sliders);
    }

    const commit = document.createElement('button');
    commit.type = 'button';
    commit.className = 'lite-walk-commit';
    commit.textContent = 'Unlock';
    commit.setAttribute('aria-label', 'Unlock ' + effect.name);
    commit.onclick = () => {
      const row = trial.row;
      close({restoreFocus: false});
      unlock(row);
    };
    details.append(commit);
    details.hidden = false;
  }

  function option(effect) {
    const row = createDraft(effect);
    const entry = document.createElement('article');
    entry.className = 'lite-walk-option';
    entry.dataset.guideEffect = effect.id;
    const details = document.createElement('div');
    details.className = 'lite-effect-detail lite-walk-detail';
    details.hidden = true;
    const power = makeSwitch(effect, {...row, enabled: false}, change => {
      if (trial?.row.id === row.id) {
        trial.row = {...trial.row, ...change};
      } else {
        clearTrial();
        trial = {row: {...row, ...change}, power, details};
        showTrial(effect);
      }
      preview(trial.row);
    });
    const name = document.createElement('span');
    name.textContent = effect.name;
    power.prepend(name);
    entry.append(power, details);
    return entry;
  }

  function drawOptions() {
    clearTrial();
    const query = filter.value.toLowerCase().trim();
    const visible = catalog.filter(entry => entry.name.toLowerCase().includes(query));
    options.replaceChildren(...visible.map(option));
    $('liteWalkEmpty').hidden = visible.length > 0;
  }

  function close({restoreFocus = true} = {}) {
    if (panel.hidden) return;
    clearTrial();
    panel.hidden = true;
    rail.hidden = false;
    if (restoreFocus) $('liteUnlock').focus();
  }

  filter.addEventListener('input', drawOptions);
  $('liteWalkCancel').onclick = () => close();
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (event.target !== filter || !filter.value)) {
      event.preventDefault();
      close();
    }
  });

  return {
    get active() { return !panel.hidden; },
    open(available) {
      if (!available.length) return;
      catalog = available;
      filter.value = '';
      options.scrollTop = 0;
      panel.hidden = false;
      rail.hidden = true;
      drawOptions();
      title.focus();
    },
    close,
  };
}
