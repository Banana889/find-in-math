const vscode = acquireVsCodeApi();
const input = document.querySelector('input');
const filters = {
  ignoreHidden: document.querySelector('#hidden'),
  currentFile: document.querySelector('#current'),
  ignoreCase: document.querySelector('#ignoreCase'),
};
const status = document.querySelector('#status');
const results = document.querySelector('#results');
const preview = document.querySelector('#preview');
const mathNS = 'http://www.w3.org/1998/Math/MathML';
const mathAttributes = new Set([
  'display', 'displaystyle', 'scriptlevel', 'mathvariant', 'mathcolor', 'mathbackground',
  'stretchy', 'symmetric', 'fence', 'separator', 'accent', 'accentunder', 'largeop', 'movablelimits',
  'lspace', 'rspace', 'width', 'height', 'depth', 'voffset', 'minsize', 'maxsize',
  'linethickness', 'rowalign', 'columnalign', 'rowspan', 'columnspan', 'columnspacing',
  'rowspacing', 'columnlines', 'rowlines', 'notation',
]);
let hover, hoverTimer, hideTimer, previewSequence = 0;

function hidePreview() {
  clearTimeout(hoverTimer);
  clearTimeout(hideTimer);
  hover?.row.removeAttribute('aria-describedby');
  hover = undefined;
  preview.hidden = true;
}

function placePreview() {
  const rect = hover.row.getBoundingClientRect();
  const bounds = results.getBoundingClientRect();
  const below = bounds.bottom - rect.bottom - 6;
  const above = rect.top - bounds.top - 6;
  const underneath = below >= preview.offsetHeight || below >= above;
  preview.style.maxHeight = Math.max(28, underneath ? below : above) + 'px';
  preview.style.top = (underneath ? rect.bottom + 3 : rect.top - preview.offsetHeight - 3) + 'px';
}

function showPreview(row, entry, index) {
  if (hover?.row === row) {
    clearTimeout(hideTimer);
    return;
  }
  hidePreview();
  const request = ++previewSequence;
  hover = { row, entry, request };
  hoverTimer = setTimeout(() => {
    preview.textContent = 'Rendering formula…';
    preview.style.maxHeight = '';
    preview.hidden = false;
    row.setAttribute('aria-describedby', 'preview');
    placePreview();
    vscode.postMessage({ type: 'preview', id, index, request });
  }, 320);
}

function dismissSoon(row) {
  if (hover?.row !== row) return;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hidePreview, 140);
}

function safeMath(markup) {
  if (!markup) return;
  const template = document.createElement('template');
  template.innerHTML = markup;
  const math = template.content.querySelector('math');
  if (math?.namespaceURI !== mathNS) return;
  for (const node of [math, ...math.querySelectorAll('*')]) {
    if (node.namespaceURI !== mathNS || node.localName === 'annotation-xml' || node.localName === 'annotation') {
      node.remove();
      continue;
    }
    for (const { name, value } of [...node.attributes]) {
      if (!mathAttributes.has(name) && !(name === 'class' && value === 'preview-hit')) node.removeAttribute(name);
    }
  }
  return math;
}

function renderHover(data) {
  if (data.id !== id || data.request !== hover?.request) return;
  preview.replaceChildren();
  const rendered = safeMath(data.html);
  if (rendered) preview.append(rendered);
  if (!rendered || !data.highlighted) {
    const { before, symbol, after } = hover.entry;
    const caption = document.createElement('div');
    caption.className = 'preview-note';
    caption.textContent = data.changed ? 'File changed. Search again.' :
      rendered ? 'Exact match in source' : 'Formula source';
    const source = document.createElement('code');
    const hit = document.createElement('mark');
    hit.textContent = symbol;
    source.append(before, hit, after);
    preview.append(caption, source);
  }
  preview.style.maxHeight = '';
  placePreview();
}

preview.addEventListener('pointerenter', () => clearTimeout(hideTimer));
preview.addEventListener('pointerleave', hidePreview);
results.addEventListener('scroll', hidePreview);
window.addEventListener('resize', hidePreview);
window.addEventListener('blur', hidePreview);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') hidePreview();
});
const state = vscode.getState() ?? {};
const options = {
  ignoreHidden: state.ignoreHidden !== false,
  currentFile: state.currentFile === true,
  ignoreCase: state.ignoreCase === true,
};
let id = 0;
let timer;
input.value = state.query ?? '';

