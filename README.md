
# Sandbox Zero（零验）

**打开浏览器，即刻验证任何想法——零安装、零注册、零数据外泄。**

Sandbox Zero 是一个纯浏览器端的 Python 实验环境。无需安装、无需注册，打开网页就能编写和运行 Python 代码、导入数据、可视化图表。所有计算在本地完成，数据永不离开你的设备。
<img src="./public/images/screen.png">
<img src="./public/images/visualization.png">

---

## 🚀 快速开始

```bash
cd sandbox-zero
python -m http.server 4000
```

打开浏览器访问 `http://localhost:4000`，等待 Python 环境加载完成（首次约 15-30 秒），即可开始使用。

> **线上版本**：访问 [GitHub Pages 地址]（待部署）

---

## 🛠 开发指南

### 加速本地开发（可选）

默认情况下，访问 `localhost` 时会自动尝试从本地 `public/pyodide/` 加载 Python 环境。如果本地没有这些文件，会**自动回退到 CDN**，零配置也能正常运行。

如需显著加快本地加载速度，可下载 Pyodide 文件到本地：

```bash
mkdir -p public/pyodide
cd public/pyodide

# 核心文件（必须）
curl -O https://cdn.jsdelivr.net/pyodide/v0.25.0/full/pyodide.js
curl -O https://cdn.jsdelivr.net/pyodide/v0.25.0/full/pyodide.asm.wasm
curl -O https://cdn.jsdelivr.net/pyodide/v0.25.0/full/pyodide.asm.js
curl -O https://cdn.jsdelivr.net/pyodide/v0.25.0/full/python_stdlib.zip

# 可选：常用预编译包（加速对应模板加载）
curl -O https://cdn.jsdelivr.net/pyodide/v0.25.0/full/matplotlib-3.5.2-cp311-cp311-emscripten_3_1_46_wasm32.whl
curl -O https://cdn.jsdelivr.net/pyodide/v0.25.0/full/numpy-1.26.1-cp311-cp311-emscripten_3_1_46_wasm32.whl
curl -O https://cdn.jsdelivr.net/pyodide/v0.25.0/full/pandas-2.1.0-cp311-cp311-emscripten_3_1_46_wasm32.whl
```

> `public/pyodide/` 已在 `.gitignore` 中，不会提交到仓库。

### 启动本地服务

```bash
python -m http.server 4000
```

然后访问 `http://localhost:4000`。启动成功后，输出面板会显示加载来源（`local cache` 或 `CDN`）。

---

## ✨ 功能特性

### 🐍 Python 运行环境
- 基于 Pyodide（WebAssembly），在浏览器中运行完整 Python 3.11
- Web Worker 后台执行，**不阻塞 UI**，长时间运行代码不影响编辑器操作
- 预装核心科学计算库：numpy、pandas、matplotlib、seaborn

### 📝 智能编辑器
- CodeMirror 6 编辑器，Python 语法高亮
- 自动缩进、代码补全
- `Ctrl+Enter` / `Shift+Enter` 运行代码
- `Ctrl+S` 保存场景
- `Ctrl+Z` / `Ctrl+Y` 撤销/重做

### 📊 数据可视化
- matplotlib / seaborn / pandas plot 图表直接渲染在输出面板
- 无需 `plt.savefig()`，标准 `plt.show()` 即可
- 图表以 PNG 格式显示，支持自定义尺寸

### 📁 文件管理
- 拖拽或点击上传 CSV / JSON / TXT 等文件
- 文件存入 Python 虚拟文件系统，代码可直接读取
- CSV 文件一键预览（前 10 行表格）

### 💾 场景持久化
- 基于 IndexedDB 的场景保存/加载
- 完整保存编辑器代码、文件列表、输出历史
- 刷新页面后场景依然存在
- 场景列表支持命名、删除

### 📦 包管理
- 图形化包安装界面，搜索或点击推荐包一键安装
- 支持 Pyodide 预编译包（快速）和 PyPI 包（通过 micropip）
- 内置模块（decimal、json 等）自动识别，无需安装
- 场景保存时记录包列表，加载时自动重装

### 📤 场景导入/导出
- 场景导出为 `.sandbox-zero.json` 文件
- 支持导入他人分享的场景文件
- 导入场景自动生成新 ID，不覆盖已有数据

### 🧩 场景模板
- 6 个预置模板，覆盖数据分析、可视化、统计等常见场景
- 一键加载，自动安装所需依赖包
- 模板加载后自动运行代码

### 🔒 数据主权
- **所有数据存储在浏览器本地**（IndexedDB、OPFS、LocalStorage）
- 零网络请求（除首次加载 Pyodide 和安装第三方包外）
- 无需注册账号，无使用限制

---

