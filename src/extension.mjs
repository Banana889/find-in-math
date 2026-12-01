import { createHash } from 'node:crypto';
import * as vscode from 'vscode';
import { queryError } from './query.mjs';
import { registerSidebar } from './sidebar.mjs';

const LIMIT = 2000;
const EXCERPT_SPACE = /\s+/g;
const digest = (source) => createHash('sha256').update(source).digest('hex');

// These bundles are required by the first real query/hover, never by sidebar activation.
const searchEngine = () => require('./search.cjs');

function isHidden(uri) {
  const path = vscode.workspace.getWorkspaceFolder(uri)
    ? vscode.workspace.asRelativePath(uri, false)
    : uri.path.split('/').at(-1);
  return path.split('/').some((part) => part.startsWith('.') && part.length > 1);
}

function highlightRanges(doc, query) {
  const format = formatOf(doc);
  if (!format) return [];
  return searchEngine().findInMath(doc.getText(), format, query, LIMIT).map(({ start, end }) =>
    new vscode.Range(doc.positionAt(start), doc.positionAt(end)));
}
const displaySpace = (text) => text.replace(EXCERPT_SPACE, ' ').trim();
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
  }, (_progress, token) => collectMatches(query.trim(), false, token, workspace ? undefined : active.document));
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
  if (hit) await revealMatch(hit);
}

async function revealMatch(hit) {
  const doc = await vscode.workspace.openTextDocument(hit.uri);
  // Closed documents can be reopened as a new object even if their text never changed.
  if (digest(doc.getText()) !== hit.digest) {
    return vscode.window.showInformationMessage('The file content changed. Run Find in Math again.');
  }
  await vscode.window.showTextDocument(doc, { selection: hit.range, preview: true });
}

async function previewMatch(hit) {
  const doc = await vscode.workspace.openTextDocument(hit.uri);
  const source = doc.getText();
  if (digest(source) !== hit.digest) return { changed: true };
  const input = searchEngine().mathPreviewInput(source, hit.formula, hit.start, hit.end);
  return input ? require('./preview.cjs').renderPreview(input) : {};
}

async function collectMatches(query, ignoreHidden, token, activeDoc) {
  const items = [];
  let skipped = 0;
  const uris = activeDoc ? [activeDoc.uri]
    : await vscode.workspace.findFiles('**/*.{tex,md,markdown}', undefined, undefined, token);
  if (token.isCancellationRequested) return;
  const { findInMath } = searchEngine();
  uris.sort((a,b) => a.path.localeCompare(b.path));
  for (const uri of uris) {
    if (token.isCancellationRequested) return;
    if (items.length >= LIMIT) break;
    if (ignoreHidden && isHidden(uri)) continue;
    try {
      const doc = activeDoc ?? await vscode.workspace.openTextDocument(uri);
      const source = doc.getText();
      const format = formatOf(doc);
      if (!format) continue;
      const file = vscode.workspace.asRelativePath(uri);
      const matches = findInMath(source, format, query, LIMIT - items.length);
      if (!matches.length) continue;
      const fingerprint = digest(source);
      for (const { start, end, formula } of matches) {
        const pos = doc.positionAt(start);
        const range = new vscode.Range(pos, doc.positionAt(end));
        const lo = Math.max(formula.start, start - 48);
        const boundary = formula.end;
        const hi = Math.min(boundary, end + 64);
        const label = (lo > formula.start ? '…' : '') + displaySpace(source.slice(lo, hi)) + (hi < boundary ? '…' : '');
        items.push({
          label, description: `${file}:${pos.line + 1}:${pos.character + 1}`,
          uri, range, file, formula, start, end, digest: fingerprint, symbol: source.slice(start, end),
          before: (lo > formula.start ? '…' : '') + source.slice(lo, start).replace(EXCERPT_SPACE, ' '),
          after: source.slice(end, hi).replace(EXCERPT_SPACE, ' ') + (hi < boundary ? '…' : ''),
        });
      }
    } catch (error) {
      skipped++;
      console.warn('[find-in-math] Could not search a document:', error?.name ?? 'Error');
    }
  }
  if (!token.isCancellationRequested) return { items, skipped };
}

export function activate(context) {
  registerSidebar(context, { collectMatches, revealMatch, previewMatch, highlightRanges, isHidden, formatOf, limit: LIMIT });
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
