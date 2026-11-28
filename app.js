'use strict';

// --- 遊戲設定與外部資源路徑 ---
const AD_URL = 'https://uplcm.com/4/12128613';
const FONT_STACK = '"Helvetica Neue", Arial, "PingFang TC", "微軟正黑體", "Microsoft JhengHei", "Noto Sans TC", sans-serif';
const OFFICIAL_FONT = '"BiauKai", "DFKai-sb", "Noto Serif TC", "PMingLiU", serif';
const COMPANY_NAME = '永不下班實業股份有限公司';

const AVATAR_URLS = {
  1: 'assets/avatars/boss-1.webp',
  2: 'assets/avatars/boss-2.webp',
  3: 'assets/avatars/boss-3.webp',
  4: 'assets/avatars/boss-4.webp',
  5: 'assets/avatars/boss-5.webp'
};
const TEMPLATE_URLS = {
  promo: 'assets/templates/promotion.webp',
  fire: 'assets/templates/termination.webp'
};

document.getElementById('company-line').textContent = COMPANY_NAME;

// --- 全局狀態 ---
let playerName = '無名社畜';
let playerAvatarStyle = 'rookie';
let currentLevel = 1;
let currentQuestionIndex = 0;
let totalScore = 0;
let hp = 3;
let prevHp = 3;
let levelStartScore = 0;
let isDead = false;
let internUsed = false;
let reviveUsed = false;
let answered = false;
let currentQ = null;
let lastReason = '';
let lastMemeType = '';
let audioCtx = null;
let currentQuestions = [];
let ringInterval = null;
let callTickTimer = null;
let hiddenOpts = [];
let resumeHidden = null;
let usedEvents = [];
let eventsThisLevel = 0;
let lastEventAt = -9;
let templatesPrefetched = false;
let bonusSeconds = 0;

const cloneObj = (obj) => (typeof structuredClone === 'function' ? structuredClone(obj) : JSON.parse(JSON.stringify(obj)));

// --- DOM 元素綁定 ---
const chatHeader = document.querySelector('.chat-title');
const chatWindow = document.getElementById('chat-window');
const optionsArea = document.getElementById('options-area');
const timerProgress = document.getElementById('timer-progress');
const hpDisplay = document.getElementById('hp-display');
const hpSr = document.getElementById('hp-sr');
const scoreDisplay = document.getElementById('score-display');
const progressDisplay = document.getElementById('progress-display');
const container = document.getElementById('game-container');
const btnIntern = document.getElementById('btn-intern');
const btnSound = document.getElementById('btn-sound');
const comboBadge = document.getElementById('combo-badge');

// --- 時鐘同步系統 (進入遊戲後停止以節省資源) ---
function updateClock() {
  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const timeElem = document.getElementById('lock-time');
  const statusElem = document.getElementById('status-bar-time');
  if (timeElem) timeElem.textContent = timeStr;
  if (statusElem) statusElem.textContent = timeStr;

  const days = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const dateElem = document.getElementById('lock-date');
  if (dateElem) dateElem.textContent = `${now.getMonth() + 1}月${now.getDate()}日 ${days[now.getDay()]}`;
}
updateClock();
let clockTimer = setInterval(updateClock, 1000);
function stopClock() {
  if (clockTimer) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
}

// --- 閒置預載結算範本圖 ---
function prefetchTemplates() {
  if (templatesPrefetched) return;
  templatesPrefetched = true;
  const run = () => {
    Object.values(TEMPLATE_URLS).forEach((src) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    });
  };
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
}

// --- 音效系統引擎 (Web Audio 合成) ---
const AUDIO_FILES = { ring: '', message: '', send: '', hangup: '' };
const samples = {};
let master = null;
let soundOn = true;

function setSound(on) {
  soundOn = on;
  if (master) master.gain.value = on ? 0.9 : 0;
  if (btnSound) {
    btnSound.textContent = on ? '🔊' : '🔇';
    btnSound.setAttribute('aria-pressed', String(!on));
    btnSound.setAttribute('aria-label', on ? '關閉音效' : '開啟音效');
  }
}

function initAudio() {
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioCtx = new AudioCtx();
    master = audioCtx.createGain();
    master.gain.value = soundOn ? 0.9 : 0;
    const comp = audioCtx.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(audioCtx.destination);
    Object.entries(AUDIO_FILES).forEach(([k, u]) => {
      if (u) fetch(u).then((r) => r.arrayBuffer()).then((b) => audioCtx.decodeAudioData(b)).then((buf) => { samples[k] = buf; }).catch(() => {});
    });
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function playSample(k) {
  if (!audioCtx || !samples[k]) return false;
  const s = audioCtx.createBufferSource();
  s.buffer = samples[k];
  s.connect(master);
  s.start();
  return true;
}

function bell(freq, t = 0, dur = 0.5, vol = 0.18, type = 'sine') {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + t;
  [[1, 1], [2.01, 0.35], [3.5, 0.12]].forEach(([m, v]) => {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.value = freq * m;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol * v, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur / (m > 1 ? m * 0.6 : 1));
    o.connect(g);
    g.connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  });
}

function blip(f1, f2, dur, vol, type = 'sine', t = 0) {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + t;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f1, t0);
  o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function playLineRingtone() {
  if (!audioCtx) return;
  if (navigator.vibrate) navigator.vibrate([400, 200, 400]);
  if (playSample('ring')) return;
  const phrase = [1318.5, 1568, 1318.5, 1568, 1760, 1568, 1318.5, 1046.5];
  [0, 1.3].forEach((off) => phrase.forEach((f, i) => bell(f, off + i * 0.15, i === 7 ? 0.6 : 0.22, 0.17)));
}

const sfx = {
  message: () => { if (playSample('message')) return; bell(1318.5, 0, 0.3, 0.2); bell(1760, 0.1, 0.5, 0.2); },
  send: () => { if (playSample('send')) return; blip(520, 900, 0.07, 0.12); },
  connect: () => { blip(700, 1100, 0.1, 0.12); bell(1568, 0.1, 0.3, 0.12); },
  hangup: () => { if (playSample('hangup')) return; blip(560, 560, 0.14, 0.12); blip(380, 380, 0.22, 0.12, 'sine', 0.2); },
  correct: () => { bell(1046.5, 0, 0.2, 0.15); bell(1568, 0.09, 0.35, 0.15); },
  wrong: () => { blip(190, 80, 0.4, 0.22, 'sawtooth'); blip(140, 60, 0.4, 0.15, 'square', 0.1); },
  tick: (s) => blip(1300, 1000, 0.05, 0.03 + (4 - s) * 0.015, 'square'),
  type: () => blip(850, 950, 0.025, 0.02, 'sine'),
  slam: () => { blip(110, 32, 0.22, 0.42, 'triangle'); blip(260, 70, 0.08, 0.2, 'sawtooth'); },
  death: () => { blip(420, 45, 0.9, 0.22, 'sawtooth'); },
  stamp: () => { blip(140, 40, 0.3, 0.4); blip(900, 200, 0.08, 0.15, 'square'); },
  levelUp: () => [1046.5, 1318.5, 1568, 2093].forEach((f, i) => bell(f, i * 0.11, 0.5, 0.16))
};

// --- 背景配樂 ---
const bgm = { timer: null, paused: false, urgent: false, next: 0, step: 0, level: 1, out: null, hatBuf: null };

