# Find in Math

在 VS Code 里搜索公式中的符号。不会修改文件。

点击活动栏的 **Find in Math** 图标，或点击原生搜索侧栏标题处的 **M**，打开 Find in Math 侧栏。也可按 ⌥⇧⌘F（Windows/Linux：Ctrl+Alt+Shift+F）。

- 输入 k、δ 或 \delta，只查公式里的符号。**Ignore Hidden** 默认排除点号开头的文件和目录；**Current File** 只查当前活动编辑器中的文件，切换编辑器时会更新。
- 结果按文件分组，滚动时输入框固定在上方，文件标题在该组内置顶。可见编辑器中会高亮匹配项，点击结果会跳到对应源码位置。悬停结果（或用键盘聚焦）可查看 KaTeX 渲染的整条公式；高亮对应的那一次命中。不支持渲染的自定义宏会显示高亮的原文，无法单独标记的结构命令会同时显示原文命中。打开文件夹时搜索工作区，否则搜索当前 .tex、.md 或 .markdown 文件。工作区搜索沿用 VS Code 默认的文件排除设置。
- VS Code 的扩展接口不能在原生搜索框内加开关；Find in Math 侧栏和原生搜索各自保留。旧的 **Find in Math: Current File** 与 **Find in Math: Workspace** 命令仍可使用。

- k 匹配 k_1 里的 k，不匹配 \\kappa 里的 k；常见希腊字母可以用 Unicode 或 LaTeX 源码输入。其他字符按原文匹配，不支持表达式、正则、数学等价判断或展开自定义宏。
- LaTeX 使用 [unified-latex](https://github.com/siefkenj/unified-latex) 识别美元、圆括号和方括号分隔的公式与常用 equation / align 系列环境。跳过注释、原样代码和常见公式内的普通文字。
- Markdown 使用 [micromark-extension-math](https://github.com/micromark/micromark-extension-math) 识别美元符号数学语法，再用 unified-latex 解析公式内容。跳过行内代码和代码块；非美元符号的 Markdown 数学方言（如 math 围栏、\\[…\\]）暂不支持。
- 扩展不联网，不运行 TeX。自定义语法或编辑中未完成的公式可能无法解析。

开发：Node.js 22+；运行 npm ci、npm test；按 F5 可在扩展宿主中调试（先 npm run build）。运行 npm run package 生成 VSIX，再用 VS Code 的 Extensions: Install from VSIX… 本地安装。
