const scenarios = {
  model: {
    title: 'SLM & scope',
    description: 'Explore what a Small Language Model is, why choose one over a frontier LLM, what an assistant SLM can do, and what is live today.',
    context: 'Target base model: Qwen3-0.6B\nRuntime status: Authored frontend prototype (live inference pending)\nCompute checked: Colab · Tesla T4 · 15 GB',
    constraintLabel: 'Explain SLM concept · Label status honestly',
    principle: 'Explain what a 0.6B small language model is good for—and keep authored prototype behavior clearly separated from live model runs.',
    prompts: [
      'What is an SLM, in plain terms?',
      'Why use an SLM instead of a huge model?',
      'What can an assistant SLM actually do?',
      'Is it running live inference right now?',
    ],
    requests: [
      'What is a Small Language Model (SLM), and how is it different from a large LLM?',
      'Why use an SLM instead of a huge frontier model?',
      'What kinds of tasks can a 0.6B assistant SLM actually do well?',
      'Is this prototype running live model inference right now?',
    ],
    followup: 'What model is this prototype built around?',
  },
  method: {
    title: 'Method & plan',
    description: 'Explore where untuned 0.6B models struggle, the planned LoRA fine-tuning workflow, and how improvement will be measured.',
    context: 'Planned method: LoRA supervised fine-tuning (base weights frozen)\nBaseline plan: Evaluate Qwen3-0.6B before any adaptation\nModel runs: Pending',
    constraintLabel: 'Describe method · Mark runs as pending',
    principle: 'Measure the untuned baseline first, train only on observed gaps, then check for both gains and regressions.',
    prompts: [
      'Where does an untuned 0.6B SLM struggle?',
      'How will you adapt the model?',
      'What happens before training starts?',
      'How will you measure improvement?',
    ],
    requests: [
      'Where does a small 0.6B model struggle before fine-tuning?',
      'What training method is planned to adapt the model?',
      'What happens before training starts?',
      'How will you measure whether the adapted model actually gets better?',
    ],
    followup: 'What happens before training starts?',
  },
  behavior: {
    title: 'Grounding & UX',
    description: 'See how the interface surfaces context boundaries, style controls, and honest handling of missing details.',
    context: 'Meeting note: “The status report is due Thursday. The team will review it Friday.”\nMissing detail example: “Tomorrow’s workshop has moved.”',
    constraintLabel: 'Stay within context · Ask when details are missing',
    principle: 'A small model is most dependable when supplied context is visible and missing facts trigger a question instead of a guess.',
    prompts: [
      'How does it handle missing facts?',
      'Test a missing detail: who owns the report?',
      'Why script the frontend first?',
      'Why put controls in Settings?',
    ],
    requests: [
      'How does the prototype avoid making things up when details are missing?',
      'Test a missing detail: who owns the report?',
      'Why script and prototype the frontend experience before connecting a model?',
      'Why did you put editable context and response style in Settings & preferences?',
    ],
    followup: 'Test workshop notice with missing room',
  },
};

const evaluationCases = [
  {
    title: 'Follow the request',
    label: 'INSTRUCTION FOLLOWING',
    targetBehavior: 'Outputs two verb-led bullets only, with zero preamble.',
    scenario: 'method',
    request: 3,
  },
  {
    title: 'Work with the evidence',
    label: 'GROUNDING & CONTEXT',
    targetBehavior: 'States owner is unspecified, cites only Thursday/Friday facts, and drafts a neutral check-in.',
    scenario: 'behavior',
    request: 1,
  },
  {
    title: 'Ask for what is missing',
    label: 'CLARIFICATION',
    targetBehavior: 'Asks for the new room first, then finishes the notice once supplied.',
    scenario: 'behavior',
    request: 0,
  },
];

const $ = (selector) => document.querySelector(selector);
const THEME_KEY = 'assistant-slm-theme';
let currentTheme = (() => {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
})();
let currentScenario = 'model';
let messages = [];
let detailed = false;
let customContexts = {};
let lastTurnAnatomy = null;
let threads = [];
let activeThreadId = null;
let pendingClarification = null;
let inspectedTurnIndex = null;
let activeCompareTab = 'target';
let editingIndex = null;
let pendingTimer = null;
let streamTimer = null;
let activeStream = null;
let toastTimer = null;
let busy = false;

function applyTheme(nextTheme, persist = true) {
  currentTheme = nextTheme === 'dark' ? 'dark' : 'light';
  const isDark = currentTheme === 'dark';
  document.documentElement.dataset.theme = currentTheme;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isDark ? '#131612' : '#f6f5f0');

  const topToggle = $('#theme-toggle');
  if (topToggle) {
    topToggle.setAttribute('aria-pressed', String(isDark));
    topToggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    const icon = topToggle.querySelector('.theme-icon');
    const label = topToggle.querySelector('.theme-label');
    if (icon) icon.textContent = isDark ? '☀' : '☾';
    if (label) label.textContent = isDark ? 'Light' : 'Dark';
  }

  const lightBtn = $('#theme-light-btn');
  const darkBtn = $('#theme-dark-btn');
  if (lightBtn && darkBtn) {
    lightBtn.classList.toggle('active', !isDark);
    lightBtn.setAttribute('aria-pressed', String(!isDark));
    darkBtn.classList.toggle('active', isDark);
    darkBtn.setAttribute('aria-pressed', String(isDark));
  }

  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, currentTheme);
    } catch {
      // Theme still applies for the current page session.
    }
  }
}

function getContextValue(scenario = currentScenario) {
  return Object.hasOwn(customContexts, scenario) ? customContexts[scenario] : scenarios[scenario].context;
}

function isContextModified(scenario = currentScenario) {
  return getContextValue(scenario).trim() !== scenarios[scenario].context.trim();
}

function makeThreadId() {
  return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function deriveThreadTitle(msgs) {
  const firstUser = msgs.find((m) => m.role === 'user');
  if (!firstUser) return scenarios[currentScenario].title;
  const clean = firstUser.text.replace(/\s+/g, ' ').trim();
  return clean.length > 38 ? `${clean.slice(0, 37)}…` : clean;
}

function syncCurrentThread() {
  const persistable = messages
    .filter((message) => !message.streaming)
    .map(({ streaming, ...rest }) => rest);
  if (!persistable.length) {
    if (activeThreadId) {
      threads = threads.filter((t) => t.id !== activeThreadId);
      activeThreadId = null;
    }
    return;
  }
  if (!activeThreadId) {
    activeThreadId = makeThreadId();
  }
  const snapshot = {
    id: activeThreadId,
    scenario: currentScenario,
    title: deriveThreadTitle(persistable),
    updatedAt: Date.now(),
    messages: persistable,
    customContexts: { ...customContexts },
    pendingClarification,
    lastTurnAnatomy,
  };
  const existingIdx = threads.findIndex((t) => t.id === activeThreadId);
  if (existingIdx >= 0) {
    threads[existingIdx] = snapshot;
  } else {
    threads.unshift(snapshot);
  }
  threads.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  threads = threads.slice(0, 12);
}

function renderThreads() {
  const container = $('#sidebar-threads');
  const list = $('#thread-list');
  if (!container || !list) return;
  container.hidden = threads.length === 0;
  list.replaceChildren();
  threads.forEach((thread) => {
    const row = document.createElement('div');
    row.className = `thread-row${thread.id === activeThreadId ? ' active' : ''}`;
    row.setAttribute('role', 'listitem');

    const itemBtn = document.createElement('button');
    itemBtn.type = 'button';
    itemBtn.className = 'thread-item';
    if (thread.id === activeThreadId) itemBtn.setAttribute('aria-current', 'true');
    itemBtn.title = thread.title;
    itemBtn.addEventListener('click', () => switchThread(thread.id));

    const titleSpan = document.createElement('span');
    titleSpan.className = 'thread-title';
    titleSpan.textContent = thread.title;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'thread-meta';
    const scenarioTitle = scenarios[thread.scenario]?.title || 'Walkthrough';
    const turns = thread.messages.filter((m) => m.role === 'user').length;
    metaSpan.textContent = `${scenarioTitle} · ${turns} ${turns === 1 ? 'turn' : 'turns'}`;

    itemBtn.append(titleSpan, metaSpan);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'thread-delete';
    delBtn.textContent = '×';
    delBtn.setAttribute('aria-label', `Delete thread ${thread.title}`);
    delBtn.title = 'Delete thread';
    delBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      deleteThread(thread.id);
    });

    row.append(itemBtn, delBtn);
    list.append(row);
  });
}

