# 用户脚本

个人使用的 YouTube / Bilibili 用户脚本。

[English](README.md)

## 脚本列表

| 文件 | 作用 | 匹配页面 |
| --- | --- | --- |
| [`bilibili-youtube-shortcuts.user.js`](../scripts/bilibili-youtube-shortcuts.user.js) | 把 YouTube 播放快捷键映射到 B 站网页播放器 | B 站视频、番剧、列表、合集、课堂页面 |
| [`youtube-history-cleaner.user.js`](../scripts/youtube-history-cleaner.user.js) | 删除 YouTube 稍后观看中观看进度达到阈值的视频 | `https://www.youtube.com/playlist?list=WL` |

## 安装

1. 安装 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)。
2. 在浏览器打开脚本的原始地址，脚本管理器会自动弹出安装页：
   - [安装 `bilibili-youtube-shortcuts.user.js`](https://raw.githubusercontent.com/chen3feng/user-scripts/main/scripts/bilibili-youtube-shortcuts.user.js)
   - [安装 `youtube-history-cleaner.user.js`](https://raw.githubusercontent.com/chen3feng/user-scripts/main/scripts/youtube-history-cleaner.user.js)

   也可以在仓库目录启动本地 HTTP 服务（`python3 -m http.server 8000`）后打开 `http://127.0.0.1:8000/scripts/<脚本名>.user.js`，或把文件内容直接粘贴到脚本管理器的管理面板中。
3. 刷新目标网站页面。

## bilibili-youtube-shortcuts.user.js

在保留 B 站原生快捷键的前提下，补齐 YouTube 风格的播放快捷键。

### 新增快捷键

| 键 | 功能 |
| --- | --- |
| `K` | 播放 / 暂停 |
| `J` / `L` | 后退 / 前进 10 秒 |
| `0`–`9` | 跳到视频 0%–90% |
| `C` | 开 / 关字幕 |
| `T` | 宽屏（剧场模式） |
| `I` | 小窗播放 |
| `Shift+,` / `Shift+.`（`<` / `>`） | 减速 / 加速 |
| `,` / `.` | 暂停后逐帧后退 / 前进 |
| `Home` / `End` | 跳到开头 / 结尾 |
| `Shift+N` / `Shift+P` | 下一个 / 上一个视频（多 P 或合集页面） |
| `/` | 聚焦 B 站搜索框 |

### 保留的 B 站原生快捷键

`Space`、`←`/`→`、`↑`/`↓`、`F`、`Esc`、`M`、`D`、`[`/`]`、`Shift+1`/`Shift+2`、`Enter`，以及 UGC 互动键 `Q`/`W`/`E`/`R`/`G` 都不会被拦截。

### 配置

修改脚本顶部的 `CFG`：

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `seekStep` | `10` | `J` / `L` 快退/快进的秒数 |
| `frameStep` | `1 / 30` | `,` / `.` 逐帧步长 |
| `speedSteps` | `[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]` | 倍速档位 |
| `enableDigitSeek` | `true` | 是否启用 `0`–`9` 百分比跳转。开启后会覆盖 B 站 `1`–`4` 的弹幕投票键；设为 `false` 可保留 B 站原行为 |
| `showToast` | `true` | 是否显示倍速、字幕、宽屏等操作提示 |

### 说明

- 脚本使用当前 B 站播放器的公开 API（`window.player`）和 `.bpx-player-*` DOM 类名。已在 B 站播放器 `4.10.24` 上实测；如果 B 站后续调整内部 API 或类名，可能需要相应更新。
- 单 P 视频页上 `Shift+N` / `Shift+P` 没有效果，和 B 站原生 `[` / `]` 的行为一致；多 P、合集或播放列表页面才有意义。
- 焦点位于输入框、文本域、contenteditable 元素或弹幕输入框时，脚本不会拦截按键。
- 脚本在 `window` 捕获阶段监听，只对自身处理的按键调用 `stopImmediatePropagation()`，避免和 B 站原生冒泡监听重复触发。

## youtube-history-cleaner.user.js

扫描 YouTube 稍后观看列表，移除观看进度达到阈值的视频。

### 功能

- 读取每张播放列表卡片左下角的观看进度条。
- 默认 **dry-run**：只扫描和列出候选视频，不执行删除。
- 三种删除方式：
  1. 一键批量删除所有进度 ≥ 阈值的视频。
  2. 每张卡片右上角的单个删除按钮。
  3. 结果列表中逐条删除。
- 没有进度条的卡片会被跳过，不猜测，避免误删未观看或已看完但进度记录被清除的视频。

### 配置

修改脚本顶部的 `CFG`：

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `threshold` | `95` | 触发删除的观看进度百分比 |
| `dryRun` | `true` | 为 `true` 时只扫描不删除 |
| `tickMs` | `900` | 批量删除时每条之间的间隔 |
| `maxDeletes` | `200` | 单次批量删除上限 |
| `loadAll` | `true` | 自动滚动加载全部条目 |
| `loadTimeoutMs` | `40000` | 自动加载最长等待时间 |
| `inlineButtons` | `true` | 在卡片上注入删除按钮 |
| `removeTextRegex` | 多语言正则 | 匹配「从稍后观看中移除」菜单项 |

需要真正批量删除时，把 `dryRun` 改为 `false`。

## 开发

环境要求：Node.js `^22.22.2`、`^24.15.0` 或 `>=26`（jsdom 31 的要求），推荐 Node 24 或 26。

```bash
npm install
npm run check
```

单独运行：

```bash
npm run syntax   # 用 node --check 检查两个用户脚本语法
npm run lint     # ESLint
npm test         # Node test runner + jsdom 单元测试
```

### 测试

单元测试位于 [`test/bilibili-youtube-shortcuts.test.js`](../test/bilibili-youtube-shortcuts.test.js)，使用 `node:test` 和 `jsdom` 加载用户脚本，配合 mock 的 `window.player` 和模拟键盘事件，覆盖播放/暂停、跳转、倍速、宽屏/小窗、字幕、逐帧、搜索框聚焦、输入框保护以及原生按键放行等行为。

### CI

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) 会在 push 和 pull request 时，在 Node 24 和 26 上执行 `npm ci` 和 `npm run check`。

## 目录结构

```text
.
├── scripts/
│   ├── bilibili-youtube-shortcuts.user.js
│   └── youtube-history-cleaner.user.js
├── test/
│   └── bilibili-youtube-shortcuts.test.js
├── eslint.config.js
├── package.json
└── .github/workflows/ci.yml
```
