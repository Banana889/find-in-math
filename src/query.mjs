export function queryError(query) {
  return /^(?:\\[A-Za-z]+|\\[^\s]|[^\s])$/u.test(query) ? undefined
    : 'Enter one symbol (k, δ, ≤) or one LaTeX command (\\delta).';
}