function bgmNote(f, t, dur, vol, type) {
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(bgm.out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function bgmHat(t) {
  if (!bgm.hatBuf) {
    const n = Math.floor(audioCtx.sampleRate * 0.03);
    const b = audioCtx.createBuffer(1, n, audioCtx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    bgm.hatBuf = b;
  }
  const s = audioCtx.createBufferSource();
  const f = audioCtx.createBiquadFilter();
  const g = audioCtx.createGain();
  f.type = 'highpass';
  f.frequency.value = 7000;
  g.gain.value = 0.05;
  s.buffer = bgm.hatBuf;
  s.connect(f);
  f.connect(g);
  g.connect(bgm.out);
  s.start(t);
}

function bgmTick() {
  if (!audioCtx || !bgm.out) return;
  const bpm = 92 + bgm.level * 6 + (bgm.urgent ? 22 : 0);
  const sp = 60 / bpm / 2;
  const root = [110, 123.47, 130.81, 98, 82.41][bgm.level - 1];
  const bass = [0, null, 0, null, 3, null, 5, null, 0, null, 0, null, 7, null, 5, 3];
  while (bgm.next < audioCtx.currentTime + 0.2) {
    const s = bgm.step % 16;
    const t = bgm.next;
    const n = bass[s];
    if (n !== null) bgmNote(root * 2 ** (n / 12), t, sp * 1.6, 0.16, 'triangle');
    if (s % 8 === 0) [0, 3, 7].forEach((k) => bgmNote(root * 4 * 2 ** (k / 12), t, sp * 7.5, 0.035, 'sine'));
    if (s % 2 === 1) bgmHat(t);
    if (s % 4 === 2) bgmNote(root * 8 * 2 ** ([0, 3, 7, 10][(s >> 2) % 4] / 12), t, sp * 1.2, 0.03, 'sine');
    bgm.next += sp;
    bgm.step++;
  }
}

function startBGM(level) {
  if (!audioCtx) return;
  stopBGM(true);
  bgm.level = level;
  bgm.step = 0;
  bgm.paused = false;
  bgm.next = audioCtx.currentTime + 0.1;
  bgm.out = audioCtx.createGain();
  bgm.out.gain.setValueAtTime(0.0001, audioCtx.currentTime);
  bgm.out.gain.exponentialRampToValueAtTime(0.35, audioCtx.currentTime + 1.5);
  bgm.out.connect(master);
  bgm.timer = setInterval(bgmTick, 50);
}

function stopBGM(now) {
  bgm.paused = false;
  if (!bgm.timer) return;
  clearInterval(bgm.timer);
  bgm.timer = null;
  const o = bgm.out;
  if (!o || !audioCtx) return;
  const t = audioCtx.currentTime;
  o.gain.cancelScheduledValues(t);
  o.gain.setValueAtTime(Math.max(o.gain.value, 0.0001), t);
  o.gain.exponentialRampToValueAtTime(0.0001, t + (now ? 0.05 : 0.8));
  setTimeout(() => o.disconnect(), 1000);
}

// --- 向量頭貼備援與 DOM 建立 (無 innerHTML 拼接) ---
function avatarVectorString(lv) {
  const P = {
    1: { bg: '#ff8a65', skin: '#f6c9a0', hair: '#2b2b2b', suit: '#4a5a78', tie: '#d32f2f' },
    2: { bg: '#9575cd', skin: '#f1c19b', hair: '#4e342e', suit: '#37474f', tie: '#1565c0' },
    3: { bg: '#4db6ac', skin: '#efbf98', hair: '#9e9e9e', suit: '#263238', tie: '#f9a825' },
    4: { bg: '#ffd54f', skin: '#f3c9a5', hair: '#212121', suit: '#1a237e', tie: '#ec407a' },
    5: { bg: '#c9a227', skin: '#e8b88f', hair: '#eeeeee', suit: '#3e2723', tie: '#b71c1c' }
  }[lv];
  const eyes = '<circle cx="41" cy="48" r="2.6" fill="#222"/><circle cx="59" cy="48" r="2.6" fill="#222"/>';
  const F = {
    1: `<path d="M29 42q-2-22 21-22t21 22q-8-10-21-10t-21 10z" fill="${P.hair}"/>${eyes}<path d="M34 39l12 5M66 39l-12 5" stroke="#222" stroke-width="3" stroke-linecap="round"/><ellipse cx="50" cy="62" rx="7" ry="5" fill="#7b1e1e"/><path d="M30 32q3 6 0 8q-3-2 0-8z" fill="#4fc3f7"/><path d="M74 20l6 6m0-6l-6 6" stroke="#e53935" stroke-width="3" stroke-linecap="round"/>`,
    2: `<path d="M30 44q-3-24 22-24q18 0 18 22q-6-12-26-12q-10 0-14 14z" fill="${P.hair}"/><path d="M35 47h11M54 47h11" stroke="#222" stroke-width="3" stroke-linecap="round"/><path d="M52 40q6-4 12 0" stroke="#222" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M42 62q8 5 16-2" stroke="#7b3f2a" stroke-width="2.5" fill="none" stroke-linecap="round"/><g transform="translate(72 74)"><circle r="14" fill="#212121"/><path d="M-9 -1h18a9 8 0 0 1 -18 0z" fill="#bdbdbd"/><rect x="9" y="-3" width="8" height="2.5" fill="#bdbdbd"/></g>`,
    3: `<path d="M32 38q18-14 36 0q-18-5-36 0z" fill="${P.hair}"/><circle cx="41" cy="48" r="8.5" fill="#fff" fill-opacity=".7" stroke="#222" stroke-width="2.5"/><circle cx="59" cy="48" r="8.5" fill="#fff" fill-opacity=".7" stroke="#222" stroke-width="2.5"/><path d="M49.5 48h1" stroke="#222" stroke-width="2.5"/><text x="41" y="52" font-size="11" font-weight="700" text-anchor="middle" fill="#2e7d32">$</text><text x="59" y="52" font-size="11" font-weight="700" text-anchor="middle" fill="#2e7d32">$</text><path d="M43 64h14" stroke="#7b3f2a" stroke-width="2.5" stroke-linecap="round"/>`,
    4: `<path d="M29 42q-4-26 22-26q22 0 20 26q-8-14-21-14q-14 0-21 14z" fill="${P.hair}"/><path d="M31 43h38v7q0 7-8 7q-7 0-9-7h-4q-2 7-9 7q-8 0-8-7z" fill="#111"/><path d="M35 46l6-2" stroke="#fff" stroke-opacity=".5" stroke-width="2" stroke-linecap="round"/><path d="M38 62q12 12 24 0z" fill="#fff" stroke="#333" stroke-width="2" stroke-linejoin="round"/><g transform="translate(72 74)"><circle r="13" fill="#e8b25c" stroke="#a9742b" stroke-width="2"/><path d="M0 0L9 -9M0 0L-10 -7M0 0L2 12" stroke="#a9742b" stroke-width="1.5"/></g>`,
    5: `<path d="M30 44q-4-26 20-26t20 26q-4-8-8-12q-12-6-24 0q-4 4-8 12z" fill="${P.hair}" stroke="#cfcfcf"/><circle cx="30" cy="40" r="5" fill="${P.hair}" stroke="#cfcfcf"/><circle cx="70" cy="40" r="5" fill="${P.hair}" stroke="#cfcfcf"/><path d="M35 42q6-4 12 0M53 42q6-4 12 0" stroke="#bbb" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="41" cy="48" r="2.4" fill="#222"/><circle cx="59" cy="48" r="2.4" fill="#222"/><circle cx="59" cy="48" r="8" fill="none" stroke="#d4af37" stroke-width="2"/><path d="M66 53q6 10 4 22" stroke="#d4af37" stroke-width="1.5" fill="none"/><path d="M38 60q6-5 12 0q6-5 12 0q-2 7-12 5q-10 2-12-5z" fill="#eee" stroke="#bbb"/>`
  }[lv];
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="${P.bg}"/><path d="M10 100q4-27 40-27t40 27z" fill="${P.suit}"/><path d="M40 75l10 14 10-14z" fill="#fff"/><path d="M47 80h6l3 17h-12z" fill="${P.tie}"/><circle cx="30" cy="49" r="4" fill="${P.skin}"/><circle cx="70" cy="49" r="4" fill="${P.skin}"/><ellipse cx="50" cy="47" rx="20" ry="23" fill="${P.skin}"/>${F}</svg>`;
}

function createBossAvatarElement(lv, eager = false) {
  const wrap = document.createElement('div');
  wrap.className = 'avatar';
  const url = AVATAR_URLS[lv];
  if (url) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.width = 40;
    img.height = 40;
    img.decoding = 'async';
    if (eager) img.fetchPriority = 'high';
    img.addEventListener('error', () => {
      wrap.replaceChildren();
      const doc = new DOMParser().parseFromString(avatarVectorString(lv), 'image/svg+xml');
      wrap.appendChild(document.importNode(doc.documentElement, true));
    }, { once: true });
    wrap.appendChild(img);
  } else {
    const doc = new DOMParser().parseFromString(avatarVectorString(lv), 'image/svg+xml');
    wrap.appendChild(document.importNode(doc.documentElement, true));
  }
  return wrap;
}

function createPlayerAvatarElement() {
  const wrap = document.createElement('div');
  wrap.className = 'avatar';
  const palette = {
    rookie: { bg: '#06c755', badge: '' },
    glasses: { bg: '#007aff', badge: '👓' },
    panda: { bg: '#5856d6', badge: '☕' }
  }[playerAvatarStyle] || { bg: '#06c755', badge: '' };
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  const circle = document.createElementNS(svgNS, 'circle');
  circle.setAttribute('cx', '50');
  circle.setAttribute('cy', '50');
  circle.setAttribute('r', '50');
  circle.setAttribute('fill', palette.bg);
  const text = document.createElementNS(svgNS, 'text');
  text.setAttribute('x', '50');
  text.setAttribute('y', palette.badge ? '56' : '68');
  text.setAttribute('font-size', palette.badge ? '40' : '50');
  text.setAttribute('font-weight', '700');
  text.setAttribute('text-anchor', 'middle');
  text.setAttribute('fill', '#fff');
  text.textContent = [...playerName][0] || '社';
  svg.append(circle, text);
  if (palette.badge) {
    const b = document.createElementNS(svgNS, 'text');
    b.setAttribute('x', '50');
    b.setAttribute('y', '84');
    b.setAttribute('font-size', '24');
    b.setAttribute('text-anchor', 'middle');
    b.textContent = palette.badge;
    svg.appendChild(b);
  }
  wrap.appendChild(svg);
  return wrap;
}

const nowStr = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function scrollChatToBottom() {
  requestAnimationFrame(() => {
    chatWindow.scrollTop = chatWindow.scrollHeight;
  });
}

function setHeaderStatus(text, dotColor = '#248a3d') {
  chatHeader.replaceChildren();
  const dot = el('span', 'online-dot');
  dot.style.backgroundColor = dotColor;
  chatHeader.append(dot, document.createTextNode(text));
}

// --- URL 參數解析 (社群挑戰) ---
function checkChallenge() {
  const params = new URLSearchParams(window.location.search);
  const challenger = params.get('boss');
  const score = params.get('score');
  if (challenger && score) {
    const banner = document.getElementById('challenge-banner');
    banner.style.display = 'block';
    banner.textContent = `🔥 挑戰 ${challenger} 的紀錄：撐過 ${score} 題！`;
  }
}

function shuffleArray(array) {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

// --- 遊戲流程：來電與開局 ---
function triggerIncomingCall() {
  const nameInput = document.getElementById('player-name').value.trim();
  if (nameInput) playerName = nameInput;

  stopClock();
  initAudio();
  clearSave();
  checkChallenge();
  prefetchTemplates();
  document.getElementById('start-screen').style.display = 'none';
  document.querySelector('.iphone-status-bar').style.display = 'none';

  currentLevel = 1;
  totalScore = 0;
  runStats = freshStats();
  usedEvents = [];
  showIncomingCall();
}

function showIncomingCall() {
  stopBGM();
  const callScreen = document.getElementById('call-screen');
  const callStatus = document.getElementById('call-status');
  const callActions = document.getElementById('call-actions');
  const callSubtitle = document.getElementById('call-subtitle');
  const callerName = document.getElementById('caller-name');
  const callerAvatar = document.getElementById('caller-avatar');

  const levelData = gameData.levels[currentLevel];
  callerName.textContent = levelData.bossName;
  callerAvatar.replaceChildren();
  const avNode = createBossAvatarElement(currentLevel, true);
  while (avNode.firstChild) callerAvatar.appendChild(avNode.firstChild);
  const callBg = document.getElementById('call-bg');
  if (callBg && AVATAR_URLS[currentLevel]) callBg.style.backgroundImage = `url('${AVATAR_URLS[currentLevel]}')`;

  callScreen.style.display = 'flex';
  callStatus.textContent = 'LINE 語音通話...';
  callActions.style.display = 'flex';
  callSubtitle.style.opacity = '0';

  if (ringInterval) clearInterval(ringInterval);
  ringInterval = setInterval(playLineRingtone, 3200);
  playLineRingtone();
}

function declineCall() {
  clearInterval(ringInterval);
  document.getElementById('call-status').textContent = '通話已結束';
  sfx.hangup();
  if (navigator.vibrate) navigator.vibrate(0);
  document.getElementById('call-actions').style.display = 'none';
  setTimeout(showIncomingCall, 1500);
}

function answerCall() {
  clearInterval(ringInterval);
  if (callTickTimer) clearInterval(callTickTimer);
  sfx.connect();
  if (navigator.vibrate) navigator.vibrate(0);
  const cl = callLines[currentLevel];
  const cs = document.getElementById('call-status');
  cs.textContent = '00:00';
  let csec = 0;
  callTickTimer = setInterval(() => {
    csec++;
    cs.textContent = `00:0${csec}`;
    if (csec >= 2) {
      clearInterval(callTickTimer);
      callTickTimer = null;
    }
  }, 1000);
  document.getElementById('call-actions').style.display = 'none';

  if ('speechSynthesis' in window) {
    const utterance = new SpeechSynthesisUtterance(cl[1]);
    utterance.lang = 'zh-TW';
    utterance.rate = 1.3;
    utterance.pitch = 0.8;
    window.speechSynthesis.speak(utterance);
  }

  const callSubtitle = document.getElementById('call-subtitle');
  callSubtitle.textContent = `「${cl[0]}」`;
  callSubtitle.style.opacity = '1';

  setTimeout(() => {
    document.getElementById('call-screen').style.display = 'none';
    initChatGame();
  }, 2500);
}

function initChatGame() {
  levelStartScore = totalScore;
  levelStartStats = cloneObj(runStats);
  eventsThisLevel = 0;
  lastEventAt = -9;
  currentQuestionIndex = 0;
  hp = 3;
  isDead = false;
  internUsed = false;
  reviveUsed = false;

  const levelData = gameData.levels[currentLevel];
  currentQuestions = pickQuestions(currentLevel, levelData.questions, 15).map((q) => {
    const order = shuffleArray(q.options.map((_, i) => i));
    return { ...q, options: order.map((i) => q.options[i]), correct: order.indexOf(q.correct) };
  });

  updateHP();
  chatWindow.replaceChildren();
  const sysDate = el('div', 'message-system');
  sysDate.appendChild(el('span', '', `${new Date().getMonth() + 1}/${new Date().getDate()}`));
  const sysJoin = el('div', 'message-system');
  sysJoin.style.marginTop = '0';
  sysJoin.appendChild(el('span', '', `${levelData.bossName} 已加入聊天室`));
  chatWindow.append(sysDate, sysJoin);

  playIntro(loadQuestion);
}

function createHeartSvg(on, brk) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  if (brk) svg.classList.add('heart-break');
  const p1 = document.createElementNS(svgNS, 'path');
  p1.setAttribute('d', 'M12 21s-8-5.4-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.6-8 11-8 11z');
  p1.setAttribute('fill', on ? '#ff3b30' : '#8a8a8f');
  svg.appendChild(p1);
  if (!on) {
    const p2 = document.createElementNS(svgNS, 'path');
    p2.setAttribute('d', 'M12 7l-2 4 3 2-2 4');
    p2.setAttribute('stroke', '#fff');
    p2.setAttribute('stroke-width', '1.5');
    p2.setAttribute('fill', 'none');
    svg.appendChild(p2);
  }
  return svg;
}

function updateDangerState(urgent = false) {
  bgm.urgent = urgent;
  const inGame = !isDead && document.getElementById('overlay').style.display !== 'flex';
  container.classList.toggle('danger-pulse', inGame && (hp === 1 || urgent));
}

function updateComboUI() {
  if (!comboBadge) return;
  if (runStats.streak >= 2) {
    comboBadge.classList.add('combo-hot');
    comboBadge.textContent = bonusSeconds > 0
      ? `🔥 ${runStats.streak} 連擊！下題 +${bonusSeconds} 秒`
      : `🔥 連擊 x${runStats.streak}（滿3題 +3秒）`;
  } else {
    comboBadge.classList.remove('combo-hot');
    comboBadge.textContent = '💬 請選擇回覆…';
  }
}

function updateHP() {
  hpDisplay.replaceChildren(
    createHeartSvg(0 < hp, 0 === hp && hp < prevHp),
    createHeartSvg(1 < hp, 1 === hp && hp < prevHp),
    createHeartSvg(2 < hp, 2 === hp && hp < prevHp)
  );
  if (hpSr) hpSr.textContent = `剩餘血量 ${hp} 滴`;
  prevHp = hp;
  updateDangerState(false);

  const qCount = currentQuestions.length || 15;
  const currentQNum = Math.min(currentQuestionIndex + 1, qCount);
  progressDisplay.textContent = `進度: ${currentQNum} / ${qCount}`;
  scoreDisplay.textContent = `生存: ${totalScore} 題`;
}

// --- 成績單 / 稱號 / 錯題複習 ---
const freshStats = () => ({ correct: 0, wrong: 0, timeouts: 0, streak: 0, bestStreak: 0, mistakes: [], killedIk: false, events: 0, eventsWon: 0 });
let runStats = freshStats();
let levelStartStats = freshStats();
let reportInfo = { title: '', sub: '' };

function recordCorrect() {
  runStats.correct++;
  if (++runStats.streak > runStats.bestStreak) runStats.bestStreak = runStats.streak;
  if (runStats.streak > 0 && runStats.streak % 3 === 0) bonusSeconds = 3;
  updateComboUI();
}

function recordMistake(q, yours) {
  runStats.wrong++;
  runStats.streak = 0;
  bonusSeconds = 0;
  updateComboUI();
  if (yours === undefined) runStats.timeouts++;
  if (!runStats.mistakes.some((m) => m.q === q.q)) {
    runStats.mistakes.push({
      lv: currentLevel,
      q: q.q,
      yours: yours === undefined ? '（超時未作答）' : yours,
      right: q.options[q.correct],
      roast: q.memeDeath || ''
    });
  }
}

function pickTitle(type, complete) {
  const s = runStats;
  const lv = currentLevel;
  if (type === '人事命令') {
    if (!complete) return [gameData.levels[lv].playerTitle, `撐過第 ${lv} 關，準備接聽下一通電話。`];
    if (s.wrong === 0) return ['準時下班的傳說', '全程零失誤，連主管都懷疑你偷看答案。'];
    if (s.timeouts >= 3) return ['最後一秒才回覆的人', '每題都壓線交卷，心臟比職位還強。'];
    if (s.bestStreak >= 12) return ['KPI 收割機', '連續答對的氣勢，讓老闆開始擔心你想搶他的位子。'];
    if (s.events >= 3 && s.eventsWon === s.events) return ['EQ 滿分的老油條', '每個突發狀況都應付得漂亮。'];
    return ['職場老油條', '撐過五關，你已經學會什麼時候該裝傻、什麼時候該裝懂。'];
  }
  if (s.killedIk) return ['馬屁沒拍到位的勇者', '有些真話，在主管面前是致命的。'];
  if (s.timeouts >= 2 && s.timeouts * 2 >= s.wrong) return ['已讀不回大師', '不是不會，是來不及回。'];
  if (lv === 1) return ['試用期都撐不過的新人', '第一關就被送走，組長流下惋惜的眼淚。'];
  if (lv >= 4) return ['差一點就升官的鬥士', '離頂端只差一步，公司永遠欠你一個職位。'];
  return ['被奪命連環 Call 擊倒的社畜', '別難過，明天還有下一通。'];
}

// --- 稱號圖鑑收集冊 ---
const CODEX_KEY = 'shechang_codex_v1';
const ALL_TITLES = [
  ['初生之畜', '通過第 1 關（組長）'],
  ['基層工具畜', '通過第 2 關（課長）'],
  ['高級複合畜', '通過第 3 關（處長）'],
  ['萬年骨灰畜', '通過第 4 關（執行長）'],
  ['準時下班的傳說', '全破 5 關且零失誤'],
  ['最後一秒才回覆的人', '全破 5 關且超時 3 次以上'],
  ['KPI 收割機', '全破 5 關且最長連對 ≥ 12 題'],
  ['EQ 滿分的老油條', '全破 5 關且化解所有突發狀況'],
  ['職場老油條', '成功通關第 5 關（董事長）'],
  ['馬屁沒拍到位的勇者', '因一擊必殺題被資遣'],
  ['已讀不回大師', '多次因超時未作答被資遣']
];

function readCodex() {
  try {
    const d = JSON.parse(localStorage.getItem(CODEX_KEY) || '{}');
    return { unlocked: Array.isArray(d.unlocked) ? d.unlocked : [], bestScore: d.bestScore || 0 };
  } catch (e) { return { unlocked: [], bestScore: 0 }; }
}

function recordCodex(title, score) {
  try {
    const d = readCodex();
    if (title && !d.unlocked.includes(title)) d.unlocked.push(title);
    if (score > d.bestScore) d.bestScore = score;
    localStorage.setItem(CODEX_KEY, JSON.stringify(d));
    updateCodexCount();
  } catch (e) {}
}

function updateCodexCount() {
  const elCount = document.getElementById('codex-count');
  if (!elCount) return;
  const d = readCodex();
  const known = d.unlocked.filter((t) => ALL_TITLES.some(([name]) => name === t));
  elCount.textContent = `${known.length}/${ALL_TITLES.length}`;
}

function openCodex() {
  let panel = document.getElementById('codex-panel');
  if (!panel) {
    panel = el('dialog');
    panel.id = 'codex-panel';
    panel.setAttribute('aria-labelledby', 'cx-heading');
    container.appendChild(panel);
  }
  const d = readCodex();
  panel.replaceChildren();

  const head = el('div', 'cx-head');
  const h2 = el('h2', '', '🏆 社畜稱號圖鑑');
  h2.id = 'cx-heading';
  head.append(h2, el('span', '', `${d.unlocked.filter((t) => ALL_TITLES.some(([n]) => n === t)).length}/${ALL_TITLES.length}`));

  const body = el('div', 'cx-body');
  body.appendChild(el('div', 'cx-best', `📈 歷史最高生存紀錄：${d.bestScore} 題`));
  ALL_TITLES.forEach(([name, hint]) => {
    const got = d.unlocked.includes(name);
    const item = el('div', got ? 'cx-item' : 'cx-item locked');
    item.append(el('b', '', got ? `🏅 ${name}` : '🔒 ？？？'), el('span', '', hint));
    body.appendChild(item);
  });

  const foot = el('div', 'cx-foot');
  const close = el('button', '', '關閉');
  close.type = 'button';
  close.addEventListener('click', () => panel.close());
  foot.appendChild(close);

  panel.append(head, body, foot);
  if (typeof panel.showModal === 'function') panel.showModal();
  else panel.setAttribute('open', '');
}

function buildReport(type, complete) {
  const [title, sub] = pickTitle(type, complete);
  reportInfo = { title, sub };
  document.getElementById('title-badge').textContent = `🏅 稱號：${title}`;
  recordCodex(title, totalScore);
}

function openReport() {
  let panel = document.getElementById('report-panel');
  if (!panel) {
    panel = el('dialog');
    panel.id = 'report-panel';
    panel.setAttribute('aria-labelledby', 'rp-heading');
    container.appendChild(panel);
  }
  const s = runStats;
  const total = s.correct + s.wrong;
  const rate = total ? Math.round((s.correct / total) * 100) : 0;
  panel.replaceChildren();

  const body = el('div', 'rp-body');
  const titleEl = el('h2', 'rp-title', `🏅 ${reportInfo.title}`);
  titleEl.id = 'rp-heading';
  body.append(titleEl, el('div', 'rp-sub', reportInfo.sub));

  const grid = el('div', 'rp-grid');
  [
    [`${rate}%`, `答對率（${s.correct}/${total}）`],
    [`${s.bestStreak} 題`, '最長連續答對'],
    [`${s.timeouts} 次`, '超時未回覆'],
    [`${s.eventsWon}/${s.events}`, '突發狀況化解']
  ].forEach(([b, t]) => {
    const c = el('div', 'rp-card');
    c.append(el('b', '', b), el('span', '', t));
    grid.appendChild(c);
  });

  body.append(grid, el('h4', '', s.mistakes.length ? `📝 錯題複習（${s.mistakes.length} 題）` : '🎉 沒有錯題，主管無話可說'));
  s.mistakes.forEach((m) => {
    const d = el('div', 'rp-miss');
    d.append(el('div', 'q', `第 ${m.lv} 關｜${m.q}`), el('div', 'no', `✗ 你的答案：${m.yours}`), el('div', 'yes', `✓ 正確答案：${m.right}`));
    if (m.roast) d.appendChild(el('div', 'roast', `💬 ${m.roast}`));
    body.appendChild(d);
  });

  const foot = el('div', 'rp-foot');
  const copy = el('button', '', '📋 複製成績');
  copy.type = 'button';
  copy.style.cssText = 'background:#e5e5ea;color:#1c1c1e';
  copy.addEventListener('click', async () => {
    const txt = `我在《社畜防線》拿到稱號【${reportInfo.title}】，答對率 ${rate}%、最長連對 ${s.bestStreak} 題！${location.href.split('?')[0]}`;
    let ok = false;
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(txt); ok = true; } catch (e) {}
    }
    if (!ok) ok = legacyCopy(txt);
    showToast(ok ? '✅ 成績已複製' : '複製失敗');
  });

  const close = el('button', '', '返回');
  close.type = 'button';
  close.style.cssText = 'background:#0056b3;color:#fff';
  close.addEventListener('click', () => panel.close());

  foot.append(copy, close);
  panel.append(body, foot);
  if (typeof panel.showModal === 'function') panel.showModal();
  else panel.setAttribute('open', '');
  body.scrollTop = 0;
}

// --- 突發狀況 ---
function shouldEvent() {
  return currentQuestionIndex >= 3 && currentQuestionIndex <= currentQuestions.length - 3 && eventsThisLevel < 2 && currentQuestionIndex - lastEventAt >= 4 && Math.random() < 0.28;
}

function createOptionButton(label, text) {
  const btn = el('button', 'option-btn');
  btn.type = 'button';
  const lab = el('span', 'lab', label);
  const txt = el('span', 'txt', text);
  btn.append(lab, txt);
  return btn;
}

function markOptionState(btn, isRight) {
  btn.classList.add(isRight ? 'right' : 'wrong');
  const lab = btn.querySelector('.lab');
  if (lab) lab.textContent = isRight ? '✓' : '✗';
}

function runEvent(done) {
  eventsThisLevel++;
  lastEventAt = currentQuestionIndex;
  runStats.events++;
  let pool = EVENTS.map((_, i) => i).filter((i) => !usedEvents.includes(i));
  if (!pool.length) {
    usedEvents = [];
    pool = EVENTS.map((_, i) => i);
  }
  const idx = pool[Math.floor(Math.random() * pool.length)];
  usedEvents.push(idx);
  const ev = EVENTS[idx];

  answered = true;
  stopTimerVisual();
  optionsArea.replaceChildren();
  btnIntern.disabled = true;
  setHeaderStatus('⚡ 突發狀況', '#ff9500');

  let i = 0;
  const finishFail = (msgPrefix) => {
    sfx.wrong();
    container.classList.add('shake');
    setTimeout(() => container.classList.remove('shake'), 400);
    const hurt = hp > 1;
    if (hurt) hp--;
    updateHP();
    setTimeout(() => bossSay(msgPrefix + ev.lose + (hurt ? ' 💔 血量 -1' : ' 😮‍💨 還好你只剩最後一滴血，這次放過你'), () => setTimeout(done, 700), true), 500);
  };

  const next = () => {
    if (i < ev.lines.length) return bossSay(ev.lines[i++], next);
    const order = shuffleArray(ev.opts.map((t, k) => ({ t, ok: k === ev.c })));
    optionsArea.classList.toggle('one-col', order.some((o) => [...o.t].reduce((w, ch) => w + (ch.charCodeAt(0) < 256 ? 0.55 : 1), 0) > 13));
    answered = false;
    order.forEach((o, k) => {
      const btn = createOptionButton('ABCD'[k], o.t);
      btn.addEventListener('click', () => {
        if (answered) return;
        stopTimerVisual();
        lockOptions();
        const all = [...optionsArea.querySelectorAll('.option-btn')];
        markOptionState(btn, o.ok);
        if (!o.ok) markOptionState(all[order.findIndex((x) => x.ok)], true);
        addPlayerMsg(o.t);
        if (o.ok) {
          sfx.correct();
          runStats.eventsWon++;
          const heal = hp < 3;
          if (heal) hp++;
          updateHP();
          setTimeout(() => bossSay(ev.win + (heal ? ' ❤️ 血量 +1' : ' 👍 平安度過'), () => setTimeout(done, 700)), 500);
        } else {
          finishFail('');
        }
      });
      optionsArea.appendChild(btn);
    });
    // 突發狀況限時 6 秒快問快答
    startTimer(6, null, () => {
      const all = [...optionsArea.querySelectorAll('.option-btn')];
      markOptionState(all[order.findIndex((x) => x.ok)], true);
      finishFail('（猶豫太久！）');
    });
  };
  next();
}

// --- 對話訊息 DOM 操作 (安全無 innerHTML) ---
function addBossMsg(text, colorStyle = '', isAngry = false) {
  const lv = gameData.levels[currentLevel];
  const m = el('div', 'message boss');
  const bc = el('div', 'bubble-container');
  const nameEl = el('div', 'name', lv.bossName);
  const bubble = el('div', 'bubble', text);
  if (colorStyle) bubble.style.cssText = colorStyle;
  const timeEl = el('div', 'msg-time', nowStr());
  bc.append(nameEl, bubble, timeEl);
  const av = createBossAvatarElement(currentLevel);
  if (isAngry) av.classList.add('boss-angry');
  m.append(av, bc);
  chatWindow.appendChild(m);
  scrollChatToBottom();
  sfx.message();
}

function addPlayerMsg(text) {
  const m = el('div', 'message');
  m.style.flexDirection = 'row-reverse';
  const bc = el('div', 'bubble-container me');
  const bubble = el('div', 'bubble', text);
  const timeEl = el('div', 'msg-time', `已讀 ${nowStr()}`);
  timeEl.style.textAlign = 'right';
  bc.append(bubble, timeEl);
  m.append(createPlayerAvatarElement(), bc);
  chatWindow.appendChild(m);
  scrollChatToBottom();
  sfx.send();
}

function createTypingIndicator() {
  const typing = el('div', 'message');
  const bubble = el('div', 'bubble typing');
  bubble.setAttribute('aria-label', '對方輸入中');
  bubble.append(el('i'), el('i'), el('i'));
  typing.append(createBossAvatarElement(currentLevel), bubble);
  return typing;
}

function lockOptions() {
  answered = true;
  optionsArea.querySelectorAll('.option-btn').forEach((b) => { b.disabled = true; });
}

function nextOrComplete() {
  if (currentQuestionIndex >= currentQuestions.length - 1) return handleLevelComplete();
  currentQuestionIndex++;
  if (shouldEvent()) runEvent(loadQuestion);
  else loadQuestion();
}

function markSeen(lv, text) {
  try {
    const k = `seen_L${lv}`;
    const s = JSON.parse(localStorage.getItem(k) || '[]');
    s.push(text);
    localStorage.setItem(k, JSON.stringify(s));
  } catch (e) {}
}

function pickQuestions(lv, pool, n) {
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(`seen_L${lv}`) || '[]'); } catch (e) {}
  let fresh = shuffleArray(pool.filter((q) => !seen.includes(q.q)));
  if (fresh.length < n) {
    fresh = fresh.concat(shuffleArray(pool.filter((q) => seen.includes(q.q))));
    try { localStorage.removeItem(`seen_L${lv}`); } catch (e) {}
  }
  return fresh.slice(0, n);
}

function bossSay(text, cb, isAngry = false) {
  const typing = createTypingIndicator();
  chatWindow.appendChild(typing);
  scrollChatToBottom();
  sfx.type();
  setTimeout(() => {
    typing.remove();
    if (isDead) return;
    addBossMsg(text, '', isAngry);
    setTimeout(cb, 500);
  }, 600 + text.length * 25);
}

function playIntro(done) {
  const I = pickIntro(currentLevel);
  let i = 0;
  startBGM(currentLevel);
  btnIntern.disabled = true;
  optionsArea.replaceChildren();
  const next = () => {
    if (i < I.lines.length) return bossSay(I.lines[i++], next);
    optionsArea.classList.add('one-col');
    const btn = createOptionButton('↩', I.reply);
    btn.addEventListener('click', () => {
      btn.disabled = true;
      addPlayerMsg(I.reply);
      setTimeout(() => bossSay(I.after, done), 500);
    });
    optionsArea.replaceChildren(btn);
  };
  next();
}

function loadQuestion() {
  if (isDead) return;
  const lv = gameData.levels[currentLevel];
  const q = currentQ = currentQuestions[currentQuestionIndex];
  markSeen(currentLevel, q.q);
  const keepHidden = resumeHidden;
  resumeHidden = null;
  hiddenOpts = keepHidden || [];
  saveCheckpoint('question');
  if (!bgm.timer) startBGM(currentLevel);
  answered = true;
  setHeaderStatus(lv.title);
  optionsArea.replaceChildren();
  btnIntern.disabled = true;
  updateHP();

  const typing = createTypingIndicator();
  chatWindow.appendChild(typing);
  scrollChatToBottom();

  setTimeout(() => {
    typing.remove();
    if (isDead) return;
    addBossMsg(q.q);
    const labels = ['A', 'B', 'C', 'D'];
    optionsArea.classList.toggle('one-col', q.options.some((o) => [...o].reduce((w, ch) => w + (ch.charCodeAt(0) < 256 ? 0.55 : 1), 0) > 13));
    q.options.forEach((opt, index) => {
      const btn = createOptionButton(labels[index], opt);
      btn.addEventListener('click', () => checkAnswer(index, q));
      optionsArea.appendChild(btn);
    });
    answered = false;
    if (hiddenOpts.length) {
      optionsArea.querySelectorAll('.option-btn').forEach((b, i) => {
        if (hiddenOpts.includes(i)) b.classList.add('hidden');
      });
    }
    btnIntern.disabled = internUsed;
    const limit = lv.timeLimit + bonusSeconds;
    if (bonusSeconds > 0) {
      showToast(`🔥 連擊獎勵！本題思考時間 +${bonusSeconds} 秒`);
      bonusSeconds = 0;
      updateComboUI();
    }
    startTimer(limit, q);
  }, 700);
}

// --- 高效能計時器 (Web Animations API + requestAnimationFrame，零 Reflow) ---
let timerEnd = 0;
let timerQ = null;
let timerOnTimeout = null;
let timerPausedLeft = null;
let timerLastTick = -1;
let timerRafId = 0;
let timerAnim = null;

function stopTimerVisual() {
  cancelAnimationFrame(timerRafId);
  timerRafId = 0;
  if (timerAnim) {
    timerAnim.cancel();
    timerAnim = null;
  }
  timerProgress.style.transform = 'scaleX(0)';
  updateDangerState(false);
}

function tickTimerRaf() {
  if (answered || isDead || timerPausedLeft !== null) return;
  const left = (timerEnd - Date.now()) / 1000;
  const sec = Math.ceil(left);
  if (left <= 3 && left > 0) {
    updateDangerState(true);
    if (sec !== timerLastTick) {
      timerLastTick = sec;
      sfx.tick(sec);
    }
  }
  if (left <= 0) {
    stopTimerVisual();
    lockOptions();
    if (timerOnTimeout) timerOnTimeout();
    else processWrongAnswer('超時未回覆！', timerQ);
    return;
  }
  timerRafId = requestAnimationFrame(tickTimerRaf);
}

function startTimer(seconds, qData, onTimeout = null) {
  cancelAnimationFrame(timerRafId);
  if (timerAnim) timerAnim.cancel();

  timerQ = qData;
  timerOnTimeout = onTimeout;
  timerPausedLeft = null;
  timerLastTick = -1;
  timerEnd = Date.now() + seconds * 1000;

  timerProgress.style.transform = 'scaleX(1)';
  timerAnim = timerProgress.animate([
    { transform: 'scaleX(1)', backgroundColor: '#34c759' },
    { transform: 'scaleX(0.5)', backgroundColor: '#ffcc00', offset: 0.5 },
    { transform: 'scaleX(0)', backgroundColor: '#ff3b30' }
  ], {
    duration: seconds * 1000,
    fill: 'forwards',
    easing: 'linear'
  });

  if (document.hidden) {
    timerPausedLeft = seconds * 1000;
    timerAnim.pause();
  } else {
    timerRafId = requestAnimationFrame(tickTimerRaf);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (!answered && !isDead && timerQ && timerPausedLeft === null && timerEnd - Date.now() > 0) {
      cancelAnimationFrame(timerRafId);
      timerPausedLeft = timerEnd - Date.now();
      if (timerAnim) timerAnim.pause();
    }
    if (audioCtx) {
      audioCtx.suspend();
      if (bgm.timer) {
        clearInterval(bgm.timer);
        bgm.timer = null;
        bgm.paused = true;
      }
    }
  } else {
    if (timerPausedLeft !== null) {
      timerEnd = Date.now() + timerPausedLeft;
      timerPausedLeft = null;
      if (timerAnim) timerAnim.play();
      timerRafId = requestAnimationFrame(tickTimerRaf);
    }
    if (audioCtx) {
      audioCtx.resume();
      if (bgm.paused) {
        bgm.paused = false;
        bgm.next = audioCtx.currentTime + 0.05;
        bgm.timer = setInterval(bgmTick, 50);
      }
    }
  }
});

function checkAnswer(selectedIndex, qData) {
  if (answered || isDead) return;
  stopTimerVisual();
  lockOptions();
  const btns = [...optionsArea.querySelectorAll('.option-btn')];
  const ok = selectedIndex === qData.correct;
  markOptionState(btns[selectedIndex], ok);
  if (!ok) markOptionState(btns[qData.correct], true);
  addPlayerMsg(qData.options[selectedIndex]);
  if (ok) {
    sfx.correct();
    recordCorrect();
    setTimeout(() => { totalScore++; nextOrComplete(); }, 800);
  } else {
    processWrongAnswer('答錯了！', qData, qData.options[selectedIndex]);
  }
}

function handleLevelComplete() {
  stopBGM();
  sfx.hangup();
  const endCallScreen = document.getElementById('end-call-screen');
  const timeStr = `0${Math.floor(Math.random() * 5 + 2)}:${Math.floor(Math.random() * 50 + 10)}`;
  document.getElementById('end-call-time').textContent = timeStr;
  endCallScreen.style.display = 'flex';

  setTimeout(() => {
    endCallScreen.style.display = 'none';
    const levelData = gameData.levels[currentLevel];
    if (currentLevel >= 5) clearSave();
    else saveCheckpoint('call', currentLevel + 1);
    if (currentLevel >= 5) {
      generateMeme(`成功撐過所有主管的摧殘，獲封【${levelData.playerTitle}】！`, '人事命令', true);
    } else {
      generateMeme(`成功撐過${levelData.bossName}的考核，晉升為【${levelData.playerTitle}】！`, '人事命令', false);
    }
  }, 2000);
}

function retryLevel() {
  document.getElementById('overlay').style.display = 'none';
  totalScore = levelStartScore;
  runStats = cloneObj(levelStartStats);
  saveCheckpoint('call', currentLevel);
  showIncomingCall();
}

function startNextLevel() {
  document.getElementById('overlay').style.display = 'none';
  currentLevel++;
  showIncomingCall();
}

function processWrongAnswer(reasonPrefix, qData, yours) {
  recordMistake(qData, yours);
  if (qData.instantKill) sfx.slam();
  else sfx.wrong();
  if (navigator.vibrate) navigator.vibrate(200);
  container.classList.add('shake');
  setTimeout(() => container.classList.remove('shake'), 400);
  hp = qData.instantKill ? 0 : hp - 1;
  if (hp <= 0) runStats.killedIk = !!qData.instantKill;
  updateHP();
  if (hp <= 0) {
    triggerDeath(`${reasonPrefix}\n${qData.memeDeath}`);
  } else {
    addBossMsg(`${reasonPrefix}\n${qData.memeDeath}`, 'color:#c92a2a;font-weight:600;', true);
    setTimeout(nextOrComplete, 2600);
  }
}

function triggerDeath(reason) {
  isDead = true;
  lastReason = reason;
  stopBGM();
  clearSave();
  stopTimerVisual();
  btnIntern.disabled = true;
  setTimeout(sfx.death, 250);
  addBossMsg(reason, 'color:#c92a2a;font-weight:bold;');

  optionsArea.replaceChildren();
  const wrap = el('div');
  wrap.style.cssText = 'grid-column:1/-1; text-align:center;';
  const warn = el('p', '', '準備被資遣...');
  warn.style.cssText = 'color:#c92a2a; margin-bottom:10px; font-weight:bold;';
  wrap.appendChild(warn);

  if (!reviveUsed) {
    const rb = el('button', 'option-btn', '📺 觀看廣告：傳送土下座貼圖 (每關限 1 次)');
    rb.id = 'btn-revive';
    rb.type = 'button';
    rb.style.cssText = 'background:#ffcc00; width:100%; color:#1c1c1e;';
    rb.addEventListener('click', watchAdToRevive);
    wrap.appendChild(rb);
  }

  const gb = el('button', 'option-btn', '放棄掙扎，領取資遣單');
  gb.id = 'btn-giveup';
  gb.type = 'button';
  gb.style.cssText = 'background:#e5e5ea; width:100%; margin-top:10px; color:#48484a;';
  gb.addEventListener('click', () => generateMeme(lastReason.replace(/\n/g, ' '), '電子資遣通知單', false));
  wrap.appendChild(gb);
  optionsArea.appendChild(wrap);
}

// --- 廣告與道具 ---
function openAd() {
  const win = window.open(AD_URL, '_blank', 'noopener,noreferrer');
  if (!win) location.href = AD_URL;
}

function useInternAd() {
  if (internUsed || isDead || answered) return;
  internUsed = true;
  btnIntern.disabled = true;
  const qData = currentQuestions[currentQuestionIndex];
  const btns = optionsArea.querySelectorAll('.option-btn');
  let removed = 0;
  hiddenOpts = [];
  for (let i = 0; i < btns.length; i++) {
    if (i !== qData.correct && removed < 2) {
      btns[i].classList.add('hidden');
      hiddenOpts.push(i);
      removed++;
    }
  }
  saveCheckpoint('question');
  openAd();
}

function watchAdToRevive() {
  if (reviveUsed) return;
  reviveUsed = true;
  isDead = false;
  hp = 1;
  updateHP();
  const reviveMsg = el('div', 'message-system');
  reviveMsg.appendChild(el('span', '', '—— 啟動土下座救援，主管再給你一次機會 ——'));
  chatWindow.appendChild(reviveMsg);
  loadQuestion();
  openAd();
}

// --- Canvas 迷因通知單生成 (非同步 toBlob) ---
function wrapText(ctx, text, x, y, maxW, lh) {
  const P = '，。！？、；：」』）】,.!?;:';
  const w = (s) => ctx.measureText(s).width;
  const phrases = text.match(/[^，。！？、；：]+[，。！？、；：]*|[，。！？、；：]+/g) || [text];
  const lines = [];
  let cur = '';
  const pushTokens = (ph) => ph.match(/[A-Za-z0-9]+|[\s\S]/g).forEach((tk) => {
    if (cur && w(cur + tk) > maxW && !P.includes(tk)) { lines.push(cur); cur = ''; }
    cur += tk;
  });
  phrases.forEach((ph) => {
    if (!cur || w(cur + ph) <= maxW) { if (!cur && w(ph) > maxW) pushTokens(ph); else cur += ph; return; }
    lines.push(cur);
    cur = '';
    if (w(ph) > maxW) pushTokens(ph);
    else cur = ph;
  });
  if (cur) lines.push(cur);
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
  return lines.length;
}

function drawPromotion(ctx, W, H, tpl, face, reason, fire, isGameComplete) {
  const lv = gameData.levels[currentLevel];
  const d = new Date();
  const font = (n) => `bold ${n}px ${FONT_STACK}`;
  const docFont = (n) => `bold ${n}px ${OFFICIAL_FONT}`;
  const fit = (t, maxW, n, fn = font) => { while (n > 14) { ctx.font = fn(n); if (ctx.measureText(t).width <= maxW) break; n -= 2; } return n; };
  const put = (t, x, y, n, align = 'left', color = '#1a1a1a', fn = font) => { ctx.font = fn(n); ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(t, x, y); };
  ctx.drawImage(tpl, 0, 0, W, H);
  ctx.textBaseline = 'middle';
  put(COMPANY_NAME, W / 2, 92, fit(COMPANY_NAME, 600, 44, docFont), 'center', '#7a1b1b', docFont);
  put('畜', 636, 294, 18, 'center');
  put(String(totalScore).padStart(3, '0'), 740, 294, 18, 'center');
  put(String(d.getFullYear() - 1911), 691, 324, 14, 'center');
  put(String(d.getMonth() + 1), 729, 324, 16, 'center');
  put(String(d.getDate()), 767, 324, 16, 'center');
  put(playerName, 232, 410, fit(playerName, 540, 38, docFont), 'left', '#1a1a1a', docFont);
  const title = fire ? (currentLevel > 1 ? gameData.levels[currentLevel - 1].playerTitle : '實習社畜') : lv.playerTitle;
  put(title, 346, 531, fit(title, 260, 38, docFont), 'center', '#1a1a1a', docFont);
  ctx.font = docFont(fire ? 28 : 30);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1a1a1a';
  const n = wrapText(ctx, reason, 100, 688, 700, fire ? 42 : 46);
  if (fire && n <= 4) put(`累計撐過 ${totalScore} 題，特此通知。`, 100, 688 + n * 42 + 8, 26, 'left', '#7a1b1b', docFont);

  // 資遣單加上淡咖啡漬點綴；全破人事命令加上金色雙邊框與認證浮水印
  if (fire) {
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 82, 42, 0.14)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(140, 880, 62, 0.2, Math.PI * 1.75);
    ctx.stroke();
    ctx.fillStyle = 'rgba(130, 82, 42, 0.05)';
    ctx.beginPath();
    ctx.arc(140, 880, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (isGameComplete) {
    ctx.save();
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, W - 36, H - 36);
    ctx.lineWidth = 3;
    ctx.strokeRect(30, 30, W - 60, H - 60);
    ctx.fillStyle = 'rgba(212, 175, 55, 0.22)';
    ctx.font = docFont(32);
    ctx.textAlign = 'center';
    ctx.fillText('🏆 傳說社畜認證 🏆', W / 2, 152);
    ctx.restore();
  }
  if (face) {
    ctx.save(); ctx.beginPath(); ctx.arc(214, 1143, 38, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(face, 176, 1105, 76, 76); ctx.restore();
    ctx.strokeStyle = '#7a1b1b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(214, 1143, 40, 0, Math.PI * 2); ctx.stroke();
  }
  put(lv.bossName, 270, 1143, fit(lv.bossName, 540, 28));
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.strokeStyle = ctx.fillStyle = 'rgba(200,35,35,.85)';
  (fire ? [['再見', 195, -5], ['如擬', 380, 4], ['已辦', 565, -3], ['節哀', 748, 5]] : [['核准', 195, -5], ['如擬', 380, 4], ['照辦', 565, -3], ['收到', 748, 5]]).forEach(([s, cx, r]) => {
    ctx.save(); ctx.translate(cx, 1010); ctx.rotate((r * Math.PI) / 180); ctx.lineWidth = 4; ctx.strokeRect(-30, -52, 60, 104);
    ctx.font = font(42); ctx.textAlign = 'center'; ctx.fillText(s[0], 0, -26); ctx.fillText(s[1], 0, 26); ctx.restore();
  });
  ctx.translate(705, 805);
  ctx.rotate((-18 * Math.PI) / 180);
  ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(0, 0, 72, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, 62, 0, Math.PI * 2); ctx.stroke();
  ctx.font = font(44); ctx.textAlign = 'center'; ctx.fillText(fire ? '資遣' : '核准', 0, -4);
  ctx.font = font(15); ctx.fillText(`${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`, 0, 38);
  ctx.restore();
}

function drawVectorFallback(ctx, W, H, face, reason, isPromotion) {
  const mainColor = isPromotion ? '#34c759' : '#ff3b30';
  const bgLight = isPromotion ? '#f2fcf4' : '#fff2f2';
  const type = isPromotion ? '人事命令' : '電子資遣通知單';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = bgLight;
  ctx.fillRect(20, 20, W - 40, H - 40);
  ctx.fillStyle = mainColor;
  ctx.fillRect(20, 20, W - 40, 200);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 72px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(type, W / 2, 145);
  ctx.font = `bold 28px ${FONT_STACK}`;
  ctx.fillText(COMPANY_NAME, W / 2, 70);
  ctx.strokeStyle = mainColor;
  ctx.lineWidth = 6;
  ctx.strokeRect(40, 240, W - 80, H - 280);
  ctx.fillStyle = '#333333';
  ctx.font = `bold 42px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText(`致：${playerName} 員工`, 80, 320);
  ctx.font = `bold 38px ${FONT_STACK}`;
  if (isPromotion) {
    ctx.fillStyle = '#0056b3';
    ctx.fillText(`晉升職位：【${gameData.levels[currentLevel].playerTitle}】`, 80, 420);
  } else {
    ctx.fillStyle = '#c92a2a';
    ctx.fillText(`總生存題數：${totalScore} 題`, 80, 420);
  }
  ctx.fillStyle = '#333333';
  ctx.font = `bold 36px ${FONT_STACK}`;
  ctx.fillText(isPromotion ? '【核定事蹟】' : '【資遣事由】', 80, 520);
  ctx.fillStyle = '#444444';
  ctx.font = `36px ${FONT_STACK}`;
  wrapText(ctx, reason, 80, 590, W - 160, 54);
  ctx.save();
  ctx.translate(W - 210, H - 200);
  ctx.rotate((-20 * Math.PI) / 180);
  ctx.strokeStyle = isPromotion ? 'rgba(52, 199, 89, 0.85)' : 'rgba(255, 59, 48, 0.85)';
  ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(0, 0, 105, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 90, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle;
  ctx.font = `bold 52px ${FONT_STACK}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(isPromotion ? '核准' : '淘汰', 0, -6);
  const today = new Date();
  ctx.font = `20px ${FONT_STACK}`;
  ctx.fillText(`${today.getFullYear()}/${today.getMonth() + 1}/${today.getDate()}`, 0, 52);
  ctx.restore();
  if (face) {
    ctx.save(); ctx.beginPath(); ctx.arc(160, 900, 80, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(face, 80, 820, 160, 160); ctx.restore();
    ctx.strokeStyle = mainColor; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(160, 900, 82, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = '#555'; ctx.font = `26px ${FONT_STACK}`; ctx.textAlign = 'left';
  ctx.fillText(`簽核：${gameData.levels[currentLevel].bossName}`, 80, 1018);
}

function loadImg(src) {
  return new Promise((res) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
}

let memeToken = 0;
let lastObjectUrl = '';
let lastResult = { blob: null, fileName: '' };

function generateMeme(reason, type, isGameComplete) {
  lastMemeType = type;
  buildReport(type, isGameComplete);
  const tok = ++memeToken;
  const lvAtDraw = currentLevel;
  const faceSrc = AVATAR_URLS[currentLevel] || `data:image/svg+xml;charset=utf-8,${encodeURIComponent(avatarVectorString(currentLevel).replace('<svg ', '<svg width="200" height="200" '))}`;
  const tplSrc = type === '人事命令' ? TEMPLATE_URLS.promo : TEMPLATE_URLS.fire;
  Promise.all([loadImg(faceSrc), loadImg(tplSrc)]).then(([face, tpl]) => {
    if (tok === memeToken) drawMeme(reason, type, isGameComplete, face, tpl, lvAtDraw);
  });
}

function drawMeme(reason, type, isGameComplete, face, tpl, lvAtDraw) {
  const canvas = document.createElement('canvas');
  canvas.width = tpl ? tpl.naturalWidth : 720;
  canvas.height = tpl ? tpl.naturalHeight : 1080;
  const ctx = canvas.getContext('2d');
  const isPromotion = type === '人事命令';

  if (tpl) drawPromotion(ctx, canvas.width, canvas.height, tpl, face, reason, !isPromotion, isGameComplete);
  else drawVectorFallback(ctx, canvas.width, canvas.height, face, reason, isPromotion);

  const safeName = playerName.replace(/[\\/:*?"<>|\s]/g, '_');
  const fileName = `社畜防線_${safeName}_${isPromotion ? '人事命令_第' + lvAtDraw + '關' : '資遣通知書'}_限動版.jpg`;

  const finishWithBlob = (blob) => {
    if (!blob) return;
    if (lastObjectUrl) URL.revokeObjectURL(lastObjectUrl);
    lastObjectUrl = URL.createObjectURL(blob);
    document.getElementById('result-meme').src = lastObjectUrl;
    lastResult = { blob, fileName, canvas, isPromotion };

    const btnNextLevel = document.getElementById('btn-next-level');
    const btnRestart = document.getElementById('btn-restart');
    document.getElementById('btn-retry').style.display = isPromotion ? 'none' : 'block';
    if (isPromotion && !isGameComplete) {
      btnNextLevel.style.display = 'block';
      btnRestart.style.display = 'none';
    } else {
      btnNextLevel.style.display = 'none';
      btnRestart.style.display = 'block';
      if (isGameComplete) {
        btnRestart.textContent = '🏆 重新開始新職涯';
        btnRestart.style.background = '#ffcc00';
        btnRestart.style.color = '#1c1c1e';
      }
    }
    isPromotion ? sfx.levelUp() : sfx.stamp();
    document.getElementById('overlay').style.display = 'flex';
  };

  try {
    canvas.toBlob((blob) => finishWithBlob(blob), 'image/jpeg', 0.92);
  } catch (err) {
    // 本機 file:// 預覽時若外部圖檔導致 Tainted Canvas，退回純向量繪製以確保功能正常
    canvas.width = 720;
    canvas.height = 1080;
    drawVectorFallback(ctx, 720, 1080, null, reason, isPromotion);
    canvas.toBlob((blob) => finishWithBlob(blob), 'image/jpeg', 0.92);
  }
}

async function buildStoryBlob(srcCanvas, isPromotion) {
  const W = 1080;
  const H = 1920;
  const sc = document.createElement('canvas');
  sc.width = W;
  sc.height = H;
  const ctx = sc.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  if (isPromotion) {
    grad.addColorStop(0, '#132a46');
    grad.addColorStop(1, '#08121e');
  } else {
    grad.addColorStop(0, '#361318');
    grad.addColorStop(1, '#120709');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd60a';
  ctx.font = `bold 44px ${FONT_STACK}`;
  ctx.fillText(`🏅 稱號：${reportInfo.title || '無名社畜'}`, W / 2, 165);
  ctx.fillStyle = '#d1d1d6';
  ctx.font = `28px ${FONT_STACK}`;
  ctx.fillText(`累計生存 ${totalScore} 題｜${COMPANY_NAME}`, W / 2, 225);

  const cardW = 920;
  const cardH = Math.round(cardW * (srcCanvas.height / srcCanvas.width));
  const cardX = (W - cardW) / 2;
  const cardY = 290;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  ctx.drawImage(srcCanvas, cardX, cardY, cardW, cardH);
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 36px ${FONT_STACK}`;
  ctx.fillText('《社畜防線 - 終極生存戰》', W / 2, 1740);
  ctx.fillStyle = '#aeb8c4';
  ctx.font = `28px ${FONT_STACK}`;
  ctx.fillText('老闆奪命連環 Call！你能撐過幾題？', W / 2, 1795);

  return new Promise((res) => sc.toBlob((b) => res(b), 'image/jpeg', 0.92));
}

async function downloadMeme() {
  const { blob, fileName, canvas, isPromotion } = lastResult;
  if (!blob) return;
  let outBlob = blob;
  if (canvas) {
    try {
      const story = await buildStoryBlob(canvas, isPromotion);
      if (story) outBlob = story;
    } catch (e) {}
  }
  const file = new File([outBlob], fileName, { type: 'image/jpeg' });
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: fileName }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(outBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// --- 社群挑戰連結與 Toast ---
let toastTimer;
function showToast(msg) {
  let t = document.getElementById('toast');
  if (!t) {
    t = el('div');
    t.id = 'toast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    t.style.cssText = 'position:fixed;left:50%;bottom:calc(32px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);background:rgba(0,0,0,.85);color:#fff;padding:10px 18px;border-radius:20px;font-size:14px;z-index:99999;max-width:85%;text-align:center;transition:opacity .3s;pointer-events:none;';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.opacity = '0'; }, 2500);
}

function legacyCopy(text) {
  const inp = document.createElement('input');
  inp.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0;';
  inp.value = text;
  document.body.appendChild(inp);
  inp.select();
  inp.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) {}
  document.body.removeChild(inp);
  return ok;
}

async function copyChallengeLink() {
  const baseUrl = window.location.href.split('?')[0];
  const challengeUrl = `${baseUrl}?boss=${encodeURIComponent(playerName)}&score=${totalScore}&openExternalBrowser=1`;
  let ok = false;
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(challengeUrl); ok = true; } catch (e) {}
  }
  if (!ok) ok = legacyCopy(challengeUrl);
  if (ok) showToast('✅ 連結已複製，快貼到 Threads 或 IG 抓交替！');
  else window.prompt('複製失敗，請長按下方網址手動複製：', challengeUrl);
}

// --- 進度存檔 / 接關 ---
const SAVE_KEY = 'shechang_save_v1';
const SAVE_TTL = 24 * 3600 * 1000;

function saveCheckpoint(phase, level) {
  try {
    const isCall = phase === 'call';
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      v: 1,
      ts: Date.now(),
      phase: phase || 'question',
      playerName,
      currentLevel: level || currentLevel,
      currentQuestionIndex: isCall ? 0 : currentQuestionIndex,
      totalScore,
      hp,
      levelStartScore,
      internUsed,
      reviveUsed,
      currentQuestions: isCall ? [] : currentQuestions,
      runStats,
      levelStartStats,
      usedEvents,
      eventsThisLevel,
      lastEventAt,
      hiddenOpts: isCall ? [] : hiddenOpts
    }));
  } catch (e) {}
}

function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }

function readSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!s || s.v !== 1 || Date.now() - s.ts > SAVE_TTL) return null;
    if (!gameData.levels[s.currentLevel]) return null;
    if (s.phase === 'question' && !(s.currentQuestions && s.currentQuestions[s.currentQuestionIndex])) return null;
    return s;
  } catch (e) { return null; }
}

function resumeGame() {
  const s = readSave();
  if (!s) return;
  stopClock();
  playerName = s.playerName || playerName;
  currentLevel = s.currentLevel;
  currentQuestionIndex = s.currentQuestionIndex || 0;
  totalScore = s.totalScore || 0;
  hp = s.hp || 3;
  prevHp = hp;
  levelStartScore = s.levelStartScore || 0;
  internUsed = !!s.internUsed;
  reviveUsed = !!s.reviveUsed;
  currentQuestions = s.currentQuestions || [];
  runStats = s.runStats || freshStats();
  levelStartStats = s.levelStartStats || freshStats();
  usedEvents = s.usedEvents || [];
  eventsThisLevel = s.eventsThisLevel || 0;
  lastEventAt = s.lastEventAt === undefined ? -9 : s.lastEventAt;
  isDead = false;
  answered = true;
  initAudio();
  checkChallenge();
  prefetchTemplates();
  document.getElementById('start-screen').style.display = 'none';
  document.querySelector('.iphone-status-bar').style.display = 'none';
  if (s.phase === 'call') { showIncomingCall(); return; }
  resumeHidden = s.hiddenOpts || [];
  chatWindow.replaceChildren();
  const sys = el('div', 'message-system');
  sys.appendChild(el('span', '', '已回到對話，繼續作答'));
  chatWindow.appendChild(sys);
  updateHP();
  loadQuestion();
}

