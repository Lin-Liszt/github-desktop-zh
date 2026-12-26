# GitHub Desktop 中文翻译模式

给本机的 **GitHub Desktop** 加一个「中文模式」开关：一条命令（或双击 `中文模式.cmd`）把界面切成简体中文，随时可以一键还原英文。

> 说明：GitHub Desktop 官方**没有插件系统**（没有开放的应用层翻译通道，界面文本直接写死在打包产物里），所以这里做的不是传统意义的插件，而是**字典驱动的汉化开关**：只替换界面文本，不改业务逻辑，替换前自动备份。

## 用起来

双击 **`中文模式.cmd`**：

- `1` 开启中文 —— 备份原文件后替换界面文本
- `2` 还原英文 —— 从备份恢复官方原版
- `3` 刷新状态

也支持命令行：

```powershell
node tools\zh-mode.cjs on
node tools\zh-mode.cjs off
node tools\zh-mode.cjs status
node tools\zh-mode.cjs on --path "D:\某个\GitHub Desktop"   # 手动指定安装根目录
```

安装位置写在 `config.json` 的 `installRoot`。本机当前是：

```
D:\github桌面\GitHub Desktop
```

## 它改了什么

- 目标：`app-<版本>\resources\app\renderer.js`（渲染进程，绝大多数界面）与 `main.js`
- 做法：把整条 `"英文"` / `'英文'` 字符串字面量替换成中文，**不动代码结构和逻辑**
- 备份：`app-<版本>\.zh-backup\`（首次开启时生成，还原就拷回这两个文件）
- 状态：`app-<版本>\.zh-backup\state.json`（记录版本 / 时间 / 替换处数）
- 安全闸：替换后先 `node --check` 做语法检查，不通过就放弃本次操作、不改任何文件

## 覆盖范围（实话实说）

字典来自开源项目 [lldwb/github-desktop-zh-cn](https://github.com/lldwb/github-desktop-zh-cn)（GPL-3.0）的 3.6.0 词库，用 `tools/build-dict.cjs` 筛成「可以整条字面量替换」的 ~1300 条，再用到本机的 3.5.4 上，实测替换 1671 处。

**已经是中文的**：菜单栏、标题栏、仓库/分支切换、更改/历史、提交摘要与描述、空状态大标题与说明、大部分对话框和按钮，以及主界面上几个插值文案（`拉取 origin`、`0 个文件有改动`、`从 origin 远程拉取 2 个提交`、`在 X 中打开`）——这些靠 `dict/zh-CN.json` 里的 `templates` 正则规则改写。

**还没翻译的**（都是拼接/时间格式化产生的）：
- 相对时间，如 `上次获取 2 minutes ago`（来自日期库的 `minutes ago`，没有独立字面量）
- 部分长句是「前半句中文 + 残留英文单词」，如空状态里那句 `当前分支（main）上有 commits 在 GitHub…`——原文由多个片段拼成，片段各自被译了，中间的名词（`commit(s)`）是插值生成的
- 少数 `Open in …` / `View the files of your repository in …` 按钮标题

要补的话：往 `dict/extra.json` 加词条（整条字面量），或在 `tools/build-dict.cjs` 的 `TEMPLATE_RULES` 里加一条正则。

## 版本升级之后

GitHub Desktop 自动更新会装到新的 `app-<新版本>` 目录（旧的会留着）。工具会自动挑**版本号最大**的那个目录；更新后重新打开一次「开启中文」即可（会先从备份恢复成英文再按当前字典重打，天然幂等）。

如果新版替换后起不来：运行 `2` 还原，或手动把 `.zh-backup` 里的 `renderer.js` / `main.js` 拷回 `resources\app\`。

## 目录

```
github-desktop-zh/
├─ 中文模式.cmd              # 双击入口（交互菜单）
├─ config.json               # 安装目录
├─ dict/
│  ├─ source-3.6.0.json      # 上游 3.6.0 字典原文（GPL-3.0）
│  ├─ extra.json             # 本机补充词条（可选）
│  ├─ zh-CN.json             # 实际使用的词条表（build-dict 生成）
│  └─ build-report.txt       # 生成报告：跳过了哪些词条、为什么
├─ tools/
│  ├─ zh-mode.cjs            # 开关本体（on / off / status / menu）
│  └─ build-dict.cjs         # 从上游字典 + extra.json 生成 zh-CN.json
└─ docs/
   └─ screenshot-zh.png      # 汉化后效果
```

## 注意

- 改文件前必须**完全退出 GitHub Desktop**（工具会检查进程）。
- 从 DSH / 带 `ELECTRON_RUN_AS_NODE=1` 的终端里启动 Electron 应用会被当成 Node 跑（窗口不出现、进程秒退），这是环境变量的问题，不是汉化的问题。
- 本机 `%LOCALAPPDATA%\GitHubDesktop` 是指向 `D:\github桌面\腾讯电脑管家软件搬家\...` 的**断链 junction**（腾讯电脑管家搬家留下的），开始菜单快捷方式因此失效；桌面快捷方式和本工具用的都是 `D:\github桌面\GitHub Desktop` 的真实路径。

## 许可

本项目以 GPL-3.0 发布，详见 [`LICENSE`](LICENSE)。`dict/source-3.6.0.json` 的词库来自 [lldwb/github-desktop-zh-cn](https://github.com/lldwb/github-desktop-zh-cn)（GPL-3.0）。
