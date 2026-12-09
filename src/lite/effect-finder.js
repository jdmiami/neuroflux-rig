const $ = id => document.getElementById(id);
const preferenceKey = 'neuroflux.guided.complexity.v1';
const labels = {simple: 'Simple', balanced: 'Balanced', detailed: 'Detailed'};

export function mountEffectFinder({getContext, selectSource, showOptions}) {
  const filter = $('liteWalkFilter');
  const status = $('liteFinderStatus');
  const browseButton = $('liteFinderBrowse');
  const sourceButton = $('liteFinderSource');
  const searchButton = $('liteFinderAsk');
  const startButton = $('liteWizardOpen');
  const form = $('liteWizardForm');
  const fields = $('liteWizardFields');
  const custom = $('liteWizardCustom');
  const answerBox = $('liteWizardAnswer');
  const backButton = $('liteWizardBack');
  let pending = null;
  let wizard = null;
  let result = null;
  let preference = 'balanced';

  try {
    const stored = localStorage.getItem(preferenceKey);
    if (Object.hasOwn(labels, stored)) preference = stored;
  } catch { /* Preferences stay in this session. */ }

  function modelLabel(reply) {
    const model = reply.model === 'gemini-4-hydrogen' ? 'Gemini 4 Hydrogen' : reply.model;
    return model ? (reply.fallback ? 'Flash fallback · ' : '') + model : '';
  }

  function setBusy(busy) {
    searchButton.disabled = busy;
    startButton.disabled = busy;
    fields.disabled = busy;
    $('liteWizardNext').disabled = busy;
    backButton.disabled = busy;
  }

  function cancel() {
    pending?.abort();
    pending = null;
    setBusy(false);
  }

  function reset() {
    cancel();
    wizard = null;
    result = null;
    form.hidden = true;
    sourceButton.hidden = true;
    browseButton.hidden = true;
    status.textContent = '';
  }

  function localOptions() {
    const {source, available} = getContext();
    const terms = filter.value.toLowerCase().trim();
    showOptions(available[source].filter(effect => effect.name.toLowerCase().includes(terms)));
  }

  function browse({clear = false} = {}) {
    reset();
    if (clear) filter.value = '';
    localOptions();
  }

  function matchedOptions() {
    const {available} = getContext();
    const catalog = new Map(available[result.source].map(effect => [effect.id, effect]));
    return result.ids.map(id => catalog.get(id)).filter(Boolean);
  }

  function showMatches() {
    const {source} = getContext();
    form.hidden = true;
    browseButton.hidden = false;
    const changeSource = result.ids.length > 0 && result.source !== source;
    sourceButton.hidden = !changeSource;
    sourceButton.textContent = result.source === 'camera' ? 'Show camera matches' : 'Show visual matches';
    status.textContent = [result.summary, labels[result.complexity], modelLabel(result)].filter(Boolean).join(' · ');
    showOptions(changeSource ? null : matchedOptions());
  }

  function showQuestion(card, selection) {
    wizard.card = card;
    const title = $('liteWizardQuestion');
    title.textContent = card.question;
    const choices = $('liteWizardChoices');
    const options = [...card.choices, 'Write my own answer'];
    choices.replaceChildren(...options.map((label, index) => {
      const item = document.createElement('label');
      const radio = document.createElement('input');
      const name = document.createElement('span');
      radio.type = 'radio';
      radio.name = 'effect-wizard-choice';
      radio.value = String(index);
      radio.required = true;
      radio.checked = index === selection?.index;
      name.textContent = label;
      item.append(radio, name);
      return item;
    }));
    const writing = selection?.index === card.choices.length;
    custom.hidden = !writing;
    answerBox.required = writing;
    answerBox.value = writing ? selection.text : '';
    backButton.hidden = wizard.turns.length === 0;
    form.hidden = false;
    browseButton.hidden = false;
    sourceButton.hidden = true;
    status.textContent = modelLabel(card);
    showOptions(null);
    title.focus();
  }

  async function ask(mode, query, turns = []) {
    cancel();
    const controller = new AbortController();
    pending = controller;
    setBusy(true);
    browseButton.hidden = false;
    status.textContent = mode === 'search' ? 'Finding matching effects…' : 'Preparing your next step…';
    const {source, available} = getContext();
    try {
      const response = await fetch('/api/ai?action=effect-finder', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({
          mode, query, source, complexity: preference,
          available: Object.fromEntries(Object.entries(available).map(([key, entries]) => [key, entries.map(effect => effect.id)])),
          answers: turns.map(({card, selection}) => ({
            topic: card.topic, question: card.question, answer: selection.text,
            kind: selection.index === card.choices.length ? 'custom' : 'choice',
          })),
        }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(55000)]),
      });
      const reply = await response.json();
      if (!response.ok || !reply.ok) throw Error('Unavailable');
      if (pending !== controller) return;
      if (reply.kind === 'question' && wizard) {
        wizard.turns = turns;
        showQuestion(reply);
      } else if (reply.kind === 'matches') {
        if (wizard && Object.hasOwn(labels, reply.complexity)) {
          preference = reply.complexity;
          try { localStorage.setItem(preferenceKey, preference); } catch { /* Session preference still applies. */ }
        }
        result = reply;
        wizard = null;
        showMatches();
      } else throw Error('Invalid response');
    } catch {
      if (pending === controller) status.textContent = 'AI is unavailable right now. Try again or browse effects by name.';
    } finally {
      if (pending === controller) {
        pending = null;
        setBusy(false);
      }
    }
  }

  filter.addEventListener('input', () => browse());
  $('liteFinderSearch').onsubmit = event => {
    event.preventDefault();
    const query = filter.value.trim();
    if (!query) { filter.focus(); return; }
    reset();
    void ask('search', query);
  };
  startButton.onclick = () => {
    reset();
    wizard = {query: filter.value.trim(), card: null, turns: []};
    showOptions(null);
    void ask('wizard', wizard.query);
  };
  browseButton.onclick = () => browse({clear: true});
  sourceButton.onclick = () => {
    selectSource(result.source);
    showMatches();
    optionsFocus();
  };

  function optionsFocus() {
    $('liteWalkOptions').querySelector('button')?.focus();
  }

  fields.addEventListener('change', event => {
    if (event.target.name !== 'effect-wizard-choice') return;
    const writing = Number(event.target.value) === wizard.card.choices.length;
    custom.hidden = !writing;
    answerBox.required = writing;
    if (writing) answerBox.focus();
  });
  form.onsubmit = event => {
    event.preventDefault();
    const radio = fields.querySelector('input:checked');
    if (!radio || !wizard?.card || pending) return;
    const index = Number(radio.value);
    const text = index === wizard.card.choices.length ? answerBox.value.trim() : wizard.card.choices[index];
    if (!text) { answerBox.focus(); return; }
    const turns = [...wizard.turns, {card: wizard.card, selection: {index, text}}];
    void ask('wizard', wizard.query, turns);
  };
  backButton.onclick = () => {
    const previous = wizard.turns.pop();
    if (previous) showQuestion(previous.card, previous.selection);
  };

  return {
    browse,
    reset,
    get detailed() { return result?.complexity === 'detailed'; },
    hasOtherMatches(id) { return !!result && matchedOptions().some(effect => effect.id !== id); },
    refreshMatches() {
      showMatches();
      optionsFocus();
    },
  };
}
