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

const REGEXP_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const WORD_CHAR = /[A-Za-z0-9_]/;

function findInText(source, query, limit, { ignoreCase = false, wholeSymbol = false } = {}) {
  if (!query.trim() || limit <= 0) return [];
  const hits = [];
  const isBoundary = (start, end) => !wholeSymbol ||
    ((start === 0 || !WORD_CHAR.test(source[start - 1])) && (end >= source.length || !WORD_CHAR.test(source[end])));
  if (ignoreCase) {
    const re = new RegExp(query.replace(REGEXP_SPECIAL, '\\$&'), 'gi');
    for (let m; (m = re.exec(source));) {
      const start = m.index;
      const end = start + m[0].length;
      if (!isBoundary(start, end)) {
        re.lastIndex = start + 1;
        continue;
      }
      hits.push({ start, end, formula: null });
      if (hits.length >= limit) break;
    }
  } else {
    for (let offset = source.indexOf(query); offset !== -1;) {
      const start = offset;
      const end = start + query.length;
      if (!isBoundary(start, end)) {
        offset = source.indexOf(query, offset + 1);
        continue;
      }
      hits.push({ start, end, formula: null });
      if (hits.length >= limit) break;
      offset = source.indexOf(query, end);
    }
  }
  return hits;
}

function highlightRanges(doc, query, ignoreCase = false, wholeSymbol = false, mathOnly = true) {
  const format = formatOf(doc);
  if (!format) return [];
  const source = doc.getText();
  if (ignoreCase ? !source.toLowerCase().includes(query.toLowerCase()) : !source.includes(query)) return [];
  const matches = mathOnly
    ? searchEngine().findInMath(source, format, query, LIMIT, { ignoreCase, wholeSymbol })
    : findInText(source, query, LIMIT, { ignoreCase, wholeSymbol });
  return matches.map(({ start, end }) =>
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

function readBalancedBraces(text, startIndex) {
  let i = startIndex;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (text[i] !== '{') return null;
  let depth = 0;
  const contentStart = i + 1;
  for (; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) return { content: text.slice(contentStart, i), next: i + 1 };
    }
  }
  return null;
}

