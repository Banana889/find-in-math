const vscode = acquireVsCodeApi();
const input = document.querySelector('#queryInput');
const toggleReplace = document.querySelector('#toggleReplace');
const replaceRow = document.querySelector('#replaceRow');
const replaceInput = document.querySelector('#replaceInput');
const replaceAllBtn = document.querySelector('#replaceAll');
const filters = {
  ignoreHidden: document.querySelector('#hidden'),
  currentFile: document.querySelector('#current'),
  currentTex: document.querySelector('#currentTex'),
  texTree: document.querySelector('#texTree'),
  matchCase: document.querySelector('#matchCase'),
  wholeSymbol: document.querySelector('#wholeSymbol'),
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
      rendered ? 'Exact match in source' :
      data.plain ? 'Source' : 'Formula source';
    const source = document.createElement('code');
    if (data.plain) source.className = 'preview-plain';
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
  currentTex: state.currentTex === true && state.currentFile !== true,
  texTree: state.texTree === true,
  matchCase: state.matchCase === true,
  wholeSymbol: state.wholeSymbol === true,
};
let id = 0;
let timer;
let replaceOpen = state.replaceOpen === true;
const history = Array.isArray(state.history) ? state.history.filter((q) => typeof q === 'string' && q.trim()).slice(-50) : [];
let historyIndex = -1;
let historyDraft = '';
input.value = state.query ?? '';
replaceInput.value = state.replacement ?? '';

function persistState() {
  vscode.setState({ query: input.value, replacement: replaceInput.value, replaceOpen, history, ...options });
}

function recordHistory(query) {
  if (!query.trim()) return;
  const existing = history.indexOf(query);
  if (existing !== -1) history.splice(existing, 1);
  history.push(query);
  if (history.length > 50) history.shift();
  persistState();
}

function syncReplaceUI() {
  replaceRow.hidden = !replaceOpen;
  toggleReplace.setAttribute('aria-expanded', String(replaceOpen));
  results.classList.toggle('show-replace', replaceOpen);
}
syncReplaceUI();

toggleReplace.addEventListener('click', () => {
  replaceOpen = !replaceOpen;
  syncReplaceUI();
  persistState();
  if (replaceOpen) replaceInput.focus();
});

replaceInput.addEventListener('input', persistState);
replaceInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && currentRows.length) {
    event.preventDefault();
    vscode.postMessage({ type: 'replaceAll', id: currentResultId, replacement: replaceInput.value });
  }
});
replaceAllBtn.addEventListener('click', () => {
  if (!currentRows.length) return;
  vscode.postMessage({ type: 'replaceAll', id: currentResultId, replacement: replaceInput.value });
});

function run(delay = 0) {
  clearTimeout(timer);
  hidePreview();
  const current = ++id;
  const query = input.value;
  persistState();
  results.replaceChildren();
  status.textContent = query.trim() ? 'Searching…' : '';
  results.scrollTop = 0;
  timer = setTimeout(() => vscode.postMessage({ type: 'search', id: current, query, ...options }), delay);
}

