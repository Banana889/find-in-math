# Find in Math

<img src="media/icon.png" alt="Find in Math 图标" width="96" align="right">

在 VS Code 里精准搜索、预览与替换 **LaTeX 和 Markdown 数学公式**——支持本地 KaTeX 悬停渲染、TeX 项目引用树识别与源码精准跳转。

[详细使用说明](docs/USAGE.zh-CN.md) · [演示视频](find-in-math-show.mp4) · [English README](README.md) · [更新日志](CHANGELOG.md)

![Find in Math 使用演示](docs/demo.gif)

比如搜索 `1-\lambda` 时，正文里的同名文字不会出现，`$1-\lambda_2(P)$` 里的片段会出现在结果中。

## 主要功能

- **仅公式搜索（可随时切换全文模式）**：默认只搜 LaTeX / Markdown 数学环境内部，跳过正文、注释与代码块；点击视图右上角按钮可切换 **Entire File** 全文模式，命中公式仍会自动用 KaTeX 渲染。
- **KaTeX 本地悬停预览**：悬停结果即可看到排版后的公式并高亮命中片段，自动加载当前文件及 TeX 主文件中的 `\newcommand` / `\DeclareMathOperator` 自定义宏。
- **整符号（`ab`）与区分大小写（`Aa`）**：公式模式下按完整 AST 子树匹配（如搜 `B` 不误匹配 `B_0`，搜 `\delta` 不误匹配 `\deltax`），支持 `↑` / `↓` 翻查搜索历史。
- **LaTeX 项目树感知**：支持 **Current TeX**（仅搜索当前 `.tex` 所属的 `\input` / `\include` 项目树）与 **TeX Tree**（按引用层级分组展示结果）。
- **单个替换与全部替换**：展开替换栏（`›`）即可安全替换单条或全部匹配项。
- **完全本地运行**：不上传任何文件内容，也不依赖本地 TeX 环境。

## 快速上手

1. 点击活动栏的 **Find in Math** 图标，或按 macOS 的 **⌥⇧⌘F**（Windows/Linux：**Ctrl+Alt+Shift+F**）。
2. 输入 `1-\lambda`、`k_1` 或 `D_{\mathrm{KL}}` 等公式源码片段。
3. 悬停预览排版后的公式，点击跳到源码精确位置；可见编辑器会实时高亮所有命中。

完整按钮说明与进阶技巧请看 [详细使用说明](docs/USAGE.zh-CN.md)，也可直接查看 [高清演示视频](find-in-math-show.mp4)。

## 支持范围

- **LaTeX**（`.tex`）：行内公式、展示公式、`\ensuremath{...}` 及 `equation`、`align`、`gather`、`cases`、矩阵等常见数学环境；自动排除注释与逐字环境。
- **Markdown**（`.md`、`.markdown`）：美元符号分隔的行内与块级公式；排除行内代码、代码块及非美元符号方言（如 `math` 围栏）。
- 按源码原文匹配（保留空格，不做正则、宏展开或数学等价变换）。

## 安装

需要 VS Code 桌面版 1.85+。

- **插件市场**：在 VS Code 扩展面板搜索 **Find in Math** 安装。
- **GitHub Releases**：前往 [GitHub Releases](https://github.com/Banana889/find-in-math/releases) 下载 `.vsix`，在命令面板运行 **Extensions: Install from VSIX…**。
- **从源码构建**（Node.js 22+）：

```sh
npm ci
npm test
npm run package
```

## 开发与发版

开发时运行 `npm ci` 和 `npm test`；执行 `npm run build` 后按 **F5** 启动扩展调试窗口。

仓库维护者可通过 **Actions → CI → Run workflow** 触发远端打包（产物保留 14 天），或更新 `package.json` 与 `package-lock.json` 版本号后推送对应 `v*` 标签（如 `git tag v0.5.2 && git push origin v0.5.2`）自动发布 GitHub Release。