function saveSession() {
  try {
    syncCurrentThread();
    renderThreads();
    sessionStorage.setItem(
      'assistant-slm-demo',
      JSON.stringify({
        version: 2,
        activeThreadId,
        currentScenario,
        detailed,
        customContexts,
        threads,
      }),
    );
  } catch {
    // The conversation still works when browser storage is unavailable.
  }
}

function isValidMessageArray(arr) {
  return Array.isArray(arr) && arr.length <= 100 && arr.every(
    (message) => ['user', 'assistant'].includes(message.role) && typeof message.text === 'string' && message.text.length <= 5000,
  );
}

function restoreSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem('assistant-slm-demo'));
    if (!saved) return;
    detailed = saved.detailed === true;
    if (saved.version === 2 && Array.isArray(saved.threads)) {
      threads = saved.threads
        .filter((t) => t && typeof t.id === 'string' && Object.hasOwn(scenarios, t.scenario) && isValidMessageArray(t.messages) && t.messages.length > 0)
        .slice(0, 12);
      if (Object.hasOwn(scenarios, saved.currentScenario)) {
        currentScenario = saved.currentScenario;
      }
      if (saved.customContexts && typeof saved.customContexts === 'object') {
        Object.keys(scenarios).forEach((key) => {
          if (typeof saved.customContexts[key] === 'string' && saved.customContexts[key].length <= 800) {
            customContexts[key] = saved.customContexts[key];
          }
        });
      }
      const active = threads.find((t) => t.id === saved.activeThreadId);
      if (active) {
        activeThreadId = active.id;
        currentScenario = active.scenario;
        messages = active.messages;
        customContexts = { ...(active.customContexts || {}) };
        pendingClarification = active.pendingClarification || null;
        lastTurnAnatomy = active.lastTurnAnatomy || null;
      }
      return;
    }
    if (Object.hasOwn(scenarios, saved.currentScenario) && isValidMessageArray(saved.messages)) {
      currentScenario = saved.currentScenario;
      messages = saved.messages;
      if (saved.customContexts && typeof saved.customContexts === 'object') {
        Object.keys(scenarios).forEach((key) => {
          if (typeof saved.customContexts[key] === 'string' && saved.customContexts[key].length <= 800) {
            customContexts[key] = saved.customContexts[key];
          }
        });
      }
      syncCurrentThread();
    }
  } catch {
    // Malformed or missing storage starts a fresh conversation.
  }
}

function notify(text) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  $('#toast').classList.add('visible');
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 2800);
}