document.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  recordHistory(input.value);
  historyIndex = -1;
  run();
});
input.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  if (!history.length) return;
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (historyIndex === -1) {
      historyDraft = input.value;
      historyIndex = history.length - 1;
    } else if (historyIndex > 0) {
      historyIndex--;
    }
    input.value = history[historyIndex];
    input.setSelectionRange(input.value.length, input.value.length);
    run();
  } else if (historyIndex !== -1) {
    event.preventDefault();
    if (historyIndex < history.length - 1) {
      historyIndex++;
      input.value = history[historyIndex];
    } else {
      historyIndex = -1;
      input.value = historyDraft;
    }
    input.setSelectionRange(input.value.length, input.value.length);
    run();
  }
});
input.addEventListener('input', (event) => {
  historyIndex = -1;
  if (!event.isComposing) run(250);
});
input.addEventListener('compositionend', () => run(250));
const syncAllFilters = () => {
  for (const [name, button] of Object.entries(filters)) {
    button.setAttribute('aria-pressed', String(options[name]));
  }
};
syncAllFilters();
for (const [name, button] of Object.entries(filters)) {
  button.addEventListener('click', () => {
    options[name] = !options[name];
    if (name === 'currentFile' && options.currentFile) options.currentTex = false;
    if (name === 'currentTex' && options.currentTex) options.currentFile = false;
    syncAllFilters();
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
  const replaceBtn = event.target instanceof Element ? event.target.closest('button.replace-one') : null;
  if (replaceBtn) {
    const index = Number(replaceBtn.dataset.index);
    if (!Number.isSafeInteger(index) || !currentRows[index]) return;
    hidePreview();
    vscode.postMessage({ type: 'replace', id: currentResultId, index, replacement: replaceInput.value });
    return;
  }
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
  if (data.rows.length) recordHistory(input.value);
  currentRows = data.rows;
  currentResultId = data.id;
  status.textContent = data.rows.length
    ? `${data.status} in ${new Set(data.rows.map(({ file }) => file)).size} file(s)` : data.status;
  function createResultRow(entry, index, depth) {
    const { before, symbol, after, description } = entry;
    const wrapper = document.createElement('div');
    wrapper.className = 'result-row';
    const row = document.createElement('button');
    row.className = 'result';
    row.style.setProperty('--depth', String(depth));
    row.dataset.index = String(index);
    row.setAttribute('aria-label', `${description}: ${before}${symbol}${after}`);
    const hit = document.createElement('mark');
    hit.textContent = symbol;
    row.append(before, hit, after);
    const replaceBtn = document.createElement('button');
    replaceBtn.type = 'button';
    replaceBtn.className = 'replace-one';
    replaceBtn.dataset.index = String(index);
    replaceBtn.title = 'Replace';
    replaceBtn.setAttribute('aria-label', `Replace match at ${description}`);
    replaceBtn.textContent = '⇄';
    wrapper.append(row, replaceBtn);
    return wrapper;
  }

  if (options.texTree && data.texGraph) {
    const entriesByFile = new Map();
    data.rows.forEach((entry, index) => {
      const key = entry.file.replace(/\\/g, '/');
      let list = entriesByFile.get(key);
      if (!list) entriesByFile.set(key, (list = []));
      list.push({ entry, index });
    });
    const { children = {}, roots = [] } = data.texGraph;
    const visited = new Set();

    function buildTexNode(file, depth, ancestors) {
      if (ancestors.has(file)) return null;
      const nextAncestors = new Set(ancestors);
      nextAncestors.add(file);
      const ownEntries = entriesByFile.get(file) ?? [];
      const childNodes = [];
      let total = ownEntries.length;
      for (const child of children[file] ?? []) {
        const built = buildTexNode(child, depth + 1, nextAncestors);
        if (built) {
          childNodes.push(built.el);
          total += built.total;
        }
      }
      if (!total) return null;
      visited.add(file);
      const group = document.createElement('details');
      group.className = 'file';
      group.open = true;
      const heading = document.createElement('summary');
      heading.className = 'file-summary';
      heading.style.setProperty('--depth', String(depth));
      heading.title = file;
      const name = document.createElement('span');
      name.className = 'file-name';
      const split = file.lastIndexOf('/');
      name.textContent = split < 0 ? file : file.slice(split + 1);
      const directory = document.createElement('span');
      directory.className = 'directory';
      directory.textContent = split < 0 ? '' : file.slice(0, split);
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = String(total);
      heading.append(name, directory, count);
      group.append(heading);
      for (const { entry, index } of ownEntries) group.append(createResultRow(entry, index, depth + 1));
      for (const childEl of childNodes) group.append(childEl);
      return { el: group, total };
    }

    const frag = document.createDocumentFragment();
    for (const rootFile of roots) {
      const built = buildTexNode(rootFile, 0, new Set());
      if (built) frag.append(built.el);
    }
    for (const file of entriesByFile.keys()) {
      if (visited.has(file)) continue;
      const built = buildTexNode(file, 0, new Set());
      if (built) frag.append(built.el);
    }
    results.replaceChildren(frag);
    return;
  }

  const root = { dirs: new Map(), files: new Map(), count: 0 };
  data.rows.forEach((entry, index) => {
    const parts = entry.file.split(/[\\/]/);
    const fileName = parts.pop();
    let node = root;
    node.count++;
    for (const dir of parts) {
      let child = node.dirs.get(dir);
      if (!child) node.dirs.set(dir, (child = { dirs: new Map(), files: new Map(), count: 0 }));
      child.count++;
      node = child;
    }
    let fileGroup = node.files.get(fileName);
    if (!fileGroup) node.files.set(fileName, (fileGroup = { file: entry.file, entries: [] }));
    fileGroup.entries.push({ entry, index });
  });

  function renderNode(node, depth) {
    const frag = document.createDocumentFragment();
    for (const [dirName, child] of node.dirs) {
      const folder = document.createElement('details');
      folder.className = 'folder';
      folder.open = true;
      const heading = document.createElement('summary');
      heading.className = 'folder-summary';
      heading.style.setProperty('--depth', String(depth));
      heading.title = dirName;
      const name = document.createElement('span');
      name.className = 'folder-name';
      name.textContent = dirName;
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = String(child.count);
      heading.append(name, count);
      folder.append(heading, renderNode(child, depth + 1));
      frag.append(folder);
    }
    for (const [fileName, { file, entries }] of node.files) {
      const group = document.createElement('details');
      group.className = 'file';
      group.open = true;
      const heading = document.createElement('summary');
      heading.className = 'file-summary';
      heading.style.setProperty('--depth', String(depth));
      heading.title = file;
      const name = document.createElement('span');
      name.className = 'file-name';
      name.textContent = fileName;
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = String(entries.length);
      heading.append(name, count);
      group.append(heading);
      for (const { entry, index } of entries) group.append(createResultRow(entry, index, depth + 1));
      frag.append(group);
    }
    return frag;
  }

  results.replaceChildren(renderNode(root, 0));
});

vscode.postMessage({ type: 'ready' });
if (input.value) {
  // Let a newly created webview paint the search field before restoring results.
  requestAnimationFrame(() => requestAnimationFrame(() => { if (id === 0) run(); }));
}