## ⌨️ 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Ctrl+Enter` | 运行代码 |
| `Shift+Enter` | 运行代码（备选） |
| `Ctrl+S` | 保存当前场景 |
| `Ctrl+Z` | 撤销 |
| `Ctrl+Y` | 重做 |
| `Tab` | 缩进（4 空格） |
| `Shift+Tab` | 取消缩进 |

---

## 🛠 技术栈

| 组件 | 技术 | 说明 |
|------|------|------|
| Python 运行时 | Pyodide v0.25.0 | WebAssembly 版 Python 3.11 |
| 代码编辑器 | CodeMirror 6 | ESM 模块 CDN 引入 |
| 数据存储 | IndexedDB | 场景持久化 |
| 文件系统 | Pyodide VFS (Emscripten FS) | 虚拟文件系统 |
| CSS 框架 | Tailwind CSS | CDN 引入，深色主题 |
| 图标 | Lucide Icons | 开源图标库 |
| 字体 | Inter + JetBrains Mono | Google Fonts |
| 通信 | Web Worker + postMessage | 后台线程执行 |

---

## 📁 项目结构

```
sandbox-zero/
├── index.html                  # 唯一入口
├── README.md                   # 项目文档
├── .gitignore
├── audit/
│   └── audit-framework.md      # AI 审计框架文档
├── css/
│   └── style.css               # 全局样式（Catppuccin Mocha 色板）
└── js/
    ├── app.js                  # 应用入口，全局状态管理
    ├── pyodide-bridge.js       # 主线程 ↔ Worker 通信桥
    ├── pyodide-worker.js       # Web Worker 线程（Pyodide 运行环境）
    ├── editor.js               # CodeMirror 6 编辑器模块
    ├── output.js               # 输出面板（stdout/stderr/图表/错误）
    ├── files.js                # 文件上传与虚拟文件系统管理
    ├── scenes.js               # 场景存储（IndexedDB CRUD + 导入导出）
    ├── packages.js             # 包管理（搜索/安装/已安装列表）
    └── templates.js            # 场景模板库
```

---

## 🧪 AI 辅助开发审计

本项目全程使用 AI（DeepSeek + Trae）辅助开发。为应对 AI 生成代码的"黑箱"问题，项目引入了系统化的审计流程：

- **层 1：代码疑点清单** — 覆盖安全（S）、数据完整性（D）、异步并发（A）、DOM/UI（U）、全局命名空间（G）五大类共 20+ 检查项
- **层 2：属性测试** — 验证系统边界行为（静默失败禁止、状态一致性、幂等操作等）

Phase 1（8 个模块）+ Phase 2（3 个模块）累计发现并修复 20+ 个问题，0 阻断项。所有审计记录见 `audit/audit-framework.md`。

---

## 🗺 开发路线图

### ✅ Phase 1：MVP 核心功能
- [x] 项目骨架（三栏式 IDE 布局）
- [x] Pyodide 集成（Python 代码执行）
- [x] 代码编辑器（CodeMirror 6）
- [x] 输出面板（stdout/stderr/错误友好化）
- [x] 文件上传（虚拟文件系统 + CSV 预览）
- [x] 场景存储（IndexedDB）
- [x] 场景导入/导出（JSON）
- [x] 集成联调

### ✅ Phase 2：深度场景
- [x] 数据可视化（matplotlib/seaborn/pandas plot）
- [x] 包管理 UI（搜索安装/推荐列表/内置模块识别）
- [x] 场景模板库（6 个预置模板 + 包列表持久化）
- [ ] AI 辅助面板（暂缓）

### ✅ Phase 3：性能与架构
- [x] Web Worker 异步执行（不阻塞 UI）

### 📋 待规划
- [ ] 部署上线（GitHub Pages / Cloudflare Pages）
- [ ] 执行超时中断 UI
- [ ] plotly 交互式图表
- [ ] PWA 离线支持（Service Worker 缓存）
- [ ] 多文件 Tab 编辑
- [ ] 深色/浅色主题切换

---

## 🌐 浏览器兼容性

| 浏览器 | 最低版本 |
|--------|---------|
| Chrome | 100+ |
| Firefox | 100+ |
| Edge | 100+ |
| Safari | 16+ |

> **不支持 IE 任何版本。**

---

## 📄 许可

MIT License

---

## 🙏 致谢

- [Pyodide](https://pyodide.org/) — 浏览器中的 Python
- [CodeMirror](https://codemirror.net/) — 可扩展的代码编辑器
- [Tailwind CSS](https://tailwindcss.com/) — CSS 框架
- [Lucide](https://lucide.dev/) — 开源图标库
- [Catppuccin](https://github.com/catppuccin/catppuccin) — 配色方案
