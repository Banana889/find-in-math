import * as vscode from 'vscode';

const ID = 'findInMath.sidebar';

export function registerSidebar(context, {
  collectMatches, revealMatch, previewMatch, replaceMatch, replaceAllMatches, highlightRanges, isHidden, formatOf, limit,
}) {
  const decoration = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
    borderColor: new vscode.ThemeColor('editor.findMatchHighlightBorder'),
    borderWidth: '1px', borderStyle: 'solid',
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
  });
  let activeWebview, pendingQuery;
  context.subscriptions.push(
    decoration,
    vscode.commands.registerCommand('findInMath.openSidebar', async () => {
      const editor = vscode.window.activeTextEditor;
      const selection = editor?.document.getText(editor.selection);
      const query = selection && !/[\r\n]/.test(selection) ? selection.slice(0, 256) : undefined;
      await vscode.commands.executeCommand(ID + '.focus');
      if (query) {
        if (activeWebview) void activeWebview.postMessage({ type: 'setQuery', query });
        else pendingQuery = query;
      }
    }),
    vscode.window.registerWebviewViewProvider(ID, {
      resolveWebviewView(view) {
        const { webview } = view;
        activeWebview = webview;
        const media = vscode.Uri.joinPath(context.extensionUri, 'media');
        webview.options = { enableScripts: true, localResourceRoots: [media] };
        const asset = (name) => webview.asWebviewUri(vscode.Uri.joinPath(media, name));
        let running, hits = [], latest = -1;
        let options, highlightTimer, refreshTimer, needsRefresh = false;
        const decorated = new Set();
        const activeKey = () => vscode.window.activeTextEditor?.document.uri.toString();
        const currentOnly = () => options?.currentFile || !vscode.workspace.workspaceFolders?.length;
        let target = activeKey();

        function refreshHighlights(onlyDoc, precomputed) {
          clearTimeout(highlightTimer);
          const visible = new Set(vscode.window.visibleTextEditors);
          for (const editor of decorated) {
            if (!visible.has(editor)) decorated.delete(editor);
            else if (!view.visible || !options || (currentOnly() && editor.document.uri.toString() !== activeKey())) {
              editor.setDecorations(decoration, []);
              decorated.delete(editor);
            }
          }
          if (!view.visible || !options) return;
          let byUri;
          if (precomputed) {
            byUri = new Map();
            for (const hit of precomputed) {
              const key = hit.uri.toString();
              let list = byUri.get(key);
              if (!list) byUri.set(key, (list = []));
              list.push(hit.range);
            }
          }
          for (const editor of visible) {
            const doc = editor.document;
            if (onlyDoc && doc !== onlyDoc) continue;
            if (currentOnly() && doc.uri.toString() !== activeKey()) continue;
            let ranges = [];
            try {
              if (!options.ignoreHidden || !isHidden(doc.uri)) {
                ranges = byUri ? (byUri.get(doc.uri.toString()) ?? []) : highlightRanges(doc, options.query, options.ignoreCase, options.wholeSymbol);
              }
            } catch { /* Unparseable files have no highlights. */ }
            if (ranges.length || decorated.has(editor)) editor.setDecorations(decoration, ranges);
            if (ranges.length) decorated.add(editor);
            else decorated.delete(editor);
          }
        }

        function refreshResults() {
          if (!view.visible || !options || !currentOnly()) return;
          hits = [];
          running?.cancel();
          void webview.postMessage({ type: 'refresh' });
        }

        const events = [
          view.onDidChangeVisibility(() => {
            if (!view.visible && running) {
              needsRefresh = true;
              running.cancel();
            }
            if (view.visible && needsRefresh) {
              needsRefresh = false;
              hits = [];
              void webview.postMessage({ type: 'refresh' });
            }
            refreshHighlights();
          }),
          vscode.window.onDidChangeVisibleTextEditors(refreshHighlights),
          vscode.window.onDidChangeActiveTextEditor(() => {
            const next = activeKey();
            if (next !== target && currentOnly()) {
              if (view.visible) refreshResults();
              else if (options) needsRefresh = true;
            }
            target = next;
            refreshHighlights();
          }),
          vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
            if (!options || !contentChanges.length || !formatOf(document)) return;
            const relevant = !currentOnly() || document.uri.toString() === activeKey();
            if (!view.visible) {
              if (relevant) needsRefresh = true;
              return;
            }
            if (relevant) {
              clearTimeout(refreshTimer);
              refreshTimer = setTimeout(() => {
                if (view.visible && options) void webview.postMessage({ type: 'refresh' });
              }, 350);
            }
            if (!vscode.window.visibleTextEditors.some((editor) => editor.document === document)) return;
            clearTimeout(highlightTimer);
            highlightTimer = setTimeout(() => refreshHighlights(document), 240);
          }),
        ];
        const listener = webview.onDidReceiveMessage(async (msg) => {
          if (msg?.type === 'ready') {
            if (pendingQuery) {
              const query = pendingQuery;
              pendingQuery = undefined;
              await webview.postMessage({ type: 'setQuery', query });
            }
            return;
          }
          if (msg?.type === 'preview') {
            const hit = msg.id === latest && Number.isSafeInteger(msg.index) && hits[msg.index];
            if (!hit || !Number.isSafeInteger(msg.request)) return;
            let result;
            try { result = await previewMatch(hit); }
            catch { result = {}; }
            if (msg.id !== latest || hits[msg.index] !== hit) return;
            await webview.postMessage({ type: 'preview', id: msg.id, request: msg.request, ...result });
            return;
          }
          if (msg?.type === 'replace') {
            const hit = msg.id === latest && Number.isSafeInteger(msg.index) && hits[msg.index];
            if (hit && typeof msg.replacement === 'string') {
              try {
                const res = await replaceMatch(hit, msg.replacement);
                if (res?.changed) await vscode.window.showInformationMessage('The file content changed. Run Find in Math again.');
                else if (res?.applied) await webview.postMessage({ type: 'refresh' });
              } catch {
                await vscode.window.showErrorMessage('Find in Math could not replace this match.');
              }
            }
            return;
          }
          if (msg?.type === 'replaceAll') {
            if (msg.id === latest && hits.length && typeof msg.replacement === 'string') {
              try {
                const res = await replaceAllMatches(hits, msg.replacement);
                if (res?.changed) await vscode.window.showInformationMessage('Some files changed. Run Find in Math again.');
                else if (res?.applied) await webview.postMessage({ type: 'refresh' });
              } catch {
                await vscode.window.showErrorMessage('Find in Math could not replace matches.');
              }
            }
            return;
          }
          if (msg?.type === 'open') {
            const hit = msg.id === latest && Number.isSafeInteger(msg.index) && hits[msg.index];
            if (hit) {
              try { await revealMatch(hit); }
              catch { await vscode.window.showErrorMessage('Find in Math could not open this result.'); }
            }
            return;
          }
          if (msg?.type !== 'search' || !Number.isSafeInteger(msg.id) ||
              typeof msg.query !== 'string' || typeof msg.ignoreHidden !== 'boolean' || typeof msg.currentFile !== 'boolean') return;
          const ignoreCase = msg.matchCase !== true;
          const wholeSymbol = msg.wholeSymbol === true;
          const texTree = msg.texTree === true;
          const id = latest = msg.id;
          running?.cancel();
          hits = [];
          const query = msg.query;
          const active = vscode.window.activeTextEditor?.document;
          const local = msg.currentFile || !vscode.workspace.workspaceFolders?.length;
          const error = query.length > 256 ? 'Use at most 256 characters.' : '';
          const send = (status, rows = [], texGraph) => webview.postMessage({ type: 'results', id, status, rows, texGraph });
          options = !error && query.trim()
            ? { query, currentFile: msg.currentFile, ignoreHidden: msg.ignoreHidden, ignoreCase, wholeSymbol }
            : undefined;
          if (error || !query.trim()) {
            refreshHighlights();
            return send(error);
          }
          if (local && (!active || !formatOf(active))) {
            refreshHighlights();
            return send('Open a LaTeX or Markdown file.');
          }
          if (local && msg.ignoreHidden && isHidden(active.uri)) {
            refreshHighlights();
            return send('Current file is hidden. Turn off Ignore Hidden to search it.');
          }
          const request = running = new vscode.CancellationTokenSource();
          try {
            const result = await collectMatches(query, msg.ignoreHidden, request.token, local ? active : undefined, ignoreCase, wholeSymbol, texTree);
            if (!result || request.token.isCancellationRequested) return;
            hits = result.items;
            refreshHighlights(undefined, hits);
            const rows = hits.map(({ file, before, symbol, after, description }) => ({ file, before, symbol, after, description }));
            const total = rows.length === limit ? `${limit}+ results` :
              rows.length === 1 ? '1 result' : rows.length ? `${rows.length} results` : 'No results';
            await send(total + (result.skipped ? ` · ${result.skipped} skipped` : ''), rows, result.texGraph);
          } catch {
            if (!request.token.isCancellationRequested) await send('Find in Math could not finish the search.');
          } finally {
            if (running === request) running = undefined;
            request.dispose();
          }
        });
        view.onDidDispose(() => {
          if (activeWebview === webview) activeWebview = undefined;
          running?.cancel();
          listener.dispose();
          events.forEach((entry) => entry.dispose());
          clearTimeout(highlightTimer);
          clearTimeout(refreshTimer);
          for (const editor of decorated) {
            if (vscode.window.visibleTextEditors.includes(editor)) editor.setDecorations(decoration, []);
          }
        });
        webview.html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
<link rel="stylesheet" href="${asset('sidebar.css')}">
<title>Find in Math</title>
</head><body>
<header>
  <div class="search-shell">
    <button id="toggleReplace" type="button" aria-expanded="false" aria-label="Toggle Replace" title="Toggle Replace">›</button>
    <div class="search-fields">
      <form role="search">
        <input id="queryInput" type="search" aria-label="Search LaTeX and Markdown formulas" placeholder="Search formulas" maxlength="256" spellcheck="false" autocomplete="off" autofocus>
        <button id="matchCase" type="button" class="input-toggle" aria-pressed="false" title="Match Case">Aa</button>
        <button id="wholeSymbol" type="button" class="input-toggle" aria-pressed="false" title="Match Whole Symbol"><u>ab</u></button>
      </form>
      <div id="replaceRow" hidden>
        <input id="replaceInput" type="text" aria-label="Replace" placeholder="Replace" maxlength="256" spellcheck="false" autocomplete="off">
        <button id="replaceAll" type="button" class="input-toggle" title="Replace All">All</button>
      </div>
    </div>
  </div>
  <div id="filters" aria-label="Search filters">
    <button id="hidden" type="button" aria-pressed="true" title="Ignore files and folders whose names start with a dot">Ignore Hidden</button>
    <button id="current" type="button" aria-pressed="false" title="Search only in the active editor">Current File</button>
    <button id="texTree" type="button" aria-pressed="false" title="Group LaTeX results by \\input/\\include hierarchy">TeX Tree</button>
  </div>
  <div id="status" role="status"></div>
</header>
<div id="results" aria-label="Search results"></div>
<div id="preview" role="tooltip" hidden></div>
<script src="${asset('sidebar.js')}"></script>
</body></html>`;
      },
    }, { webviewOptions: { retainContextWhenHidden: true } }),
  );
}
