/* Visual installer for AI-agents_workbench. No framework, no build step. */

const token =
  window.AIW_TOKEN ||
  new URLSearchParams(location.search).get('token') ||
  '';
const hasToken = Boolean(token) && token !== '__AIW_TOKEN__';

const state = {
  data: null,
  options: null,
  plan: null,
  wirePreview: null,
  commands: [],
  step: 1,
  running: false,
  source: null,
  gitSource: null,
  gitNotice: null,
  events: []
};

const el = (id) => document.getElementById(id);

async function api(path, { method = 'GET', body } = {}) {
  const separator = path.includes('?') ? '&' : '?';
  const url = `${path}${separator}token=${encodeURIComponent(token)}`;
  const response = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok) {
    const error = new Error(data.message || `Request failed (${response.status})`);
    error.code = data.code;
    throw error;
  }
  return data;
}

function showStep(step) {
  state.step = step;
  for (const panel of document.querySelectorAll('.panel')) {
    const active = Number(panel.dataset.panel) === step;
    panel.hidden = !active;
    panel.classList.toggle('active', active);
  }
  for (const item of document.querySelectorAll('.steps li')) {
    const index = Number(item.dataset.step);
    item.classList.toggle('active', index === step);
    item.classList.toggle('done', index < step);
    if (index === step) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
  const heading = document.querySelector(`.panel[data-panel="${step}"] h2`);
  if (heading) {
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: false });
  }
}

