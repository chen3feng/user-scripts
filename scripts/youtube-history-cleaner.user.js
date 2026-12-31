// ==UserScript==
// @name         YouTube Watch Later Cleaner (progress ≥95%)
// @namespace    local.ytbwlc
// @version      1.1.8
// @description  只移除 Watch Later 里观看进度达到阈值的视频。支持一键批量、卡片内联按钮、结果列表逐条删除。默认 dry-run。
// @match        https://www.youtube.com/playlist?list=WL
// @downloadURL  https://raw.githubusercontent.com/chen3feng/user-scripts/main/scripts/youtube-history-cleaner.user.js
// @updateURL    https://raw.githubusercontent.com/chen3feng/user-scripts/main/scripts/youtube-history-cleaner.user.js
// @run-at       document-idle
// @grant        none
// ==/UserScript==

/*
 * 原理：YouTube 在缩略图左下角为"有观看记录"的视频渲染红条
 *   <ytd-thumbnail-overlay-resume-playback-renderer>
 *     <div id="progress" style="width: 87%">
 * 宽度百分比 = YouTube 记录的 percentDurationWatched。
 *
 * 三种删除入口：
 *   1. 一键批量：删除所有 pct ≥ threshold 的视频
 *   2. 卡片内联按钮：每张视频卡片右上角一个 🗑，点一次删一个
 *   3. 结果列表：dry-run 里的每一行带 Delete 按钮，适合核对后逐条删
 *
 * 注意：没有任何进度条 = 没看过，或看完后 YouTube 清掉了续播点。
 * 这两类脚本无法区分，所以批量模式都跳过，绝不误删；手动按钮仍可删。
 */

