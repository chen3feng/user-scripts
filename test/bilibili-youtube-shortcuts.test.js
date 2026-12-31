import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = path.resolve(__dirname, '..', 'scripts', 'bilibili-youtube-shortcuts.user.js');
const scriptCode = fs.readFileSync(scriptPath, 'utf8');

const HTML = `<!doctype html>
<html>
  <body>
    <div class="center-search-container">
      <input class="nav-search-input" />
    </div>
    <div class="bpx-player-ctrl-subtitle-close-switch bpx-state-active"></div>
    <div class="bpx-player-ctrl-subtitle-major-content">
      <div class="bpx-player-ctrl-subtitle-language-item"></div>
    </div>
    <video></video>
  </body>
</html>`;

function createPlayer(window) {
  const state = {
    time: 30,
    duration: 100,
    paused: false,
    rate: 1,
    main: 0,
    side: null,
  };
  const calls = [];
  const player = {
    getCurrentTime: () => state.time,
    getDuration: () => state.duration,
    seek: (t) => {
      calls.push(['seek', t]);
      state.time = t;
      return Promise.resolve();
    },
    play: () => {
      calls.push(['play']);
      state.paused = false;
      return Promise.resolve();
    },
    pause: () => {
      calls.push(['pause']);
      state.paused = true;
    },
    isPaused: () => state.paused,
    setPlaybackRate: (rate) => {
      calls.push(['setPlaybackRate', rate]);
      state.rate = rate;
    },
    getPlaybackRate: () => state.rate,
    requestStatue: (kind) => {
      calls.push(['requestStatue', kind]);
      state.main = kind;
      return Promise.resolve();
    },
    getStates: () => ({ mainScreen: state.main, sideScreen: state.side }),
    next: () => {
      calls.push(['next']);
      return Promise.resolve();
    },
    prev: () => {
      calls.push(['prev']);
      return Promise.resolve();
    },
    mediaElement: () => window.document.querySelector('video'),
  };
  return { player, state, calls };
}

function setup() {
  const dom = new JSDOM(HTML, {
    runScripts: 'outside-only',
    url: 'https://www.bilibili.com/video/BV1test',
  });
  const { window } = dom;
  const mock = createPlayer(window);
  window.player = mock.player;

  const closeSwitch = window.document.querySelector('.bpx-player-ctrl-subtitle-close-switch');
  const languageItem = window.document.querySelector('.bpx-player-ctrl-subtitle-language-item');
  const clicks = { close: 0, language: 0 };
  closeSwitch.addEventListener('click', () => {
    clicks.close += 1;
    closeSwitch.classList.add('bpx-state-active');
  });
  languageItem.addEventListener('click', () => {
    clicks.language += 1;
    closeSwitch.classList.remove('bpx-state-active');
  });

  window.eval(scriptCode);
  return { dom, window, ...mock, closeSwitch, languageItem, clicks };
}

function press(window, code, options = {}) {
  const event = new window.KeyboardEvent('keydown', {
    code,
    key: options.key || '',
    shiftKey: Boolean(options.shiftKey),
    ctrlKey: Boolean(options.ctrlKey),
    metaKey: Boolean(options.metaKey),
    altKey: Boolean(options.altKey),
    bubbles: true,
    cancelable: true,
  });
  const target = options.target || window.document.body;
  target.dispatchEvent(event);
  return event;
}

test('K toggles play/pause', () => {
  const { window, state, calls } = setup();
  assert.equal(state.paused, false);

  press(window, 'KeyK', { key: 'k' });
  assert.equal(state.paused, true);
  assert.deepEqual(calls, [['pause']]);

  press(window, 'KeyK', { key: 'k' });
  assert.equal(state.paused, false);
  assert.deepEqual(calls, [['pause'], ['play']]);
});

test('J and L seek by 10 seconds', () => {
  const { window, calls } = setup();

  press(window, 'KeyJ', { key: 'j' });
  press(window, 'KeyL', { key: 'l' });

  assert.deepEqual(calls, [
    ['seek', 20],
    ['seek', 30],
  ]);
});