function run(delay = 0) {
  clearTimeout(timer);
  hidePreview();
  const current = ++id;
  const query = input.value;
  vscode.setState({ query, ...options });
  results.replaceChildren();
  status.textContent = query.trim() ? 'Searching…' : '';
  results.scrollTop = 0;
  timer = setTimeout(() => vscode.postMessage({ type: 'search', id: current, query, ...options }), delay);
}

document.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  run();
});
input.addEventListener('input', (event) => { if (!event.isComposing) run(250); });
input.addEventListener('compositionend', () => run(250));
for (const [name, button] of Object.entries(filters)) {
  const sync = () => button.setAttribute('aria-pressed', String(options[name]));
  sync();
  button.addEventListener('click', () => {
    options[name] = !options[name];
    sync();
    run();
  });
}

let currentRows = [];
let currentResultId = 0;

function rowFromEvent(event) {
  return event.target instanceof Element ? event.target.closest('button.result') : null;
}

results.addEventListener('pointerover', (event) => {
  const row = rowFromEvent(event);
  if (!row || row.contains(event.relatedTarget)) return;
  const index = Number(row.dataset.index);
  if (Number.isSafeInteger(index) && currentRows[index]) showPreview(row, currentRows[index], index);
});
results.addEventListener('pointerout', (event) => {
  const row = rowFromEvent(event);
  if (!row || row.contains(event.relatedTarget)) return;
  dismissSoon(row);
});
results.addEventListener('focusin', (event) => {
  const row = rowFromEvent(event);
  if (!row) return;
  const index = Number(row.dataset.index);
  if (Number.isSafeInteger(index) && currentRows[index]) showPreview(row, currentRows[index], index);
});
results.addEventListener('focusout', (event) => {
  const row = rowFromEvent(event);
  if (row) dismissSoon(row);
});
results.addEventListener('click', (event) => {
  const row = rowFromEvent(event);
  if (!row) return;
  const index = Number(row.dataset.index);
  if (!Number.isSafeInteger(index) || !currentRows[index]) return;
  hidePreview();
  vscode.postMessage({ type: 'open', id: currentResultId, index });
});

window.addEventListener('message', ({ data }) => {
  if (data?.type === 'setQuery' && typeof data.query === 'string') {
    input.value = data.query;
    input.focus();
    input.select();
    return run();
  }
  if (data?.type === 'refresh') return run();
  if (data?.type === 'preview') return renderHover(data);
  if (data?.type !== 'results' || data.id !== id) return;
  currentRows = data.rows;
  currentResultId = data.id;
  status.textContent = data.rows.length
    ? `${data.status} in ${new Set(data.rows.map(({ file }) => file)).size} file(s)` : data.status;
  const fragment = document.createDocumentFragment();
  const files = new Map();
  data.rows.forEach((entry, index) => {
    const { file, before, symbol, after, description } = entry;
    if (!files.has(file)) {
      const group = document.createElement('details');
      group.open = true;
      const heading = document.createElement('summary');
      const split = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
      const name = document.createElement('span');
      name.className = 'file-name';
      name.textContent = file.slice(split + 1);
      const directory = document.createElement('span');
      directory.className = 'directory';
      directory.textContent = split < 0 ? '' : file.slice(0, split);
      const count = document.createElement('span');
      count.className = 'count';
      heading.title = file;
      heading.append(name, directory, count);
      group.append(heading);
      files.set(file, { group, count, matches: 0 });
      fragment.append(group);
    }
    const row = document.createElement('button');
    row.className = 'result';
    row.dataset.index = String(index);
    row.setAttribute('aria-label', `${description}: ${before}${symbol}${after}`);
    const hit = document.createElement('mark');
    hit.textContent = symbol;
    const location = document.createElement('span');
    location.textContent = description.slice(file.length + 1);
    location.className = 'location';
    row.append(location, before, hit, after);
    const item = files.get(file);
    item.group.append(row);
    item.count.textContent = ++item.matches;
  });
  results.replaceChildren(fragment);
});

vscode.postMessage({ type: 'ready' });
if (input.value) {
  // Let a newly created webview paint the search field before restoring results.
  requestAnimationFrame(() => requestAnimationFrame(() => { if (id === 0) run(); }));
}
