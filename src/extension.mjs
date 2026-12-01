import { createHash } from 'node:crypto';
import { posix as posixPath } from 'node:path';
import * as vscode from 'vscode';
import { registerSidebar } from './sidebar.mjs';

const LIMIT = 2000;
const EXCERPT_SPACE = /\s+/g;
const EXCLUDE_GLOB = '**/{node_modules,.git}/**';
const decoder = new TextDecoder('utf-8');
const digest = (source) => createHash('sha256').update(source).digest('hex');

// These bundles are required by the first real query/hover, never by sidebar activation.
const searchEngine = () => require('./search.cjs');

function createPositionAt(source) {
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) lineStarts.push(i + 1);
  }
  return (offset) => {
    let lo = 0, hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    const char = offset - lineStarts[lo];
    return vscode.Position ? new vscode.Position(lo, char) : { line: lo, character: char, offset };
  };
}

function isHidden(uri) {
  const path = vscode.workspace.getWorkspaceFolder(uri)
    ? vscode.workspace.asRelativePath(uri, false)
    : uri.path.split(/[\\/]/).at(-1);
  return path.split(/[\\/]/).some((part) => part.startsWith('.') && part.length > 1);
}

function highlightRanges(doc, query, ignoreCase = false, wholeSymbol = false) {
  const format = formatOf(doc);
  if (!format) return [];
  const source = doc.getText();
  if (ignoreCase ? !source.toLowerCase().includes(query.toLowerCase()) : !source.includes(query)) return [];
  return searchEngine().findInMath(source, format, query, LIMIT, { ignoreCase, wholeSymbol }).map(({ start, end }) =>
    new vscode.Range(doc.positionAt(start), doc.positionAt(end)));
}
const displaySpace = (text) => text.replace(EXCERPT_SPACE, ' ').trim();
function formatOfUri(uri) {
  if (/\.tex$/i.test(uri.path)) return 'latex';
  if (/\.(?:md|markdown)$/i.test(uri.path)) return 'markdown';
}
function formatOf(doc) {
  return formatOfUri(doc.uri)
    ?? (doc.languageId === 'latex' ? 'latex' : doc.languageId === 'markdown' ? 'markdown' : undefined);
}

async function search(workspace) {
  const active = vscode.window.activeTextEditor;
  if (!workspace && (!active || !formatOf(active.document))) {
    return vscode.window.showInformationMessage('Open a LaTeX or Markdown file first.');
  }
  if (workspace && !vscode.workspace.workspaceFolders?.length) {
    return vscode.window.showInformationMessage('Open a folder first, or use Find in Math: Current File.');
  }
  const selection = active?.document.getText(active.selection);
  const query = await vscode.window.showInputBox({
    title: workspace ? 'Find in Math: Workspace' : 'Find in Math: Current File',
    prompt: 'Search for text inside formulas',
    placeHolder: 'k, δ, \\lambda',
    value: selection && !/[\r\n]/.test(selection) ? selection.slice(0, 256) : undefined,
    validateInput: (value) => value.length > 256 ? 'Use at most 256 characters.' : undefined,
  });
  if (!query?.trim()) return;

  const result = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification, title: 'Finding matches in math', cancellable: true,
  }, (_progress, token) => collectMatches(query, workspace, token, workspace ? undefined : active.document));
  if (!result) return;
  const notice = [
    result.items.length >= LIMIT ? `showing up to ${LIMIT} results` : '',
    result.skipped ? `${result.skipped} file(s) could not be parsed or read` : '',
  ].filter(Boolean).join('; ');
  if (!result.items.length) {
    return vscode.window.showInformationMessage(`No math matches for “${query}”.${notice ? ' ' + notice + '.' : ''}`);
  }
  const hit = await vscode.window.showQuickPick(result.items, {
    title: `Find in Math: ${query}${notice ? ' (' + notice + ')' : ''}`,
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

async function replaceMatch(hit, replacement) {
  const doc = await vscode.workspace.openTextDocument(hit.uri);
  if (digest(doc.getText()) !== hit.digest) return { changed: true };
  const edit = new vscode.WorkspaceEdit();
  edit.replace(hit.uri, hit.range, replacement);
  const applied = await vscode.workspace.applyEdit(edit);
  return { applied };
}

async function replaceAllMatches(hits, replacement) {
  const byFile = new Map();
  for (const hit of hits) {
    const key = hit.uri.toString();
    let list = byFile.get(key);
    if (!list) byFile.set(key, (list = []));
    list.push(hit);
  }
  const edit = new vscode.WorkspaceEdit();
  for (const fileHits of byFile.values()) {
    const doc = await vscode.workspace.openTextDocument(fileHits[0].uri);
    if (digest(doc.getText()) !== fileHits[0].digest) return { changed: true };
    for (const hit of fileHits) edit.replace(hit.uri, hit.range, replacement);
  }
  if (hits.length > 1 || byFile.size > 1) {
    const label = `Replace ${hits.length} occurrences across ${byFile.size} file(s) with "${replacement}"?`;
    const choice = await vscode.window.showWarningMessage(label, { modal: true }, 'Replace');
    if (choice !== 'Replace') return { cancelled: true };
  }
  const applied = await vscode.workspace.applyEdit(edit);
  return { applied, count: hits.length, files: byFile.size };
}

async function previewMatch(hit) {
  const doc = await vscode.workspace.openTextDocument(hit.uri);
  const source = doc.getText();
  if (digest(source) !== hit.digest) return { changed: true };
  const input = searchEngine().mathPreviewInput(source, hit.formula, hit.start, hit.end);
  return input ? require('./preview.cjs').renderPreview(input) : {};
}

const TEX_INCLUDE_RE = /\\(?:(sub)?import\s*\{([^}]+)\}\s*\{([^}]+)\}|(?:input|include|subfile)\s*\{([^}]+)\})/g;
const TEX_DOCCLASS_RE = /\\documentclass(?:\[[^\]]*\])?\s*\{/;

function stripTexComments(source) {
  return source.split(/\r?\n/).map((line) => {
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '\\') { i++; continue; }
      if (line[i] === '%') return line.slice(0, i);
    }
    return line;
  }).join('\n');
}