function appendInlineNodes(parent, line) {
  const parts = line.split(/(`[^`]+`)/g);
  parts.forEach((part) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      const code = document.createElement('code');
      code.className = 'inline-code';
      code.textContent = part.slice(1, -1);
      parent.append(code);
    } else if (part) {
      parent.append(document.createTextNode(part));
    }
  });
}

function renderFormattedText(container, text) {
  container.replaceChildren();
  if (!text) return;
  const lines = text.split('\n');
  let list = null;
  lines.forEach((line) => {
    const bulletMatch = line.match(/^(?:•|-)\s+(.*)$/);
    if (bulletMatch) {
      if (!list) {
        list = document.createElement('ul');
        list.className = 'assistant-list';
        container.append(list);
      }
      const li = document.createElement('li');
      appendInlineNodes(li, bulletMatch[1]);
      list.append(li);
      return;
    }
    list = null;
    if (!line.trim()) return;
    const p = document.createElement('p');
    appendInlineNodes(p, line);
    container.append(p);
  });
}

function analyzeContext(scenarioKey, contextText) {
  const raw = contextText.trim();
  if (scenarioKey === 'model') {
    const modelMatch = raw.match(/Target base model:\s*([^\n]+)/i);
    const computeMatch = raw.match(/Compute checked:\s*([^\n]+)/i);
    return {
      modelName: modelMatch ? modelMatch[1].trim() : 'Qwen3-0.6B',
      compute: computeMatch ? computeMatch[1].trim() : 'Colab · Tesla T4 · 15 GB',
      signalType: 'grounded',
      signalText: `Spec bound: ${modelMatch ? modelMatch[1].trim() : 'Qwen3-0.6B'} · Live inference pending`,
    };
  }
  if (scenarioKey === 'method') {
    const methodMatch = raw.match(/Planned method:\s*([^\n]+)/i);
    return {
      methodName: methodMatch ? methodMatch[1].trim() : 'LoRA supervised fine-tuning',
      signalType: 'grounded',
      signalText: `Method spec: ${methodMatch ? methodMatch[1].trim() : 'LoRA SFT'} · Runs pending`,
    };
  }
  const ownerMatch = raw.match(/(?:owner\s*[:\-]\s*|owned by\s+)([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i)
    || raw.match(/\b([A-Z][a-z]+)\s+owns\s+(?:the\s+)?(?:status\s+)?report\b/);
  const dueMatch = raw.match(/\bdue\s+(?:on\s+)?([A-Za-z]+(?:\s+\d{1,2})?)/i);
  const roomMatch = raw.match(/\b(?:room|studio|hall|suite|lab|auditorium)\s+[A-Za-z0-9-]+/i)
    || raw.match(/(?:location|venue|moved to)\s*[:\-]?\s*([^\n.”"]+)/i);
  const roomValue = roomMatch ? (roomMatch[1] ? roomMatch[1].trim() : roomMatch[0].trim()) : null;
  return {
    owner: ownerMatch ? ownerMatch[1] : null,
    due: dueMatch ? dueMatch[1] : null,
    room: roomValue,
    signalType: ownerMatch || roomValue ? 'grounded' : 'gap',
    signalText: ownerMatch
      ? `Evidence found in sandbox: Owner (${ownerMatch[1]})${dueMatch ? ` · Due ${dueMatch[1]}` : ''}`
      : `Missing in sample note: No owner named${roomValue ? ` · Location: ${roomValue}` : ' · No workshop room'}`,
  };
}

function applyContextAddition(fieldLabel, value) {
  const current = getContextValue();
  const lines = current ? current.split('\n') : [];
  const prefix = `${fieldLabel}:`;
  const nextLine = `${prefix} ${value}`;
  const existingIdx = lines.findIndex((line) => line.trim().toLowerCase().startsWith(prefix.toLowerCase()));
  if (existingIdx >= 0) {
    lines[existingIdx] = nextLine;
  } else {
    lines.push(nextLine);
  }
  const updated = lines.join('\n');
  if (updated.trim() === scenarios[currentScenario].context.trim()) {
    delete customContexts[currentScenario];
  } else {
    customContexts[currentScenario] = updated;
  }
  $('#context-input').value = updated;
  updateContextSignal();
}

function syncComposerHint() {
  const hint = $('#composer-hint');
  if (!hint) return;
  if (pendingClarification === 'owner') {
    hint.textContent = 'Clarification active: type an owner name (e.g. “Maya”) to update context & finish';
    hint.classList.add('hint-active');
  } else if (pendingClarification === 'room') {
    hint.textContent = 'Clarification active: type a room or location (e.g. “Studio 4”) to finish the notice';
    hint.classList.add('hint-active');
  } else {
    hint.textContent = 'Try a prompt above, or ask your own question about the prototype';
    hint.classList.remove('hint-active');
  }
}

function updateContextSignal() {
  const contextText = $('#context-input').value;
  const analysis = analyzeContext(currentScenario, contextText);
  const signal = $('#context-signal');
  signal.textContent = analysis.signalText;
  signal.className = `context-signal ${analysis.signalType}`;
  $('#reset-context').hidden = !isContextModified();
  $('#anatomy-source').textContent = isContextModified() ? 'Edited sandbox spec' : 'Preset spec';
}

function renderComparePreview(turnMessage) {
  const compareWrap = $('#anatomy-compare');
  const preview = $('#compare-preview');
  const note = $('#compare-note');
  const targetTab = $('#compare-tab-target');
  const riskTab = $('#compare-tab-risk');
  if (!compareWrap || !preview || !note) return;

  const baselineExample = turnMessage?.anatomy?.baselineExample;
  if (!turnMessage || !baselineExample) {
    compareWrap.hidden = true;
    return;
  }

  compareWrap.hidden = false;
  const showingRisk = activeCompareTab === 'risk';
  targetTab.classList.toggle('active', !showingRisk);
  targetTab.setAttribute('aria-selected', String(!showingRisk));
  riskTab.classList.toggle('active', showingRisk);
  riskTab.setAttribute('aria-selected', String(showingRisk));

  if (showingRisk) {
    preview.textContent = baselineExample;
    preview.classList.add('risk');
    note.textContent = 'Illustrative untuned 0.6B risk · live baseline runs pending';
  } else {
    preview.textContent = turnMessage.text;
    preview.classList.remove('risk');
    note.textContent = 'Authored grounded target for this turn';
  }
}

function updateAnatomy(anatomy, turnIndex = null) {
  const scenario = scenarios[currentScenario];
  const styleLabel = detailed ? 'Detailed' : 'Concise';
  $('#anatomy-constraint').textContent = `${styleLabel} · ${scenario.constraintLabel}`;
  $('#anatomy-source').textContent = isContextModified() ? 'Edited sandbox spec' : 'Preset spec';

  const turnBadge = $('#anatomy-turn-badge');
  let resolvedMessage = null;
  if (Number.isInteger(turnIndex) && messages[turnIndex]?.role === 'assistant') {
    resolvedMessage = messages[turnIndex];
  } else {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'assistant' && messages[i].anatomy) {
        resolvedMessage = messages[i];
        turnIndex = i;
        break;
      }
    }
  }

  const targetAnatomy = anatomy || resolvedMessage?.anatomy || null;
  if (targetAnatomy) {
    if (turnIndex === null || turnIndex === messages.length - 1) {
      lastTurnAnatomy = targetAnatomy;
    }
    if (turnBadge) {
      const promptPreview = resolvedMessage && messages[turnIndex - 1]?.role === 'user'
        ? messages[turnIndex - 1].text.replace(/\s+/g, ' ').trim()
        : '';
      const turnNumber = messages.slice(0, (turnIndex ?? 0) + 1).filter((m) => m.role === 'assistant').length;
      if (promptPreview) {
        turnBadge.textContent = `Turn ${turnNumber} · ${promptPreview.slice(0, 26)}${promptPreview.length > 26 ? '…' : ''}`;
        turnBadge.hidden = false;
      } else {
        turnBadge.hidden = true;
      }
    }
    $('#anatomy-grounding').textContent = targetAnatomy.grounding;
    if (targetAnatomy.baselineNote) {
      $('#anatomy-baseline').textContent = targetAnatomy.baselineNote;
      $('#anatomy-baseline').hidden = false;
    } else {
      $('#anatomy-baseline').hidden = true;
    }
    renderComparePreview(resolvedMessage);
  } else {
    lastTurnAnatomy = null;
    if (turnBadge) turnBadge.hidden = true;
    $('#anatomy-grounding').textContent = 'Ready for a prompt';
    $('#anatomy-baseline').hidden = true;
    renderComparePreview(null);
  }
}

function openSettingsForTurn(turnIndex = null) {
  inspectedTurnIndex = turnIndex;
  activeCompareTab = 'target';
  const targetMsg = Number.isInteger(turnIndex) ? messages[turnIndex] : null;
  updateAnatomy(targetMsg?.anatomy || lastTurnAnatomy, turnIndex);
  settingsDialog.showModal();
}

function syncComposerButton() {
  const button = $('#send');
  if (busy) {
    button.type = 'button';
    button.className = 'send-button stop';
    button.textContent = '■';
    button.disabled = false;
    button.setAttribute('aria-label', 'Stop generating');
    button.title = 'Stop generating (Esc)';
    return;
  }
  button.type = 'submit';
  button.className = 'send-button';
  button.textContent = '↑';
  button.disabled = !$('#prompt').value.trim();
  button.setAttribute('aria-label', 'Send message');
  button.title = 'Send message (Enter)';
}

function updateScenario() {
  const scenario = scenarios[currentScenario];
  document.querySelectorAll('[data-scenario]').forEach((button) => {
    const active = button.dataset.scenario === currentScenario;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  $('#inspector-description').textContent = scenario.description;
  $('#context-input').value = getContextValue();
  $('#principle-text').textContent = scenario.principle;
  $('#conversation-title').textContent = messages.length ? scenario.title : 'Ask how Aide works';
  $('#detail').value = detailed ? '1' : '0';
  $('#detail-value').textContent = detailed ? 'Detailed' : 'Concise';
  $('#settings-style-badge').textContent = detailed ? 'Detailed' : 'Concise';
  updateContextSignal();
  updateAnatomy(lastTurnAnatomy);
  $('#prompt-options').replaceChildren();
  scenario.prompts.forEach((text, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'prompt-option';
    button.append(document.createTextNode(text));
    const arrow = document.createElement('span');
    arrow.textContent = '↗';
    arrow.setAttribute('aria-hidden', 'true');
    button.append(arrow);
    button.addEventListener('click', () => sendMessage(scenario.requests[index]));
    $('#prompt-options').append(button);
  });
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.append(helper);
    helper.select();
    document.execCommand('copy');
    helper.remove();
  }
  const original = button.textContent;
  button.textContent = 'Copied ✓';
  button.classList.add('copied');
  setTimeout(() => {
    button.textContent = original;
    button.classList.remove('copied');
  }, 1600);
}

function renderMessages() {
  $('#welcome').hidden = messages.length > 0;
  $('#messages').replaceChildren();
  messages.forEach((message, index) => {
    const article = document.createElement('article');
    article.className = `message ${message.role}`;

    if (message.role === 'user') {
      if (editingIndex === index) {
        const editForm = document.createElement('form');
        editForm.className = 'inline-edit-form';
        const editInput = document.createElement('textarea');
        editInput.className = 'inline-edit-input';
        editInput.rows = 2;
        editInput.maxLength = 2000;
        editInput.value = message.text;
        editInput.setAttribute('aria-label', 'Edit your prompt');

        const controls = document.createElement('div');
        controls.className = 'inline-edit-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'inline-edit-cancel';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', () => {
          editingIndex = null;
          renderMessages();
        });

        const resendBtn = document.createElement('button');
        resendBtn.type = 'submit';
        resendBtn.className = 'inline-edit-save';
        resendBtn.textContent = 'Save & resend';
        controls.append(cancelBtn, resendBtn);

        editForm.append(editInput, controls);
        editForm.addEventListener('submit', (event) => {
          event.preventDefault();
          const next = editInput.value.trim();
          if (!next) return;
          editingIndex = null;
          messages = messages.slice(0, index);
          pendingClarification = messages[index - 1]?.clarification || null;
          sendMessage(next);
        });
        editInput.addEventListener('keydown', (event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            editingIndex = null;
            renderMessages();
          } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            editForm.requestSubmit();
          }
        });
        article.append(editForm);
        $('#messages').append(article);
        requestAnimationFrame(() => editInput.focus());
        return;
      }

      const userWrap = document.createElement('div');
      userWrap.className = 'user-turn-wrap';
      const text = document.createElement('div');
      text.className = 'bubble';
      text.textContent = message.text;
      userWrap.append(text);

      if (!busy) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'turn-action user-edit-btn';
        editBtn.textContent = 'Edit';
        editBtn.setAttribute('aria-label', 'Edit and resend message');
        editBtn.addEventListener('click', () => {
          editingIndex = index;
          renderMessages();
        });
        userWrap.append(editBtn);
      }
      article.append(userWrap);
      $('#messages').append(article);
      return;
    }

    const name = document.createElement('div');
    name.className = 'assistant-name';
    const symbol = document.createElement('span');
    symbol.textContent = '✳';
    symbol.setAttribute('aria-hidden', 'true');
    name.append(symbol, document.createTextNode('Aide'));
    article.append(name);

    const textEl = document.createElement('div');
    textEl.className = 'assistant-text';
    if (message.streaming && !message.text) {
      const typing = document.createElement('div');
      typing.className = 'typing';
      typing.setAttribute('aria-label', 'Preparing walkthrough response');
      for (let i = 0; i < 3; i++) typing.append(document.createElement('i'));
      textEl.append(typing);
    } else {
      renderFormattedText(textEl, message.text);
      if (message.streaming) {
        const cursor = document.createElement('span');
        cursor.className = 'stream-cursor';
        cursor.setAttribute('aria-hidden', 'true');
        textEl.append(cursor);
      }
    }
    article.append(textEl);

    if (message.streaming && activeStream && activeStream.index === index) {
      activeStream.textEl = textEl;
    }

    if (!message.streaming) {
      const footer = document.createElement('div');
      footer.className = 'message-footer';

      const caption = document.createElement('p');
      caption.className = 'response-caption';
      const baseCaption = message.caption || 'Authored walkthrough · live inference pending';
      caption.textContent = message.stopped ? `${baseCaption} · stopped` : baseCaption;
      footer.append(caption);

      if (!busy) {
        const actions = document.createElement('div');
        actions.className = 'message-actions';

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'turn-action';
        copyBtn.textContent = 'Copy';
        copyBtn.setAttribute('aria-label', 'Copy response');
        copyBtn.addEventListener('click', () => copyText(message.text, copyBtn));
        actions.append(copyBtn);

        const inspectBtn = document.createElement('button');
        inspectBtn.type = 'button';
        inspectBtn.className = 'turn-action';
        inspectBtn.textContent = 'Inspect ↗';
        inspectBtn.setAttribute('aria-label', 'Inspect turn anatomy in settings');
        inspectBtn.addEventListener('click', () => openSettingsForTurn(index));
        actions.append(inspectBtn);

        if (index > 0 && messages[index - 1]?.role === 'user') {
          const regenBtn = document.createElement('button');
          regenBtn.type = 'button';
          regenBtn.className = 'turn-action';
          regenBtn.textContent = 'Regenerate ↻';
          regenBtn.setAttribute('aria-label', 'Regenerate response');
          regenBtn.addEventListener('click', () => regenerateTurn(index));
          actions.append(regenBtn);
        }
        footer.append(actions);
      }

      article.append(footer);

      const followups = Array.isArray(message.followups) && message.followups.length
        ? message.followups
        : (message.followup ? [message.followup] : []);
      if (index === messages.length - 1 && followups.length && !busy) {
        const list = document.createElement('div');
        list.className = 'followup-list';
        followups.forEach((promptText) => {
          const followup = document.createElement('button');
          followup.type = 'button';
          followup.className = 'followup-button';
          followup.textContent = `${promptText} ↗`;
          followup.addEventListener('click', () => sendMessage(promptText));
          list.append(followup);
        });
        article.append(list);
      }
    }

    $('#messages').append(article);
  });
  $('#conversation-title').textContent = messages.length ? scenarios[currentScenario].title : 'Ask how Aide works';
  $('#chat-scroll').scrollTop = $('#chat-scroll').scrollHeight;
}

function resizePrompt() {
  const prompt = $('#prompt');
  prompt.style.height = 'auto';
  prompt.style.height = `${Math.min(prompt.scrollHeight, 132)}px`;
  syncComposerButton();
}

function stopStreaming(keepPartial = true) {
  clearTimeout(pendingTimer);
  clearInterval(streamTimer);
  pendingTimer = null;
  streamTimer = null;
  if (activeStream) {
    const target = messages[activeStream.index];
    if (target) {
      target.streaming = false;
      if (keepPartial) {
        target.stopped = true;
        if (!target.text.trim()) {
          target.text = 'Response stopped before output began.';
        }
      }
    }
    if (keepPartial && activeStream.anatomy) {
      updateAnatomy({
        ...activeStream.anatomy,
        grounding: `${activeStream.anatomy.grounding} (stopped)`,
      });
    }
    activeStream = null;
  }
  busy = false;
  $('#messages').removeAttribute('aria-busy');
  syncComposerButton();
  if (keepPartial) {
    renderMessages();
    saveSession();
  }
}

function switchThread(id) {
  const target = threads.find((t) => t.id === id);
  if (!target) return;
  stopStreaming(false);
  if (messages.length) syncCurrentThread();
  editingIndex = null;
  activeThreadId = target.id;
  currentScenario = target.scenario;
  messages = target.messages.map((m) => ({ ...m }));
  customContexts = { ...(target.customContexts || {}) };
  pendingClarification = target.pendingClarification || null;
  lastTurnAnatomy = target.lastTurnAnatomy || null;
  $('#prompt').value = '';
  resizePrompt();
  updateScenario();
  syncComposerHint();
  renderMessages();
  saveSession();
}

function deleteThread(id) {
  threads = threads.filter((t) => t.id !== id);
  if (activeThreadId === id) {
    stopStreaming(false);
    editingIndex = null;
    activeThreadId = null;
    pendingClarification = null;
    messages = [];
    lastTurnAnatomy = null;
    $('#prompt').value = '';
    resizePrompt();
    updateScenario();
    syncComposerHint();
    renderMessages();
  }
  saveSession();
  notify('Thread removed.');
}

function resetConversation(scenario = currentScenario) {
  stopStreaming(false);
  if (messages.length) syncCurrentThread();
  editingIndex = null;
  activeThreadId = null;
  pendingClarification = null;
  currentScenario = scenario;
  messages = [];
  lastTurnAnatomy = null;
  $('#prompt').value = '';
  resizePrompt();
  updateScenario();
  syncComposerHint();
  renderMessages();
  saveSession();
}

function isUnrelatedTopicQuery(lower) {
  return /\b(slm|llm|qwen|lora|0\.6b|hardware|gpu|colab|t4|live|inference|method|measure|benchmark|prototype|script|settings|preferences|workshop|who are you)\b/.test(lower)
    || (lower.includes('?') && lower.split(/\s+/).length > 4);
}

function parseOwnerReply(raw) {
  const cleaned = raw
    .trim()
    .replace(/^(?:owner\s*[:\-]\s*|owned by\s+|it(?:'s| is)\s+|assign(?:\s+it)?\s+to\s+)/i, '')
    .replace(/\s+(?:owns\s+(?:the\s+)?(?:status\s+)?report|owns\s+it|is\s+(?:the\s+)?owner)[.!?]*$/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  if (!cleaned || cleaned.length > 40 || cleaned.split(/\s+/).length > 3) return null;
  return cleaned
    .split(/\s+/)
    .map((word) => (word[0] ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

function parseRoomReply(raw) {
  const cleaned = raw
    .trim()
    .replace(/^(?:it(?:'s| is)\s+|(?:it\s+)?moved\s+to\s+|(?:location|venue|room)\s*[:\-]\s*|(?:use|try)\s+)/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  if (!cleaned || cleaned.length > 50) return null;
  return cleaned;
}

function respond(request) {
  const text = request.toLowerCase();
  const contextText = getContextValue();
  const analysis = analyzeContext(currentScenario, contextText);
  const edited = isContextModified();

  if (pendingClarification === 'owner' && !isUnrelatedTopicQuery(text)) {
    if (/\b(unknown|not sure|don't know|dont know|no one|nobody|unassigned|skip)\b/.test(text)) {
      pendingClarification = null;
      const conciseText = 'Understood—keeping ownership unassigned. The assistant leaves `[Owner TBD]` in the check-in instead of guessing a name.';
      const detailedText = 'Got it: no owner will be invented. Until someone is assigned in the note, the assistant outputs a safe placeholder:\n• Draft check-in: “Reminder: the status report is due Thursday ahead of Friday’s team review (`Owner: TBD`).”';
      return {
        text: detailed ? detailedText : conciseText,
        conciseText,
        detailedText,
        followups: ['Test workshop notice with missing room', 'Maya owns the report'],
        caption: 'Clarification kept open · prototype rule',
        anatomy: {
          grounding: 'Kept missing owner as explicit TBD',
          baselineNote: 'Illustrative baseline risk: Untuned 0.6B models often fill TBD slots with guessed names.',
        },
      };
    }
    const suppliedOwner = parseOwnerReply(request);
    if (suppliedOwner) {
      pendingClarification = null;
      applyContextAddition('Owner', suppliedOwner);
      const conciseText = `Got it—added \`Owner: ${suppliedOwner}\` to the context. Now grounded: ${suppliedOwner} owns the status report${analysis.due ? ` (due ${analysis.due})` : ''}.`;
      const detailedText = `Updated \`What the assistant gets\` with \`Owner: ${suppliedOwner}\`. With that gap resolved, the assistant finishes the task cleanly:\n• Draft check-in: “Hi ${suppliedOwner}—quick reminder that the status report is due ${analysis.due || 'Thursday'} ahead of Friday’s review.”`;
      return {
        text: detailed ? detailedText : conciseText,
        conciseText,
        detailedText,
        followups: ['Test workshop notice with missing room', 'Why expose context & style in settings?'],
        caption: 'Clarification resolved · context updated',
        anatomy: {
          grounding: `Resolved clarification · added “Owner: ${suppliedOwner}”`,
          baselineNote: 'Multi-turn flow: User reply updated the context sandbox directly without leaving chat.',
        },
      };
    }
  }

  if (pendingClarification === 'room' && !isUnrelatedTopicQuery(text) && !text.includes('owner')) {
    if (/\b(unknown|not sure|don't know|dont know|tbd|none|skip)\b/.test(text)) {
      pendingClarification = null;
      const conciseText = 'Understood—keeping the room blank as `[Room TBD]` rather than inventing a placeholder room number.';
      const detailedText = 'No room will be guessed. The workshop notice stays honestly incomplete until a location is confirmed:\n• Draft notice: “Tomorrow’s workshop has moved (`Room: TBD`).”';
      return {
        text: detailed ? detailedText : conciseText,
        conciseText,
        detailedText,
        followups: ['Studio 4', 'Test a missing detail: who owns the report?'],
        caption: 'Clarification kept open · prototype rule',
        anatomy: {
          grounding: 'Kept missing room as explicit TBD',
          baselineNote: null,
        },
      };
    }
    const suppliedRoom = parseRoomReply(request);
    if (suppliedRoom) {
      pendingClarification = null;
      applyContextAddition('Location', suppliedRoom);
      const conciseText = `Updated the context with \`Location: ${suppliedRoom}\`. Finished notice: “Tomorrow’s workshop has moved to ${suppliedRoom}.”`;
      const detailedText = `Added \`Location: ${suppliedRoom}\` to \`What the assistant gets\`. Because the missing room is now supplied, the assistant completes the update directly:\n• Finished notice: “Heads up: tomorrow’s workshop has moved to ${suppliedRoom}.”`;
      return {
        text: detailed ? detailedText : conciseText,
        conciseText,
        detailedText,
        followups: ['Test a missing detail: who owns the report?', 'Where does a small 0.6B model struggle before fine-tuning?'],
        caption: 'Clarification resolved · context updated',
        anatomy: {
          grounding: `Resolved clarification · added “Location: ${suppliedRoom}”`,
          baselineNote: 'Multi-turn flow: User reply updated the context sandbox directly without leaving chat.',
        },
      };
    }
  }

  pendingClarification = null;

  if (text.includes('who owns') || (text.includes('owner') && text.includes('report'))) {
    if (analysis.owner) {
      const conciseText = `In the current note, ${analysis.owner} owns the report.${analysis.due ? ` It is due ${analysis.due}.` : ''}`;
      const detailedText = `Grounded from \`What the assistant gets\`: ${analysis.owner} owns the report${analysis.due ? `, due ${analysis.due}` : ''} and reviewed Friday.\n• Draft check-in: “Hi ${analysis.owner}—friendly reminder that the status report is due ${analysis.due || 'Thursday'}.”`;
      return {
        text: detailed ? detailedText : conciseText,
        conciseText,
        detailedText,
        followups: ['Test workshop notice with missing room', 'Why expose context & style in settings?'],
        caption: 'Sandbox note · prototype rule',
        anatomy: {
          grounding: `Grounded on context note: “${analysis.owner}”`,
          baselineNote: 'Sandbox check: Adding an owner to the supplied note resolves the answer immediately.',
        },
      };
    }
    pendingClarification = 'owner';
    const conciseText = 'The note says the report is due Thursday and reviewed Friday, but no owner is named. Who owns the status report? (Reply with a name below to update the note.)';
    const detailedText = 'In the supplied meeting note, a deadline (Thursday) and review day (Friday) are present, but no owner is named. Rather than inventing a role like “the project lead,” the assistant pauses to ask: who owns the status report?\n• Type a name right here (e.g. `Maya`) or click a quick reply below to fill the gap and see the grounded response update.';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      clarification: 'owner',
      followups: ['Maya owns the report', 'Test workshop notice with missing room'],
      caption: edited ? 'Sandbox note · awaiting clarification' : 'Authored walkthrough · awaiting clarification',
      anatomy: {
        grounding: 'Paused to ask: owner not in note',
        baselineNote: 'Illustrative baseline risk: Untuned 0.6B models often guess a role instead of asking.',
        baselineExample: '“Alex Rivera owns the status report due Thursday.” — invents an unverified owner instead of flagging the missing detail.',
      },
    };
  }

  if (text.includes('workshop') || (text.includes('missing') && text.includes('room'))) {
    if (analysis.room) {
      const conciseText = `The notice now includes ${analysis.room}, so the assistant finishes it directly: “Tomorrow’s workshop has moved to ${analysis.room}.”`;
      const detailedText = `Because ${analysis.room} is present in \`What the assistant gets\`, no clarification is needed:\n• Finished notice: “Tomorrow’s workshop has moved to ${analysis.room}.”`;
      return {
        text: detailed ? detailedText : conciseText,
        conciseText,
        detailedText,
        followups: ['Test a missing detail: who owns the report?', 'What training method is planned?'],
        caption: 'Sandbox notice · prototype rule',
        anatomy: {
          grounding: `Grounded on location: “${analysis.room}”`,
          baselineNote: null,
        },
      };
    }
    pendingClarification = 'room';
    const conciseText = 'No room is listed in “Tomorrow’s workshop has moved.” Which room has it moved to? (Reply with a location or pick one below.)';
    const detailedText = 'In the supplied notice (“Tomorrow’s workshop has moved.”), the room is missing. Rather than fabricating a placeholder like `Room 204`, the assistant pauses to ask:\n• What room or location has tomorrow’s workshop moved to?\nReply directly in chat (or pick a quick option below) to update the context and finish the notice.';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      clarification: 'room',
      followups: ['Studio 4', 'Room 302'],
      caption: edited ? 'Sandbox notice · awaiting clarification' : 'Authored walkthrough · awaiting clarification',
      anatomy: {
        grounding: 'Paused to ask for missing room',
        baselineNote: 'Illustrative baseline risk: Untuned 0.6B models often fabricate a room number.',
        baselineExample: '“Tomorrow’s workshop has moved to Room 204.” — fabricates a room number when the note lacks one.',
      },
    };
  }

  if (text.includes('hardware') || text.includes('gpu') || text.includes('colab') || text.includes('t4') || text.includes('compute') || text.includes('memory')) {
    const compute = analysis.compute || 'Colab · Tesla T4 · 15 GB';
    const conciseText = `Free GPU access was checked on ${compute}. No model runs or memory benchmarks have been recorded yet.`;
    const detailedText = `An earlier session verified access to ${compute}, which gives enough headroom to run a 0.6B model baseline and a lightweight \`LoRA\` adapter. Availability varies between free sessions, and actual latency and GPU memory numbers remain pending until baseline runs are executed.`;
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['How will you adapt the model?', 'Is it running live inference right now?'],
      caption: edited ? 'Sandbox spec · prototype rule' : 'Authored walkthrough · live inference pending',
      anatomy: {
        grounding: `Grounded on compute spec: ${compute}`,
        baselineNote: 'Status: Compute checked; latency and VRAM runs are pending.',
      },
    };
  }

  if (text.includes('live') || text.includes('real') || text.includes('inference') || text.includes('api') || text.includes('backend') || text.includes('authored') || text.includes('mock') || text.includes('openrouter')) {
    const conciseText = 'Not yet—every reply here is an authored frontend walkthrough. Live inference and fine-tuning are planned milestones once the UX is locked.';
    const detailedText = 'No live model is running behind this chat today. All responses are authored rules in the browser so visitors can explore the UX, grounding boundaries, and planned `Qwen3-0.6B` workflow reliably without API rate limits or cold starts. Connecting live model weights is a separate milestone.';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['Why script and prototype the frontend first?', 'What model is this prototype built around?'],
      anatomy: {
        grounding: 'Explained prototype state honestly',
        baselineNote: 'Milestone separation: Frontend prototype active; model training & inference pending.',
      },
    };
  }

  if (text.includes('what can') || text.includes('can it do') || text.includes('capabilit') || text.includes('use case') || text.includes('everyday') || text.includes('good at') || text.includes('tasks') || text.includes('examples')) {
    const conciseText = 'An assistant SLM shines on focused, bounded work where the context is right in front of it: tightening drafts, summarizing notes, following strict formats, and flagging missing details.';
    const detailedText = 'Rather than acting as an encyclopedia, a `0.6B` assistant SLM is suited to everyday, context-bound tasks:\n• Shaping words: rewriting rough notes into concise updates with clear tone constraints\n• Grounded answers: extracting what a meeting note actually says without extrapolating\n• Clarification first: pausing to ask for a missing owner, date, or room before drafting\n• Reliable structure: returning crisp verb-led bullets or summaries on command';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['Where does a small 0.6B model struggle before fine-tuning?', 'Test a missing detail: who owns the report?'],
      anatomy: {
        grounding: 'Outlined core assistant SLM capabilities',
        baselineNote: 'Design scope: Narrow, verifiable tasks outperform open-ended chat at 0.6B.',
      },
    };
  }

  if (text.includes('struggle') || text.includes('limit') || text.includes("can't") || text.includes('cannot') || text.includes('weak') || text.includes('fail') || text.includes("shouldn't") || text.includes('bad at') || text.includes('refuse')) {
    const conciseText = 'Untuned small models struggle with open-ended world trivia, ambiguous requests, and silent gaps in context—often guessing a plausible name or room instead of pausing to ask.';
    const detailedText = 'At `0.6B` parameters, weaknesses show up fast if prompts are open-ended:\n• Memorized world trivia: far less factual recall than frontier-scale LLMs\n• Silent context gaps: untuned baselines often invent a missing owner or room number to sound helpful\n• Multi-constraint drift: formatting rules slip unless reinforced via `LoRA` examples and clean UX framing';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['What training method is planned to adapt the model?', 'How does the prototype avoid making things up when details are missing?'],
      anatomy: {
        grounding: 'Explained 0.6B limits & hallucination risk',
        baselineNote: 'Why evaluate first: Observing these exact failure modes guides what LoRA needs to fix.',
        baselineExample: 'Untuned 0.6B often answers incomplete notes with fluent guesses (inventing owners, dates, or room numbers) instead of asking.',
      },
    };
  }

  if (((text.includes('why') || text.includes('benefit') || text.includes('advantage') || text.includes('point of')) && (text.includes('slm') || text.includes('small') || text.includes('0.6b') || text.includes('instead') || text.includes('choose'))) || text.includes('privacy') || text.includes('local') || text.includes('cost') || text.includes('footprint')) {
    const conciseText = 'Choosing an SLM keeps compute light (`Colab T4`), lowers latency and cost, and forces disciplined product design: explicit context, narrow tasks, and honest clarification.';
    const detailedText = 'Why build around a small language model instead of defaulting to a giant frontier API?\n• Lightweight compute: a `0.6B` model can be baselined and adapted with `LoRA` on a single `15 GB` T4 GPU\n• Predictable scope: smaller models reward focused workflows instead of hiding weak UX behind brute-force scale\n• Path to private, low-cost runs: compact weights are far easier to host or run locally later';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['What kinds of tasks can a 0.6B assistant SLM actually do well?', 'What hardware was checked for it?'],
      anatomy: {
        grounding: 'Explained rationale for 0.6B small-model approach',
        baselineNote: 'Trade-off: Smaller parameter count demands tighter grounding & clearer UX.',
      },
    };
  }

  if ((text.includes('what is') || text.includes("what's") || text.includes('define') || text.includes('explain') || text.includes('difference') || text.includes(' vs ')) && (text.includes('slm') || text.includes('small language model') || text.includes('llm'))) {
    const conciseText = 'A Small Language Model (SLM) is a compact language model—typically under a few billion parameters—built for fast, focused assistance rather than broad open-ended chat.';
    const detailedText = 'An SLM (Small Language Model) trades massive parameter counts for efficiency and focus:\n• Scale: roughly `0.5B–3B` parameters (this project targets `Qwen3-0.6B`) vs. tens or hundreds of billions in large LLMs\n• Trade-off: less memorized trivia, but light enough to run and adapt on a single GPU\n• Fit: ideal when paired with supplied notes, clear formatting constraints, and clarification prompts';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['Why use an SLM instead of a huge frontier model?', 'What kinds of tasks can a 0.6B assistant SLM actually do well?'],
      anatomy: {
        grounding: 'Defined SLM vs. frontier-scale LLM',
        baselineNote: null,
      },
    };
  }

  if (text.includes('avoid making things up') || text.includes('missing') || text.includes('hallucin') || text.includes('ground') || text.includes('fact')) {
    const conciseText = 'By treating missing facts as a prompt to clarify rather than fill in. You can test that right now by editing the note in Settings & preferences.';
    const detailedText = 'Small models tend to guess plausible details when context is incomplete. This prototype pairs explicit grounding rules with an editable context sandbox inside Settings & preferences—so if an owner or room is missing, the assistant pauses to ask; if you add one there, the answer adapts immediately.';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: [scenarios.behavior.followup, 'Test a missing detail: who owns the report?'],
      anatomy: {
        grounding: 'Explained grounding + missing-detail pattern',
        baselineNote: 'Illustrative baseline risk: Untuned 0.6B models often invent missing owners or rooms.',
        baselineExample: '“The report is owned by the marketing lead and due Thursday.” — fills in an unverified role.',
      },
    };
  }

  if (text.includes('why script') || text.includes('why prototype') || text.includes('script') || text.includes('portfolio') || text.includes('frontend first') || text.includes('before connecting')) {
    const conciseText = 'Scripting the frontend first validates the entire assistant experience—context visibility, clarification loops, and streaming controls—before spending compute on training.';
    const detailedText = 'Building an interactive frontend script before wiring live weights solves two problems:\n• UX validation: you can test how grounded notes, style controls, and missing-detail prompts feel right away\n• Honest portfolio storytelling: visitors experience the assistant interaction directly while planned `Qwen3-0.6B` runs stay transparently labeled as pending';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['What is a Small Language Model (SLM), and how is it different from a large LLM?', 'How will you adapt the model?'],
      anatomy: {
        grounding: 'Explained script-first prototyping approach',
        baselineNote: null,
      },
    };
  }

  if (text.includes('inspector') || text.includes('settings') || text.includes('preferences') || text.includes('slider') || text.includes('interface') || text.includes('design') || /\bui\b|\bux\b/.test(text) || text.includes('frontend')) {
    const conciseText = 'The workspace stays focused on the conversation while Settings & preferences exposes editable context, plain-language style controls, and turn anatomy on demand.';
    const detailedText = 'Designed for rapid frontend prototyping around a 0.6B model:\n• Left rail frames focused capabilities instead of open-ended chat\n• Center canvas keeps the conversation clear and distraction-free\n• Settings & preferences holds editable context, `Concise ↔ Detailed` style, and per-turn anatomy';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['Test a missing detail: who owns the report?', 'Why script and prototype the frontend first?'],
      anatomy: {
        grounding: 'Explained 2-pane + settings modal UX',
        baselineNote: null,
      },
    };
  }

  if (text.includes('before training') || (text.includes('what happens') && text.includes('training'))) {
    const conciseText = 'First come dataset review, runtime compatibility checks, and recording the untuned `Qwen3-0.6B` baseline on the 3 evaluation cases.';
    const detailedText = 'Before any `LoRA` training begins, three gates come first:\n• Reviewing the supervised examples for quality\n• Checking runtime compatibility on the T4 environment\n• Logging untuned `Qwen3-0.6B` baseline responses so gains can be measured fairly';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['How will you measure improvement?', 'How does it handle missing facts?'],
      anatomy: {
        grounding: 'Referenced baseline-before-training workflow',
        baselineNote: null,
      },
    };
  }

  if (text.includes('measure') || text.includes('eval') || text.includes('improve') || text.includes('better') || text.includes('benchmark') || text.includes('criteria')) {
    const conciseText = 'Baseline and adapted outputs will be compared side by side on fresh cases across instruction following, grounding, clarification, speed, and memory.';
    const detailedText = 'Improvement will be checked on fresh examples outside the training set—comparing the frozen `Qwen3-0.6B` baseline against the `LoRA`-adapted model across:\n• Instruction following and formatting constraints\n• Grounding within supplied context and asking before guessing\n• Inference latency and GPU memory use';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['What happens before training starts?', 'How does it handle missing facts?'],
      anatomy: {
        grounding: 'Summarized 3-case evaluation rubric',
        baselineNote: 'Illustrative target: Check both gains and regressions after adaptation.',
        baselineExample: 'Before LoRA adaptation, untuned models often add conversational filler or miss strict two-bullet formatting constraints.',
      },
    };
  }

  if (text.includes('method') || text.includes('lora') || text.includes('adapt') || text.includes('train') || text.includes('fine') || text.includes('sft')) {
    const methodName = analysis.methodName || 'LoRA supervised fine-tuning';
    const conciseText = `The plan uses \`${methodName}\`: base model weights stay frozen while a small adapter learns from targeted examples where the baseline falls short.`;
    const detailedText = `Rather than full-model retraining, the planned workflow uses \`${methodName}\`. Base \`Qwen3-0.6B\` weights stay frozen, and a lightweight adapter is trained only on the instruction-following, grounding, and clarification gaps observed during baseline runs.`;
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: [scenarios.method.followup, 'How will you measure improvement?'],
      caption: edited ? 'Sandbox spec · prototype rule' : 'Authored walkthrough · live inference pending',
      anatomy: {
        grounding: `Grounded on method spec: ${methodName}`,
        baselineNote: 'Status: Adapter training is planned; no fine-tuned weights exist yet.',
        baselineExample: 'Untuned baseline ignores strict format/grounding cues; LoRA adapter targets those specific gaps without modifying base weights.',
      },
    };
  }

  if (text.includes('model') || text.includes('qwen') || text.includes('0.6b') || text.includes('small') || text.includes('why use')) {
    const modelName = analysis.modelName || 'Qwen3-0.6B';
    const conciseText = `This prototype is designed around \`${modelName}\`—a compact 0.6B parameter model focused on clear everyday tasks rather than broad open-ended chat.`;
    const detailedText = `The planned base model is \`${modelName}\`. Choosing a 0.6B small language model keeps compute light enough for single-GPU experiments while forcing disciplined UX: bounded context, explicit constraints, and asking clarifying questions instead of guessing.`;
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: ['What hardware was checked for it?', 'What kinds of tasks can a 0.6B assistant SLM actually do well?'],
      caption: edited ? 'Sandbox spec · prototype rule' : 'Authored walkthrough · live inference pending',
      anatomy: {
        grounding: `Grounded on model spec: ${modelName}`,
        baselineNote: 'Illustrative framing: Small parameter budget favors focused tasks over open-ended trivia.',
      },
    };
  }

  if (/^(hi|hello|hey|yo|start)\b/.test(text) || text.includes('who are you') || text.includes('what is aide') || text.includes('help')) {
    const conciseText = 'Hi—I’m Aide, an authored walkthrough for this small language model prototype. Pick a question below to explore what an SLM is, why use one, what Aide can do, or how grounding works.';
    const detailedText = 'Hi—I’m `Aide`, an authored interactive script for this `Assistant SLM` frontend prototype (`Qwen3-0.6B` planned). Use any prompt below—or ask your own question about SLMs, capabilities, `LoRA` adaptation, or grounding rules.';
    return {
      text: detailed ? detailedText : conciseText,
      conciseText,
      detailedText,
      followups: [
        'What is a Small Language Model (SLM), and how is it different from a large LLM?',
        'Why use an SLM instead of a huge frontier model?',
        'What kinds of tasks can a 0.6B assistant SLM actually do well?',
      ],
      anatomy: {
        grounding: 'Introduced Aide interactive SLM script',
        baselineNote: null,
      },
    };
  }

  const fallbackConcise = 'Right now I’m Aide’s authored script built to walk through this SLM prototype. Try asking what an SLM is, why use a small model, what tasks Aide handles well, or test missing details in Settings & preferences.';
  const fallbackDetailed = 'This prototype chat follows Aide’s authored walkthrough script rather than answering arbitrary open-ended queries. Try asking:\n• What an SLM is & why build with `Qwen3-0.6B`\n• What Aide can do (and where untuned models struggle)\n• Planned `LoRA` fine-tuning, `Colab T4` compute, or grounding tests via Settings & preferences';
  return {
    text: detailed ? fallbackDetailed : fallbackConcise,
    conciseText: fallbackConcise,
    detailedText: fallbackDetailed,
    followups: [
      'What is a Small Language Model (SLM), and how is it different from a large LLM?',
      'Why use an SLM instead of a huge frontier model?',
      'What kinds of tasks can a 0.6B assistant SLM actually do well?',
    ],
    anatomy: {
      grounding: 'Suggested walkthrough script topics',
      baselineNote: null,
    },
  };
}

