import * as vscode from 'vscode';
import { findInMath, queryError } from './search.mjs';

const LIMIT = 2000;
const displaySpace = (text) => text.replace(/\s+/g, ' ').trim();
function formatOf(doc) {
  if (/\.tex$/i.test(doc.uri.path) || doc.languageId === 'latex') return 'latex';
  if (/\.(?:md|markdown)$/i.test(doc.uri.path) || doc.languageId === 'markdown') return 'markdown';
}

async function search(workspace) {
  const active = vscode.window.activeTextEditor;
  if (!workspace && (!active || !formatOf(active.document))) {
    return vscode.window.showInformationMessage('Open a LaTeX or Markdown file first.');
  }
  if (workspace && !vscode.workspace.workspaceFolders?.length) {
    return vscode.window.showInformationMessage('Open a folder first, or use Find in Math: Current File.');
  }
  const selection = active?.document.getText(active.selection).trim();
  const query = await vscode.window.showInputBox({
    title: workspace ? 'Find in Math: Workspace' : 'Find in Math: Current File',
    prompt: 'Search for one symbol or LaTeX command',
    placeHolder: 'k, δ, \\lambda',
    value: selection && !queryError(selection) ? selection : undefined,
    validateInput: (value) => value.trim() ? queryError(value.trim()) : undefined,
  });
  if (!query?.trim()) return;

  const result = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification, title: 'Finding symbols in math', cancellable: true,
  }, async (_progress, token) => {
    const items = [];
    let skipped = 0;
    const uris = workspace ? await vscode.workspace.findFiles('**/*.{tex,md,markdown}', undefined, undefined, token)
      : [active.document.uri];
    uris.sort((a,b) => a.path.localeCompare(b.path));
    for (const uri of uris) {
      if (token.isCancellationRequested) return;
      if (items.length >= LIMIT) break;
      try {
        const doc = workspace ? await vscode.workspace.openTextDocument(uri) : active.document;
        const source = doc.getText();
        const format = formatOf(doc);
        if (!format) continue;
        for (const { start, end, formula } of findInMath(source, format, query.trim(), LIMIT - items.length)) {
          const pos = doc.positionAt(start);
          const range = new vscode.Range(pos, doc.positionAt(end));
          const lo = Math.max(formula.start, start - 48);
          const hi = Math.min(formula.end, end + 64);
          const label = (lo > formula.start ? '…' : '') + displaySpace(source.slice(lo, hi)) + (hi < formula.end ? '…' : '');
          items.push({
            label, description: `${vscode.workspace.asRelativePath(uri)}:${pos.line + 1}:${pos.character + 1}`,
            uri, range, document: doc, version: doc.version, symbol: source.slice(start, end),
          });
        }
      } catch (error) {
        skipped++;
        console.warn('[find-in-math] Could not search a document:', error?.name ?? 'Error');
      }
    }
    if (!token.isCancellationRequested) return { items, skipped };
  });
  if (!result) return;
  const notice = [
    result.items.length >= LIMIT ? `showing up to ${LIMIT} results` : '',
    result.skipped ? `${result.skipped} file(s) could not be parsed or read` : '',
  ].filter(Boolean).join('; ');
  if (!result.items.length) {
    return vscode.window.showInformationMessage(`No math matches for “${query.trim()}”.${notice ? ' ' + notice + '.' : ''}`);
  }
  const hit = await vscode.window.showQuickPick(result.items, {
    title: `Find in Math: ${query.trim()}${notice ? ' (' + notice + ')' : ''}`,
    placeHolder: 'Select a match to jump to its source', matchOnDescription: true,
  });
  if (hit) {
    const doc = await vscode.workspace.openTextDocument(hit.uri);
    if (doc !== hit.document || doc.version !== hit.version || doc.getText(hit.range) !== hit.symbol) {
      return vscode.window.showInformationMessage('The file changed. Run Find in Math again.');
    }
    await vscode.window.showTextDocument(doc, { selection: hit.range, preview: true });
  }
}

export function activate(context) {
  for (const [id, workspace] of [['findInMath.currentFile', false], ['findInMath.workspace', true]]) {
    context.subscriptions.push(vscode.commands.registerCommand(id, async () => {
      try {
        await search(workspace);
      } catch (error) {
        console.warn('[find-in-math] Search failed:', error?.name ?? 'Error');
        await vscode.window.showErrorMessage('Find in Math could not finish the search.');
      }
    }));
  }
}