function text(value, className) {
  const node = document.createElement('span');
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function badge(label, kind) {
  return text(label, `badge ${kind}`);
}

function card({ title, value, detail, kind }) {
  const wrapper = document.createElement('div');
  wrapper.className = `card${kind ? ` ${kind}` : ''}`;
  const heading = document.createElement('h3');
  heading.textContent = title;
  wrapper.append(heading, text(value, 'value'));
  if (detail) wrapper.append(text(detail, 'detail'));
  return wrapper;
}

function renderEnvironment() {
  const data = state.data;
  const container = el('env-cards');
  container.replaceChildren();

  container.append(card({
    title: 'Node.js',
    value: `v${data.node.version}`,
    detail: data.node.ok ? 'Ready. Version 22 or later.' : 'Version 22 or later is required.',
    kind: data.node.ok ? 'ok' : 'err'
  }));

  const gitDetail = data.git.installed
    ? data.git.commandPath
    : data.packageManager
      ? 'Git is optional. Install it for version control.'
      : 'Install Git manually if you want version control.';
  const gitCard = card({
    title: 'Git',
    value: data.git.installed ? (data.git.version || 'installed') : 'Not found',
    detail: gitDetail,
    kind: data.git.installed ? 'ok' : ''
  });

  if (!data.git.installed) {
    if (data.gitInstallCommand) {
      const command = document.createElement('code');
      command.className = 'git-command';
      command.textContent = data.gitInstallCommand;
      gitCard.append(command);
    }
    if (data.gitInstallAvailable) {
      const actions = document.createElement('div');
      actions.className = 'card-actions';
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'install-git';
      button.className = 'btn small';
      button.textContent = 'Install Git';
      button.addEventListener('click', () => installGit());
      actions.append(button);
      gitCard.append(actions);
    }
    const gitLog = document.createElement('pre');
    gitLog.id = 'git-log';
    gitLog.className = 'log mini';
    gitLog.hidden = true;
    gitLog.setAttribute('aria-live', 'polite');
    gitCard.append(gitLog);
  }

  container.append(gitCard);

  const banner = el('env-banner');
  if (state.gitNotice) {
    banner.hidden = false;
    banner.textContent = state.gitNotice;
  } else {
    banner.hidden = true;
  }

  container.append(card({
    title: 'System',
    value: `${data.platform} ${data.arch}`,
    detail: `Template ${data.version ? `v${data.version}` : 'version unknown'} · ${data.payloadTotal} files`
  }));

  container.append(card({
    title: 'Source',
    value: data.sourceRoot,
    detail: 'The installer reads the template from this folder.'
  }));

  el('subtitle').textContent = `Visual installer${data.version ? ` · v${data.version}` : ''}`;
  el('footer-version').textContent = data.version ? `v${data.version}` : '';

  const grid = el('harness-grid');
  grid.replaceChildren();
  const selected = new Set(state.options.harnesses);
  for (const harness of data.harnesses) {
    const label = document.createElement('label');
    label.className = `harness${harness.detected ? ' detected' : ''}`;

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = harness.id;
    input.checked = selected.has(harness.id);
    input.addEventListener('change', () => {
      if (input.checked) state.options.harnesses.add(harness.id);
      else state.options.harnesses.delete(harness.id);
    });

    const body = document.createElement('span');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = harness.name;
    body.append(name);
    body.append(text(
      harness.detected ? 'Detected on this machine.' : harness.hint,
      'meta'
    ));
    body.append(document.createElement('br'));
    body.append(badge(harness.detected ? 'detected' : 'not found', harness.detected ? 'ok' : 'warn'));
    label.append(input, body);
    grid.append(label);
  }

  el('to-configure').disabled = !data.node.ok;
}

function appendTo(pre, message, level) {
  if (!pre) return;
  const line = document.createElement('div');
  if (level) line.className = level;
  line.textContent = message;
  pre.append(line);
  pre.scrollTop = pre.scrollHeight;
}

async function refreshEnvironment() {
  state.data = await api('/api/state');
  const known = new Set(state.data.harnesses.map((harness) => harness.id));
  state.options.harnesses = new Set([...state.options.harnesses].filter((id) => known.has(id)));
  renderEnvironment();
  applyOptionsToForm();
}

function attachGitEvents() {
  if (state.gitSource) state.gitSource.close();
  const source = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
  state.gitSource = source;
  const log = el('git-log');
  if (log) log.hidden = false;
  const button = el('install-git');
  if (button) {
    button.disabled = true;
    button.textContent = 'Installing Git…';
  }

  source.addEventListener('log', (event) => {
    const data = JSON.parse(event.data);
    appendTo(log, data.message);
  });

  const finish = async (ok, message) => {
    source.close();
    state.gitSource = null;
    if (ok) {
      state.gitNotice = 'Git installed. The environment is ready.';
      await refreshEnvironment();
      return;
    }
    appendTo(log, `error: ${message}`, 'error');
    const current = el('install-git');
    if (current) {
      current.disabled = false;
      current.textContent = 'Install Git';
    }
  };

  source.addEventListener('done', () => finish(true));
  source.addEventListener('failed', (event) => {
    const data = JSON.parse(event.data);
    finish(false, data.message || 'Git installation failed');
  });
  source.addEventListener('cancelled', () => finish(false, 'Git installation cancelled'));
}

async function installGit() {
  const log = el('git-log');
  const button = el('install-git');
  if (button) {
    button.disabled = true;
    button.textContent = 'Installing Git…';
  }
  if (log) {
    log.hidden = false;
    log.textContent = '';
  }
  try {
    const response = await api('/api/install-git', { method: 'POST' });
    appendTo(log, `running ${response.command}`);
    attachGitEvents();
  } catch (error) {
    appendTo(log, `error: ${error.message}`, 'error');
    if (button) {
      button.disabled = false;
      button.textContent = 'Install Git';
    }
  }
}

function readOptions() {
  return {
    dest: el('dest').value.trim(),
    harnesses: [...state.options.harnesses],
    copyLinks: el('opt-copy').checked,
    globalConfig: el('opt-global').checked,
    wire: el('opt-wire').checked,
    wireCopy: el('opt-wire-copy').checked,
    linkCli: el('opt-link').checked,
    verify: el('verify').value
  };
}
function applyOptionsToForm() {
  const options = state.options;
  el('dest').value = options.dest || state.data.defaultDestination;
  el('dest-hint').textContent = `Default: ${state.data.defaultDestination}`;
  el('opt-copy').checked = options.copyLinks;
  el('opt-global').checked = options.globalConfig;
  el('opt-wire').checked = options.wire;
  el('opt-wire-copy').checked = options.wireCopy;
  applyLinkAvailability();
  el('verify').value = options.verify;
  el('opt-wire-copy').disabled = !options.wire;
}

function applyLinkAvailability() {
  const { available, reason } = state.data.cliLink;
  const option = el('opt-link');
  option.disabled = !available;
  option.checked = available && state.options.linkCli;
  const hint = el('opt-link-hint');
  hint.hidden = available;
  hint.textContent = reason;
}

function showLinkConflict(error) {
  state.data.cliLink = { available: false, reason: error.message };
  state.options.linkCli = false;
  applyLinkAvailability();
  showStep(2);
}

function syncWireCopyState() {
  el('opt-wire-copy').disabled = !el('opt-wire').checked;
}

function showConfigureError(message) {
  const box = el('configure-error');
  if (!message) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  box.hidden = false;
  box.textContent = message;
}

async function validate() {
  showConfigureError('');
  const options = readOptions();
  state.options = { ...state.options, ...options, harnesses: new Set(options.harnesses) };
  try {
    const result = await api('/api/validate', { method: 'POST', body: options });
    state.plan = result.plan;
    state.wirePreview = result.wirePreview;
    state.commands = result.commands;
    el('install').disabled = false;
    renderReview();
    showStep(3);
  } catch (error) {
    if (error.code === 'DEST_NOT_EMPTY') {
      showConfigureError('This folder is not empty. Choose an empty folder and copy your files after setup.');
      return;
    }
    if (error.code === 'CLI_LINK_UNAVAILABLE') showLinkConflict(error);
    showConfigureError(error.message);
  }
}

function summaryRow(label, value) {
  const row = document.createElement('tr');
  const head = document.createElement('th');
  head.scope = 'row';
  head.textContent = label;
  const cell = document.createElement('td');
  if (value instanceof Node) cell.append(value);
  else cell.textContent = value;
  row.append(head, cell);
  return row;
}

function renderReview() {
  const plan = state.plan;
  const body = el('review-body');
  body.replaceChildren();

  if (plan.warnings.length > 0) {
    const note = document.createElement('div');
    note.className = 'note';
    note.textContent = plan.warnings.join(' ');
    body.append(note);
  }

  const table = document.createElement('table');
  table.className = 'summary';
  const tbody = document.createElement('tbody');
  tbody.append(
    summaryRow('Destination', plan.dest),
    summaryRow('Files to copy', String(plan.payloadTotal)),
    summaryRow('Harnesses', plan.harnesses.length ? plan.harnesses.join(', ') : 'None selected'),
    summaryRow('Local override', plan.localConfig ? '.aiw/workspace.local.json' : 'Baseline (no override)'),
    summaryRow('Modules', plan.modules.join(', ')),
    summaryRow('Standards', plan.baselineStandards.join(', ')),
    summaryRow('Verification', el('verify').value),
    summaryRow('Global config', plan.globalConfig ? 'Create if missing' : 'No'),
    summaryRow('Wire skills', plan.wire ? (plan.wireCopy ? 'Copy' : 'Link') : 'No'),
    summaryRow('Global aiw link', plan.linkCli ? 'Yes (npm link)' : 'No')
  );
  table.append(tbody);
  body.append(table);

  if (state.wirePreview && state.wirePreview.actions.length > 0) {
    body.append(text('Wire targets', 'field-label'));
    const list = document.createElement('ul');
    list.className = 'list';
    for (const action of state.wirePreview.actions) {
      const item = document.createElement('li');
      item.append(text(`${action.harness}: ${action.destination}`));
      if (action.conflict) {
        item.append(document.createTextNode(' '));
        item.append(badge('conflict', 'err'));
      }
      list.append(item);
    }
    body.append(list);
    if (!state.wirePreview.ok) {
      const note = document.createElement('div');
      note.className = 'note';
      note.textContent = 'A wire conflict exists. Disable the wire option or resolve the conflict before you install.';
      body.append(note);
    }
  }

  body.append(text('What runs', 'field-label'));
  const commands = document.createElement('ul');
  commands.className = 'list';
  for (const entry of state.commands) {
    const item = document.createElement('li');
    item.append(text(`${entry.label}: `));
    const code = document.createElement('code');
    code.textContent = entry.command;
    item.append(code);
    commands.append(item);
  }
  body.append(commands);
}

function resetInstallView() {
  for (const item of document.querySelectorAll('#phases li')) {
    item.className = '';
  }
  el('log').textContent = '';
  el('result').hidden = true;
  el('result').replaceChildren();
  el('result').className = 'result';
  el('cancel').hidden = false;
  el('again').hidden = true;
  el('finish').hidden = true;
  el('install').disabled = true;
  state.events = [];
}

function phaseElement(id) {
  return document.querySelector(`#phases li[data-phase="${id}"]`);
}

function setPhase(id, status) {
  const item = phaseElement(id);
  if (!item) return;
  item.className = status === 'start' ? 'running' : status;
}

function appendLog(level, message) {
  const line = document.createElement('div');
  line.className = level === 'error' ? 'error' : level === 'warn' ? 'warn' : level === 'action' ? 'action' : '';
  const time = new Date().toLocaleTimeString();
  line.textContent = `[${time}] ${String(level).toUpperCase().padEnd(6)} ${message}`;
  const log = el('log');
  log.append(line);
  if (log.scrollHeight - log.scrollTop - log.clientHeight < 80) log.scrollTop = log.scrollHeight;
}

function replayEvents(events) {
  for (const event of events ?? []) {
    if (event.type === 'phase') setPhase(event.id, event.status);
    else if (event.type === 'log') appendLog(event.level, event.message);
    else if (event.type === 'check') state.events.push(event);
  }
}

function connectEvents() {
  if (state.source) state.source.close();
  const source = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
  state.source = source;

  source.addEventListener('phase', (event) => {
    const data = JSON.parse(event.data);
    setPhase(data.id, data.status);
  });

  source.addEventListener('log', (event) => {
    const data = JSON.parse(event.data);
    appendLog(data.level, data.message);
  });

  source.addEventListener('check', (event) => {
    state.events.push(JSON.parse(event.data));
  });

  source.addEventListener('done', async () => {
    source.close();
    await loadResult();
  });

  source.addEventListener('failed', (event) => {
    const data = JSON.parse(event.data);
    source.close();
    renderFailure(data.message || 'Installation failed');
  });

  source.addEventListener('cancelled', () => {
    source.close();
    renderFailure('Installation cancelled. No file was removed.');
  });

  source.onerror = () => {
    if (state.running) appendLog('warn', 'Connection interrupted. Reconnecting…');
  };
}

async function loadResult() {
  const payload = await api('/api/result');
  if (payload.status === 'running') {
    connectEvents();
    return;
  }
  if (payload.status === 'done' && payload.result) {
    renderSuccess(payload.result);
    return;
  }
  if (payload.status === 'error') renderFailure(payload.error || 'Installation failed');
  if (payload.status === 'cancelled') renderFailure('Installation cancelled. No file was removed.');
}

function renderSuccess(result) {
  state.running = false;
  el('cancel').hidden = true;
  el('again').hidden = false;
  el('finish').hidden = false;

  const card = el('result');
  card.className = 'result ok';
  card.hidden = false;
  card.replaceChildren();

  const heading = document.createElement('h3');
  heading.textContent = result.ok ? 'Installation complete' : 'Installation finished with warnings';
  card.append(heading);

  const pathLabel = document.createElement('span');
  pathLabel.textContent = 'Destination';
  const path = document.createElement('code');
  path.className = 'path';
  path.textContent = result.dest;

  const openButton = document.createElement('button');
  openButton.type = 'button';
  openButton.className = 'btn small';
  openButton.textContent = 'Open folder';
  openButton.addEventListener('click', async () => {
    try {
      await api('/api/open-folder', { method: 'POST', body: { path: result.dest } });
    } catch (error) {
      appendLog('error', error.message);
    }
  });

  const pathRow = document.createElement('div');
  pathRow.className = 'path-row';
  pathRow.append(path, openButton);
  card.append(pathLabel, pathRow, note('From this folder, run node .aiw/core/cli.mjs.'));

  if (result.verification?.checks?.length) {
    const title = document.createElement('p');
    title.textContent = 'Verification checks';
    const list = document.createElement('ul');
    list.className = 'checks';
    for (const check of result.verification.checks) {
      const item = document.createElement('li');
      item.textContent = `${check.ok ? 'PASS' : 'FAIL'} ${check.name}${check.detail ? ` (${check.detail})` : ''}`;
      list.append(item);
    }
    card.append(title, list);
  }

  const warnings = result.warnings ?? [];
  if (warnings.length > 0) {
    const list = document.createElement('ul');
    list.className = 'checks';
    for (const warning of warnings) {
      const item = document.createElement('li');
      item.textContent = warning;
      list.append(item);
    }
    card.append(list);
  }

  const logs = result.logs?.written ?? [];
  if (logs.length > 0) {
    const label = document.createElement('p');
    label.textContent = 'Log files';
    const list = document.createElement('ul');
    list.className = 'checks';
    for (const logPath of logs) {
      const item = document.createElement('li');
      item.textContent = logPath;
      list.append(item);
    }
    card.append(label, list);
  }

  if (!result.ok) card.append(note('The installation is usable, but one or more checks failed. Read the log.'));
}

function note(message) {
  const box = document.createElement('div');
  box.className = 'note';
  box.textContent = message;
  return box;
}

function renderFailure(message) {
  state.running = false;
  for (const item of document.querySelectorAll('#phases li.running')) {
    item.className = 'fail';
  }
  el('cancel').hidden = true;
  el('again').hidden = false;
  el('finish').hidden = false;
  const card = el('result');
  card.className = 'result fail';
  card.hidden = false;
  card.replaceChildren();
  const heading = document.createElement('h3');
  heading.textContent = 'Installation failed';
  card.append(heading, note(message));
}

async function startInstall() {
  el('install').disabled = true;
  resetInstallView();
  showStep(4);
  appendLog('info', 'Starting installation…');
  try {
    const response = await api('/api/install', { method: 'POST', body: readOptions() });
    state.running = true;
    state.jobId = response.jobId;
    connectEvents();
  } catch (error) {
    if (error.code === 'CLI_LINK_UNAVAILABLE') {
      showLinkConflict(error);
      return;
    }
    renderFailure(error.message);
  }
}

async function cancelInstall() {
  el('cancel').disabled = true;
  try {
    await api('/api/cancel', { method: 'POST' });
    appendLog('warn', 'Cancel requested. The installer stops after the current phase.');
  } catch (error) {
    appendLog('error', error.message);
  }
}

async function quit() {
  try {
    await api('/api/shutdown', { method: 'POST' });
  } catch {
    // The server may already be closed.
  }
  document.body.replaceChildren();
  const box = document.createElement('div');
  box.className = 'panel';
  box.style.margin = '48px auto';
  box.style.maxWidth = '520px';
  const heading = document.createElement('h2');
  heading.textContent = 'Installer closed';
  const paragraph = document.createElement('p');
  paragraph.textContent = 'You can close this tab.';
  box.append(heading, paragraph);
  document.body.append(box);
}

async function browseFolder() {
  const button = el('browse');
  button.disabled = true;
  try {
    const result = await api('/api/pick-folder', { method: 'POST' });
    if (result.ok && result.path) el('dest').value = result.path;
    else showConfigureError(`The folder dialog is not available. Enter the path. (${result.reason})`);
  } catch (error) {
    showConfigureError(`The folder dialog is not available. Enter the path. (${error.message})`);
  } finally {
    button.disabled = false;
  }
}

async function boot() {
  if (!hasToken) {
    document.body.replaceChildren(note('Missing session token. Open the URL that the installer printed in the terminal.'));
    return;
  }

  try {
    state.data = await api('/api/state');
  } catch (error) {
    document.body.replaceChildren(note(`Cannot reach the installer: ${error.message}`));
    return;
  }

  state.options = {
    dest: state.data.defaultDestination,
    harnesses: new Set(state.data.defaults.harnesses),
    copyLinks: state.data.defaults.copyLinks,
    globalConfig: state.data.defaults.globalConfig,
    wire: state.data.defaults.wire,
    wireCopy: state.data.defaults.wireCopy,
    linkCli: state.data.defaults.linkCli,
    verify: state.data.defaults.verify
  };

  renderEnvironment();
  applyOptionsToForm();

  el('to-configure').addEventListener('click', () => showStep(2));
  el('back-1').addEventListener('click', () => showStep(1));
  el('to-review').addEventListener('click', validate);
  el('back-2').addEventListener('click', () => showStep(2));
  el('install').addEventListener('click', startInstall);
  el('cancel').addEventListener('click', cancelInstall);
  el('again').addEventListener('click', () => {
    el('result').hidden = true;
    state.options.linkCli = false;
    refreshEnvironment().catch((error) => showConfigureError(error.message));
    showStep(2);
  });
  el('finish').addEventListener('click', quit);
  el('quit').addEventListener('click', quit);
  el('browse').addEventListener('click', browseFolder);
  el('opt-wire').addEventListener('change', syncWireCopyState);
  el('toggle-log').addEventListener('click', () => {
    const log = el('log');
    const hidden = log.hidden;
    log.hidden = !hidden;
    el('toggle-log').textContent = hidden ? 'Hide' : 'Show';
    el('toggle-log').setAttribute('aria-expanded', String(hidden));
  });
  el('dest').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') validate();
  });

  const payload = await api('/api/result').catch(() => null);
  if (payload?.kind === 'git') {
    if (payload.status === 'running') {
      attachGitEvents();
    } else if (payload.status === 'done') {
      state.gitNotice = 'Git installed. The environment is ready.';
      await refreshEnvironment();
    } else if (payload.status === 'error') {
      const log = el('git-log');
      if (log) {
        log.hidden = false;
        appendTo(log, payload.error || 'Git installation failed', 'error');
      }
    }
    return;
  }
  if (payload?.status === 'running') {
    showStep(4);
    el('cancel').hidden = false;
    state.running = true;
    connectEvents();
  } else if (payload?.status === 'done' && payload.result) {
    showStep(4);
    replayEvents(payload.events);
    renderSuccess(payload.result);
  } else if (payload?.status === 'error' || payload?.status === 'cancelled') {
    showStep(4);
    replayEvents(payload.events);
    renderFailure(payload.error || 'Installation cancelled. No file was removed.');
  }
}

boot();