function normalizeRel(file) {
  return posixPath.normalize(file.replace(/\\/g, '/')).replace(/^\.\//, '');
}

function buildTexGraph(texSources) {
  const known = new Set(texSources.keys());
  const resolveTarget = (parent, raw) => {
    const cleaned = raw.trim().replace(/\\/g, '/');
    if (!cleaned) return;
    const parentDir = posixPath.dirname(parent);
    const candidates = [];
    if (parentDir && parentDir !== '.') candidates.push(posixPath.normalize(posixPath.join(parentDir, cleaned)));
    candidates.push(posixPath.normalize(cleaned).replace(/^\.\//, ''));
    for (const cand of candidates) {
      if (known.has(cand)) return cand;
      if (!cand.endsWith('.tex') && known.has(cand + '.tex')) return cand + '.tex';
    }
  };
  const children = {};
  const inDegree = new Map([...known].map((f) => [f, 0]));
  for (const [file, { cleaned }] of texSources) {
    const list = [];
    const seen = new Set();
    TEX_INCLUDE_RE.lastIndex = 0;
    for (let m; (m = TEX_INCLUDE_RE.exec(cleaned));) {
      const raw = m[4] ?? posixPath.join(m[2].trim(), m[3].trim());
      const target = resolveTarget(file, raw);
      if (target && target !== file && !seen.has(target)) {
        seen.add(target);
        list.push(target);
        inDegree.set(target, (inDegree.get(target) ?? 0) + 1);
      }
    }
    if (list.length) children[file] = list;
  }
  const roots = [...known]
    .filter((f) => (inDegree.get(f) ?? 0) === 0)
    .sort((a, b) => Number(texSources.get(b).hasDocClass) - Number(texSources.get(a).hasDocClass) || a.localeCompare(b));
  return { children, roots };
}

async function collectMatches(query, ignoreHidden, token, activeDoc, ignoreCase = false, wholeSymbol = false, texTree = false) {
  const items = [];
  let skipped = 0;
  const uris = activeDoc ? [activeDoc.uri]
    : await vscode.workspace.findFiles('**/*.{tex,md,markdown}', EXCLUDE_GLOB, undefined, token);
  if (token.isCancellationRequested) return;
  const { findInMath } = searchEngine();
  const needleLower = ignoreCase ? query.toLowerCase() : undefined;
  const openDocs = new Map((vscode.workspace.textDocuments ?? []).map((doc) => [doc.uri.toString(), doc]));
  const texSources = texTree ? new Map() : undefined;
  uris.sort((a, b) => a.path.localeCompare(b.path));
  for (const uri of uris) {
    if (token.isCancellationRequested) return;
    if (items.length >= LIMIT) break;
    if (ignoreHidden && isHidden(uri)) continue;
    try {
      const doc = activeDoc ?? openDocs.get(uri.toString());
      let source, format, positionAt;
      if (doc) {
        format = formatOf(doc);
        if (!format) continue;
        source = doc.getText();
        positionAt = (offset) => doc.positionAt(offset);
      } else {
        format = formatOfUri(uri);
        if (!format) continue;
        const bytes = await vscode.workspace.fs.readFile(uri);
        source = decoder.decode(bytes);
      }
      const file = vscode.workspace.asRelativePath(uri);
      if (texSources && format === 'latex') {
        const cleaned = stripTexComments(source);
        texSources.set(normalizeRel(file), { cleaned, hasDocClass: TEX_DOCCLASS_RE.test(cleaned) });
      }
      if (ignoreCase ? !source.toLowerCase().includes(needleLower) : !source.includes(query)) continue;
      const matches = findInMath(source, format, query, LIMIT - items.length, { ignoreCase, wholeSymbol });
      if (!matches.length) continue;
      if (!positionAt) positionAt = createPositionAt(source);
      const fingerprint = digest(source);
      for (const { start, end, formula } of matches) {
        const pos = positionAt(start);
        const range = new vscode.Range(pos, positionAt(end));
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
  const texGraph = texSources?.size ? buildTexGraph(texSources) : undefined;
  if (!token.isCancellationRequested) return { items, skipped, texGraph };
}

export function activate(context) {
  registerSidebar(context, {
    collectMatches, revealMatch, previewMatch, replaceMatch, replaceAllMatches, highlightRanges, isHidden, formatOf, limit: LIMIT,
  });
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
