import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findInMath, mathPreviewInput } from '../src/search.mjs';
import { renderPreview } from '../src/preview.mjs';

function preview(source, format, query, occurrence = 0) {
  const hit = findInMath(source, format, query)[occurrence];
  assert.ok(hit);
  return renderPreview(mathPreviewInput(source, hit.formula, hit.start, hit.end));
}

test('preview renders the whole equation and marks only the chosen occurrence', () => {
  const result = preview(String.raw`\[\frac{k}{2}+k_1\]`, 'latex', 'k', 1);
  assert.equal(result.highlighted, true);
  assert.equal(result.html.match(/class="preview-hit"/g).length, 1);
  assert.match(result.html, /<mfrac><mi>k<\/mi><mn>2<\/mn><\/mfrac>/);
  assert.match(result.html, /<msub><mstyle class="preview-hit"><mi>k<\/mi><\/mstyle><mn>1/);
});

test('preview handles bare scripts, Markdown quote fences, and labeled TeX equations', () => {
  assert.match(preview('$k_1$', 'latex', '1').html, /<msub>.*class="preview-hit".*<mn>1<\/mn>/);
  const quoted = preview('😀\n\n> $$\n> \\frac{\\delta}{2}\n> $$\n', 'markdown', String.raw`\delta`);
  assert.match(quoted.html, /display="block".*<mfrac><mstyle class="preview-hit"><mi>δ/);
  const aligned = preview(String.raw`\begin{align}a&=k\label{eq:test}\\b&=2k\end{align}`, 'latex', 'k');
  assert.equal(aligned.highlighted, true);
  assert.match(aligned.html, /<mtable /);
});

test('unsupported commands fall back; rendered markup cannot produce document links', () => {
  const structural = preview(String.raw`$\frac{k}{2}$`, 'latex', String.raw`\frac`);
  assert.equal(structural.highlighted, false);
  assert.match(structural.html, /<mfrac>/);
  const unknown = preview(String.raw`$\unknownCommand+k$`, 'latex', 'k', 1);
  assert.equal(unknown.highlighted, true);
  assert.match(unknown.html, /<mstyle class="preview-hit"><mi>k<\/mi>/);
  const custom = renderPreview({
    ...mathPreviewInput(String.raw`$\Unif\{0,1\}$`, { start: 0, end: 14, kind: 'inlinemath' }, 7, 8),
    macros: { '\\Unif': '\\operatorname{Unif}' },
  });
  assert.equal(custom.highlighted, true);
  assert.match(custom.html, /Unif/);
  const unsafe = preview(String.raw`$\href{https://example.invalid}{k}+k$`, 'latex', 'k', 1);
  const partial = preview(String.raw`$x+\lambda$`, 'latex', 'ambda');
  assert.equal(partial.highlighted, false);
  assert.match(partial.html, /<mi>λ<\/mi>/);
  assert.equal(preview('$k_1+x$', 'latex', 'k_1+x').highlighted, true);
  assert.doesNotMatch(unsafe.html ?? '', /href="|<a\b/);
});
