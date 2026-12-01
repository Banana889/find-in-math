const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function document(path, languageId, source) {
  return {
    uri: { path }, languageId, version: 1,
    getText: range => range ? source.slice(range.start.offset, range.end.offset) : source,
    positionAt(offset) {
      const lines = source.slice(0, offset).split('\n');
      return { line: lines.length - 1, character: lines.at(-1).length, offset };
    },
  };
}

test('commands and sidebar search both scopes, toggle math and jump to source', async () => {
  const docs = [document('/paper.tex', 'latex', 'k in prose, $k_1$'), document('/notes.md', 'markdown', 'ignore k\n\n$$\nk\n$$')];
  const commands = new Map();
  const shown = [];
  let provider, receive, dispose;
  const messages = [];
  const fake = {
    Uri: { joinPath: (base, part) => base + '/' + part },
    CancellationTokenSource: class {
      token = { isCancellationRequested: false };
      cancel() { this.token.isCancellationRequested = true; }
      dispose() {}
    },
    commands: {
      executeCommand: async id => assert.equal(id, 'findInMath.sidebar.focus'),
      registerCommand(id, action) {
        commands.set(id, action);
        return { dispose() {} };
      },
    },
    window: {
      registerWebviewViewProvider(id, viewProvider) {
        assert.equal(id, 'findInMath.sidebar');
        provider = viewProvider;
        return { dispose() {} };
      },
      activeTextEditor: { document: docs[0], selection: { start: { offset: 0 }, end: { offset: 0 } } },
      showInputBox: async () => 'k',
      withProgress: async (_options, work) => work({}, { isCancellationRequested: false }),
      showQuickPick: async items => {
        assert.ok(items.every(item => item.symbol === 'k'));
        shown.push(items.map(item => item.description));
        return items[0];
      },
      showTextDocument: async (d, options) => {
        const actual = options.selection;
        assert.equal(d.getText(actual), 'k');
        shown.push([d.uri.path, actual.start.offset]);
      },
      showErrorMessage: message => assert.fail(message),
      showInformationMessage: message => assert.fail(message),
    },
    workspace: {
      workspaceFolders: [{}],
      findFiles: async () => docs.map(doc => doc.uri),
      openTextDocument: async uri => docs.find(d => d.uri.path === uri.path),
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
  activate({ subscriptions: [], extensionUri: '/extension' });
  await commands.get('findInMath.currentFile')();
  await commands.get('findInMath.workspace')();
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
  provider.resolveWebviewView({ webview, onDidDispose: handler => { dispose = handler; } });
  assert.match(webview.html, /aria-pressed="true"/);
  assert.match(webview.html, /src="\/extension\/media\/sidebar\.js"/);
  await receive({ type: 'search', id: 1, query: 'k', math: true });
  assert.deepEqual(messages.at(-1).rows.map(row => row.description), ['notes.md:4:1', 'paper.tex:1:14']);
  await receive({ type: 'search', id: 2, query: 'k', math: false });
  assert.deepEqual(messages.at(-1).rows.map(row => row.description), [
    'notes.md:1:8', 'notes.md:4:1', 'paper.tex:1:1', 'paper.tex:1:14',
  ]);
  shown.length = 0;
  await receive({ type: 'open', id: 1, index: 0 });
  assert.deepEqual(shown, []);
  await receive({ type: 'open', id: 2, index: 2 });
  assert.deepEqual(shown, [['/paper.tex', 0]]);
  await receive({ type: 'search', id: 3, query: 'k_1', math: true });
  assert.equal(messages.at(-1).rows.length, 0);
  assert.ok(messages.at(-1).status);
  dispose();
});