// --- 事件綁定與鍵盤快捷鍵 ---
document.querySelectorAll('.av-pick').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.av-pick').forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-checked', 'false');
    });
    btn.classList.add('active');
    btn.setAttribute('aria-checked', 'true');
    playerAvatarStyle = btn.dataset.av || 'rookie';
  });
});
document.getElementById('btn-codex').addEventListener('click', openCodex);
updateCodexCount();

document.getElementById('btn-start').addEventListener('click', triggerIncomingCall);
document.getElementById('btn-decline').addEventListener('click', declineCall);
document.getElementById('btn-answer').addEventListener('click', answerCall);
document.getElementById('btn-intern').addEventListener('click', useInternAd);
document.getElementById('btn-download').addEventListener('click', downloadMeme);
document.getElementById('btn-report').addEventListener('click', openReport);
document.getElementById('btn-next-level').addEventListener('click', startNextLevel);
document.getElementById('btn-copy-link').addEventListener('click', copyChallengeLink);
document.getElementById('btn-retry').addEventListener('click', retryLevel);
document.getElementById('btn-restart').addEventListener('click', () => { clearSave(); location.reload(); });
if (btnSound) btnSound.addEventListener('click', () => setSound(!soundOn));

// 桌機鍵盤快捷鍵：1-4 或 A-D 快速選答
document.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
  if (answered || isDead) return;
  const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
  const idx = keyMap[e.key.toLowerCase()];
  if (idx === undefined) return;
  const btns = optionsArea.querySelectorAll('.option-btn');
  const target = btns[idx];
  if (target && !target.disabled && !target.classList.contains('hidden')) {
    target.click();
  }
});

