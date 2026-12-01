import { parseMinimal, parseMathMinimal } from '@unified-latex/unified-latex-util-parse';
import { parse, postprocess, preprocess } from 'micromark';
import { math } from 'micromark-extension-math';

const mathNodes = new Set(['inlinemath', 'displaymath', 'mathenv']);
const mathEnvs = /^(?:math|displaymath|equation|eqnarray|align|alignat|flalign|gather|multline|split|aligned|alignedat|gathered|cases|[bBpPvV]?matrix)\*?$/;
const literalEnvs = /^(?:verbatim|Verbatim|lstlisting|minted|comment|filecontents)\*?$/;
const textArgs = new Set([
  'text', 'textrm', 'textsf', 'texttt', 'textnormal', 'textup', 'textit', 'textbf',
  'textmd', 'textsl', 'textsc', 'mbox', 'hbox', 'operatorname', 'label',
  'ref', 'eqref', 'tag',
]);
const greek = new Map(Object.entries({
  α:'alpha', β:'beta', γ:'gamma', δ:'delta', ε:'epsilon', ζ:'zeta',
  η:'eta', θ:'theta', ι:'iota', κ:'kappa', λ:'lambda', μ:'mu', ν:'nu',
  ξ:'xi', π:'pi', ρ:'rho', σ:'sigma', τ:'tau', υ:'upsilon', φ:'phi',
  χ:'chi', ψ:'psi', ω:'omega', Γ:'Gamma', Δ:'Delta', Θ:'Theta',
  Λ:'Lambda', Ξ:'Xi', Π:'Pi', Σ:'Sigma', Υ:'Upsilon', Φ:'Phi',
  Ψ:'Psi', Ω:'Omega', ϵ:'varepsilon', ϑ:'vartheta', ϕ:'varphi', ϱ:'varrho',
}));

export function queryError(query) {
  return /^(?:\\[A-Za-z]+|\\[^\s]|[^\s])$/u.test(query) ? undefined
    : 'Enter one symbol (k, δ, ≤) or one LaTeX command (\\delta).';
}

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

export function findInMath(source, format, query, limit = Infinity) {
  if (queryError(query)) throw new TypeError(queryError(query));
  if (limit <= 0) return [];
  const glyph = [...greek.entries()].find(([, name]) => query === '\\' + name)?.[0];
  const targets = new Set([query]);
  if (greek.has(query)) targets.add('\\' + greek.get(query));
  if (glyph) targets.add(glyph);
  const hits = [];

  function walk(nodes, inMath, region, base) {
    let nextGroup;
    for (const node of nodes) {
      if (hits.length >= limit) return;
      const { type, content, position } = node;
      const start = base + position?.start.offset;
      const end = base + position?.end.offset;
      const env = typeof node.env === 'string' ? node.env : node.env?.content;
      if (type === 'comment' || type === 'verb' || type === 'verbatim' || literalEnvs.test(env ?? '')) continue;
      if (type === 'whitespace') continue;
      const pending = nextGroup;
      nextGroup = undefined;
      const ownMath = mathNodes.has(type) || (type === 'environment' && mathEnvs.test(env ?? ''));
      const forceMath = ownMath || (type === 'group' && pending === 'math');
      const scoped = forceMath || (inMath && !(type === 'group' && pending === 'text'));
      const formula = forceMath ? { start, end, kind: type } : region;

      if (type === 'macro') {
        if (inMath && targets.has(source.slice(start, end))) hits.push({ start, end, formula: region });
        if (content === 'ensuremath') nextGroup = 'math';
        else if (textArgs.has(content)) nextGroup = 'text';
      } else if (pending && type === 'string' && content === '*') {
        nextGroup = pending;
      } else if (type === 'string' && inMath) {
        let offset = start;
        for (const symbol of source.slice(start, end)) {
          const next = offset + symbol.length;
          if (targets.has(symbol)) hits.push({ start: offset, end: next, formula: region });
          if (hits.length >= limit) return;
          offset = next;
        }
      }
      if (Array.isArray(content)) walk(content, scoped, formula, base);
    }
  }

  if (format === 'markdown') {
    for (const region of markdownFormulas(source)) {
      if (hits.length >= limit) break;
      const content = mathSource(source, region);
      if (!content.trim()) continue;
      try {
        walk(parseMathMinimal(content), true, region, region.start);
      } catch (error) {
        if (error.name !== 'SyntaxError') throw error;
        // A malformed formula must not hide matches in another formula.
      }
    }
  } else if (format === 'latex') {
    walk(parseMinimal(source).content, false, undefined, 0);
  } else {
    throw new TypeError('Unsupported document format.');
  }
  return hits;
}
