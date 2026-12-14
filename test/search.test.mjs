import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findInMath, findEnclosingFormula } from '../src/search.mjs';

function search(source, format, query, limit) {
  return findInMath(source, format, query, limit).map(({ start, end, formula }) => {
    assert.ok(formula.start <= start && end <= formula.end);
    return [source.slice(start, end), start];
  });
}
function slices(source, format, query) {
  return search(source, format, query).map(([found]) => found);
}

test('TeX parses inline, display and aligned math, not prose or comments', () => {
  const source = String.raw`k and \delta in prose. % $k+\delta$
$k_1+\delta+\deltax$ \(k+\delta\) \[k+\delta\] $$k+\delta$$
\begin{align*}
  k &= \delta % k \delta
\end{align*}
\begin{equation}\frac{k}{\delta}\end{equation}`;
  assert.equal(slices(source, 'latex', 'k').length, 6);
  assert.equal(slices(source, 'latex', String.raw`\delta`).length, 7);
});
test('literal fragments can cross TeX tokens, but not formula boundaries', () => {
  const source = String.raw`k_1 in prose. $k_1+\kappa+\text{two words}$ and $k_1$ $r$`;
  assert.deepEqual(slices(source, 'latex', 'k_1'), ['k_1', 'k_1']);
  assert.deepEqual(slices(source, 'latex', 'kappa'), ['kappa']);
  assert.deepEqual(slices(source, 'latex', 'two words'), ['two words']);
  assert.deepEqual(slices(source, 'latex', String.raw`_1+\kappa`), [String.raw`_1+\kappa`]);
  assert.deepEqual(slices(source, 'latex', '$ $'), []);
});
test('nested LaTeX, raw comments, verbatim and ensuremath', () => {
  const source = String.raw`\verb|$\delta$|
\begin{verbatim}$\delta$\end{verbatim}
\begin{lstlisting}$\delta$\end{lstlisting}
\ensuremath{\delta}
\begin{equation}\begin{aligned}a&=\delta\end{aligned}\end{equation}`;
  assert.equal(slices(source, 'latex', String.raw`\delta`).length, 2);
});
test('Markdown math in paragraphs, quotes and lists but not code or prose', () => {
  const source = [
    '😀 \\delta prose `$\\delta$` and $\\delta$.',
    '',
    '> $$',
    '> \\delta = 1',
    '> $$',
    '',
    '- item $\\delta$',
    '',
    '~~~latex',
    '$\\delta$',
    '~~~',
    '',
    'Escaped \\$delta and literal δ.',
  ].join('\r\n');
  const hits = search(source, 'markdown', String.raw`\delta`);
  assert.deepEqual(hits.map((x) => x[1]), [
    source.indexOf('$\\delta$.') + 1,
    source.indexOf('> \\delta =') + 2,
    source.indexOf('item $\\delta$') + 6,
  ]);
});
test('Markdown fence metadata and TeX comments are excluded', () => {
  const source = String.raw`$$ k
\text{k} k + \frac{k_1}{2} % k
$$

$\text{\(k\)} + k$`;
  assert.equal(slices(source, 'markdown', 'k').length, 5);
  assert.deepEqual(slices(source, 'markdown', '% k'), []);
});
test('all occurrences and source ranges are exact after non-BMP characters', () => {
  for (const format of ['markdown', 'latex']) {
    const source = String.raw`😀 Before $k+\delta+δ+k$ after.`;
    assert.deepEqual(search(source, format, 'k'), [['k', 11], ['k', 22]]);
    assert.deepEqual(slices(source, format, String.raw`\delta`), [String.raw`\delta`]);
    assert.equal(search(source, format, 'k', 1).length, 1);
  }
});
test('fragments are case-sensitive, preserve spaces and never include comments', () => {
  const source = String.raw`\begin{align}
x + yz &= 1-\lambda % x + yz
\end{align}
$x+yz$ $X + YZ$`;
  assert.deepEqual(slices(source, 'latex', 'x + yz'), ['x + yz']);
  assert.deepEqual(slices(source, 'latex', ' + '), [' + ', ' + ']);
  assert.deepEqual(slices(source, 'latex', 'X + yz'), []);
  assert.deepEqual(
    findInMath(source, 'latex', 'x + yz', Infinity, { ignoreCase: true }).map(({ start, end }) => source.slice(start, end)),
    ['x + yz', 'X + YZ'],
  );
  assert.deepEqual(slices(source, 'latex', String.raw`1-\lambda`), [String.raw`1-\lambda`]);
  assert.deepEqual(slices(source, 'latex', 'begin{align}'), []);
  assert.deepEqual(slices(source, 'latex', ''), []);
  assert.deepEqual(slices(source, 'latex', ' '), []);
});
test('wholeSymbol matches only complete AST subtrees', () => {
  const source = String.raw`$B + B_0 + B^2 + B_{0} + \frac{B}{2} + \delta + \delta_1 + \deltax$`;
  const whole = (q) => findInMath(source, 'latex', q, Infinity, { wholeSymbol: true }).map(({ start, end }) => source.slice(start, end));
  assert.deepEqual(whole('B'), ['B', 'B']);
  assert.deepEqual(whole('B_0'), ['B_0']);
  assert.deepEqual(whole('B_{0}'), ['B_{0}']);
  assert.deepEqual(whole(String.raw`\delta`), [String.raw`\delta`]);
  assert.deepEqual(whole('delta'), []);
});

test('findEnclosingFormula detects math regions and excludes prose, comments, and delimiters', () => {
  const tex = String.raw`k in prose, $k_1$ and \begin{align}x &= k % comment k
\end{align}`;
  assert.equal(findEnclosingFormula(tex, 'latex', 0, 1), undefined);
  const inlinePos = tex.indexOf('k_1');
  const inlineFormula = findEnclosingFormula(tex, 'latex', inlinePos, inlinePos + 1);
  assert.ok(inlineFormula);
  assert.equal(tex.slice(inlineFormula.start, inlineFormula.end), '$k_1$');
  assert.equal(findEnclosingFormula(tex, 'latex', inlinePos - 1, inlinePos + 1), undefined);
  const alignHit = tex.indexOf('&= k') + 3;
  assert.ok(findEnclosingFormula(tex, 'latex', alignHit, alignHit + 1));
  const commentHit = tex.indexOf('comment k') + 8;
  assert.equal(findEnclosingFormula(tex, 'latex', commentHit, commentHit + 1), undefined);

  const md = 'prose k and `$k$` and $$k + 1$$';
  assert.equal(findEnclosingFormula(md, 'markdown', 6, 7), undefined);
  const codeHit = md.indexOf('`$k$`') + 2;
  assert.equal(findEnclosingFormula(md, 'markdown', codeHit, codeHit + 1), undefined);
  const mdMathHit = md.indexOf('$$k') + 2;
  const mdFormula = findEnclosingFormula(md, 'markdown', mdMathHit, mdMathHit + 1);
  assert.ok(mdFormula);
  assert.equal(md.slice(mdFormula.start, mdFormula.end), '$$k + 1$$');
});