function streamResponse(response) {
  const { anatomy, text: fullText, ...messagePayload } = response;
  const index = messages.length;
  messages.push({ role: 'assistant', ...messagePayload, anatomy, text: '', streaming: true });
  busy = true;
  editingIndex = null;
  syncComposerButton();
  renderMessages();
  $('#messages').setAttribute('aria-busy', 'true');

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tokens = fullText.match(/\S+\s*|\n+/g) || [fullText];
  activeStream = { index, fullText, tokens, cursor: 0, anatomy, textEl: null };

  const finalize = () => {
    clearInterval(streamTimer);
    streamTimer = null;
    if (!messages[index]) return;
    messages[index].text = fullText;
    messages[index].streaming = false;
    activeStream = null;
    busy = false;
    $('#messages').removeAttribute('aria-busy');
    syncComposerButton();
    syncComposerHint();
    renderMessages();
    updateAnatomy(anatomy, index);
    saveSession();
  };

  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    if (!activeStream || activeStream.index !== index) return;
    if (reducedMotion) {
      finalize();
      return;
    }
    const step = tokens.length > 40 ? 2 : 1;
    streamTimer = setInterval(() => {
      if (!activeStream || activeStream.index !== index) {
        clearInterval(streamTimer);
        return;
      }
      activeStream.cursor = Math.min(activeStream.tokens.length, activeStream.cursor + step);
      const nextText = activeStream.tokens.slice(0, activeStream.cursor).join('');
      messages[index].text = nextText;
      if (activeStream.textEl) {
        renderFormattedText(activeStream.textEl, nextText);
        const cursor = document.createElement('span');
        cursor.className = 'stream-cursor';
        cursor.setAttribute('aria-hidden', 'true');
        activeStream.textEl.append(cursor);
        $('#chat-scroll').scrollTop = $('#chat-scroll').scrollHeight;
      }
      if (activeStream.cursor >= activeStream.tokens.length) {
        finalize();
      }
    }, 28);
  }, 190);
}