// --- 內建瀏覽器偵測 ---
const IN_APP = (() => {
  const ua = navigator.userAgent || '';
  if (/\bLine\//i.test(ua)) return 'LINE';
  if (/Instagram|Barcelona|Threads/i.test(ua)) return 'Threads / Instagram';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
  return '';
})();

(function initStartExtras() {
  const save = readSave();
  if (save) {
    const where = save.phase === 'call' ? `第 ${save.currentLevel} 關・待接聽` : `第 ${save.currentLevel} 關・第 ${save.currentQuestionIndex + 1} 題`;
    const rb = document.getElementById('btn-resume');
    rb.textContent = `▶ 繼續上次進度（${where}）`;
    rb.style.display = 'block';
    rb.addEventListener('click', resumeGame);
    document.getElementById('btn-start').textContent = '重新打卡（從頭開始）';
    if (save.playerName) document.getElementById('player-name').value = save.playerName;
  }
  let dismissed = false;
  try { dismissed = localStorage.getItem('ext_dismissed') === '1'; } catch (e) {}
  if (!IN_APP || dismissed || save) return;
  const modal = document.getElementById('ext-modal');
  const hint = document.getElementById('ext-hint');
  const showHint = (t) => { hint.textContent = t; hint.style.display = 'block'; };
  document.getElementById('ext-desc').textContent = `偵測到你正在使用 ${IN_APP} 的內建瀏覽器。看廣告時可能會直接跳離遊戲，甚至不小心把遊戲關掉。改用瀏覽器開啟就不會有這個問題。`;
  if (typeof modal.showModal === 'function') modal.showModal();
  else modal.setAttribute('open', '');

  document.getElementById('ext-open').addEventListener('click', () => {
    const ua = navigator.userAgent;
    const u = new URL(location.href);
    if (IN_APP === 'LINE') {
      u.searchParams.set('openExternalBrowser', '1');
      location.href = u.toString();
    } else if (/Android/i.test(ua)) {
      location.href = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(':', '')};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(location.href)};end`;
    }
    setTimeout(() => showHint('如果沒有自動跳轉，請點畫面右上角或下方的「⋯／分享」圖示，選擇「用瀏覽器開啟」，或按下方「複製連結」貼到 Chrome / Safari。'), 1500);
  });
  document.getElementById('ext-copy').addEventListener('click', async () => {
    let ok = false;
    if (navigator.clipboard && window.isSecureContext) { try { await navigator.clipboard.writeText(location.href); ok = true; } catch (e) {} }
    if (!ok) ok = legacyCopy(location.href);
    showHint(ok ? '✅ 連結已複製，請打開 Chrome 或 Safari 貼上網址。' : '複製失敗，請長按網址列手動複製。');
  });
  document.getElementById('ext-stay').addEventListener('click', () => {
    try { localStorage.setItem('ext_dismissed', '1'); } catch (e) {}
    if (typeof modal.close === 'function') modal.close();
    else modal.removeAttribute('open');
  });
})();

// --- PWA Service Worker 註冊 ---
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
