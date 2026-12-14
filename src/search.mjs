import { parseMinimal, parseMathMinimal } from '@unified-latex/unified-latex-util-parse';
import { parse, postprocess, preprocess } from 'micromark';
import { math } from 'micromark-extension-math';

const mathNodes = new Set(['inlinemath', 'displaymath', 'mathenv']);
const mathEnvs = /^(?:math|displaymath|equation|eqnarray|align|alignat|flalign|gather|multline|split|aligned|alignedat|gathered|cases|[bBpPvV]?matrix)\*?$/;
const literalEnvs = /^(?:verbatim|Verbatim|lstlisting|minted|comment|filecontents)\*?$/;
function markdownFormulas(source) {
  const formulas = [];
  let current;
  const events = postprocess(parse({ extensions: [math()] }).document()
    .write(preprocess()(source, 'utf8', true)));
  for (const [event, token] of events) {
    const { type, start, end } = token;
    if (type === 'mathText' || type === 'mathFlow') {
      if (event === 'enter') current = { start: start.offset, end: end.offset, parts: [], kind: type };
      else if (current) {
        formulas.push(current);
        current = undefined;
      }
    } else if (event === 'enter' && current && (type === 'mathTextData' || type === 'mathFlowValue')) {
      current.parts.push([start.offset, end.offset]);
    }
  }
  return formulas;
}

// Mask the Markdown container and fence characters, but preserve source offsets
// and newlines for exact hit positions and TeX comment handling.
function mathSource(source, region) {
  let result = '';
  let cursor = region.start;
  for (const [start, end] of region.parts) {
    result += source.slice(cursor, start).replace(/[^\r\n]/g, ' ');
    result += source.slice(start, end);
    cursor = end;
  }
  return result;
}

// The parser already identified the formula; only remove its outer delimiters.
export function mathPreviewInput(source, { start, end, kind, parts }, hitStart, hitEnd) {
  if (end - start > 4096) return;
  let latex;
  if (parts) {
    latex = mathSource(source, { start, parts });
  } else {
    const leading = source.slice(start, start + 2);
    const edge = kind === 'group' ? 1
      : kind === 'inlinemath' || kind === 'displaymath' ? (leading === '$$' || leading.startsWith('\\') ? 2 : 1)
      : 0;
    start += edge;
    latex = source.slice(start, end - edge);
  }
  if (hitStart < start || hitEnd > start + latex.length) return;
  return {
    latex, from: hitStart - start, to: hitEnd - start,
    displayMode: kind !== 'mathText' && kind !== 'inlinemath' && kind !== 'group',
  };
}

const REGEXP_SPECIAL = /[.*+?^${}()|[\]\\]/g;

function collectExclusions(source, nodes, base) {
  const exclusions = [];
  function visit(children) {
    for (const node of children) {
      const { type, content, position } = node;
      const env = typeof node.env === 'string' ? node.env : node.env?.content;
      if (type === 'comment' || type === 'verb' || type === 'verbatim' || literalEnvs.test(env ?? '')) {
        if (position) {
          const start = base + position.start.offset;
          const end = base + position.end.offset;
          const marker = type === 'comment' ? source.indexOf('%', start) : start;
          exclusions.push([marker >= start && marker < end ? marker : start, end]);
        }
      } else if (Array.isArray(content)) {
        visit(content);
      }
    }
  }
  visit(nodes);
  return exclusions;
}

function forEachFormula(source, format, visit) {
  let stop = false;
  function walk(nodes) {
    let ensureMath = false;
    for (const node of nodes) {
      if (stop) return;
      const { type, content, position } = node;
      const env = typeof node.env === 'string' ? node.env : node.env?.content;
      if (type === 'comment' || type === 'whitespace') continue;
      const pending = ensureMath;
      ensureMath = type === 'macro' && content === 'ensuremath';
      if (type === 'verb' || type === 'verbatim' || literalEnvs.test(env ?? '')) continue;
      if (!Array.isArray(content)) continue;
      if (position && (mathNodes.has(type) || (type === 'environment' && mathEnvs.test(env ?? '')) ||
          (type === 'group' && pending))) {
        const first = content[0]?.position;
        const last = content.at(-1)?.position;
        if (!first || !last) continue;
        const { start, end } = position;
        if (visit({ start: start.offset, end: end.offset, kind: type }, content,
          [[first.start.offset, last.end.offset]], 0)) {
          stop = true;
          return;
        }
      } else {
        walk(content);
      }
    }
  }

  if (format === 'markdown') {
    for (const region of markdownFormulas(source)) {
      if (stop) break;
      if (!region.parts.length) continue;
      try {
        const content = parseMathMinimal(mathSource(source, region));
        if (visit(region, content, region.parts, region.start)) {
          stop = true;
          break;
        }
      } catch (error) {
        if (error.name !== 'SyntaxError') throw error;
        // A malformed formula must not hide matches in another formula.
      }
    }
  } else if (format === 'latex') {
    walk(parseMinimal(source).content);
  } else {
    throw new TypeError('Unsupported document format.');
  }
}

