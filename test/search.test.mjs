import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findInMath, queryError } from '../src/search.mjs';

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
  assert.equal(slices(source, 'latex', String.raw`\delta`).length, 6);
});
test('macro names are atomic and ordinary math letters are individual symbols', () => {
  const source = String.raw`$kk+k_1+\kappa+\mathrm{k}+\text{k}+\operatorname*{rank}+\label{k}+\text{$k$}$`;
  assert.equal(slices(source, 'latex', 'k').length, 5);
  assert.deepEqual(slices(source, 'latex', String.raw`\kappa`), [String.raw`\kappa`]);
});
test('nested LaTeX, raw comments, verbatim and ensuremath', () => {
  const source = String.raw`\verb|$\delta$|
\begin{verbatim}$\delta$\end{verbatim}
\begin{lstlisting}$\delta$\end{lstlisting}
\ensuremath{\delta}
\begin{equation}\begin{aligned}a&=\delta\end{aligned}\end{equation}`;
  assert.equal(slices(source, 'latex', 'δ').length, 2);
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
  const hits = search(source, 'markdown', 'δ');
  assert.deepEqual(hits.map((x) => x[1]), [
    source.indexOf('$\\delta$.') + 1,
    source.indexOf('> \\delta =') + 2,
    source.indexOf('item $\\delta$') + 6,
  ]);
});
test('Markdown block fence metadata and prose inside a math text command are excluded', () => {
  const source = String.raw`$$ k
\text{k} k + \frac{k_1}{2} % k
$$

$\text{\(k\)} + k$`;
  assert.equal(slices(source, 'markdown', 'k').length, 4);
});
test('all occurrences and source ranges are exact after non-BMP characters', () => {
  for (const format of ['markdown', 'latex']) {
    const source = String.raw`😀 Before $k+\delta+δ+k$ after.`;
    assert.deepEqual(search(source, format, 'k'), [['k', 11], ['k', 22]]);
    assert.deepEqual(slices(source, format, String.raw`\delta`), [String.raw`\delta`,'δ']);
    assert.equal(search(source, format, 'k', 1).length, 1);
  }
});
test('invalid multi-symbol query does not silently become a substring search', () => {
  assert.equal(queryError('k'), undefined);
  assert.equal(queryError(String.raw`\delta`), undefined);
  assert.ok(queryError('k_1'));
});
