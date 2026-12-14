const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function document(path, languageId, source) {
  return {
    uri: { path, toString: () => path }, languageId, version: 1,
    getText: range => range ? source.slice(range.start.offset, range.end.offset) : source,
    positionAt(offset) {
      const lines = source.slice(0, offset).split('\n');
      return { line: lines.length - 1, character: lines.at(-1).length, offset };
    },
  };
}

test('search filters, active-editor highlights and jump freshness', async () => {
  const docs = [document('/paper.tex', 'latex', 'k in prose, $k_1$'), document('/notes.md', 'markdown', 'ignore k\n\n$$\nk\n$$')];
  const commands = new Map();
  const shown = [], notices = [], decorations = [];
  const events = {};
  const event = name => handler => { events[name] = handler; return { dispose() {} }; };
  const editorFor = doc => ({
    document: doc, selection: { start: { offset: 0 }, end: { offset: 0 } },
    setDecorations: (_, ranges) => decorations.push([doc.uri.path, ranges.map(range => doc.getText(range))]),
  });
  const paper = editorFor(docs[0]), notes = editorFor(docs[1]);
  let reopen;

  let provider, receive, dispose;
  const messages = [];
  const fake = {
    ThemeColor: class { constructor(id) { this.id = id; } },
    DecorationRangeBehavior: { ClosedClosed: 1 },
    Uri: { joinPath: (base, part) => base + '/' + part },
    CancellationTokenSource: class {
      token = { isCancellationRequested: false };
      cancel() { this.token.isCancellationRequested = true; }
      dispose() {}
    },
    commands: {
      executeCommand: async id => assert.ok(id === 'findInMath.sidebar.focus' || id === 'setContext'),
      registerCommand(id, action) {
        commands.set(id, action);
        return { dispose() {} };
      },
    },
    window: {
      registerWebviewViewProvider(id, viewProvider, opts) {
        assert.equal(id, 'findInMath.sidebar');
        assert.equal(opts.webviewOptions.retainContextWhenHidden, true);
        provider = viewProvider;
        return { dispose() {} };
      },
      createTextEditorDecorationType: () => ({ dispose() {} }),
      onDidChangeVisibleTextEditors: event('editors'),
      onDidChangeActiveTextEditor: event('active'),
      activeTextEditor: paper,
      visibleTextEditors: [paper, notes],
      showInputBox: async () => 'k',
      withProgress: async (_options, work) => work({}, { isCancellationRequested: false }),
      showQuickPick: async items => {
        assert.ok(items.every(item => item.symbol === 'k'));
        shown.push(items.map(item => item.description));
        return items[0];
      },
      showTextDocument: async (d, options) => {
        const actual = options.selection;
        assert.ok(['k', 'k_1'].includes(d.getText(actual)));
        shown.push([d.uri.path, actual.start.offset]);
      },
      showErrorMessage: message => assert.fail(message),
      showInformationMessage: message => notices.push(message),
    },
    workspace: {
      workspaceFolders: [{}],
      getWorkspaceFolder: () => ({}),
      onDidChangeTextDocument: event('edit'),
      textDocuments: [],
      fs: {
        readFile: async uri => Buffer.from(docs.find(d => d.uri.path === uri.path).getText(), 'utf8'),
      },
      findFiles: async () => docs.map(doc => doc.uri),
      openTextDocument: async uri => reopen?.uri.path === uri.path ? reopen : docs.find(d => d.uri.path === uri.path),
      asRelativePath: uri => uri.path.slice(1),
    },
    ProgressLocation: { Notification: 15 },
    Range: class { constructor(start, end) { Object.assign(this, { start, end }); } },
  };
  const load = Module._load;
  let activate;
  try {
    Module._load = function (id, ...args) { return id === 'vscode' ? fake : load.call(this, id, ...args); };
    ({ activate } = require('../dist/extension.cjs'));
  } finally {
    Module._load = load;
  }
  const enginePath = require.resolve('../dist/search.cjs');
  const rendererPath = require.resolve('../dist/preview.cjs');
  activate({ subscriptions: [], extensionUri: '/extension' });
  assert.equal(require.cache[enginePath], undefined);
  assert.equal(require.cache[rendererPath], undefined);
  await commands.get('findInMath.currentFile')();
  await commands.get('findInMath.workspace')();
  assert.ok(require.cache[enginePath]);
  assert.equal(require.cache[rendererPath], undefined);
  assert.deepEqual(shown, [
    ['paper.tex:1:14'], ['/paper.tex', 13],
    ['notes.md:4:1', 'paper.tex:1:14'], ['/notes.md', 13],
  ]);
  await commands.get('findInMath.openSidebar')();
  const webview = {
    cspSource: 'https://webview.local',
    asWebviewUri: uri => uri,
    onDidReceiveMessage: handler => { receive = handler; return { dispose() {} }; },
    postMessage: async message => messages.push(message),
  };
  const view = {
    webview, visible: true, onDidChangeVisibility: event('visibility'),
    onDidDispose: handler => { dispose = handler; },
  };
  provider.resolveWebviewView(view);
  assert.match(webview.html, /id="hidden".*aria-pressed="true"/);
  assert.match(webview.html, /id="current".*aria-pressed="false"/);
  assert.ok(webview.html.indexOf('</header>') < webview.html.indexOf('id="results"'));

  docs.push(document('/.draft.tex', 'latex', '$k$'), document('/.notes/paper.md', 'markdown', '$k$'));
  const sidebar = (id, opts = {}) =>
    receive({ type: 'search', id, query: 'k', ignoreHidden: true, currentFile: false, ...opts });
  const names = () => messages.at(-1).rows.map(row => row.description);
  await sidebar(1);
  assert.deepEqual(names(), ['notes.md:4:1', 'paper.tex:1:14']);
  assert.deepEqual(decorations.slice(-2), [['/paper.tex', ['k']], ['/notes.md', ['k']]]);

  await sidebar(2, { ignoreHidden: false });
  assert.deepEqual(new Set(names()), new Set(['.draft.tex:1:2', '.notes/paper.md:1:2', 'notes.md:4:1', 'paper.tex:1:14']));

  await sidebar(3, { currentFile: true });
  assert.deepEqual(names(), ['paper.tex:1:14']);
  assert.ok(decorations.some(([path, ranges]) => path === '/notes.md' && ranges.length === 0));
  shown.length = 0;
  await receive({ type: 'open', id: 2, index: 0 });
  assert.deepEqual(shown, []);

  await receive({ type: 'preview', id: 2, index: 0, request: 8 });
  assert.equal(messages.at(-1).type, 'results');
  await receive({ type: 'preview', id: 3, index: 0, request: 9 });
  assert.ok(require.cache[rendererPath]);
  assert.deepEqual(
    { type: messages.at(-1).type, request: messages.at(-1).request, highlighted: messages.at(-1).highlighted },
    { type: 'preview', request: 9, highlighted: true },
  );
  assert.match(messages.at(-1).html, /<mstyle class="preview-hit"><mi>k<\/mi>/);
  // A newly opened document may have a different object and version, but identical text.
  reopen = document('/paper.tex', 'latex', docs[0].getText());
  reopen.version = 7;
  await receive({ type: 'open', id: 3, index: 0 });
  assert.deepEqual(shown, [['/paper.tex', 13]]);
  assert.deepEqual(notices, []);
  reopen = document('/paper.tex', 'latex', docs[0].getText() + ' an actual edit');
  await receive({ type: 'open', id: 3, index: 0 });
  assert.deepEqual(shown, [['/paper.tex', 13]]);
  assert.match(notices.at(-1), /file content changed/);

  fake.window.activeTextEditor = notes;
  events.active();
  assert.deepEqual(messages.at(-1), { type: 'refresh' });
  await sidebar(4, { currentFile: true });
  assert.deepEqual(names(), ['notes.md:4:1']);
  assert.deepEqual(decorations.at(-1), ['/notes.md', ['k']]);
  const beforeReopen = messages.length;
  view.visible = false;
  events.visibility();
  assert.deepEqual(decorations.at(-1), ['/notes.md', []]);
  view.visible = true;
  events.visibility();
  assert.equal(messages.length, beforeReopen);
  assert.deepEqual(decorations.at(-1), ['/notes.md', ['k']]);
  view.visible = false;
  events.visibility();
  fake.window.activeTextEditor = paper;
  events.active();
  view.visible = true;
  events.visibility();
  assert.deepEqual(messages.at(-1), { type: 'refresh' });
  await sidebar(5, { query: 'k_1', currentFile: true });
  assert.deepEqual(names(), ['paper.tex:1:14']);
  assert.equal(messages.at(-1).rows[0].symbol, 'k_1');
  assert.match(messages.at(-1).status, /1 result/);

  docs.push(
    document('/main.tex', 'latex', '\\documentclass{article}\n\\input{sections/b}\n% \\input{sections/c}\n\\include{sections/a}'),
    document('/sections/a.tex', 'latex', '$k$'),
    document('/sections/b.tex', 'latex', '$k$'),
  );
  await sidebar(6, { query: 'k', currentFile: false, texTree: true });
  assert.deepEqual(messages.at(-1).texGraph.children['main.tex'], ['sections/b.tex', 'sections/a.tex']);
  assert.equal(messages.at(-1).texGraph.roots[0], 'main.tex');

  // Non-math mode: prose hits return plain preview, while math hits still render with KaTeX.
  reopen = undefined;
  fake.window.activeTextEditor = paper;
  commands.get('findInMath.disableMathOnly')();
  await sidebar(7, { query: 'k', currentFile: true });
  assert.deepEqual(names(), ['paper.tex:1:1', 'paper.tex:1:14']);
  await receive({ type: 'preview', id: 7, index: 0, request: 10 });
  assert.deepEqual(messages.at(-1), { type: 'preview', id: 7, request: 10, plain: true });
  await receive({ type: 'preview', id: 7, index: 1, request: 11 });
  assert.equal(messages.at(-1).type, 'preview');
  assert.equal(messages.at(-1).highlighted, true);
  assert.equal(messages.at(-1).plain, undefined);
  assert.match(messages.at(-1).html, /<mstyle class="preview-hit"><mi>k<\/mi>/);
  commands.get('findInMath.enableMathOnly')();
  dispose();
});