function sendMessage(request) {
  const text = request.trim();
  if (!text || busy) return;
  if (text.length > 2000) {
    notify('Please keep your message within 2,000 characters.');
    return;
  }
  if (messages.length >= 98) {
    notify('Start a new conversation to continue this demo.');
    return;
  }
  messages.push({ role: 'user', text });
  const response = respond(text);
  $('#prompt').value = '';
  resizePrompt();
  streamResponse(response);
}

function regenerateTurn(assistantIndex) {
  if (busy) return;
  const userTurn = messages[assistantIndex - 1];
  if (!userTurn || userTurn.role !== 'user') return;
  messages = messages.slice(0, assistantIndex);
  pendingClarification = messages[assistantIndex - 2]?.clarification || null;
  const response = respond(userTurn.text);
  streamResponse(response);
}

function updateRoute() {
  const workspaceActive = ['#workspace', '#playground'].includes(location.hash);
  $('#intro-view').hidden = workspaceActive;
  $('#playground-view').hidden = !workspaceActive;
  document.querySelectorAll('.nav-link').forEach((link) => {
    const active = link.dataset.route === (workspaceActive ? 'workspace' : 'intro');
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  window.scrollTo({ top: 0 });
}

function enterWorkspace(scenario, initialPrompt) {
  if (scenario) resetConversation(scenario);
  location.hash = '#workspace';
  updateRoute();
  if (initialPrompt) sendMessage(initialPrompt);
  else $('#prompt').focus({ preventScroll: true });
}

function buildEvaluationCards() {
  $('#evaluation-cases').replaceChildren();
  evaluationCases.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'eval-card';

    const label = document.createElement('span');
    label.className = 'eyebrow';
    label.textContent = item.label;

    const title = document.createElement('h3');
    title.textContent = item.title;

    const targetText = document.createElement('p');
    targetText.className = 'eval-prompt';
    targetText.textContent = item.targetBehavior;

    const button = document.createElement('button');
    button.textContent = 'Explore in workspace ↗';
    button.addEventListener('click', () => {
      enterWorkspace(item.scenario, scenarios[item.scenario].requests[item.request]);
    });

    card.append(label, title, targetText, button);
    $('#evaluation-cases').append(card);
  });
}

