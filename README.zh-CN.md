# Find in Math

<img src="media/icon.png" alt="Find in Math 图标" width="96" align="right">

在 VS Code 里只搜 **LaTeX 和 Markdown 数学公式**。输入源码片段，悬停看排版后的公式，点击跳到命中位置。比如查 `1-\lambda` 时，正文里的同名文字不会出现，`$1-\lambda_2(P)$` 里的片段会出现在结果中。

[English README](README.md)

## 安装

需要 VS Code 桌面版 1.85+，从源码打包需要 Node.js 22 或更新版本：

```sh
npm ci
npm test
npm run package
```

在 VS Code 的命令面板运行 **Extensions: Install from VSIX…**，选中生成的 `find-in-math-<版本号>.vsix`。

有仓库写入权限时，也可以在 GitHub 点 **Actions → CI → Run workflow** 远端打包。构建成功后，从该次运行的 **Artifacts** 下载 **find-in-math-vsix**，解压即可得到 `.vsix`。产物保留 14 天，不会自动发布 GitHub Release。

要发布 GitHub Release，先更新并提交 `package.json` 和 `package-lock.json` 中的版本，再推送对应标签（例如 `git tag v0.5.2 && git push origin v0.5.2`）。CI 会测试并打包标签指向的提交，然后将带版本号的 VSIX 发布到 [GitHub Releases](https://github.com/Banana889/find-in-math/releases)。

## 使用

1. 点击活动栏 **Find in Math**，也可点击原生搜索标题栏的 **M**，或按 macOS 的 **⌥⇧⌘F**（Windows/Linux：**Ctrl+Alt+Shift+F**）。
2. 输入 `k_1`、`1-\lambda` 或 `x + y` 等源码片段。按原文匹配，区分大小写并保留空格，例如 `δ` 与 `\delta` 是两个不同的查询。
3. 结果按文件分组，滚动时文件标题吸顶。悬停预览排版后的公式，点击跳到源码；右侧可见编辑器会高亮命中。

开启 **Current File** 只查当前编辑器；**Ignore Hidden** 默认排除点号开头的文件和目录。默认搜索工作区，没打开工作区时搜索当前文件。这个侧栏不替代原生搜索。

## 支持范围

- **LaTeX**（`.tex`）：行内公式、展示公式和 `equation`、`align` 等常见公式环境。
- **Markdown**（`.md`、`.markdown`）：美元符号分隔的行内和展示公式。代码块、行内代码及非美元符号数学方言（如 `math` 围栏）不在搜索范围。
- 不搜索注释，不支持正则、宏展开或数学等价判断。不能在排版结果里准确标出来时，会高亮源码；无法渲染的公式也回退到源码。

插件在本地解析和渲染，不上传文件内容，不修改文件，也不会执行 TeX。

开发时先运行 `npm ci`，用 `npm test` 跑测试。执行 `npm run build` 后，可按 **F5** 打开扩展调试窗口。
