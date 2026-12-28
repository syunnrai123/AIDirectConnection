# AI 官网直达

一个面向 Chrome 与 Edge 的轻量 Manifest V3 浏览器扩展。使用原生 HTML、CSS 和 JavaScript 实现，无框架、无构建步骤、无后台常驻进程。

## 功能

- 国内、国外两个分类，各预置 8 个常用 AI 官网。
- 预置网站包含名称、本地 SVG 图标和官网链接。
- 自定义入口支持添加、编辑、删除，并选择国内或国外分类。
- 每个预设和自定义入口都有独立显示开关；关闭后不在普通视图展示。
- 内置官网支持修改名称和链接，并可一键恢复默认；分类保持固定。
- 管理模式展示全部入口，可重新开启隐藏入口。
- 支持在国内或国外分类内拖拽排序，也提供上移/下移按钮。
- 自定义入口、显隐状态和排序均保存在 `chrome.storage.local`，重启浏览器后保持。
- 普通视图采用国内/国外左右双列，每列纵向排列紧凑入口；图标缩小为 22px 辅助标识，整行均可点击。
- 入口在新标签页打开，弹窗适配窄窗口并支持明暗主题。

## 安装

### Edge

1. 打开 `edge://extensions`。
2. 开启“开发人员模式”。
3. 点击“加载解压缩的扩展”。
4. 选择本项目根目录，即包含 `manifest.json` 的目录。
5. 将扩展固定到工具栏，点击图标即可使用。

### Chrome

1. 打开 `chrome://extensions`。
2. 开启“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择本项目根目录。

## 使用

- 普通视图：点击入口，在新标签页访问对应网站。
- 管理视图：点击右上角“管理”。
  - 拖动入口左侧手柄，或点击上移/下移按钮调整分类内顺序。
  - 关闭开关后，入口立即从普通视图隐藏；管理视图中仍可重新开启。
  - 点击“添加入口”创建自定义网站。
  - 自定义入口支持编辑、切换分类和删除。
- 所有修改自动保存，无需手动提交。

## 技术说明

- Manifest V3，仅申请 `storage` 权限。
- 不申请 `tabs`、网站访问或远程代码权限。
- 不包含 `background.js` 或 Service Worker，弹窗关闭后不保留扩展进程。
- 预设图标打包在 `icons/presets.svg`，运行时不请求第三方 favicon 服务。
- 自定义入口使用名称首字符或数字生成本地标识。
- 弹窗使用显式像素宽度，避免 Edge 因百分比尺寸循环计算而显示为不可见小窗口。
- 业务代码保持 ES Module，由 `popup-loader.js` 普通外部脚本动态加载，避开部分 Edge 版本对 `<script type="module">` 标签的 CSP 误判。
- 设置结构带版本号，并包含默认值初始化、损坏数据兜底和新增预设合并逻辑。

## 项目结构

```text
.
├─ manifest.json
├─ popup.html
├─ popup-loader.js
├─ popup.css
├─ popup.js
├─ core.js
├─ presets.js
├─ icons/
│  └─ presets.svg
├─ tests/
│  ├─ core.test.mjs
│  ├─ extension.test.cjs
│  └─ artifacts/
└─ README.md
```

## 验证

### 纯逻辑测试

```bash
node --test tests/core.test.mjs
```

覆盖 URL 校验、默认设置、存储归一化、自定义入口增删改、独立显隐、分类内排序和 JSON 持久化往返。

### 浏览器端到端测试

测试脚本默认使用本机 Edge 和全局 Playwright，也可以通过环境变量替换浏览器与 Playwright 模块路径。

```bash
node tests/extension.test.cjs
```

Chromium 示例：

```bash
BROWSER_PATH='C:/Users/S/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe' \
EXTENSIONS_URL='chrome://extensions' \
node tests/extension.test.cjs
```

端到端测试覆盖：

- 国内/国外分类与 16 个预设入口；
- 预设链接在新标签页打开；
- 自定义入口添加、编辑、删除和分类切换；
- 单个入口独立显示/隐藏；
- 拖拽排序与跨分类限制；
- 320px、460px、600px 宽度适配；
- 关闭并重启浏览器上下文后的持久化；
- 弹窗控制台错误检查。

### 已验证环境

- Node.js 22.22.1
- Microsoft Edge 159.0.4402.78
- Playwright Chromium 151.0.7922.34
- Playwright 1.56.1（仅用于开发测试，不属于扩展运行时依赖）

本机未安装 Chrome 稳定版，因此未声称完成 Chrome 稳定版实测；实现使用 Chrome/Edge 共用的 Manifest V3 标准 API，并已在 Chromium 上通过相同端到端测试。

## 如果点击扩展图标没有反应

1. 打开 `edge://extensions` 或 `chrome://extensions`。
2. 找到“AI 官网直达”，点击“重新加载”。
3. 确认扩展已固定到工具栏，然后再次点击图标。
4. 如果仍无反应，重启浏览器后重试。

本次已修复旧版本中 `body { max-width: 100% }` 导致的 Edge 弹窗尺寸循环问题；修改 CSS 后必须重新加载扩展才会生效。

1.0.2 同时修复了部分 Edge 版本将 `<script type="module" src="popup.js">` 误判为内联脚本并阻止执行的问题。现在通过普通外部脚本 `popup-loader.js` 动态加载模块，仍保持 Manifest V3 的严格 CSP，不启用 `unsafe-inline`。

## 截图

测试截图位于 `tests/artifacts/`：

- `popup-edge-actual.png`：Edge 实际工具栏弹窗；
- `popup-normal-460.png`：普通视图；
- `popup-manage-460.png`：管理视图；
- `popup-manage-320.png`：窄窗口管理视图；
- `popup-restarted-460.png`：重启后的管理视图。
