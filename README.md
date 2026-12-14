# Find in Math

<img src="media/icon.png" alt="Find in Math: a blue M and yellow magnifier over Markdown and TeX files" width="96" align="right">

Search, preview, and replace **inside math formulas** in LaTeX and Markdown—with local KaTeX hover previews, TeX project tree awareness, and exact source jumps.

[User Guide](docs/USAGE.md) · [Demo Video](find-in-math-show.mp4) · [中文说明](README.zh-CN.md) · [Changelog](CHANGELOG.md)

![Find in Math demo](docs/demo.gif)

For example, searching for `1-\lambda` in:

```markdown
The expression 1-\lambda is mentioned in the prose.
The spectral gap is $1-\lambda_2(P)$.
```

matches **only the second line**.

## Features

- **Math-only search (with Entire File toggle)**: Searches strictly inside LaTeX and Markdown math environments while skipping prose, comments, and code blocks. Switch to **Entire File** from the view title bar anytime—matches inside math still render with KaTeX!
- **Local KaTeX hover previews**: Hover any result to see the rendered formula with the exact match highlighted. Automatically loads custom `\newcommand` / `\DeclareMathOperator` macros from your file and TeX project root.
- **Whole Symbol (`ab`) & Match Case (`Aa`)**: Match complete LaTeX AST subtrees (e.g. `B` without matching `B_0`, `\delta` without matching `\deltax`), toggle case sensitivity, and browse search history with `↑` / `↓`.
- **LaTeX project awareness**: Use **Current TeX** to scope search to the active `\input` / `\include` project tree, and **TeX Tree** to group results by include hierarchy.
- **Replace & Replace All**: Expand the replace bar (`›`) to replace individual matches or all matches safely across files.
- **100% local & fast**: No network requests, no file modification during search, and no TeX installation required.

## Quick Start

1. Open **Find in Math** from the Activity Bar or press **⌥⇧⌘F** on macOS (**Ctrl+Alt+Shift+F** on Windows/Linux).
2. Type a literal formula fragment such as `1-\lambda`, `k_1`, or `D_{\mathrm{KL}}`.
3. Hover to preview the rendered formula; click to jump directly to the source.

See the full [User Guide](docs/USAGE.md) for details on every filter, toggle, and workflow, or watch the [full-resolution demo video](find-in-math-show.mp4).

## Supported Syntax

- **LaTeX** (`.tex`): inline math (`$...$`, `\(...\)`), display math (`$$...$$`, `\[...\]`), `\ensuremath{...}`, and standard math environments (`equation`, `align`, `gather`, `cases`, matrices, etc.). Comments and verbatim environments are excluded.
- **Markdown** (`.md`, `.markdown`): dollar-delimited inline (`$...$`) and display (`$$...$$`) math. Code spans, fenced code blocks, and non-dollar dialects (such as `math` fences) are excluded.
- Matching is literal (spacing matters; no regex, macro expansion, or algebraic equivalence).

## Install

Requires **VS Code 1.85+** on desktop.

- **Marketplace / Open VSX**: Search for **Find in Math** in the Extensions view.
- **GitHub Releases**: Download the latest `.vsix` from [GitHub Releases](https://github.com/Banana889/find-in-math/releases) and run **Extensions: Install from VSIX…**.
- **Build from source** (Node.js 22+):

```sh
npm ci
npm test
npm run package
```

## Development

Run `npm ci` and `npm test`. Run `npm run build`, then press **F5** in VS Code to launch an Extension Development Host.

For maintainers: trigger a remote VSIX build via **Actions → CI → Run workflow** (artifacts expire after 14 days), or bump the version in `package.json` and `package-lock.json` and push a matching `v*` tag (e.g. `git tag v0.5.2 && git push origin v0.5.2`) to publish a GitHub Release.

Math boundaries are parsed by [unified-latex](https://github.com/siefkenj/unified-latex) and [micromark-extension-math](https://github.com/micromark/micromark-extension-math); previews use [KaTeX](https://katex.org/). See [third-party notices](THIRD_PARTY_NOTICES.md).