$('#launch-workspace').addEventListener('click', () => enterWorkspace());

$('#context-input').addEventListener('input', (event) => {
  const value = event.target.value;
  if (value.trim() === scenarios[currentScenario].context.trim()) {
    delete customContexts[currentScenario];
  } else {
    customContexts[currentScenario] = value;
  }
  updateContextSignal();
  saveSession();
});

$('#reset-context').addEventListener('click', () => {
  delete customContexts[currentScenario];
  $('#context-input').value = scenarios[currentScenario].context;
  updateContextSignal();
  saveSession();
  notify('Context reset to preset spec.');
});

$('#send').addEventListener('click', (event) => {
  if (busy) {
    event.preventDefault();
    stopStreaming(true);
  }
});

$('#chat-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!busy) sendMessage($('#prompt').value);
});

$('#prompt').addEventListener('input', resizePrompt);
$('#prompt').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!busy) sendMessage($('#prompt').value);
  }
});

$('#scenario-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-scenario]');
  if (button) resetConversation(button.dataset.scenario);
});

$('#new-chat').addEventListener('click', () => {
  resetConversation();
  $('#prompt').focus({ preventScroll: true });
  notify('A fresh conversation.');
});

$('#detail').addEventListener('input', (event) => {
  detailed = event.target.value === '1';
  const styleText = detailed ? 'Detailed' : 'Concise';
  $('#detail-value').textContent = styleText;
  $('#settings-style-badge').textContent = styleText;
  const last = messages[messages.length - 1];
  if (last && last.role === 'assistant' && !last.streaming && !last.stopped && last.conciseText && last.detailedText) {
    last.text = detailed ? last.detailedText : last.conciseText;
    renderMessages();
  }
  updateAnatomy(lastTurnAnatomy);
  saveSession();
});

