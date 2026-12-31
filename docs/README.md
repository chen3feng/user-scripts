# User Scripts

Personal userscripts for YouTube and Bilibili.

[中文](README.zh-CN.md)

## Scripts

| File | Purpose | Matches |
| --- | --- | --- |
| [`bilibili-youtube-shortcuts.user.js`](../scripts/bilibili-youtube-shortcuts.user.js) | Maps YouTube playback shortcuts onto the Bilibili web player | Bilibili video, bangumi, list, medialist, cheese pages |
| [`youtube-history-cleaner.user.js`](../scripts/youtube-history-cleaner.user.js) | Removes videos from YouTube Watch Later when watched progress reaches a threshold | `https://www.youtube.com/playlist?list=WL` |

## Installation

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Install a script by opening its raw URL; the userscript manager shows its install page:
   - [Install `bilibili-youtube-shortcuts.user.js`](https://raw.githubusercontent.com/chen3feng/user-scripts/main/scripts/bilibili-youtube-shortcuts.user.js)
   - [Install `youtube-history-cleaner.user.js`](https://raw.githubusercontent.com/chen3feng/user-scripts/main/scripts/youtube-history-cleaner.user.js)

   You can also serve the repository locally (`python3 -m http.server 8000`) and open `http://127.0.0.1:8000/scripts/<script>.user.js`, or paste the file contents into the manager's dashboard.
3. Refresh the target site.

## bilibili-youtube-shortcuts.user.js

Adds YouTube-style playback shortcuts to the Bilibili web player while leaving Bilibili's existing shortcuts alone.

### Added shortcuts

| Key | Action |
| --- | --- |
| `K` | Play / pause |
| `J` / `L` | Seek backward / forward 10 seconds |
| `0`–`9` | Jump to 0%–90% of the video |
| `C` | Toggle subtitles |
| `T` | Toggle wide screen (theater mode) |
| `I` | Toggle mini player |
| `Shift+,` / `Shift+.` (`<` / `>`) | Decrease / increase playback speed |
| `,` / `.` | Step one frame backward / forward while paused |
| `Home` / `End` | Jump to the beginning / end |
| `Shift+N` / `Shift+P` | Next / previous video (multi-part or collection pages) |
| `/` | Focus the Bilibili search box |

### Native Bilibili shortcuts kept

`Space`, `←`/`→`, `↑`/`↓`, `F`, `Esc`, `M`, `D`, `[`/`]`, `Shift+1`/`Shift+2`, `Enter`, and the UGC keys `Q`/`W`/`E`/`R`/`G` are not intercepted.

### Configuration

Edit `CFG` at the top of the script:

| Option | Default | Description |
| --- | --- | --- |
| `seekStep` | `10` | Seconds moved by `J` / `L` |
| `frameStep` | `1 / 30` | Frame step used by `,` / `.` |
| `speedSteps` | `[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]` | Playback rate steps |
| `enableDigitSeek` | `true` | Enable `0`–`9` percentage seeking. This overrides Bilibili's `1`–`4` danmaku vote keys; set to `false` to keep those keys. |
| `showToast` | `true` | Show short feedback messages for speed, subtitles, and screen modes |

### Notes

- The script uses the current Bilibili player API (`window.player`) and `.bpx-player-*` DOM selectors. It was tested against Bilibili player `4.10.24`; future Bilibili changes may require updates.
- `Shift+N` / `Shift+P` have no effect on a single-part video, matching Bilibili's native `[` / `]` behavior. They are useful on multi-part and collection pages.
- The script ignores key events while focus is inside inputs, textareas, contenteditable elements, or the danmaku input box.
- It listens in the capture phase and stops propagation only for the keys it handles, so Bilibili's native handlers are not triggered twice.

## youtube-history-cleaner.user.js

Scans the YouTube Watch Later playlist and removes videos whose watched progress is at or above a threshold.

### Features

- Reads the watch progress bar on each playlist card.
- Defaults to **dry-run**: scans and lists candidates without deleting anything.
- Three delete paths:
  1. Bulk delete all cards at or above the threshold.
  2. Inline delete button on each card.
  3. Per-row delete button in the result list.
- Skips cards without a progress bar rather than guessing, so it does not delete unwatched or fully-cleared entries by accident.

### Configuration

Edit `CFG` at the top of the script:

| Option | Default | Description |
| --- | --- | --- |
| `threshold` | `95` | Watched percentage required to delete |
| `dryRun` | `true` | When `true`, only scan and report |
| `tickMs` | `900` | Delay between deletions |
| `maxDeletes` | `200` | Maximum deletions per bulk run |
| `loadAll` | `true` | Scroll to load all playlist entries |
| `loadTimeoutMs` | `40000` | Maximum wait while loading all entries |
| `inlineButtons` | `true` | Add a delete button to each card |
| `removeTextRegex` | multi-language regex | Matches the "Remove from Watch Later" menu item |

Set `dryRun: false` when you want bulk mode to actually delete videos.

## Development

Requirements: Node.js `^22.22.2`, `^24.15.0`, or `>=26` (required by jsdom 31). Node 24 or 26 is recommended.

```bash
npm install
npm run check
```

Individual commands:

```bash
npm run syntax   # node --check on both userscripts
npm run lint     # ESLint
npm test         # Node test runner + jsdom unit tests
```

### Tests

Unit tests live in [`test/bilibili-youtube-shortcuts.test.js`](../test/bilibili-youtube-shortcuts.test.js). They use `node:test` and `jsdom` to load the userscript against a mocked `window.player`, dispatch keyboard events, and verify play/pause, seeking, speed, screen modes, subtitles, frame stepping, search focus, input guards, and native-key pass-through.

### CI

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs `npm ci` and `npm run check` on Node 24 and 26 for pushes and pull requests.

## Project layout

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
