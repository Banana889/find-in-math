const vscode = acquireVsCodeApi();
const input = document.querySelector('input');
const filters = {
  ignoreHidden: document.querySelector('#hidden'),
  currentFile: document.querySelector('#current'),
};
const status = document.querySelector('#status');
const results = document.querySelector('#results');
const state = vscode.getState() ?? {};
const options = { ignoreHidden: state.ignoreHidden !== false, currentFile: state.currentFile === true };
let id = 0;
let timer;
input.value = state.query ?? '';

function run(delay = 0) {
  clearTimeout(timer);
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

window.addEventListener('message', ({ data }) => {
  if (data?.type === 'refresh') return run();
  if (data?.type !== 'results' || data.id !== id) return;
  status.textContent = data.rows.length
    ? `${data.status} in ${new Set(data.rows.map(({ file }) => file)).size} file(s)` : data.status;
  results.replaceChildren();
  const files = new Map();
  data.rows.forEach(({ file, before, symbol, after, description }, index) => {
    if (!files.has(file)) {
      const group = document.createElement('details');
      group.open = true;
      const heading = document.createElement('summary');
      const split = file.lastIndexOf('/');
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
    const item = files.get(file);
    item.group.append(row);
    item.count.textContent = ++item.matches;
  });
});

if (input.value) run();