test('number keys seek to percentage and override Bilibili 1-4 vote keys', () => {
  const { window, calls } = setup();

  press(window, 'Digit5', { key: '5' });
  press(window, 'Digit0', { key: '0' });
  press(window, 'Digit1', { key: '1' });

  assert.deepEqual(calls, [
    ['seek', 50],
    ['seek', 0],
    ['seek', 10],
  ]);
});

test('Shift+. and Shift+, change playback rate', () => {
  const { window, state } = setup();

  press(window, 'Period', { key: '>', shiftKey: true });
  assert.equal(state.rate, 1.25);

  press(window, 'Period', { key: '>', shiftKey: true });
  assert.equal(state.rate, 1.5);

  press(window, 'Comma', { key: '<', shiftKey: true });
  assert.equal(state.rate, 1.25);
});

test('T toggles wide screen and I toggles mini player', () => {
  const { window, calls } = setup();

  press(window, 'KeyT', { key: 't' });
  press(window, 'KeyT', { key: 't' });
  press(window, 'KeyI', { key: 'i' });
  press(window, 'KeyI', { key: 'i' });

  assert.deepEqual(calls, [
    ['requestStatue', 1],
    ['requestStatue', 0],
    ['requestStatue', 3],
    ['requestStatue', 0],
  ]);
});

test('C toggles subtitles on and off', () => {
  const { window, closeSwitch, clicks } = setup();
  assert.ok(closeSwitch.classList.contains('bpx-state-active'));

  press(window, 'KeyC', { key: 'c' });
  assert.equal(clicks.language, 1);
  assert.equal(clicks.close, 0);
  assert.equal(closeSwitch.classList.contains('bpx-state-active'), false);

  press(window, 'KeyC', { key: 'c' });
  assert.equal(clicks.language, 1);
  assert.equal(clicks.close, 1);
  assert.equal(closeSwitch.classList.contains('bpx-state-active'), true);
});

test('comma and period step one frame while paused', () => {
  const { window, state, calls } = setup();
  state.paused = true;

  press(window, 'Period', { key: '.' });
  press(window, 'Comma', { key: ',' });

  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], 'seek');
  assert.ok(Math.abs(calls[0][1] - (30 + 1 / 30)) < 1e-9);
  assert.ok(Math.abs(calls[1][1] - 30) < 1e-9);
});

test('Home and End seek to start and end', () => {
  const { window, calls } = setup();

  press(window, 'Home', { key: 'Home' });
  press(window, 'End', { key: 'End' });

  assert.deepEqual(calls, [
    ['seek', 0],
    ['seek', 99.9],
  ]);
});

test('slash focuses Bilibili search input', () => {
  const { window } = setup();
  const input = window.document.querySelector('.nav-search-input');

  const event = press(window, 'Slash', { key: '/' });

  assert.equal(window.document.activeElement, input);
  assert.equal(event.defaultPrevented, true);
});

test('shortcuts are ignored while typing in an input', () => {
  const { window, state, calls } = setup();
  const input = window.document.querySelector('.nav-search-input');
  input.focus();

  press(window, 'KeyK', { key: 'k', target: input });

  assert.equal(state.paused, false);
  assert.deepEqual(calls, []);
});

test('Shift+N and Shift+P call next/prev', () => {
  const { window, calls } = setup();

  press(window, 'KeyN', { key: 'N', shiftKey: true });
  press(window, 'KeyP', { key: 'P', shiftKey: true });

  assert.deepEqual(calls, [['next'], ['prev']]);
});

test('Bilibili native keys are left alone', () => {
  const { window, calls } = setup();

  const space = press(window, 'Space', { key: ' ' });
  const shiftOne = press(window, 'Digit1', { key: '!', shiftKey: true });

  assert.equal(space.defaultPrevented, false);
  assert.equal(shiftOne.defaultPrevented, false);
  assert.deepEqual(calls, []);
});

test('modified shortcuts are ignored', () => {
  const { window, state, calls } = setup();

  press(window, 'KeyK', { key: 'k', ctrlKey: true });
  press(window, 'KeyK', { key: 'k', metaKey: true });
  press(window, 'KeyK', { key: 'k', altKey: true });

  assert.equal(state.paused, false);
  assert.deepEqual(calls, []);
});
