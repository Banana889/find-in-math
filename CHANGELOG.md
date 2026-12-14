# Changelog

All notable changes to **Find in Math** are documented in this file.

## [Unreleased]

### Added
- **Math Only / Entire File** toggle button in the sidebar view title bar.
- KaTeX hover rendering for matches inside math formulas even when searching in **Entire File** mode; non-math matches show a plain **Source** preview without red code styling.
- Demo animation (`docs/demo.gif`), full user guides (`docs/USAGE.md`, `docs/USAGE.zh-CN.md`), and `CHANGELOG.md`.

### Fixed
- Avoided unnecessary result refreshes when switching between files within the same **Current TeX** project tree.
- Ignored transient undefined `activeTextEditor` transitions and removed the duplicate button from VS Code's standard Search view title bar.

## [0.5.2]

### Added
- **Current TeX** scope filter to search the entire `\input` / `\include` / `\subfile` / `\import` LaTeX project tree of the active `.tex` file.
- **TeX Tree** grouping toggle to organize LaTeX results by include hierarchy, with directory paths shown beside filenames.
- Collapsible folder tree for workspace search results and compact icon filter buttons.
- **Match Whole Symbol (`ab`)** toggle (AST subtree matching in math mode) and **Match Case (`Aa`)** toggle (default off).
- Up/Down arrow search history navigation in the sidebar search input.
- Automatic loading of custom `\newcommand` / `\DeclareMathOperator` macros and unknown-command fallback in KaTeX hover previews.

## [0.5.1]

### Added
- Replace and Replace All support in the sidebar.
- Case-insensitive search toggle and automatic query prefill from editor selection when opening the sidebar.
- Manual VSIX build support via GitHub Actions `workflow_dispatch`.
- MIT license and updated publisher metadata (`Banana889`).

### Fixed
- Windows path handling, preview `replaceAll`, live refresh, and activation events.

## [0.5.0]

### Added
- Initial public release: literal math-only search for LaTeX (`.tex`) and Markdown (`.md`, `.markdown`), dedicated sidebar, live editor highlights, exact source jumps, and local KaTeX hover previews.
