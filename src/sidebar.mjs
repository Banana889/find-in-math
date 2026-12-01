import * as vscode from 'vscode';
import { queryError } from './search.mjs';

const ID = 'findInMath.sidebar';

export function registerSidebar(context, collectMatches, revealMatch, limit) {
  context.subscriptions.push(
    vscode.commands.registerCommand('findInMath.openSidebar', () => vscode.commands.executeCommand(ID + '.focus')),
    vscode.window.registerWebviewViewProvider(ID, {
      resolveWebviewView(view) {
        const { webview } = view;
        const media = vscode.Uri.joinPath(context.extensionUri, 'media');
        webview.options = { enableScripts: true, localResourceRoots: [media] };
        const asset = (name) => webview.asWebviewUri(vscode.Uri.joinPath(media, name));
        let running, hits = [], latest = -1;
        const listener = webview.onDidReceiveMessage(async (msg) => {
          if (msg?.type === 'open') {
            const hit = msg.id === latest && Number.isSafeInteger(msg.index) && hits[msg.index];
            if (hit) {
              try { await revealMatch(hit); }
              catch { await vscode.window.showErrorMessage('Find in Math could not open this result.'); }
            }
            return;
          }
          if (msg?.type !== 'search' || !Number.isSafeInteger(msg.id) ||
              typeof msg.query !== 'string' || typeof msg.math !== 'boolean') return;
          const id = latest = msg.id;
          running?.cancel();
          hits = [];
          const query = msg.query.trim();
          const active = vscode.window.activeTextEditor?.document;
          const local = !vscode.workspace.workspaceFolders?.length;
          const error = query && (
            (query.length > 256 && 'Use at most 256 characters.') ||
            (msg.math && queryError(query)) ||
            (local && !active && 'Open a folder or a LaTeX or Markdown file.')
          );
          const send = (status, rows = []) => webview.postMessage({ type: 'results', id, status, rows });
          if (error || !query) return send(error || '');
          const request = running = new vscode.CancellationTokenSource();
          try {
            const result = await collectMatches(query, msg.math, request.token, local ? active : undefined);
            if (!result || request.token.isCancellationRequested) return;
            hits = result.items;
            const rows = hits.map(({ file, before, symbol, after, description }) => ({ file, before, symbol, after, description }));
            const total = rows.length === limit ? `${limit}+ results` :
              rows.length === 1 ? '1 result' : rows.length ? `${rows.length} results` : 'No results';
            await send(total + (result.skipped ? ` · ${result.skipped} skipped` : ''), rows);
          } catch {
            if (!request.token.isCancellationRequested) await send('Find in Math could not finish the search.');
          } finally {
            if (running === request) running = undefined;
            request.dispose();
          }
        });
        view.onDidDispose(() => {
          running?.cancel();
          listener.dispose();
        });
        webview.html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
<link rel="stylesheet" href="${asset('sidebar.css')}">
<title>Find in Math</title>
</head><body>
<form role="search">
  <input type="search" aria-label="Search LaTeX and Markdown" placeholder="Search symbols" maxlength="256" spellcheck="false" autocomplete="off" autofocus>
  <button id="math" type="button" aria-label="Find in Math" aria-pressed="true" title="Only search inside math formulas">M</button>
</form>
<div id="status" role="status"></div>
<div id="results" aria-label="Search results"></div>
<script src="${asset('sidebar.js')}"></script>
</body></html>`;
      },
    }),
  );
}