(() => {
  'use strict';

  const CFG = {
    threshold: 95,        // 观看进度阈值（百分比）
    dryRun: true,         // 默认只扫描不删除
    tickMs: 900,          // 批量删除时每条间隔
    maxDeletes: 200,      // 批量单次上限（手动删除不受限）
    loadAll: true,        // 自动滚动，加载全部条目
    loadTimeoutMs: 40000, // 自动加载最长等待
    inlineButtons: true,  // 扫描后在卡片上注入删除按钮
    // 菜单项文案（多语言）
    removeTextRegex: /(remove|削除|삭제|entfern|retirer|удал|quitar|remover).*(watch later|稍后观看|稍後觀看|後で見る|나중에 볼|später ansehen|regarder plus tard|посмотреть позже|ver más tarde|assistir mais tarde)/i,
  };

  if (window.__ytWl95) return;
  window.__ytWl95 = true;

  /* ---------------- utils ---------------- */

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function waitFor(pred, timeout = 4000, step = 100) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try {
        const v = pred();
        if (v) return v;
      } catch (_) {}
      await sleep(step);
    }
    return null;
  }

  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    if (el.getClientRects().length === 0) return false;
    const s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden';
  };

  /* ---------------- page model ---------------- */

  // 新旧两套卡片组件都支持（YouTube 正在灰度迁移到 view-model 版）
  const OLD_CARD = 'ytd-playlist-video-renderer';
  const NEW_CARD = 'yt-lockup-view-model';

  const getCards = () => {
    let list = [...document.querySelectorAll(OLD_CARD)].filter((c) => c.isConnected);
    if (!list.length) list = [...document.querySelectorAll(NEW_CARD)].filter((c) => c.isConnected);
    return list;
  };

  const clamp = (n) => Math.max(0, Math.min(100, n));

  // 进度来源（按可信度排序）：
  //  1) 数据层 percentDurationWatched（最准，无需解析 DOM）
  //  2) 新组件的 .Progress 宽度 %
  //  3) 旧组件的 #progress 宽度 %
  //  4) CSS 变量
  // 返回 null 表示"没有观看记录"（区别于看了 0%）。
  function readWatchedPercent(card) {
    // 1) 数据层
    try {
      const d = card.data || card.__data;
      const v = d?.percentDurationWatched;
      if (typeof v === 'number' && v > 0) return clamp(v);
      const ovl = d?.thumbnailOverlays?.find?.(
        (x) => x.thumbnailOverlayResumePlaybackRenderer
      );
      const p = ovl?.thumbnailOverlayResumePlaybackRenderer?.percentDurationWatched;
      if (typeof p === 'number' && p > 0) return clamp(p);
    } catch (_) {}

    // 2) 新组件
    const newOv = card.querySelector('ytw-thumbnail-overlay-resume-playback-renderer');
    if (newOv) {
      const bar =
        newOv.querySelector(
          '.ytwThumbnailOverlayResumePlaybackRendererThumbnailOverlayResumePlaybackProgress'
        ) || newOv.firstElementChild;
      const pct = bar ? widthPct(bar) : null;
      if (pct != null) return pct > 0 ? clamp(pct) : null;
    }

    // 3) 旧组件
    const oldOv = card.querySelector('ytd-thumbnail-overlay-resume-playback-renderer');
    if (oldOv && isVisible(oldOv)) {
      const bar =
        oldOv.querySelector('#progress') ||
        oldOv.querySelector('#progress-bar') ||
        oldOv.querySelector('[id*="progress"]');
      const pct = bar ? widthPct(bar) : null;
      if (pct != null) return pct > 0 ? clamp(pct) : null;
    }

    // 4) CSS 变量
    const ov = newOv || oldOv;
    if (ov) {
      for (const el of [ov, ...ov.querySelectorAll('*')]) {
        for (const prop of [
          '--ytd-thumbnail-overlay-resume-playback-renderer-progress',
          '--yt-thumbnail-overlay-progress',
        ]) {
          const v = el.style && el.style.getPropertyValue(prop);
          if (v) {
            const n = parseFloat(v);
            if (!Number.isNaN(n) && n > 0) return clamp(n);
          }
        }
      }
    }

    return null;
  }

  // 读元素宽度百分比；0% 也照实返回，由调用方决定含义
  function widthPct(el) {
    const raw = el.style?.width || getComputedStyle(el).width || '';
    const m = String(raw).match(/([\d.]+)%/);
    if (m) return parseFloat(m[1]);
    return null;
  }

  function cardInfo(card) {
    const a =
      card.querySelector('a#video-title') ||
      card.querySelector('a#wc-endpoint') ||
      card.querySelector('a.ytLockupViewModelContentImage') ||
      card.querySelector('a[href*="/watch?"]');
    let videoId = null;
    try {
      videoId = new URL(a?.getAttribute('href') || '', location.origin).searchParams.get('v');
    } catch (_) {}
    return {
      videoId,
      title: (a?.textContent || '').trim().replace(/\s+/g, ' '),
      duration: (
        card.querySelector('ytd-thumbnail-overlay-time-status-renderer #text')?.textContent ||
        card.querySelector('badge-shape[aria-label]')?.getAttribute('aria-label') ||
        ''
      ).trim(),
      pct: readWatchedPercent(card),
      card,
    };
  }

  const findCardByVideoId = (videoId) =>
    videoId ? getCards().find((c) => cardInfo(c).videoId === videoId) || null : null;

  /* ---------------- menu ---------------- */

  function findMenuButton(card) {
    const direct =
      card.querySelector('ytd-menu-renderer button#button') ||
      card.querySelector('ytd-menu-renderer yt-icon-button#button') ||
      card.querySelector('#menu ytd-menu-renderer button');
    if (direct) return direct;
    return [...card.querySelectorAll('button')].find((b) =>
      /action menu|更多操作|操作菜单|メニュー/i.test(b.getAttribute('aria-label') || b.title || '')
    );
  }

  function visibleMenuItems() {
    const out = [];
    for (const popup of document.querySelectorAll(
      'ytd-menu-popup-renderer, tp-yt-iron-dropdown, ytd-multi-page-menu-renderer'
    )) {
      if (popup.getAttribute('aria-hidden') === 'true' || !isVisible(popup)) continue;
      for (const item of popup.querySelectorAll(
        'ytd-menu-service-item-renderer, ytd-menu-navigation-item-renderer, tp-yt-paper-item'
      )) {
        if (isVisible(item)) out.push(item);
      }
    }
    return out;
  }

  function closeMenu() {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })
    );
  }

  async function removeOne(card) {
    closeMenu();
    const btn = findMenuButton(card);
    if (!btn) return { ok: false, reason: 'no-menu-button' };

    btn.click();
    const item = await waitFor(
      () => visibleMenuItems().find((el) => CFG.removeTextRegex.test(el.innerText || el.textContent || '')),
      3000
    );
    if (!item) {
      closeMenu();
      return { ok: false, reason: 'menu-item-not-found' };
    }

    // 点击后焦点仍留在菜单项上，随后菜单被 aria-hidden 隐藏会触发
    // Chrome 的 "Blocked aria-hidden on focused element" 警告。点击前后都移走焦点。
    try { document.activeElement?.blur?.(); } catch (_) {}
    (item.querySelector('yt-formatted-string') || item).click();
    try { document.activeElement?.blur?.(); } catch (_) {}

    const gone = await waitFor(() => !card.isConnected || !isVisible(card), 6000);
    if (!gone) {
      closeMenu();
      return { ok: false, reason: 'card-still-present' };
    }
    return { ok: true };
  }

  /* ---------------- loading ---------------- */

  async function loadAllCards() {
    if (!CFG.loadAll) return;
    const t0 = Date.now();
    let last = -1;
    let stable = 0;
    while (Date.now() - t0 < CFG.loadTimeoutMs && stable < 3) {
      const n = getCards().length;
      if (n === last) stable++;
      else {
        stable = 0;
        last = n;
      }
      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(700);
    }
    window.scrollTo(0, 0);
    await sleep(300);
  }

  /* ---------------- state ---------------- */

  const state = {
    running: false,
    stopFlag: false,
    rows: [],       // { videoId, pct, duration, title, action, card }
    deleted: 0,
    failed: 0,
    candidates: 0,
    unknown: 0,
    scanned: 0,
  };

  let panel, statusEl, statsEl, listEl;
  let inlineOn = CFG.inlineButtons;

  const brief = (i) => ({
    videoId: i.videoId,
    pct: i.pct === null ? null : +i.pct.toFixed(1),
    duration: i.duration,
    title: i.title.slice(0, 80),
  });

  /* ---------------- runner ---------------- */

  async function run({ deleteMode }) {
    if (state.running) return;
    state.running = true;
    state.stopFlag = false;
    state.rows = [];
    state.deleted = 0;
    state.failed = 0;
    state.candidates = 0;
    state.unknown = 0;
    state.scanned = 0;
    setBusy(true, deleteMode ? 'Deleting' : 'Scanning');
    renderResults();

    const seen = new Set();

    try {
      await loadAllCards();

      for (let pass = 0; pass < 5; pass++) {
        if (state.stopFlag) break;
        let passCandidates = 0;

        for (const card of getCards()) {
          if (state.stopFlag) break;
          const info = cardInfo(card);
          if (info.videoId && seen.has(info.videoId)) continue;
          if (info.videoId) seen.add(info.videoId);

          state.scanned++;
          const row = { ...brief(info), action: '', card };

          if (info.pct === null) {
            state.unknown++;
            row.action = 'skip:no-progress-bar';
            state.rows.push(row);
            continue;
          }
          if (info.pct < CFG.threshold) {
            row.action = 'keep';
            state.rows.push(row);
            continue;
          }

          state.candidates++;
          passCandidates++;

          if (!deleteMode) {
            row.action = 'would-delete';
            state.rows.push(row);
            continue;
          }
          if (state.deleted >= CFG.maxDeletes) {
            row.action = 'limit-reached';
            state.rows.push(row);
            continue;
          }

          const res = await removeOne(card);
          if (res.ok) {
            state.deleted++;
            row.action = 'deleted';
            row.card = null;
          } else {
            state.failed++;
            row.action = 'failed:' + res.reason;
          }
          state.rows.push(row);
          renderResults();
          updateStats();
          await sleep(CFG.tickMs);
        }

        if (!deleteMode) break;
        if (passCandidates === 0 || state.deleted >= CFG.maxDeletes) break;
        await loadAllCards();
      }
    } catch (e) {
      state.rows.push({ videoId: null, pct: null, duration: '', title: '', action: 'error', card: null, error: String(e) });
    } finally {
      state.running = false;
      setBusy(false);
      renderResults();
      updateStats();
      console.table(state.rows.map(({ card: _card, ...r }) => r));
      if (inlineOn) decorateCards();
    }
  }

  /* ---------------- manual delete (inline + result row) ---------------- */

  let manualBusy = false;

  async function deleteSingle(card, row, btn) {
    if (state.running) {
      statusEl.textContent = 'Busy: bulk run in progress';
      return;
    }
    if (manualBusy) return;
    if (!card || !card.isConnected) {
      card = findCardByVideoId(row && row.videoId);
    }
    if (!card) {
      if (row) row.action = 'card-not-found';
      renderResults();
      return;
    }

    manualBusy = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '…';
    }
    statusEl.textContent = 'Deleting one…';

    const res = await removeOne(card);
    manualBusy = false;

    if (res.ok) {
      state.deleted++;
      if (row) {
        row.action = 'deleted';
        row.card = null;
      }
      removeInlineButton(card);
      statusEl.textContent = 'Deleted one';
    } else {
      state.failed++;
      if (row) row.action = 'failed:' + res.reason;
      statusEl.textContent = 'Failed: ' + res.reason;
    }
    renderResults();
    updateStats();
  }

  /* ---------------- inline card buttons ---------------- */

  function removeInlineButton(card) {
    card.querySelectorAll('.ytwl95-cardbtn').forEach((b) => b.remove());
  }

  function decorateCards() {
    for (const card of getCards()) {
      if (card.querySelector('.ytwl95-cardbtn')) continue;
      const pct = readWatchedPercent(card);
      const info = cardInfo(card);

      if (getComputedStyle(card).position === 'static') card.style.position = 'relative';

      const b = document.createElement('button');
      b.className = 'ytwl95-cardbtn' + (pct !== null && pct >= CFG.threshold ? ' hot' : '');
      b.textContent = pct === null ? '🗑 —' : `🗑 ${Math.round(pct)}%`;
      b.title = pct === null
        ? '无进度条（未看过或已完成）。点击仍会删除这一条。'
        : `进度 ${pct.toFixed(1)}%（阈值 ${CFG.threshold}%）。点击删除这一条。`;

      const row = state.rows.find((r) => r.videoId && info.videoId && r.videoId === info.videoId) || null;
      b.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        deleteSingle(card, row, b);
      };
      card.appendChild(b);
    }
  }

  function undecorateCards() {
    document.querySelectorAll('.ytwl95-cardbtn').forEach((b) => b.remove());
  }

  /* ---------------- UI ---------------- */

  function setBusy(busy, msg) {
    if (!panel) return;
    panel.querySelectorAll('button[data-act]').forEach((b) => (b.disabled = busy));
    if (msg) statusEl.textContent = msg + '…';
    else statusEl.textContent = CFG.dryRun ? 'Ready · dry-run' : 'Ready · DELETE MODE';
  }

  function updateStats() {
    if (!statsEl) return;
    statsEl.textContent =
      `scanned ${state.scanned} · ≥${CFG.threshold}% ${state.candidates} · ` +
      `no-bar ${state.unknown} · deleted ${state.deleted} · failed ${state.failed}`;
  }

  function actionLabel(a) {
    const map = {
      'would-delete': '🧹 candidate',
      keep: 'keep',
      'skip:no-progress-bar': 'no bar',
      deleted: '✓ deleted',
      'card-not-found': 'card gone',
      'limit-reached': 'limit',
    };
    return map[a] || a;
  }

  function renderResults() {
    if (!listEl) return;
    listEl.textContent = '';

    const sorted = [...state.rows].sort((x, y) => {
      const px = x.pct === null ? -1 : x.pct;
      const py = y.pct === null ? -1 : y.pct;
      return py - px;
    });

    for (const row of sorted) {
      const el = document.createElement('div');
      el.className = 'ytwl95-row';

      const pct = document.createElement('span');
      pct.className = 'ytwl95-pct' + (row.pct !== null && row.pct >= CFG.threshold ? ' hot' : '');
      pct.textContent = row.pct === null ? '—' : Math.round(row.pct) + '%';

      const title = document.createElement('span');
      title.className = 'ytwl95-t';
      const dur = row.duration ? ` · ${row.duration}` : '';
      title.textContent = (row.title || row.error || '(unknown)') + dur;
      title.title = (row.title || '') + dur;

      const act = document.createElement('span');
      act.className = 'ytwl95-act ' + (row.action || '');
      act.textContent = actionLabel(row.action || '');

      const del = document.createElement('button');
      del.className = 'ytwl95-del';
      del.textContent = 'Delete';
      del.disabled = row.action === 'deleted' || row.action === 'card-not-found';
      del.onclick = () => deleteSingle(row.card, row, del);

      el.append(pct, title, act, del);
      listEl.appendChild(el);
    }
  }

  // YouTube 启用了 Trusted Types，innerHTML 赋值会被拦截。
  // 全部改用 DOM API 构建节点。
  function mk(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else el.setAttribute(k, v);
      }
    }
    for (const c of children) {
      if (c == null) continue;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
  }

  function buildPanel() {
    panel = mk('div', { id: 'ytwl95-panel' });

    const head = mk('div', { id: 'ytwl95-head' },
      mk('span', { id: 'ytwl95-title', text: `Watch Later · ≥${CFG.threshold}% cleaner` }),
      mk('button', { id: 'ytwl95-hide', title: 'hide', text: '✕' })
    );

    statusEl = mk('div', { id: 'ytwl95-status', text: 'Ready · dry-run' });
    statsEl = mk('div', { id: 'ytwl95-stats', text: 'not scanned yet' });

    const actions = mk('div', { id: 'ytwl95-actions' },
      mk('button', { 'data-act': 'scan', text: '1. Scan (dry run)' }),
      mk('button', { 'data-act': 'delete', text: `2. Delete ≥${CFG.threshold}%` }),
      mk('button', { 'data-act': 'stop', text: 'Stop' }),
      mk('button', { 'data-act': 'copy', text: 'Copy' }),
      mk('button', { 'data-act': 'inline', text: 'Inline: on' }),
      mk('button', { 'data-act': 'debug', text: 'Debug' })
    );

    listEl = mk('div', { id: 'ytwl95-list' });

    const note = mk('div', {
      id: 'ytwl95-note',
      text: '点每行的 Delete 逐条删。无进度条 = 未看过或已完成，批量不删，手动可删。',
    });

    panel.append(head, statusEl, statsEl, actions, listEl, note);

    const style = document.createElement('style');
    style.textContent = `
      #ytwl95-panel{position:fixed;right:16px;bottom:16px;width:380px;max-width:calc(100vw - 32px);
        z-index:2147483647;background:#1c1c1c;color:#eee;border:1px solid #444;border-radius:10px;
        font:12px/1.5 system-ui,sans-serif;padding:10px;box-shadow:0 4px 20px rgba(0,0,0,.5)}
      #ytwl95-head{display:flex;justify-content:space-between;align-items:center;font-weight:600;margin-bottom:6px}
      #ytwl95-hide{background:none;border:0;color:#aaa;cursor:pointer;font-size:14px}
      #ytwl95-status{color:#9fd;margin-bottom:2px}
      #ytwl95-stats{color:#bbb;margin-bottom:8px;word-break:break-word}
      #ytwl95-actions{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
      #ytwl95-actions button{background:#333;color:#eee;border:1px solid #555;border-radius:6px;
        padding:5px 8px;font-size:12px;cursor:pointer}
      #ytwl95-actions button:hover:not(:disabled){background:#444}
      #ytwl95-actions button:disabled{opacity:.45;cursor:default}
      #ytwl95-actions button[data-act=delete]{border-color:#a33;color:#fbb}
      #ytwl95-list{max-height:42vh;overflow:auto;border-top:1px solid #333;padding-top:6px}
      #ytwl95-list:empty{display:none}
      .ytwl95-row{display:flex;align-items:center;gap:6px;padding:3px 2px;border-bottom:1px solid #2a2a2a}
      .ytwl95-pct{flex:0 0 42px;text-align:right;color:#888;font-variant-numeric:tabular-nums}
      .ytwl95-pct.hot{color:#f66;font-weight:600}
      .ytwl95-t{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#ccc}
      .ytwl95-act{flex:0 0 auto;color:#777;font-size:11px}
      .ytwl95-act.deleted{color:#6d6}
      .ytwl95-del{flex:0 0 auto;background:#3a1f1f;color:#f99;border:1px solid #833;border-radius:5px;
        padding:2px 6px;font-size:11px;cursor:pointer}
      .ytwl95-del:hover:not(:disabled){background:#522}
      .ytwl95-del:disabled{opacity:.35;cursor:default}
      #ytwl95-note{color:#888;margin-top:6px;font-size:11px}
      .ytwl95-cardbtn{position:absolute;top:8px;right:8px;z-index:9999;cursor:pointer;
        background:#333;color:#ddd;border:1px solid #666;border-radius:6px;padding:2px 6px;
        font-size:11px;font-family:system-ui,sans-serif}
      .ytwl95-cardbtn:hover{background:#444}
      .ytwl95-cardbtn.hot{background:#4a1f1f;border-color:#a33;color:#fbb}
      .ytwl95-cardbtn.hot:hover{background:#652525}
      #ytwl95-reopen{position:fixed;right:16px;bottom:16px;z-index:2147483647;
        width:44px;height:44px;border-radius:50%;background:#1c1c1c;color:#9fd;
        border:1px solid #555;font:600 13px system-ui,sans-serif;cursor:pointer}
    `;
    document.head.appendChild(style);
    document.body.appendChild(panel);

    panel.querySelector('#ytwl95-hide').onclick = () => {
      // 最小化成右下角小圆钮，而不是彻底移除，避免"入口消失"
      panel.style.display = 'none';
      if (!document.getElementById('ytwl95-reopen')) {
        const pill = document.createElement('button');
        pill.id = 'ytwl95-reopen';
        pill.textContent = 'WL';
        pill.title = '打开 Watch Later Cleaner';
        pill.onclick = () => {
          panel.style.display = '';
          pill.remove();
        };
        document.body.appendChild(pill);
      }
    };
    panel.querySelector('[data-act=scan]').onclick = () => {
      CFG.dryRun = true;
      run({ deleteMode: false });
    };
    panel.querySelector('[data-act=delete]').onclick = () => {
      const ok = confirm(
        `删除所有观看进度 ≥ ${CFG.threshold}% 的视频？\n` +
          `批量删除无法整体撤销。选取消可改用每行的 Delete 逐条删。`
      );
      if (!ok) return;
      CFG.dryRun = false;
      run({ deleteMode: true });
    };
    panel.querySelector('[data-act=stop]').onclick = () => {
      state.stopFlag = true;
      statusEl.textContent = 'Stopping…';
    };
    const inlineBtn = panel.querySelector('[data-act=inline]');
    inlineBtn.onclick = () => {
      inlineOn = !inlineOn;
      inlineBtn.textContent = 'Inline: ' + (inlineOn ? 'on' : 'off');
      if (inlineOn) decorateCards();
      else undecorateCards();
    };
    panel.querySelector('[data-act=debug]').onclick = () => {
      const cards = getCards();
      console.log('[yt-wl-cleaner] cards: %d', cards.length);
      cards.slice(0, 8).forEach((c, i) => {
        const ov = c.querySelector('ytd-thumbnail-overlay-resume-playback-renderer');
        console.log(
          `#${i} pct=${readWatchedPercent(c)} videoId=${cardInfo(c).videoId}`,
          '\n  overlay:', ov ? ov.outerHTML.slice(0, 1200) : 'NONE',
          '\n  html:', c.innerHTML.slice(0, 300)
        );
      });
      statusEl.textContent = 'Overlay HTML dumped to console';
    };
    panel.querySelector('[data-act=copy]').onclick = async () => {
      const text = state.rows
        .map((r) => `${r.action}\t${r.pct === null ? '—' : r.pct}%\t${r.duration}\t${r.title}`)
        .join('\n');
      try {
        await navigator.clipboard.writeText(text);
        statusEl.textContent = `Copied ${state.rows.length} rows`;
      } catch (_) {
        statusEl.textContent = 'Clipboard blocked (check console)';
        console.log(text);
      }
    };
  }

  /* ---------------- boot ---------------- */

  // 用 URLSearchParams 判断，避免正则漏掉参数顺序变化
  function isWatchLater() {
    if (location.pathname !== '/playlist') return false;
    try {
      return new URLSearchParams(location.search).get('list') === 'WL';
    } catch (_) {
      return false;
    }
  }

  let started = false;

  async function boot() {
    if (started || !isWatchLater()) return;
    started = true;

    // 先挂面板再等卡片：入口一定可见，加载状态也能看到
    buildPanel();
    window.__ytwl = { buildPanel, run, decorateCards, state, CFG };
    console.log(
      '%c[yt-wl-cleaner] panel ready → 页面右下角',
      'color:#9fd;font-weight:bold;font-size:13px'
    );

    const ok = await waitFor(() => getCards().length > 0, 60000, 500);
    if (!ok) {
      statusEl.textContent = '未找到视频卡片：确认本页是 Watch Later 且有内容';
      console.warn('[yt-wl-cleaner] playlist items not found');
    } else if (inlineOn) {
      decorateCards();
    }

    // SPA 导航：Watch Later 是软导航，监听卡片变化补挂按钮
    const rehook = () => {
      clearTimeout(rehook._t);
      rehook._t = setTimeout(() => {
        if (inlineOn && !state.running) decorateCards();
      }, 400);
    };
    try {
      const listRoot =
        document.querySelector('ytd-playlist-video-list-renderer, #contents') || document.body;
      new MutationObserver(rehook).observe(listRoot, { childList: true, subtree: true });
    } catch (_) {}

    console.log('[yt-wl-cleaner] ready. threshold=%d dryRun=%s', CFG.threshold, CFG.dryRun);
  }

  // YouTube 是 SPA：从首页点进 Watch Later 不会重新加载页面，
  // 脚本只在首次进入时注入一次，所以要在软导航结束后再尝试启动。
  document.addEventListener('yt-navigate-finish', () => {
    if (isWatchLater()) boot();
  });

  if (isWatchLater()) {
    boot();
  } else {
    console.log('[yt-wl-cleaner] injected; waiting for Watch Later page →', location.href);
  }
})();
