import katex from 'katex';

export function renderPreview(input) {
  if (!input) return {};
  const { latex, from, to, displayMode, macros } = input;
  const localMacros = macros ? { ...macros } : {};
  const opts = {
    displayMode, output: 'mathml', trust: false, strict: 'ignore',
    maxExpand: 250, maxSize: 12, macros: localMacros,
  };
  const render = (text) => {
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        return katex.renderToString(String.raw`\def\label#1{}` + text, opts);
      } catch (error) {
        const match = /Undefined control sequence:\s*(\\[A-Za-z]+)/.exec(error?.message ?? '');
        if (!match || localMacros[match[1]]) throw error;
        localMacros[match[1]] = `\\operatorname{${match[1].slice(1)}}`;
      }
    }
    return katex.renderToString(String.raw`\def\label#1{}` + text, { ...opts, throwOnError: false });
  };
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
