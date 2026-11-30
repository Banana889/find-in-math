# Find in Math

在 VS Code 里只查公式中的符号。不会修改文件。

按 ⇧⌘P（Windows/Linux：Ctrl+Shift+P），选择 **Find in Math: Current File** 或 **Find in Math: Workspace**。支持 .tex、.md 和 .markdown。输入单个符号或单个 LaTeX 命令，例如 k、δ 或 \\delta；回车可跳到所选结果对应的源码。工作区搜索沿用 VS Code 默认的文件排除设置。

- k 匹配 k_1 里的 k，不匹配 \\kappa 里的 k；常见希腊字母可以用 Unicode 或 LaTeX 源码输入。其他字符按原文匹配，不支持表达式、正则、数学等价判断或展开自定义宏。
- LaTeX 使用 [unified-latex](https://github.com/siefkenj/unified-latex) 识别美元、圆括号和方括号分隔的公式与常用 equation / align 系列环境。跳过注释、原样代码和常见公式内的普通文字。
- Markdown 使用 [micromark-extension-math](https://github.com/micromark/micromark-extension-math) 识别美元符号数学语法，再用 unified-latex 解析公式内容。跳过行内代码和代码块；非美元符号的 Markdown 数学方言（如 math 围栏、\\[…\\]）暂不支持。
- 扩展不联网，不运行 TeX。自定义语法或编辑中未完成的公式可能无法解析。

开发：Node.js 22+；运行 npm ci、npm test；按 F5 可在扩展宿主中调试（先 npm run build）。运行 npm run package 生成 VSIX，再用 VS Code 的 Extensions: Install from VSIX… 本地安装。
