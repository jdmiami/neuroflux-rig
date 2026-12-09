import {mountEffectFinder} from './effect-finder.js';

const $ = id => document.getElementById(id);

export function mountWalkthrough({rail, createDraft, makeSwitch, makeSliders, preview, unlock, getContext, selectSource}) {
  const panel = $('liteWalkthrough');
  const title = $('liteWalkTitle');
  const filter = $('liteWalkFilter');
  const options = $('liteWalkOptions');
  let trial = null;
  const finder = mountEffectFinder({getContext, selectSource, showOptions});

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
      folder.open = finder.detailed;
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
      const more = finder.hasOtherMatches(row.id);
      if (more) clearTrial();
      else close({restoreFocus: false});
      unlock(row, {focus: !more});
      if (more) finder.refreshMatches();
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

  function showOptions(visible) {
    clearTrial();
    options.hidden = !visible?.length;
    options.replaceChildren(...(visible || []).map(option));
    options.scrollTop = 0;
    $('liteWalkEmpty').hidden = visible?.length !== 0;
  }

  function close({restoreFocus = true} = {}) {
    if (panel.hidden) return;
    finder.reset();
    clearTrial();
    panel.hidden = true;
    rail.hidden = false;
    if (restoreFocus) $('liteUnlock').focus();
  }

  $('liteWalkCancel').onclick = () => close();
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (event.target !== filter || !filter.value)) {
      event.preventDefault();
      close();
    }
  });

  return {
    get active() { return !panel.hidden; },
    open() {
      if (!Object.values(getContext().available).some(entries => entries.length)) return;
      panel.hidden = false;
      rail.hidden = true;
      finder.browse({clear: true});
      title.focus();
    },
    close,
  };
}
