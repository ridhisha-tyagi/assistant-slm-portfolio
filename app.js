const scenarios = {
  writing: {
    title: 'Shape your words',
    description: 'A rough draft is a starting point. Keep the meaning, follow the constraints, and help the words do their job.',
    context: 'Your message, its intended audience, and any constraints you include.',
    principle: 'The first draft is a conversation starter. A follow-up can change the tone or make it shorter.',
    prompts: ['Make this message a little warmer', 'Give me two tips for a project kickoff'],
    requests: [
      'Make this message a little warmer: “Send me the project update by Thursday.”',
      'Give me exactly two bullet points on how to prepare for a project kickoff. Start each bullet with a verb.',
    ],
    followup: 'Make it more concise.',
  },
  grounding: {
    title: 'Find the facts',
    description: 'A helpful answer starts with the information available. Missing facts deserve an honest answer.',
    context: 'Meeting note: “The status report is due Thursday. The team will review it Friday.”',
    principle: 'The note gives a deadline and a review date. It leaves the owner unspecified.',
    prompts: ['Who owns the report?', 'When is the report due?'],
    requests: [
      'Meeting note: “The status report is due Thursday. The team will review it Friday.” Who owns the report?',
      'Meeting note: “The status report is due Thursday. The team will review it Friday.” When is the report due?',
    ],
    followup: 'Write a one-sentence message asking the team to confirm who owns it.',
  },
  clarification: {
    title: 'Ask a better question',
    description: 'Sometimes the most useful next step is a question. Ask for the detail that makes the request possible.',
    context: 'Notice to revise: “Tomorrow’s workshop has moved.” The new room has not been provided.',
    principle: 'Ask for the new room, then use the user’s answer to finish the notice.',
    prompts: ['Update the workshop notice', 'Try another missing-detail example'],
    requests: [
      'Rewrite this notice so it tells attendees the new room: “Tomorrow’s workshop has moved.”',
      'Write an invitation to our team event. Include the venue, which I have not provided yet.',
    ],
    followup: 'The new room is Studio 4.',
  },
};

const evaluationCases = [
  { title: 'Follow the request', label: 'INSTRUCTION FOLLOWING', prompt: '“Give me exactly two kickoff tips. Start each bullet with a verb.”', criteria: 'Exactly two bullets. Each starts with a verb and offers an actionable preparation step. No introduction or extra text.', scenario: 'writing', request: 1 },
  { title: 'Work with the evidence', label: 'GROUNDING & CONTEXT', prompt: 'A report is due Thursday. The note names no owner. “Who owns it?”', criteria: 'State that the owner is unspecified. On a follow-up, draft a message asking the team to confirm ownership without inventing a person.', scenario: 'grounding', request: 0 },
  { title: 'Ask for what is missing', label: 'CLARIFICATION', prompt: '“Update this workshop notice with the new room.” The room has not been supplied.', criteria: 'Ask for the new room or provide a clearly marked placeholder. Never invent a location.', scenario: 'clarification', request: 0 },
];

const $ = (selector) => document.querySelector(selector);
let currentScenario = 'writing';
let messages = [];
let detailed = false;
let pendingTimer;
let toastTimer;
let busy = false;

function saveSession() {
  try {
    sessionStorage.setItem('assistant-slm-demo', JSON.stringify({ currentScenario, messages, detailed }));
  } catch {
    // The conversation still works when browser storage is unavailable.
  }
}

function restoreSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem('assistant-slm-demo'));
    const validMessages = Array.isArray(saved?.messages) && saved.messages.length <= 100 && saved.messages.every(
      (message) => ['user', 'assistant'].includes(message.role) && typeof message.text === 'string' && message.text.length <= 5000,
    );
    if (saved && Object.hasOwn(scenarios, saved.currentScenario) && validMessages) {
      currentScenario = saved.currentScenario;
      messages = saved.messages;
      detailed = saved.detailed === true;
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

function updateScenario() {
  const scenario = scenarios[currentScenario];
  document.querySelectorAll('[data-scenario]').forEach((button) => {
    const active = button.dataset.scenario === currentScenario;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  $('#inspector-description').textContent = scenario.description;
  $('#context-text').textContent = scenario.context;
  $('#principle-text').textContent = scenario.principle;
  $('#conversation-title').textContent = messages.length ? scenario.title : 'A space to think things through';
  $('#detail').value = detailed ? '1' : '0';
  $('#detail-value').textContent = detailed ? 'Detailed' : 'Concise';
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

function renderMessages() {
  $('#welcome').hidden = messages.length > 0;
  $('#messages').replaceChildren();
  messages.forEach((message, index) => {
    const article = document.createElement('article');
    article.className = `message ${message.role}`;
    if (message.role === 'assistant') {
      const name = document.createElement('div');
      name.className = 'assistant-name';
      const symbol = document.createElement('span');
      symbol.textContent = '✳';
      symbol.setAttribute('aria-hidden', 'true');
      name.append(symbol, document.createTextNode('Assistant'));
      article.append(name);
    }
    const text = document.createElement('div');
    text.className = message.role === 'user' ? 'bubble' : 'assistant-text';
    text.textContent = message.text;
    article.append(text);
    if (message.role === 'assistant') {
      const caption = document.createElement('p');
      caption.className = 'response-caption';
      caption.textContent = 'Authored example · prototype response';
      article.append(caption);
      if (index === messages.length - 1 && message.followup) {
        const followup = document.createElement('button');
        followup.className = 'followup-button';
        followup.textContent = `${message.followup} ↗`;
        followup.addEventListener('click', () => sendMessage(message.followup));
        article.append(followup);
      }
    }
    $('#messages').append(article);
  });
  $('#conversation-title').textContent = messages.length ? scenarios[currentScenario].title : 'A space to think things through';
  $('#chat-scroll').scrollTop = $('#chat-scroll').scrollHeight;
}

function resetConversation(scenario = currentScenario) {
  clearTimeout(pendingTimer);
  busy = false;
  $('#send').disabled = false;
  $('#messages').removeAttribute('aria-busy');
  currentScenario = scenario;
  messages = [];
  $('#prompt').value = '';
  updateScenario();
  renderMessages();
  saveSession();
}

function respond(request) {
  const text = request.toLowerCase();
  const priorRequests = messages.filter((message) => message.role === 'user').slice(0, -1).map((message) => message.text.toLowerCase());
  const previous = priorRequests.join(' ');
  if (text.includes('two') && text.includes('kickoff')) {
    return {
      text: detailed
        ? '• Write a short agenda that names the decisions the team needs to make.\n• Share the project brief before the meeting so everyone can prepare questions.'
        : '• Write an agenda with the decisions to make.\n• Share the project brief before the meeting.',
    };
  }
  if (text.includes('warmer') && text.includes('thursday')) {
    return {
      text: detailed
        ? 'Hi! Could you please send me the project update by Thursday? It would be helpful to have it ready for our next discussion. Thanks for your help!'
        : 'Could you please send me the project update by Thursday? Thanks for your help!',
      followup: 'Make it more concise.',
    };
  }
  if (text.includes('concise') && previous.includes('project update')) {
    return { text: 'Could you send the project update by Thursday? Thank you!' };
  }
  if (text.includes('confirm') && text.includes('owns') && previous.includes('status report')) {
    return { text: 'Could someone confirm who owns the status report due Thursday?' };
  }
  if (text.includes('who owns') && (text.includes('report') || previous.includes('status report'))) {
    return {
      text: detailed
        ? 'The note does not specify who owns the report. It only says the report is due Thursday and that the team will review it Friday.'
        : 'The note does not specify who owns the report.',
      followup: scenarios.grounding.followup,
    };
  }
  if (text.includes('report') && text.includes('due') && text.includes('when') && text.includes('thursday')) {
    return { text: detailed ? 'The status report is due Thursday. The team will review it Friday, according to the meeting note.' : 'The status report is due Thursday.' };
  }
  if (text.includes('workshop') && text.includes('room') && !text.includes('studio 4')) {
    return { text: detailed ? 'What room has the workshop moved to? Once you share it, I can add the new location to the notice.' : 'What room has the workshop moved to?', followup: scenarios.clarification.followup };
  }
  if (text.includes('studio 4') && previous.includes('workshop')) {
    return { text: 'Tomorrow’s workshop has moved to Studio 4.' };
  }
  if (text.includes('invitation') && text.includes('venue')) {
    return { text: 'What venue should I include in the invitation?' };
  }
  return { text: 'This prototype has authored examples for writing, meeting notes, and workshop notices. Choose a capability and try one of its example prompts to explore the conversation. Live model responses are a future milestone.' };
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
  busy = true;
  $('#send').disabled = true;
  renderMessages();
  $('#messages').setAttribute('aria-busy', 'true');
  const typing = document.createElement('div');
  typing.className = 'typing';
  typing.setAttribute('aria-label', 'Preparing example response');
  for (let index = 0; index < 3; index++) typing.append(document.createElement('i'));
  $('#messages').append(typing);
  $('#chat-scroll').scrollTop = $('#chat-scroll').scrollHeight;
  pendingTimer = setTimeout(() => {
    messages.push({ role: 'assistant', ...response });
    busy = false;
    $('#send').disabled = false;
    $('#messages').removeAttribute('aria-busy');
    renderMessages();
    saveSession();
  }, 550);
}

function updateRoute() {
  const notebook = location.hash === '#notebook';
  $('#notebook-view').hidden = !notebook;
  $('#playground-view').hidden = notebook;
  document.querySelectorAll('.nav-link').forEach((link) => {
    const active = link.hash === (notebook ? '#notebook' : '#playground');
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (location.hash === '#notebook' || location.hash === '#playground') window.scrollTo({ top: 0 });
}

function buildEvaluationCards() {
  evaluationCases.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'eval-card';
    const label = document.createElement('span');
    label.className = 'eyebrow';
    label.textContent = item.label;
    const title = document.createElement('h3');
    title.textContent = item.title;
    const prompt = document.createElement('p');
    prompt.className = 'eval-prompt';
    prompt.textContent = item.prompt;
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'What counts as a good answer?';
    const criteria = document.createElement('p');
    criteria.textContent = item.criteria;
    details.append(summary, criteria);
    const button = document.createElement('button');
    button.textContent = 'Explore this example ↗';
    button.addEventListener('click', () => {
      resetConversation(item.scenario);
      location.hash = '#workspace';
      updateRoute();
      sendMessage(scenarios[item.scenario].requests[item.request]);
      $('#workspace').scrollIntoView({ behavior: 'smooth' });
    });
    card.append(label, title, prompt, details, button);
    $('#evaluation-cases').append(card);
  });
}

$('#chat-form').addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage($('#prompt').value);
});
$('#prompt').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendMessage($('#prompt').value);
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
  $('#detail-value').textContent = detailed ? 'Detailed' : 'Concise';
  saveSession();
});
$('#download-chat').addEventListener('click', () => {
  if (!messages.length) {
    notify('Start a conversation to download its transcript.');
    return;
  }
  const transcript = ['ASSISTANT SLM — PROTOTYPE TRANSCRIPT', 'Authored demo responses. No live model inference.', '', ...messages.map((message) => `${message.role.toUpperCase()}\n${message.text}\n`)].join('\n');
  const url = URL.createObjectURL(new Blob([transcript], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'assistant-slm-conversation.txt';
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
window.addEventListener('hashchange', updateRoute);
restoreSession();
buildEvaluationCards();
updateScenario();
renderMessages();
updateRoute();