export function findEnclosingFormula(source, format, hitStart, hitEnd) {
  if (hitStart < 0 || hitEnd <= hitStart || hitEnd > source.length) return;
  let found;
  forEachFormula(source, format, (formula, nodes, spans, base) => {
    if (hitStart < formula.start || hitEnd > formula.end) return false;
    if (!spans.some(([lo, hi]) => lo <= hitStart && hitEnd <= hi)) return false;
    const exclusions = collectExclusions(source, nodes, base);
    if (exclusions.some(([exStart, exEnd]) => exStart < hitEnd && exEnd > hitStart)) return false;
    found = formula;
    return true;
  });
  return found;
}

export function findInMath(source, format, query, limit = Infinity, { ignoreCase = false, wholeSymbol = false } = {}) {
  if (!query.trim() || limit <= 0) return [];
  const hits = [];
  const pattern = ignoreCase ? new RegExp(query.replace(REGEXP_SPECIAL, '\\$&'), 'gi') : undefined;

  forEachFormula(source, format, (formula, nodes, spans, base) => {
    const exclusions = collectExclusions(source, nodes, base);

    let validSpans;
    if (wholeSymbol) {
      validSpans = new Set();
      function collectValidSpans(children) {
        let i = 0;
        while (i < children.length) {
          const node = children[i];
          const { type, content, position } = node;
          const env = typeof node.env === 'string' ? node.env : node.env?.content;
          if (type === 'whitespace' || type === 'comment' || type === 'verb' || type === 'verbatim' || literalEnvs.test(env ?? '')) {
            i++;
            continue;
          }
          if (!position) {
            if (Array.isArray(content)) collectValidSpans(content);
            i++;
            continue;
          }
          const atomStart = base + position.start.offset;
          let atomEnd = base + position.end.offset;
          let j = i + 1;
          while (j < children.length) {
            let k = j;
            while (k < children.length && children[k].type === 'whitespace') k++;
            const op = children[k];
            if (op?.type === 'macro' && (op.content === '_' || op.content === '^')) {
              let arg = k + 1;
              while (arg < children.length && children[arg].type === 'whitespace') arg++;
              const argNode = children[arg];
              if (argNode?.position) {
                atomEnd = base + argNode.position.end.offset;
                if (Array.isArray(argNode.content)) collectValidSpans(argNode.content);
                j = arg + 1;
                continue;
              }
            }
            break;
          }
          validSpans.add(`${atomStart}:${atomEnd}`);
          if (Array.isArray(content)) collectValidSpans(content);
          i = j;
        }
      }
      collectValidSpans(nodes);
    }

    let firstExclusion = 0;
    for (const [lo, hi] of spans) {
      // Search only the original source, not the padded Markdown used for parsing.
      const segment = source.slice(lo, hi);
      if (pattern) {
        pattern.lastIndex = 0;
        for (let match; (match = pattern.exec(segment));) {
          const start = lo + match.index;
          const end = start + match[0].length;
          while (exclusions[firstExclusion]?.[1] <= start) firstExclusion++;
          if (exclusions[firstExclusion]?.[0] < end) {
            pattern.lastIndex = Math.max(match.index + 1, exclusions[firstExclusion][1] - lo);
            continue;
          }
          if (validSpans && !validSpans.has(`${start}:${end}`)) {
            pattern.lastIndex = match.index + 1;
            continue;
          }
          hits.push({ start, end, formula });
          if (hits.length >= limit) return true;
        }
      } else {
        for (let offset = segment.indexOf(query); offset !== -1;) {
          const start = lo + offset;
          const end = start + query.length;
          while (exclusions[firstExclusion]?.[1] <= start) firstExclusion++;
          if (exclusions[firstExclusion]?.[0] < end) {
            offset = segment.indexOf(query, exclusions[firstExclusion][1] - lo);
            continue;
          }
          if (validSpans && !validSpans.has(`${start}:${end}`)) {
            offset = segment.indexOf(query, offset + 1);
            continue;
          }
          hits.push({ start, end, formula });
          if (hits.length >= limit) return true;
          offset = segment.indexOf(query, offset + query.length);
        }
      }
    }
    return false;
  });
  return hits;
}
