# 项目概览与当前进展（Project Overview & Status）

> 最后更新：2027-01-01  
> 项目名称：**Stencil**（作者 `endFang`，仓库 [endFang/Stencil](https://github.com/endFang/Stencil)）  
> 来源基础：基于 MIT 开源项目 [omarbdri/write0](https://github.com/omarbdri/write0) 二次开发  
> 最终目标：打造一款对标 iA Writer / Typora、对中文友好的**独立桌面端极简 Markdown 写作软件**（脱离浏览器运行，直接管理本机 `.md` 文件）。

---

## 一、项目架构与技术栈

现已升级为**基于 Electron 的独立桌面 Markdown 写作软件**，直接管理本机文件夹中的 `.md` / `.markdown` / `.txt` 文件。

- **桌面运行外壳**：Electron + Node.js 原生文件系统（`fs/promises`、`fs.watch`、`dialog`、`shell.trashItem` 回收站删除）+ `electron-builder`（支持一键打包 Windows `.exe`）
- **前端框架**：React 19 + TypeScript + Vite 6
- **样式排版**：Tailwind CSS v3 + `@tailwindcss/typography` + Apple 风格半透明材质体系（`backdrop-filter`）、原生系统字体栈与光学字距排版、无障碍偏好适配（`prefers-reduced-motion` / `prefers-reduced-transparency` / `prefers-contrast`）
- **流体动效内核**：自研零依赖弹簧物理引擎（`utils/springPhysics.ts`），支持可打断弹簧、指针 1:1 直接拖拽、边界橡皮筋阻尼与动量预测
- **双模式编辑内核**：
  - **所见即所得模式（默认）**：Tiptap v3（底层 ProseMirror）+ 官方双向 Markdown 扩展 `@tiptap/markdown`，支持标题、加粗/斜体/删除线、列表、任务复选框（`- [ ]`）、引用、表格、**本地/网络图片预览与拖拽粘贴导入**、**YouTube 视频嵌入**、**LaTeX 行内/块级数学公式（KaTeX）**、**代码块语法高亮（`lowlight` + 语言切换 + 一键复制）**。
  - **Markdown 源码模式**：原生透明 `<textarea>` + 底层同步渲染 `<div>`（保留源码编辑、粘贴高亮、英文风格检查），与所见即所得模式切换时基于文本锚点保持滚动位置同步。
- **导出能力**：`react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex` + `rehype-highlight`（支持公式、语法高亮与本地图片路径解析，安全生成 `.html` 和打印导出 PDF）+ `.md` 纯文本导出。
- **测试工具**：Vitest + `@testing-library/react`（当前共 10 个测试文件、87 项测试全部通过，覆盖真实磁盘工作区服务、资源路径/YouTube 解析、滚动锚点同步、沉浸模式交互、弹簧物理工具、UI 交互与回归测试）。

### 核心目录与文件说明

| 路径                                                            | 职责                                                                                                                                                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `electron/main.ts` & `electron/preload.ts`                      | Electron 主进程窗口管理、上次打开文件夹自动记忆、目录变化监听（`fs.watch`）、`stencil-asset://` 本地资源协议、YouTube Referer 修正与安全 IPC 桥接（`window.write0Desktop`）          |
| `electron/workspaceService.ts`                                  | 本地文件系统核心服务：路径越界安全校验、递归目录树扫描与排序、读写与外部冲突检测、原生重命名、移入系统回收站、文档同级 `assets/` 图片保存与导入                                      |
| `scripts/dev-electron.mjs` & `scripts/build-electron.mjs`       | 桌面端启动与构建脚本（基于 `esbuild` 编译主进程与预加载脚本、调用 Vite 6 官方 `createServer` 接口联动 Electron 热更新）                                                              |
| `.npmrc`                                                        | Electron 二进制内核与 `electron-builder` 国内镜像源（`npmmirror.com`）配置                                                                                                           |
| `utils/workspace/*` & `hooks/useWorkspace.ts`                   | 前端工作区抽象接口层、路径/搜索树工具、防抖自动保存、切文件落盘与冲突恢复状态管理                                                                                                    |
| `components/WorkspaceWelcome.tsx` & `components/FileTree.tsx`   | 首次启动欢迎引导页、递归多级文件夹树（展开/折叠、行内重命名、快捷新建与删除）                                                                                                        |
| `App.tsx`                                                       | 应用主容器、工作区集成、顶栏文件路径与保存状态、双模式切换与滚动快照同步（`Ctrl + /`）、立即保存（`Ctrl + S`）、打开目录（`Ctrl + O`）、无干扰隐藏逻辑                               |
| `components/WysiwygEditor.tsx`                                  | **所见即所得编辑器**（Tiptap v3），含 Markdown 双向同步、图片拖拽/粘贴导入、中文 IME 组合态保护、焦点模式插件、打字机居中滚动与模式切换滚动同步                                      |
| `components/editor/*`                                           | 富内容编辑器扩展：`WorkspaceImageExtension.tsx`（本地/网络图片）、`YouTubeExtension.tsx`（视频卡片）、`MathExtensions.tsx`（KaTeX 公式）、`CodeBlockExtension.tsx`（代码高亮与复制） |
| `components/Editor.tsx`                                         | **Markdown 源码编辑器**，含中文 IME 原子撤销/重做栈、粘贴区间高亮追踪、打字机居中、风格检查与模式切换滚动同步                                                                        |
| `components/Sidebar.tsx`                                        | 左侧本地工作区导航栏（当前根目录、切换目录、刷新、在资源管理器中显示、搜索过滤、新建文章/文件夹、多级文件树）                                                                        |
| `components/HelpModal.tsx` / `ConfirmModal.tsx` / `Tooltip.tsx` | 帮助说明弹窗、移入回收站确认弹窗、悬浮提示                                                                                                                                           |
| `utils/storageUtils.ts` & `hooks/usePersistentStorage.ts`       | 轻量偏好持久化（主题、编辑器模式、专注/打字机开关、已展开文件夹与上次文件路径）                                                                                                      |
| `utils/stateUtils.ts`                                           | 设置与工作区界面偏好校验及默认配置（默认 `editorMode: 'wysiwyg'`）                                                                                                                   |
| `utils/editorUtils.ts`                                          | 源码模式文本差异计算与粘贴高亮区间维护                                                                                                                                               |
| `utils/assetUtils.ts` & `utils/scrollSync.ts`                   | 工作区相对图片路径与 `stencil-asset://` 解析、YouTube URL 解析、双模式切换文本锚点滚动同步算法                                                                                       |
| `utils/springPhysics.ts`                                        | Apple 风格可打断弹簧物理驱动（`dampingRatio` / `response`）、指数衰减动量预测、橡皮筋阻尼与指针速度采样器                                                                            |
| `utils/markdownUtils.ts`                                        | 有序/无序嵌套列表 Markdown 缩进规范化与 Frontmatter 拆分                                                                                                                             |
| `utils/exportUtils.ts` & `utils/downloadUtils.ts`               | Markdown / HTML / PDF（打印）导出（含公式、代码高亮与本地图片解析）及安全文件名处理                                                                                                  |
| `styles.css`                                                    | Apple 材质设计令牌（侧边栏/悬浮顶栏/浮层/弹窗毛玻璃、滚动边缘羽化）、即时按压微反馈、光学排版样式、编辑器双层/所见即所得与富内容样式、无障碍偏好适配                                 |
| `tests/*.test.ts(x)`                                            | 自动化测试套件（含真实临时目录文件服务测试、资源解析/滚动同步测试与前端工作区端到端测试）                                                                                            |

---

## 二、当前已完成进展

### 阶段 1：中文写作痛点与专注体验修复（已完成）

- **修复中文输入法（IME）撤销/重做 Bug**：监听 `compositionstart` / `compositionend`，拼音拼写中间态不再写入撤销栈或错误切割粘贴区间，`Ctrl + Z` / `Ctrl + Y` 按已上屏词组干净回退。
- **完善打字机模式（Typewriter Mode）**：解除“仅按回车才居中”限制，任意打字、中文上屏、点击光标、方向键移动、开关切换及窗口缩放均自动居中；增加顶部/底部留白（第 1 行即可居中），且允许滚轮临时翻阅与鼠标拖选不跳动。
- **移除字数统计**：从顶栏彻底删除字数与阅读时间显示。
- **修复左侧文档栏干扰**：移除 1.5 秒停止打字自动恢复定时器；开始打字时侧边栏自动收起且不再自己弹回（移动鼠标仅柔和浮现顶栏，绝不自动弹出侧边栏）。

### 阶段 2：移除分屏预览，升级为“所见即所得 ↔ 源码”双模式（已完成）

- **删除分屏 Preview**：移除 `components/Preview.tsx` 及移动端预览弹窗。
- **默认所见即所得模式**：直接渲染标题、加粗、列表、待办勾选、引用、表格等最终效果，隐藏 `#`、`**` 等特殊符号，减少写作分心。
- **一键/快捷键切换**：通过顶栏按钮或 **`Ctrl / Cmd + /`** 在“所见即所得”与“Markdown 源码”之间无缝切换，底层共用同一份 Markdown 文档。
- **快捷键整理**：`Ctrl / Cmd + B` 归还给所见即所得模式的**加粗文字**；左侧文档栏不绑定快捷键，仅通过左上角按钮打开。
- **工具栏精简**：`Style Check` 与 `Highlight Pasted Text` 仅在源码模式下显示，所见即所得模式下隐藏。
- **验证状态**：`npm test`（44/44 通过）、`npm run typecheck`、`npm run lint`、`npm run build` 全部通过。

### 阶段 3：Electron 独立桌面化与本地文件夹工作区（已完成）

- **独立桌面窗口**：引入 Electron 桌面外壳，脱离浏览器运行，自动隐藏冗余菜单栏；配置 `electron-builder` 支持通过 `npm run pack:win` 一键打包 Windows `.exe`。
- **原生本地文件夹读写**：移除旧内置 `localStorage` 文档库，改用类 Obsidian / iA Writer 的本地目录模式；支持递归多级子文件夹树形展示，过滤显示 `.md` / `.markdown` / `.txt`（忽略 `.git`、`node_modules` 及隐藏项）。
- **自动记忆与无缝恢复**：记住上次打开的文件夹与文章，重启桌面软件时自动打开，无需重复授权。
- **全功能安全文件管理**：编辑 400ms 防抖自动保存（`Ctrl + S` 立即保存）、切文件与关闭前自动落盘、原地新建文章/子文件夹与行内重命名、在资源管理器中显示、删除文件/文件夹移入 Windows 系统回收站（可随时还原）。
- **外部变更与冲突保护**：后台监听工作区目录变化自动刷新文件树；检测到硬盘文件被外部软件修改且本地有未保存改动时暂停覆盖，提供「重新加载硬盘版本」与「覆盖保存当前内容」双选项。
- **开发与网络体验保障**：通过 Vite 6 官方 `createServer` API 驱动桌面热更新；配置 `.npmrc` 国内镜像源（`npmmirror.com`）解决直连 GitHub 下载 Electron 内核与打包依赖失败的问题。
- **验证状态**：`npm test`（7 个测试文件、51/51 项通过）、`npm run typecheck`、`npm run lint`、`npm run build` 全部通过，且已实测通过 `npm run dev` 正常拉起独立桌面写作窗口。

### 阶段 4：Apple Design 流体界面与视觉体验重构（已完成）

- **可打断弹簧动效与直接操控**：新增 `utils/springPhysics.ts` 弹簧引擎；桌面/移动端侧边栏均由欠阻尼弹簧（`damping 0.80`）驱动，中途切换平滑反向并带自然弹性收尾；桌面端与移动端均支持 1:1 指针拖拽（侧边栏右侧拖拽把手 + 窗口左缘右滑拉出）、超界橡皮筋阻力与松手速度动量预测；打字机模式（所见即所得与源码双模式）居中滚动升级为可打断弹簧滑移（`createScrollSpring`，`damping 0.88`），连续换行或跳行自动承接速度平滑过渡，滚轮/触控手动翻阅瞬间让权不抢滚；文件树选中高亮胶囊与顶栏模式开关滑块均采用弹簧平滑滑移，全局按钮具备 `pointer-down` 按压 + 弹性回弹手感。
- **半透明材质层级与空间纵深**：建立带柔和环境光晕的桌面底层（`.apple-ambient-shell`），侧边栏与主写作画布以圆角卡片悬浮分离；顶栏重构为左右两枚**悬浮毛玻璃岛**（`.apple-toolbar-island`，滚动正文可清晰透出模糊质感，打字时轻柔上浮隐去）；导出菜单、Style Check 提示卡、清除粘贴浮标与弹窗均采用低不透明度磨砂玻璃材质化显现；打开弹窗时背景工作区轻微后退缩放强化纵深感。
- **原生光学排版与离线稳定性**：切换为平台原生系统字体栈（SF Pro / Segoe UI Variable / PingFang SC / Microsoft YaHei UI 与 SF Mono / JetBrains Mono），移除 `index.html` 对外网 Google Fonts 的依赖；按字号区分字距与行高，优化所见即所得的标题、引用、代码块、任务复选框与圆角表格样式。
- **全组件精细化翻新**：翻新 macOS 源列表风格文件树（弹簧滑移选中态、旋转折叠箭头、搜索一键清空）、状态圆点胶囊、编辑区欢迎页、触发锚定方向提示气泡（`Tooltip`）以及同步 Electron 窗口初始背景色。
- **无障碍系统偏好适配**：在 `styles.css` 与弹簧引擎中完整支持 `prefers-reduced-motion: reduce`、`prefers-reduced-transparency: reduce` 与 `prefers-contrast: more`（浅色/深色均独立生效）。
- **验证状态**：`npm test`（8 个测试文件、56/56 项通过，含新增 `tests/springPhysics.test.ts`）、`npm run typecheck`、`npm run lint`、`npm run build` 全部零错误通过，且已在桌面端实机验证视觉与交互效果。

### 阶段 5：品牌独立化、Markdown 富内容渲染与双模式滚动同步（已完成）

- **品牌独立化与仓库归属**：解除原 `omarbdri/write0` 远程绑定（保留完整提交历史），正式更名为 **Stencil**（作者 `endFang`），生成全套应用图标并更新 `LICENSE`、`package.json`、`README.md`、`HelpModal` 及界面文案，绑定至独立 GitHub 远程仓库 [endFang/Stencil](https://github.com/endFang/Stencil)。
- **本地与网络图片渲染及快捷导入**：新增 `components/editor/WorkspaceImageExtension.tsx`、`utils/assetUtils.ts` 及主进程 `stencil-asset://` 安全协议，所见即所得模式下直接渲染本地相对路径与网络图片（支持加载失败降级提示）；支持拖拽或剪贴板粘贴图片，自动保存至当前文档同级 `assets/` 目录并防重名（工作区内已有图片直接计算相对路径引用，不重复复制）。
- **YouTube 视频嵌入预览**：新增 `components/editor/YouTubeExtension.tsx`，识别独立 YouTube 链接（支持 `watch` / `youtu.be` / `shorts` / `embed` / `live` 与时间戳参数）及图片语法，内嵌可播放卡片并提供修改链接、转为普通链接、浏览器打开与删除操作；Electron 主进程通过 `webRequest` 补全 Referer 保障内嵌播放正常加载。
- **LaTeX 数学公式渲染**：新增 `components/editor/MathExtensions.tsx`，基于 KaTeX 实现行内公式（`$...$`）与块级公式（`$$...$$`）的双向 Markdown 同步、输入规则触发、实时渲染与点击编辑（块级编辑器自带实时渲染预览）。
- **代码块语法高亮与增强**：新增 `components/editor/CodeBlockExtension.tsx`，集成 `@tiptap/extension-code-block-lowlight` 与 `lowlight`，支持常见语言语法高亮、顶部语言切换下拉框与一键复制按钮。
- **导出能力同步增强**：`utils/exportUtils.ts` 接入 `remark-math`、`rehype-katex` 与 `rehype-highlight`，导出 HTML 与打印 PDF 时同步支持公式排版、语法高亮与桌面端本地图片路径解析。
- **双模式切换滚动位置同步**：新增 `utils/scrollSync.ts`，在所见即所得与 Markdown 源码模式之间切换时捕获视口顶部文本锚点与相对位置，无缝恢复阅读进度，避免长文档切换模式跳回顶部。
- **一键沉浸写作模式**：新增顶栏入口与 `Ctrl / Cmd + Shift + F` 快捷键，一键联动开启 Focus Mode + Typewriter Mode、收起侧边栏、全屏画布贴边铺满并切换 Electron 窗口全屏（网页环境自动降级至 Web Fullscreen API）；沉浸态隐藏常规顶栏并禁用左缘滑出条，仅在右上角保留克制的低不透明度毛玻璃 `Exit` 胶囊按钮；基于会话派生状态实现，不改写本地持久化的 `settings`，退出或通过系统/F11 外部退出全屏时自动同步恢复原状态。
- **验证状态**：`npm test`（10 个测试文件、87/87 项通过，含新增 `tests/assetUtils.test.ts`、`tests/scrollSync.test.ts` 与沉浸模式回归测试）、`npm run typecheck`、`npm run lint`、`npm run format:check`、`npm run build` 全部通过。

---

## 三、下一步路线图

1. **视频渲染扩展（按需）**
   - 目前已支持 YouTube 链接内嵌；按需扩展通用 `<video>` 本地/直链视频渲染或其他平台视频链接（如 Bilibili）预览。
2. **体验打磨（按需）**
   - 界面全面中文化（按钮提示、弹窗、菜单及富内容卡片文案）。
   - 导出 PDF 改用桌面原生打印/PDF 生成能力（`webContents.printToPDF`）。
   - 自定义中文字体选择、字号与行距调节。

---

## 四、常用命令速查

```powershell
npm run dev           # 启动独立桌面版开发环境（Vite 热更新 + Electron 窗口）
npm run start:desktop # 构建并启动生产版桌面窗口
npm run pack:win      # 打包 Windows .exe 安装包与绿色版（输出到 release/）
npm run dev:web       # 仅启动纯网页开发服务（http://localhost:3000）
npm test              # 运行全部单元测试与真实磁盘服务测试
npm run typecheck     # TypeScript 类型检查（渲染进程 + Electron 主进程）
npm run lint          # ESLint 代码检查
npm run build         # 生产构建（输出到 dist/ 与 dist-electron/）
```
