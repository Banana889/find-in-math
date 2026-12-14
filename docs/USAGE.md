# Find in Math — User Guide

[中文使用说明](USAGE.zh-CN.md) · [README](../README.md) · [Demo Video](../find-in-math-show.mp4)

**Find in Math** lets you search, preview, navigate, and replace fragments inside LaTeX and Markdown math formulas in VS Code—without noise from prose, comments, or code blocks.

![Find in Math demo](demo.gif)

---

## 1. Opening the Sidebar

You can open **Find in Math** in any of these ways:

- Click the **Find in Math** icon in the Activity Bar.
- Press **⌥⇧⌘F** on macOS (**Ctrl+Alt+Shift+F** on Windows/Linux). If you have single-line text selected in the editor, it is automatically filled into the search box.
- Run one of the commands from the Command Palette (**⇧⌘P** / **Ctrl+Shift+P**):
  - `Find in Math: Open Search Sidebar`
  - `Find in Math: Current File` (Quick Pick)
  - `Find in Math: Workspace` (Quick Pick)

Find in Math uses its own dedicated sidebar and does not replace VS Code's built-in Search.

---

## 2. Searching Formulas

Type any literal fragment of math source, such as `1-\lambda`, `k_1`, `\pi(x)`, or `D_{\mathrm{KL}}`.

- **Literal matching**: Matches exact source characters and spacing (no regex, no macro expansion, no algebraic equivalence—`δ` and `\delta` are different queries).
- **Match Case (`Aa`)**: Off by default (case-insensitive). Toggle `Aa` in the search box for case-sensitive matching.
- **Match Whole Symbol (`ab`)**:
  - In **Math Only** mode, matches complete LaTeX AST subtrees (for example, searching `B` matches `B` in `$B + B_0$` but skips `B_0`, and searching `\delta` skips `\deltax`).
  - In **Entire File** mode, matches whole words at identifier boundaries.
- **Search History**: Press **↑** / **↓** in the search input to cycle through up to 50 recent queries.

---

## 3. Math Only vs. Entire File

Use the **M** / **M-off** button in the top-right title bar of the **Find in Math** view to switch modes:

- **Math Only** (default): Searches strictly inside LaTeX and Markdown math regions. Prose, TeX comments (`% ...`), verbatim blocks, and Markdown code spans/fences are excluded.
- **Entire File**: Searches the full text of LaTeX and Markdown files.
  - Hovering over a prose or comment match displays a plain **Source** excerpt.
  - Hovering over a match that happens to be inside a math formula still renders it with KaTeX!

---

## 4. Scope & Grouping Filters

The filter bar below the search box controls what is searched and how results are organized:

| Filter | Behavior |
| :--- | :--- |
| **Ignore Hidden** (default on) | Skips dot-prefixed files and folders (e.g. `.git`, `.draft.tex`). |
| **Current File** | Limits the search to the active editor only. |
| **Current TeX** | Searches the entire LaTeX project tree (`\input`, `\include`, `\subfile`, `\import`) containing the active `.tex` file—even when your workspace contains multiple independent TeX papers. |
| **TeX Tree** | Groups LaTeX results by their `\input` / `\include` hierarchy instead of the default collapsible folder tree. |

When no folder/workspace is open, Find in Math automatically searches the active file.

---

## 5. Hover Preview & Source Navigation

- **KaTeX Hover Preview**: Hover over (or keyboard-focus) any search result to preview the rendered formula locally with the matched fragment highlighted.
  - Custom `\newcommand`, `\renewcommand`, `\providecommand`, and `\DeclareMathOperator` macros defined in the file or its TeX project root are automatically loaded for preview.
  - Unknown commands fall back cleanly to operator text; if a fragment cannot be highlighted in MathML (such as a structural command like `\frac`), the exact match is shown right below the rendered formula.
- **Exact Source Jump**: Click any result to open the file and select the exact matching range.
- **Live Editor Highlights**: All visible editors highlight matching ranges automatically as you search and edit.

---

## 6. Replace & Replace All

1. Click the **`›`** chevron on the left of the search box to reveal the **Replace** row.
2. Enter the replacement text.
3. Hover over an individual result and click **`⇄`** to replace that single match, or click **All** (or press **Enter** in the Replace box) to replace all matches. Multi-match replacements ask for confirmation first.

If a file was modified outside the current search snapshot, Find in Math notifies you instead of applying a stale replacement.

---

## 7. Supported Syntax & Privacy

- **LaTeX (`.tex`)**: `$...$`, `$$...$$`, `\(...\)`, `\[...\]`, `\ensuremath{...}`, and standard math environments (`equation`, `align`, `gather`, `multline`, `split`, `cases`, matrices, etc., with or without `*`). Comments (`%`), `\verb`, `verbatim`, `lstlisting`, `minted`, and `comment` environments are excluded.
- **Markdown (`.md`, `.markdown`)**: Dollar-delimited inline (`$...$`) and display (`$$...$$`) math, including inside blockquotes and lists. Inline code, fenced code blocks, and non-dollar math dialects (such as ```` ```math ````) are excluded.
- **100% Local**: Parsing and KaTeX rendering happen entirely locally. The extension never sends document contents over the network and never invokes TeX.
