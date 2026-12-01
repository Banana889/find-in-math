import katex from 'katex';

export function renderPreview(input) {
  if (!input) return {};
  const { latex, from, to, displayMode } = input;
  const opts = { displayMode, output: 'mathml', trust: false, strict: 'ignore', maxExpand: 250, maxSize: 12 };
  const render = (text) => katex.renderToString(String.raw`\def\label#1{}` + text, opts);
  const before = latex.slice(0, from);
  const hit = latex.slice(from, to);
  const after = latex.slice(to);
  // Pick a sentinel the source does not contain. Keep KaTeX's trusted HTML disabled.
  let color = 0xabc001;
  while (latex.toLowerCase().includes('#' + color.toString(16))) color++;
  const marker = 'mathcolor="#' + color.toString(16) + '"';
  const wrapped = '\\textcolor{#' + color.toString(16) + '}{' + hit + '}';
  const cutsCommand = (index) => /[A-Za-z]/.test(latex[index] ?? '') &&
    /(?:^|[^\\])(?:\\\\)*\\[A-Za-z]*$/.test(latex.slice(0, index));
  const replacements = cutsCommand(from) || cutsCommand(to) ? [] : [wrapped, '{' + wrapped + '}'];
  for (const replacement of replacements) {
    try {
      const html = render(before + replacement + after);
      if (html.includes(marker)) return { html: html.replaceAll(marker, 'class="preview-hit"'), highlighted: true };
    } catch { /* Some operators and structural commands cannot be wrapped in isolation. */ }
  }
  try {
    return { html: render(latex), highlighted: false };
  } catch {
    return {};
  }
}
