// ==UserScript==
// @name         Bilibili YouTube Shortcuts
// @namespace    local.bili-yt-shortcuts
// @version      1.0.2
// @description  把 YouTube 播放快捷键映射到 B 站网页播放器：补齐 K/J/L、0-9 百分比跳转、C 字幕、T 宽屏、I 小窗、Shift+,/. 倍速、,/. 逐帧、Home/End、Shift+N/P 等；B 站已有的 Space/方向键/F/Esc/M/D 保持原生。
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/bangumi/play/*
// @match        https://www.bilibili.com/list/*
// @match        https://www.bilibili.com/medialist/play/*
// @match        https://www.bilibili.com/cheese/play/*
// @downloadURL  https://raw.githubusercontent.com/chen3feng/user-scripts/main/scripts/bilibili-youtube-shortcuts.user.js
// @updateURL    https://raw.githubusercontent.com/chen3feng/user-scripts/main/scripts/bilibili-youtube-shortcuts.user.js
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const CFG = {
    seekStep: 10,                 // J / L 快退/快进秒数（YouTube 默认 10s）
    frameStep: 1 / 30,            // , / . 逐帧步长（B 站拿不到 fps，按 30fps 估算）
    speedSteps: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2], // YouTube 倍速档位
    enableDigitSeek: true,        // 0-9 按百分比跳转；会覆盖 B 站 1-4 的弹幕投票键
    showToast: true,              // 倍速/字幕/宽屏等操作的小提示
  };

  /* ---------------- 基础工具 ---------------- */

  const isEditable = (el) => {
    if (!el || !(el instanceof Element)) return false;
    const tag = el.tagName;
    if (tag === 'INPUT') {
      // 按钮类 input 不算输入框
      const t = (el.type || 'text').toLowerCase();
      if (['button', 'submit', 'reset', 'hidden', 'checkbox', 'radio', 'range', 'image', 'file'].includes(t)) {
        return false;
      }
      return true;
    }
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return !!(el.closest && el.closest('[contenteditable="true"], .bpx-player-dm-input, .bpx-player-sending-area'));
  };

  // B 站新版播放器把实例挂在 window.player 上，提供 nano 播放器公开 API。
  const getPlayer = () => {
    const p = window.player;
    if (p && typeof p.getCurrentTime === 'function' && typeof p.seek === 'function') return p;
    return null;
  };

  const getVideo = () => {
    const p = getPlayer();
    if (p && typeof p.mediaElement === 'function') {
      try {
        const v = p.mediaElement();
        if (v) return v;
      } catch (_) {}
    }
    return document.querySelector('.bpx-player-video-wrap video, .bpx-player-video-area video, video');
  };

  const getDuration = (p) => {
    try {
      const d = p && typeof p.getDuration === 'function' ? p.getDuration() : NaN;
      if (Number.isFinite(d) && d > 0) return d;
    } catch (_) {}
    const v = getVideo();
    return v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
  };

  const getTime = (p) => {
    try {
      const t = p && typeof p.getCurrentTime === 'function' ? p.getCurrentTime() : NaN;
      if (Number.isFinite(t)) return t;
    } catch (_) {}
    const v = getVideo();
    return v && Number.isFinite(v.currentTime) ? v.currentTime : 0;
  };

  const seekTo = (t) => {
    const p = getPlayer();
    if (p) {
      const dur = getDuration(p);
      const target = Math.max(0, dur > 0 ? Math.min(t, dur - 0.1) : t);
      try {
        const r = p.seek(target);
        if (r && typeof r.catch === 'function') r.catch(() => {});
      } catch (_) {}
      return;
    }
    const v = getVideo();
    if (v) v.currentTime = Math.max(0, t);
  };

  const seekBy = (delta) => {
    const p = getPlayer();
    seekTo(getTime(p) + delta);
  };

  /* ---------------- 操作 ---------------- */

  const togglePlay = () => {
    const p = getPlayer();
    if (p && typeof p.isPaused === 'function') {
      try {
        if (p.isPaused()) {
          const r = p.play();
          if (r && typeof r.catch === 'function') r.catch(() => {});
        } else {
          p.pause();
        }
        return;
      } catch (_) {}
    }
    const v = getVideo();
    if (!v) return;
    if (v.paused) {
      const r = v.play();
      if (r && typeof r.catch === 'function') r.catch(() => {});
    } else {
      v.pause();
    }
  };

  const seekPercent = (digit) => {
    const p = getPlayer();
    const dur = getDuration(p);
    if (!(dur > 0)) return;
    seekTo(dur * (digit / 10));
  };

  // YouTube 的 , / . 是暂停后逐帧；这里也先暂停再步进一帧。
  const stepFrame = (dir) => {
    const p = getPlayer();
    if (p && typeof p.isPaused === 'function') {
      try {
        if (!p.isPaused()) p.pause();
      } catch (_) {}
    } else {
      const v = getVideo();
      if (v && !v.paused) v.pause();
    }
    seekTo(getTime(p) + dir * CFG.frameStep);
  };

  const setSpeed = (dir) => {
    const p = getPlayer();
    if (!p || typeof p.setPlaybackRate !== 'function') return;
    const rates = CFG.speedSteps;
    let cur = 1;
    try {
      cur = Number(p.getPlaybackRate && p.getPlaybackRate()) || 1;
    } catch (_) {}
    let idx = rates.findIndex((r) => Math.abs(r - cur) < 0.01);
    if (idx < 0) {
      // 当前倍速不在 YouTube 档位里（比如 B 站自己设了 1.1x），取最近档位
      idx = rates.reduce((best, r, i) => (Math.abs(r - cur) < Math.abs(rates[best] - cur) ? i : best), 0);
    }
    const next = Math.max(0, Math.min(rates.length - 1, idx + dir));
    const rate = rates[next];
    try {
      p.setPlaybackRate(rate);
    } catch (_) {
      return;
    }
    toast(`倍速 ${rate}x`);
  };

  // ScreenKind: Normal=0, Wide=1, Web=2, Mini=3, Full=4, Pip=5
  const getScreenKind = (p) => {
    try {
      const s = p && typeof p.getStates === 'function' ? p.getStates() : null;
      return { main: s && s.mainScreen, side: s && s.sideScreen };
    } catch (_) {
      return {};
    }
  };

  const toggleWide = () => {
    const p = getPlayer();
    if (!p || typeof p.requestStatue !== 'function') return;
    const { main, side } = getScreenKind(p);
    if (main === 1 || side === 1) {
      p.requestStatue(0);
      toast('退出宽屏');
    } else {
      p.requestStatue(1);
      toast('宽屏（剧场模式）');
    }
  };

  const toggleMini = () => {
    const p = getPlayer();
    if (!p || typeof p.requestStatue !== 'function') return;
    const { main, side } = getScreenKind(p);
    if (main === 3 || side === 3) {
      p.requestStatue(0);
      toast('退出小窗');
    } else {
      p.requestStatue(3);
      toast('小窗播放');
    }
  };

  // B 站字幕：.bpx-player-ctrl-subtitle-close-switch 带 active 类表示当前是“关闭”状态。
  const toggleSubtitles = () => {
    const closeSwitch = document.querySelector('.bpx-player-ctrl-subtitle-close-switch');
    if (!closeSwitch) {
      toast('当前视频没有字幕');
      return;
    }
    const isClosed = [...closeSwitch.classList].some((c) => /active/i.test(c));
    if (isClosed) {
      // 当前关闭：点一个语言项即可开启（点隐藏菜单里的元素也能触发它自己的 click 监听）
      const item =
        document.querySelector('.bpx-player-ctrl-subtitle-major-content .bpx-player-ctrl-subtitle-language-item') ||
        document.querySelector('.bpx-player-ctrl-subtitle-language-item');
      if (!item) {
        toast('当前视频没有可用字幕');
        return;
      }
      item.click();
      toast('字幕：开');
    } else {
      closeSwitch.click();
      toast('字幕：关');
    }
  };

  const nextVideo = () => {
    const p = getPlayer();
    if (p && typeof p.next === 'function') {
      try {
        const r = p.next();
        if (r && typeof r.catch === 'function') r.catch(() => {});
        return;
      } catch (_) {}
    }
    const btn = document.querySelector('.bpx-player-ctrl-next');
    if (btn) btn.click();
  };

  const prevVideo = () => {
    const p = getPlayer();
    if (p && typeof p.prev === 'function') {
      try {
        const r = p.prev();
        if (r && typeof r.catch === 'function') r.catch(() => {});
        return;
      } catch (_) {}
    }
    const btn = document.querySelector('.bpx-player-ctrl-prev');
    if (btn) btn.click();
  };

  const focusSearch = () => {
    const input = document.querySelector(
      '.center-search-container input, input.nav-search-input, input[name="keyword"]'
    );
    if (!input) return false;
    input.focus();
    if (typeof input.select === 'function') input.select();
    return true;
  };

  /* ---------------- 轻量 toast ---------------- */

  let toastEl = null;
  let toastTimer = 0;

  function toast(text) {
    if (!CFG.showToast) return;
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'bili-yt-shortcut-toast';
      Object.assign(toastEl.style, {
        position: 'fixed',
        left: '50%',
        bottom: '18%',
        transform: 'translateX(-50%)',
        padding: '8px 16px',
        borderRadius: '6px',
        background: 'rgba(20, 20, 20, 0.86)',
        color: '#fff',
        fontSize: '14px',
        lineHeight: '1.4',
        zIndex: '2147483647',
        pointerEvents: 'none',
        opacity: '0',
        transition: 'opacity 0.18s ease',
        whiteSpace: 'nowrap',
      });
    }
    // 全屏时把 toast 挂到全屏容器里，否则会被全屏层挡住
    let host = document.fullscreenElement;
    if (!host || host.tagName === 'VIDEO') host = document.body;
    if (toastEl.parentElement !== host) host.appendChild(toastEl);
    toastEl.textContent = text;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.style.opacity = '0';
    }, 1200);
  }

  /* ---------------- 键盘处理 ---------------- */

  function onKeyDown(e) {
    if (e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditable(e.target)) return;
    if (!getPlayer() && !getVideo()) return;

    const code = e.code || '';
    const key = e.key || '';

    // 在 window 捕获阶段处理并拦截，避免和 B 站原生 window 冒泡监听重复触发
    const handle = (fn) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      fn();
    };

    // YouTube: Shift+, / Shift+. 减速/加速（等价于 < / >）
    if (e.shiftKey && (code === 'Comma' || key === '<')) {
      if (e.repeat) return;
      handle(() => setSpeed(-1));
      return;
    }
    if (e.shiftKey && (code === 'Period' || key === '>')) {
      if (e.repeat) return;
      handle(() => setSpeed(1));
      return;
    }

    // YouTube: Shift+N / Shift+P 下一个/上一个视频
    if (e.shiftKey && code === 'KeyN') {
      if (e.repeat) return;
      handle(nextVideo);
      return;
    }
    if (e.shiftKey && code === 'KeyP') {
      if (e.repeat) return;
      handle(prevVideo);
      return;
    }

    // 其它 Shift 组合（含 Shift+1/2 原生倍速、Shift+? 等）放行
    if (e.shiftKey) return;

    switch (code) {
      case 'KeyK':
        if (e.repeat) return;
        handle(togglePlay);
        return;

      case 'KeyJ':
        handle(() => seekBy(-CFG.seekStep));
        return;

      case 'KeyL':
        handle(() => seekBy(CFG.seekStep));
        return;

      case 'KeyC':
        if (e.repeat) return;
        handle(toggleSubtitles);
        return;

      case 'KeyT':
        if (e.repeat) return;
        handle(toggleWide);
        return;

      case 'KeyI':
        if (e.repeat) return;
        handle(toggleMini);
        return;

      case 'Comma':
        handle(() => stepFrame(-1));
        return;

      case 'Period':
        handle(() => stepFrame(1));
        return;

      case 'Home':
        if (e.repeat) return;
        handle(() => seekTo(0));
        return;

      case 'End':
        if (e.repeat) return;
        handle(() => {
          const p = getPlayer();
          const d = getDuration(p);
          if (d > 0) seekTo(d - 0.1);
        });
        return;

      case 'Slash':
        if (e.repeat) return;
        if (focusSearch()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;

      default:
        break;
    }

    // YouTube: 0-9 跳到视频 0%-90%
    if (CFG.enableDigitSeek) {
      const m = /^(?:Digit|Numpad)([0-9])$/.exec(code);
      if (m) {
        if (e.repeat) return;
        const digit = Number(m[1]);
        handle(() => seekPercent(digit));
      }
    }
  }

  window.addEventListener('keydown', onKeyDown, true);
})();