function extractTexMacros(source) {
  const docStart = source.indexOf('\\begin{document}');
  const preamble = stripTexComments((docStart >= 0 ? source.slice(0, docStart) : source).slice(0, 65536));
  const macros = {};
  const opRe = /\\DeclareMathOperator(\*?)\s*\{\s*(\\[A-Za-z]+)\s*\}/g;
  for (let m; (m = opRe.exec(preamble));) {
    const body = readBalancedBraces(preamble, opRe.lastIndex);
    if (body) macros[m[2]] = `\\operatorname${m[1]}{${body.content}}`;
  }
  const cmdRe = /\\(?:re|provide)?newcommand\*?\s*(?:\{\s*(\\[A-Za-z]+)\s*\}|(\\[A-Za-z]+))\s*(?:\[\s*\d+\s*\])?(?!\s*\[)/g;
  for (let m; (m = cmdRe.exec(preamble));) {
    const name = m[1] || m[2];
    const body = readBalancedBraces(preamble, cmdRe.lastIndex);
    if (body) macros[name] = body.content;
  }
  return macros;
}

const macroCache = new Map();
async function loadPreviewMacros(doc, source) {
  if (formatOf(doc) !== 'latex') return undefined;
  const key = doc.uri.toString();
  const fp = digest(source);
  const cached = macroCache.get(key);
  if (cached && cached.fp === fp) return cached.macros;
  const macros = extractTexMacros(source);
  if (!TEX_DOCCLASS_RE.test(source) && vscode.workspace.workspaceFolders?.length) {
    try {
      const uris = await vscode.workspace.findFiles('**/*.tex', EXCLUDE_GLOB, 200);
      const openDocs = new Map((vscode.workspace.textDocuments ?? []).map((d) => [d.uri.toString(), d]));
      const texSources = new Map();
      const rawSources = new Map();
      for (const uri of uris) {
        try {
          const d = openDocs.get(uri.toString());
          const text = d ? d.getText() : decoder.decode(await vscode.workspace.fs.readFile(uri));
          const norm = normalizeRel(vscode.workspace.asRelativePath(uri));
          rawSources.set(norm, text);
          const cleaned = stripTexComments(text);
          texSources.set(norm, { cleaned, hasDocClass: TEX_DOCCLASS_RE.test(cleaned) });
        } catch { /* ignore unreadable */ }
      }
      const graph = buildTexGraph(texSources);
      const selfRel = normalizeRel(vscode.workspace.asRelativePath(doc.uri));
      const roots = collectProjectRoots(graph, selfRel, texSources);
      for (const rootRel of roots) {
        const rootText = rawSources.get(rootRel);
        if (rootText) Object.assign(macros, extractTexMacros(rootText));
      }
    } catch { /* fallback to local macros */ }
  }
  if (macroCache.size > 32) macroCache.clear();
  macroCache.set(key, { fp, macros });
  return Object.keys(macros).length ? macros : undefined;
}

async function previewMatch(hit) {
  const doc = await vscode.workspace.openTextDocument(hit.uri);
  const source = doc.getText();
  if (digest(source) !== hit.digest) return { changed: true, plain: !hit.formula };
  let formula = hit.formula;
  if (!formula) {
    const format = formatOf(doc);
    if (format) {
      try { formula = searchEngine().findEnclosingFormula(source, format, hit.start, hit.end); }
      catch { /* Unparseable files fall back to plain source. */ }
    }
  }
  if (!formula) return { plain: true };
  const input = searchEngine().mathPreviewInput(source, formula, hit.start, hit.end);
  if (!input) return hit.formula ? {} : { plain: true };
  const macros = await loadPreviewMacros(doc, source);
  return require('./preview.cjs').renderPreview(macros ? { ...input, macros } : input);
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

function collectProjectRoots(graph, start, texSources) {
  const parents = new Map();
  for (const [parent, children] of Object.entries(graph.children)) {
    for (const child of children) {
      let list = parents.get(child);
      if (!list) parents.set(child, (list = []));
      list.push(parent);
    }
  }
  const visited = new Set();
  const roots = [];
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    if (visited.has(cur)) continue;
    visited.add(cur);
    const ps = parents.get(cur);
    if (!ps?.length) {
      roots.push(cur);
    } else {
      for (const p of ps) {
        if (!visited.has(p)) queue.push(p);
      }
    }
  }
  if (!roots.length) roots.push(start);
  roots.sort((a, b) => Number(texSources.get(b)?.hasDocClass) - Number(texSources.get(a)?.hasDocClass) || a.localeCompare(b));
  return roots;
}

function collectReachable(graph, starts) {
  const reachable = new Set();
  const queue = [...starts];
  while (queue.length) {
    const cur = queue.shift();
    if (reachable.has(cur)) continue;
    reachable.add(cur);
    for (const child of graph.children[cur] ?? []) {
      if (!reachable.has(child)) queue.push(child);
    }
  }
  return reachable;
}

function excerptBounds(source, formula, start, end) {
  if (formula) {
    return {
      minBound: formula.start,
      maxBound: formula.end,
      lo: Math.max(formula.start, start - 48),
      hi: Math.min(formula.end, end + 64),
    };
  }
  const lineStart = source.lastIndexOf('\n', start - 1) + 1;
  const nl = source.indexOf('\n', end);
  const lineEnd = nl === -1 ? source.length : nl;
  return {
    minBound: lineStart,
    maxBound: lineEnd,
    lo: Math.max(lineStart, start - 48),
    hi: Math.min(lineEnd, end + 64),
  };
}

async function collectMatches(query, ignoreHidden, token, activeDoc, ignoreCase = false, wholeSymbol = false, texTree = false, currentTexDoc = undefined, mathOnly = true) {
  const items = [];
  let skipped = 0;
  const needGraph = texTree || Boolean(currentTexDoc);
  const glob = currentTexDoc ? '**/*.tex' : '**/*.{tex,md,markdown}';
  const uris = activeDoc ? [activeDoc.uri]
    : await vscode.workspace.findFiles(glob, EXCLUDE_GLOB, undefined, token);
  if (token.isCancellationRequested) return;
  const { findInMath } = searchEngine();
  const needleLower = ignoreCase ? query.toLowerCase() : undefined;
  const openDocs = new Map((vscode.workspace.textDocuments ?? []).map((doc) => [doc.uri.toString(), doc]));
  const texSources = needGraph ? new Map() : undefined;
  const cachedDocs = [];
  uris.sort((a, b) => a.path.localeCompare(b.path));
  for (const uri of uris) {
    if (token.isCancellationRequested) return;
    if (ignoreHidden && isHidden(uri) && (!currentTexDoc || uri.toString() !== currentTexDoc.uri.toString())) continue;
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
      const normFile = normalizeRel(file);
      if (texSources && format === 'latex') {
        const cleaned = stripTexComments(source);
        texSources.set(normFile, { cleaned, hasDocClass: TEX_DOCCLASS_RE.test(cleaned) });
      }
      if (currentTexDoc) {
        cachedDocs.push({ uri, file, normFile, source, format, positionAt });
        continue;
      }
      if (items.length >= LIMIT) continue;
      if (ignoreCase ? !source.toLowerCase().includes(needleLower) : !source.includes(query)) continue;
      const matches = mathOnly
        ? findInMath(source, format, query, LIMIT - items.length, { ignoreCase, wholeSymbol })
        : findInText(source, query, LIMIT - items.length, { ignoreCase, wholeSymbol });
      if (!matches.length) continue;
      if (!positionAt) positionAt = createPositionAt(source);
      const fingerprint = digest(source);
      for (const { start, end, formula } of matches) {
        const pos = positionAt(start);
        const range = new vscode.Range(pos, positionAt(end));
        const { minBound, maxBound, lo, hi } = excerptBounds(source, formula, start, end);
        const label = (lo > minBound ? '…' : '') + displaySpace(source.slice(lo, hi)) + (hi < maxBound ? '…' : '');
        items.push({
          label, description: `${file}:${pos.line + 1}:${pos.character + 1}`,
          uri, range, file, formula, start, end, digest: fingerprint, symbol: source.slice(start, end),
          before: (lo > minBound ? '…' : '') + source.slice(lo, start).replace(EXCERPT_SPACE, ' '),
          after: source.slice(end, hi).replace(EXCERPT_SPACE, ' ') + (hi < maxBound ? '…' : ''),
        });
      }
    } catch (error) {
      skipped++;
      console.warn('[find-in-math] Could not search a document:', error?.name ?? 'Error');
    }
  }
  let texGraph = texSources?.size ? buildTexGraph(texSources) : undefined;
  let texScope;
  if (currentTexDoc) {
    const rootRel = normalizeRel(vscode.workspace.asRelativePath(currentTexDoc.uri));
    if (!texSources.has(rootRel)) {
      const source = currentTexDoc.getText();
      const cleaned = stripTexComments(source);
      texSources.set(rootRel, { cleaned, hasDocClass: TEX_DOCCLASS_RE.test(cleaned) });
      cachedDocs.unshift({
        uri: currentTexDoc.uri, file: vscode.workspace.asRelativePath(currentTexDoc.uri),
        normFile: rootRel, source, format: 'latex', positionAt: (offset) => currentTexDoc.positionAt(offset),
      });
      texGraph = buildTexGraph(texSources);
    }
    const projectRoots = texGraph ? collectProjectRoots(texGraph, rootRel, texSources) : [rootRel];
    const reachable = texGraph ? collectReachable(texGraph, projectRoots) : new Set([rootRel]);
    texScope = new Set([currentTexDoc.uri.toString()]);
    for (const entry of cachedDocs) {
      if (reachable.has(entry.normFile)) texScope.add(entry.uri.toString());
    }
    if (texGraph) texGraph = { children: texGraph.children, roots: projectRoots };
    for (const entry of cachedDocs) {
      if (token.isCancellationRequested) return;
      if (items.length >= LIMIT) break;
      if (!reachable.has(entry.normFile)) continue;
      try {
        const { uri, file, source, format } = entry;
        if (ignoreCase ? !source.toLowerCase().includes(needleLower) : !source.includes(query)) continue;
        const matches = mathOnly
          ? findInMath(source, format, query, LIMIT - items.length, { ignoreCase, wholeSymbol })
          : findInText(source, query, LIMIT - items.length, { ignoreCase, wholeSymbol });
        if (!matches.length) continue;
        const positionAt = entry.positionAt ?? createPositionAt(source);
        const fingerprint = digest(source);
        for (const { start, end, formula } of matches) {
          const pos = positionAt(start);
          const range = new vscode.Range(pos, positionAt(end));
          const { minBound, maxBound, lo, hi } = excerptBounds(source, formula, start, end);
          const label = (lo > minBound ? '…' : '') + displaySpace(source.slice(lo, hi)) + (hi < maxBound ? '…' : '');
          items.push({
            label, description: `${file}:${pos.line + 1}:${pos.character + 1}`,
            uri, range, file, formula, start, end, digest: fingerprint, symbol: source.slice(start, end),
            before: (lo > minBound ? '…' : '') + source.slice(lo, start).replace(EXCERPT_SPACE, ' '),
            after: source.slice(end, hi).replace(EXCERPT_SPACE, ' ') + (hi < maxBound ? '…' : ''),
          });
        }
      } catch (error) {
        skipped++;
        console.warn('[find-in-math] Could not search a document:', error?.name ?? 'Error');
      }
    }
  }
  if (!token.isCancellationRequested) return { items, skipped, texGraph: texTree ? texGraph : undefined, texScope };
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
