const vscode = acquireVsCodeApi();
const input = document.querySelector('input');
const toggle = document.querySelector('#math');
const status = document.querySelector('#status');
const results = document.querySelector('#results');
const state = vscode.getState() ?? {};
let math = state.math !== false;
let id = 0;
let timer;
input.value = state.query ?? '';

function run(delay = 0) {
  clearTimeout(timer);
  const current = ++id;
  const query = input.value;
  vscode.setState({ query, math });
  results.replaceChildren();
  status.textContent = query.trim() ? 'Searching…' : '';
  timer = setTimeout(() => vscode.postMessage({ type: 'search', id: current, query, math }), delay);
}

function showMode() {
  toggle.setAttribute('aria-pressed', String(math));
  input.placeholder = math ? 'Search symbols' : 'Search text in .tex and .md';
}

document.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  run();
});
input.addEventListener('input', (event) => { if (!event.isComposing) run(250); });
input.addEventListener('compositionend', () => run(250));
toggle.addEventListener('click', () => {
  math = !math;
  showMode();
  run();
});

window.addEventListener('message', ({ data }) => {
  if (data?.type !== 'results' || data.id !== id) return;
  status.textContent = data.status;
  results.replaceChildren();
  const files = new Map();
  data.rows.forEach(({ file, before, symbol, after, description }, index) => {
    if (!files.has(file)) {
      const group = document.createElement('details');
      group.open = true;
      const heading = document.createElement('summary');
      heading.textContent = file;
      heading.title = file;
      group.append(heading);
      files.set(file, group);
      results.append(group);
    }
    const row = document.createElement('button');
    row.className = 'result';
    row.title = description;
    const hit = document.createElement('mark');
    hit.textContent = symbol;
    const location = document.createElement('span');
    location.textContent = description.slice(file.length + 1);
    location.className = 'location';
    row.append(location, before, hit, after);
    row.addEventListener('click', () => vscode.postMessage({ type: 'open', id: data.id, index }));
    files.get(file).append(row);
  });
});

showMode();
if (input.value) run();