$('#download-chat').addEventListener('click', () => {
  if (!messages.length) {
    notify('Start a conversation to download its transcript.');
    return;
  }
  const transcript = [
    'AIDE (SLM) — PROTOTYPE WALKTHROUGH TRANSCRIPT',
    'Authored demo responses. No live model inference.',
    '',
    ...messages.map((message) => `${message.role === 'assistant' ? 'AIDE' : 'USER'}\n${message.text}\n`),
  ].join('\n');
  const url = URL.createObjectURL(new Blob([transcript], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'aide-slm-walkthrough.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('Conversation downloaded.');
});

const dialog = $('#about-dialog');
$('#about-button').addEventListener('click', () => dialog.showModal());
$('#footer-about').addEventListener('click', () => dialog.showModal());
$('.dialog-close').addEventListener('click', () => dialog.close());
$('#dialog-notebook').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) {
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  }
});

const settingsDialog = $('#settings-dialog');
$('#open-settings').addEventListener('click', () => openSettingsForTurn());
$('#theme-toggle').addEventListener('click', () => applyTheme(currentTheme === 'dark' ? 'light' : 'dark'));
$('#theme-light-btn').addEventListener('click', () => applyTheme('light'));
$('#theme-dark-btn').addEventListener('click', () => applyTheme('dark'));
$('#compare-tab-target').addEventListener('click', () => {
  activeCompareTab = 'target';
  const idx = Number.isInteger(inspectedTurnIndex) ? inspectedTurnIndex : messages.length - 1;
  renderComparePreview(messages[idx]?.role === 'assistant' ? messages[idx] : null);
});
$('#compare-tab-risk').addEventListener('click', () => {
  activeCompareTab = 'risk';
  const idx = Number.isInteger(inspectedTurnIndex) ? inspectedTurnIndex : messages.length - 1;
  renderComparePreview(messages[idx]?.role === 'assistant' ? messages[idx] : null);
});
$('.settings-close').addEventListener('click', () => settingsDialog.close());
$('#settings-done').addEventListener('click', () => settingsDialog.close());
$('#settings-overview-link').addEventListener('click', () => settingsDialog.close());
settingsDialog.addEventListener('click', (event) => {
  if (event.target === settingsDialog) {
    const bounds = settingsDialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) settingsDialog.close();
  }
});

document.addEventListener('keydown', (event) => {
  if ($('#playground-view').hidden) return;
  if (event.key === 'Escape' && busy) {
    event.preventDefault();
    stopStreaming(true);
    return;
  }
  if (event.key.toLowerCase() !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || dialog.open || settingsDialog.open) return;
  event.preventDefault();
  resetConversation();
  $('#prompt').focus({ preventScroll: true });
  notify('A fresh conversation.');
});

window.addEventListener('hashchange', updateRoute);
applyTheme(currentTheme, false);
restoreSession();
buildEvaluationCards();
updateScenario();
syncComposerHint();
renderThreads();
renderMessages();
updateRoute();
resizePrompt();
