# Find in Math

<img src="media/icon.png" alt="Find in Math: a blue M and yellow magnifier over Markdown and TeX files" width="96" align="right">

A VS Code extension that searches **only inside math formulas** in LaTeX and Markdown. Find a literal fragment, preview the rendered formula, and jump straight to the matched source.

For example, search for `1-\lambda` in a project that contains:

```markdown
The expression 1-\lambda is mentioned in the prose.
The spectral gap is $1-\lambda_2(P)$.
```

Only the second line matches.

[中文说明](README.zh-CN.md)

## Install

The extension targets **VS Code 1.85+** on desktop. Build a local package with Node.js 22 or newer:

```sh
npm ci
npm test
npm run package
```

In VS Code, run **Extensions: Install from VSIX…** and select the generated `find-in-math-<version>.vsix`.

For a remote build, repository maintainers can go to **Actions → CI → Run workflow**. Once it finishes, download **find-in-math-vsix** from the run’s **Artifacts** and unzip it to get the `.vsix`. Artifacts expire after 14 days. This builds an installer without publishing a GitHub Release.

To publish a GitHub Release, bump and commit the version in `package.json` and `package-lock.json`, then push a matching tag (for example, `git tag v0.5.2 && git push origin v0.5.2`). CI tests and packages the tagged commit, then publishes the versioned VSIX to [GitHub Releases](https://github.com/Banana889/find-in-math/releases).

## Use

1. Open **Find in Math** from the Activity Bar, click **M** in the standard Search view's title bar, or press **⌥⇧⌘F** on macOS (**Ctrl+Alt+Shift+F** on Windows/Linux).
2. Type any fragment of the formula source, such as `k_1`, `1-\lambda`, or `x + y`. The search is literal and case-sensitive; spacing matters.
3. Results are grouped by file, with a sticky heading while scrolling. Hover to preview the rendered formula, or click to select the match in the source. Matching text is also highlighted in visible editors.

**Current File** limits the search to the active editor. **Ignore Hidden** (on by default) excludes dot-prefixed files and folders. Otherwise the extension searches the open workspace; with no workspace, it searches the active file. The extension uses a dedicated sidebar rather than replacing VS Code's standard search.

## Supported syntax

- **LaTeX** (`.tex`): inline math, display math, and common environments such as `equation` and `align`.
- **Markdown** (`.md`, `.markdown`): dollar-delimited inline and display math. Code spans and code fences are excluded; non-dollar dialects, including `math` fences, are not supported.
- Comments are excluded. Matching is on source text, so `δ` and `\delta` are different searches. There is no regex, macro expansion, or algebraic equivalence matching.
- KaTeX renders hover previews locally. If a fragment cannot be highlighted in the rendered formula, the exact match is shown in the source excerpt. Unsupported formulas fall back to source.

The extension does not send document contents over the network, modify files, or run TeX.

## Development

Run `npm ci` and `npm test`. Run `npm run build`, then press **F5** in VS Code to launch an Extension Development Host.

The math boundaries are parsed by [unified-latex](https://github.com/siefkenj/unified-latex) and [micromark-extension-math](https://github.com/micromark/micromark-extension-math); previews use [KaTeX](https://katex.org/). See [third-party notices](THIRD_PARTY_NOTICES.md).
