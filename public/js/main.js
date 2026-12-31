// RJ Arena — Main Client Orchestrator
// Clean multi-view flow: Rooms Hub -> Create/Join (6-char ID + optional password) ->
// Dedicated Room Lobby (host controls, Blue/Orange teams, copyable code) -> 3D Match & Replay.
// Plus local Pilot Profile stats (Trophies +40/win), Freeplay, and 5 zero-latency Training Drills.

import * as THREE from 'three';
import {
  ARENA,
  CAR_ACCENTS,
  CAR_CFG,
  QUICK_CHATS,
  RANK_TIERS,
  TEAM_BLUE,
  TRAINING_DRILLS,
  getRankTier,
  pickRandomFootballer,
} from '/shared/constants.js';
import { checkGoalScored } from '/shared/arena.js';
import {
  createBall,
  createBoostPadStates,
  createCar,
  resetBall,
  resetCar,
  resolveCarBallCollision,
  stepBall,
  stepBoostPads,
  stepCar,
} from '/shared/physics.js';
import { createStadiumScene } from './scene.js?v=4';
import { createCarMesh } from './carMesh.js';
import { createEffectsManager } from './effects.js';
import { createAudioEngine } from './audio.js?v=4';
import { createInputController } from './input.js?v=2';

const canvas = document.getElementById('game-canvas');
const stadium = createStadiumScene(canvas);
const effects = createEffectsManager(stadium.scene);
const audio = createAudioEngine();

// Support split deployment (e.g. Vercel static frontend + Render WebSocket backend)
const BACKEND_BASE = String(window.RA_SERVER_URL || localStorage.getItem('ra_server_url') || '').trim().replace(/\/$/, '');
const apiUrl = (p) => (BACKEND_BASE ? `${BACKEND_BASE}${p}` : p);
const wsUrl = () => {
  if (BACKEND_BASE) {
    return BACKEND_BASE.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
};

// --- DOM refs ---
const elHud = document.getElementById('hud');
const elPortal = document.getElementById('portal-overlay');
const elViewAuth = document.getElementById('view-auth');
const elViewHub = document.getElementById('view-hub');
const elViewRoom = document.getElementById('view-room');
const elEnd = document.getElementById('end-overlay');
const elTabBoard = document.getElementById('tab-board');
const elTabBody = document.getElementById('tab-body');
const elGlobalToast = document.getElementById('global-toast');

const elConn = document.getElementById('conn-badge');
const elConnText = document.getElementById('conn-text');
const elPing = document.getElementById('hud-ping');
const elNavTrophy = document.getElementById('nav-trophy-val');
const elNavName = document.getElementById('nav-player-name');
const elBtnNavLogout = document.getElementById('btn-nav-logout');

const elRoomsCount = document.getElementById('rooms-count');
const elRoomsList = document.getElementById('rooms-list');
const elBtnOpenCreate = document.getElementById('btn-open-create');
const elInputJoinCode = document.getElementById('input-join-code');
const elInputJoinPw = document.getElementById('input-join-pw');

const elActiveRoomName = document.getElementById('active-room-name');
const elBtnCopyCode = document.getElementById('btn-copy-code');
const elActiveRoomLock = document.getElementById('active-room-lock');
const elActiveRoomMeta = document.getElementById('active-room-meta');
const elListBlue = document.getElementById('list-blue');
const elListOrange = document.getElementById('list-orange');
const elGuestWait = document.getElementById('guest-wait-text');

const elModalCreate = document.getElementById('modal-create');
const elCreateName = document.getElementById('create-name');
const elCreatePw = document.getElementById('create-password');
const elCreateErr = document.getElementById('create-error');

const elModalPw = document.getElementById('modal-password');
const elPwLabel = document.getElementById('pw-room-label');
const elPwInput = document.getElementById('pw-input');
const elPwErr = document.getElementById('pw-error');

const elModalProfile = document.getElementById('modal-profile');
const elInputName = document.getElementById('input-name');
const elModalPause = document.getElementById('modal-pause');
const elBtnPauseLobby = document.getElementById('btn-pause-lobby');
const elBtnPauseExitDrill = document.getElementById('btn-pause-exit-drill');
const elBtnPauseLeave = document.getElementById('btn-pause-leave');

const elScoreBlue = document.getElementById('score-blue');
const elScoreOrange = document.getElementById('score-orange');
const elClock = document.getElementById('hud-clock');
const elOT = document.getElementById('hud-ot');
const elBoostArc = document.getElementById('boost-arc');
const elBoostNum = document.getElementById('boost-num');
const elSpeedVal = document.getElementById('speed-val');
const elSpeedPill = document.getElementById('speed-pill');
const elBanner = document.getElementById('banner-wrap');
const elBannerMain = document.getElementById('banner-main');
const elBannerSub = document.getElementById('banner-sub');
const elReplayBar = document.getElementById('replay-bar');
const elReplayScorer = document.getElementById('replay-scorer');
const elControlsHint = document.getElementById('controls-hint');
const elBtnCam = document.getElementById('btn-cam');
const elCamLabel = document.getElementById('cam-label');
const elPingVal = document.getElementById('ping-val');
const elBtnMute = document.getElementById('btn-mute');
const elBtnResetBall = document.getElementById('btn-reset-ball');
const elSpeedVignette = document.getElementById('speed-vignette');
const elGoalFlash = document.getElementById('goal-flash');
const elDrillHud = document.getElementById('drill-hud');
const elDrillName = document.getElementById('drill-name');
const elDrillTimer = document.getElementById('drill-timer');
const elDrillProgress = document.getElementById('drill-progress');

// --- Auth & Pilot Profile State ---
let authToken = localStorage.getItem('ra_token') || '';
let authMode = 'none'; // 'none' | 'guest' | 'account'
let authUsername = '';
let authPlayerUid = '';

function loadGuestStats() {
  try {
    const raw = JSON.parse(localStorage.getItem('ra_guest_stats') || '{}');
    return {
      trophies: Number(raw.trophies) || 0,
      wins: Number(raw.wins) || 0,
      matches: Number(raw.matches) || 0,
    };
  } catch {
    return { trophies: 0, wins: 0, matches: 0 };
  }
}
let stats = { trophies: 0, wins: 0, matches: 0 };
function saveStats(didWin = null, isMvp = false) {
  if (authMode === 'account' && authToken && didWin !== null) {
    fetch(apiUrl('/api/auth/profile'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ recordMatch: true, win: didWin, mvp: !!isMvp }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.user?.stats) {
          stats = d.user.stats;
          renderStats();
        }
      })
      .catch(() => { });
  } else if (authMode === 'guest') {
    localStorage.setItem('ra_guest_stats', JSON.stringify(stats));
  }
  renderStats();
}
function rankBadgeHtml(trophies, compact = true) {
  const r = getRankTier(trophies);
  const label = compact ? r.short : r.name;
  return `<span class="rank-badge${compact ? ' rank-badge-sm' : ''}" style="color:${r.color};background:${r.bg};border-color:${r.border};" title="${r.name} (${r.trophies} trophies)">${r.icon} ${label}</span>`;
}

function renderStats() {
  const rank = getRankTier(stats.trophies);
  const elNavRank = document.getElementById('nav-rank-badge');
  if (elNavRank) {
    elNavRank.textContent = `${rank.icon} ${rank.short}`;
    elNavRank.style.color = rank.color;
    elNavRank.style.background = rank.bg;
    elNavRank.style.borderColor = rank.border;
    elNavRank.title = `${rank.name} Rank`;
  }
  const elProfRank = document.getElementById('profile-rank-badge');
  const elProfNext = document.getElementById('profile-rank-next');
  const elProfFill = document.getElementById('profile-rank-fill');
  if (elProfRank && elProfNext && elProfFill) {
    elProfRank.textContent = `${rank.icon} ${rank.name}`;
    elProfRank.style.color = rank.color;
    elProfRank.style.background = rank.bg;
    elProfRank.style.borderColor = rank.border;
    const nextTier = RANK_TIERS.find((t) => t.min > rank.trophies);
    elProfNext.textContent = nextTier
      ? `${rank.trophies} / ${nextTier.min} to ${nextTier.name}`
      : 'MAX RANK REACHED';
    elProfFill.style.width = `${rank.progress}%`;
  }
  elNavTrophy.textContent = `🏆 ${stats.trophies}`;
  const tag = authMode === 'account' ? myName : `${myName} (Guest)`;
  elNavName.textContent = authMode === 'none' ? 'Sign In' : tag;
  elBtnNavLogout?.classList.toggle('hidden', authMode === 'none');
  document.getElementById('stat-trophies').textContent = stats.trophies;
  document.getElementById('stat-wins').textContent = stats.wins;
  document.getElementById('stat-matches').textContent = stats.matches;
  const rate = stats.matches > 0 ? Math.round((stats.wins / stats.matches) * 100) : 0;
  document.getElementById('stat-rate').textContent = `${rate}%`;
  const badge = document.getElementById('profile-account-badge');
  if (badge) {
    badge.textContent = authMode === 'account'
      ? `Signed in as ${authUsername} (Supabase)`
      : 'Guest session (saved on this device)';
  }
  if (currentRoomId) send({ type: 'profile', trophies: stats.trophies });
}

// --- Client State ---
let ws = null;
let myId = null;
let currentRoomId = null;
let currentHostId = null;
let maxRooms = 5;
let roomsList = [];
let pendingPwRoomId = null;

let myName = localStorage.getItem('ra_name') || pickRandomFootballer();
let myTeam = TEAM_BLUE;
let myColor = localStorage.getItem('ra_color') || CAR_ACCENTS[0];
let createSize = 6;
let createDuration = 180;
let createDifficulty = 'pro';

let ballCamOn = true;
let localTrainingActive = false;
let trainingIndex = 0;
let trainingTimer = 0;
let trainingGoalPause = 0;
let trainingCar = null;
let trainingBall = null;
let trainingPads = null;
let trainingSimTime = 0;
let trainingEvents = [];

let serverState = null;
let lobbyState = null;
let rewardedForCurrentMatch = false;
let celebrationActive = false;
let victoryMvpId = null;
let victoryFireworkTimer = 0;
let confettiRaf = 0;
let confettiPieces = [];

const elVictoryConfetti = document.getElementById('victory-confetti');
const elVictoryCard = document.getElementById('victory-card');

function stopVictoryConfetti() {
  if (confettiRaf) {
    cancelAnimationFrame(confettiRaf);
    confettiRaf = 0;
  }
  confettiPieces = [];
  if (elVictoryConfetti) {
    const ctx = elVictoryConfetti.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, elVictoryConfetti.width, elVictoryConfetti.height);
  }
}

function startVictoryConfetti(winner) {
  stopVictoryConfetti();
  if (!elVictoryConfetti) return;
  const ctx = elVictoryConfetti.getContext('2d');
  if (!ctx) return;

  elVictoryConfetti.width = window.innerWidth;
  elVictoryConfetti.height = window.innerHeight;

  const palette = winner === 0
    ? ['#00e5ff', '#38bdf8', '#2563eb', '#facc15', '#ffffff']
    : winner === 1
      ? ['#ff7b1c', '#fb923c', '#facc15', '#fde047', '#ffffff']
      : ['#38bdf8', '#fb923c', '#facc15', '#e879f9', '#ffffff'];

  const count = Math.min(110, Math.max(60, Math.floor(window.innerWidth / 12)));
  confettiPieces = Array.from({ length: count }, (_, i) => ({
    x: Math.random() * elVictoryConfetti.width,
    y: -Math.random() * elVictoryConfetti.height * 0.9 - 20,
    w: 6 + Math.random() * 8,
    h: 4 + Math.random() * 5,
    vx: (Math.random() - 0.5) * 90,
    vy: 110 + Math.random() * 145,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 7,
    color: palette[i % palette.length],
    sway: Math.random() * Math.PI * 2,
  }));

  let lastT = performance.now();
  const tick = (now) => {
    if (!celebrationActive) { stopVictoryConfetti(); return; }
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const w = elVictoryConfetti.width;
    const h = elVictoryConfetti.height;
    ctx.clearRect(0, 0, w, h);

    for (const p of confettiPieces) {
      p.sway += dt * 3.2;
      p.x += (p.vx + Math.sin(p.sway) * 42) * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      if (p.y > h + 20) {
        p.y = -18;
        p.x = Math.random() * w;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 0.9) * 0.6 + 0.4));
      ctx.restore();
    }
    confettiRaf = requestAnimationFrame(tick);
  };
  confettiRaf = requestAnimationFrame(tick);
}

function replayVictoryAnimations() {
  if (!elVictoryCard) return;
  elVictoryCard.style.animation = 'none';
  void elVictoryCard.offsetWidth;
  elVictoryCard.style.animation = '';
}
let bannerTimer = 0;
let toastTimer = 0;
let shakeAmount = 0;
let pingMs = 0;
let lastInputSentAt = 0;
let lastJumpEdge = false;
let smoothCamPos = new THREE.Vector3(0, 12, -32);
let smoothCamLook = new THREE.Vector3(0, 2, 0);
let smoothFov = 72;

const carMeshes = new Map();

renderStats();

function openPauseMenu() {
  const isHost = currentRoomId && myId && currentHostId === myId;
  elBtnPauseLobby.classList.toggle('hidden', localTrainingActive || !isHost);
  elBtnPauseExitDrill.classList.toggle('hidden', !localTrainingActive);
  elBtnPauseLeave.classList.toggle('hidden', localTrainingActive);
  elModalPause.classList.remove('hidden');
}

function closePauseMenu() {
  elModalPause.classList.add('hidden');
}

// --- Inputs ---
const inputCtrl = createInputController({
  onFirstInteraction: () => audio.unlock(),
  onToggleBallCam: () => {
    ballCamOn = !ballCamOn;
    elBtnCam.classList.toggle('active-cam', ballCamOn);
    if (elCamLabel) elCamLabel.textContent = ballCamOn ? 'Ball Cam [Q]' : 'Car Cam [Q]';
    else elBtnCam.textContent = ballCamOn ? 'Ball Cam [Q]' : 'Car Cam [Q]';
  },
  onReset: () => {
    if (localTrainingActive) startTrainingDrill(trainingIndex);
    else if (serverState?.mode === 'freeplay') send({ type: 'reset_ball' });
  },
  onEscape: () => {
    if (!elModalCreate.classList.contains('hidden')) { elModalCreate.classList.add('hidden'); return; }
    if (!elModalPw.classList.contains('hidden')) { elModalPw.classList.add('hidden'); return; }
    if (!elModalProfile.classList.contains('hidden')) { elModalProfile.classList.add('hidden'); return; }
    if (!elModalPause.classList.contains('hidden')) { closePauseMenu(); return; }
    if (localTrainingActive || (serverState && serverState.phase !== 'lobby' && serverState.phase !== 'ended')) {
      openPauseMenu();
    }
  },
  onToggleMute: () => toggleMute(),
  onToggleControls: () => elControlsHint.classList.toggle('hidden'),
  onScoreboard: (show) => {
    if (!localTrainingActive && serverState && serverState.phase !== 'lobby') {
      elTabBoard.classList.toggle('hidden', !show);
      if (show && serverState.cars) renderLiveScoreboard(serverState.cars);
    }
  },
});

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function showToast(msg, duration = 4) {
  elGlobalToast.textContent = msg;
  elGlobalToast.classList.remove('hidden');
  toastTimer = duration;
}

function toggleMute() {
  audio.setMuted(!audio.isMuted());
  elBtnMute.classList.toggle('is-muted', audio.isMuted());
}

function showBanner(main, sub = '', duration = 1.6, color = '#ffffff') {
  elBannerMain.textContent = main;
  elBannerMain.style.color = color;
  elBannerSub.textContent = sub;
  elBanner.classList.remove('hidden');
  elBannerMain.style.animation = 'none';
  void elBannerMain.offsetWidth;
  elBannerMain.style.animation = '';
  bannerTimer = duration;
}

function triggerGoalScreenFlash(team) {
  if (!elGoalFlash) return;
  elGoalFlash.style.background = team === 0
    ? 'radial-gradient(circle, rgba(0,229,255,0.45), rgba(30,144,255,0.22), transparent 75%)'
    : 'radial-gradient(circle, rgba(255,208,0,0.45), rgba(255,123,28,0.22), transparent 75%)';
  elGoalFlash.style.opacity = '1';
  setTimeout(() => { elGoalFlash.style.opacity = '0'; }, 90);
}

function formatClock(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

let lastBoostInt = -1;
let lastBoostTier = -1;
let lastSpeedInt = -1;
let lastSupersonic = null;
let lastInputKey = '';

function updateBoostGauge(amount, boostTier) {
  const v = Math.max(0, Math.min(100, Math.round(amount)));
  if (v === lastBoostInt && boostTier === lastBoostTier) return;
  lastBoostInt = v;
  lastBoostTier = boostTier;
  elBoostNum.textContent = v;
  const circ = 314.16;
  elBoostArc.style.strokeDashoffset = String(circ * (1 - v / 100));
  elBoostArc.style.stroke = boostTier === 2 ? '#00e5ff' : v > 30 ? '#ffbe0b' : '#ef4444';
}

function updateSpeedHud(speedMs, boostTier) {
  const kmh = Math.round(speedMs * 3.6);
  if (kmh !== lastSpeedInt) {
    lastSpeedInt = kmh;
    elSpeedVal.textContent = kmh;
  }
  const sup = boostTier === 2;
  if (sup !== lastSupersonic) {
    lastSupersonic = sup;
    elSpeedPill.classList.toggle('supersonic', sup);
    elSpeedVignette?.classList.toggle('active', sup);
  }
}

function send(obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function myProfile() {
  return { name: myName, color: myColor, team: myTeam, trophies: stats.trophies };
}

function updateHostVisibility() {
  const isHost = currentRoomId && myId && currentHostId === myId;
  document.querySelectorAll('.host-only').forEach((el) => {
    el.classList.toggle('hidden', !isHost);
  });
  elGuestWait.classList.toggle('hidden', isHost || !currentRoomId);
}

const elTopNav = document.querySelector('.top-nav');

function showPortalView(view) {
  inputCtrl.setVisible(false);
  elPortal.classList.remove('hidden');
  elPortal.classList.toggle('auth-page-open', view === 'auth');
  elTopNav?.classList.toggle('hidden', view === 'auth');
  elHud.classList.add('hidden');
  elEnd.classList.add('hidden');
  elReplayBar.classList.add('hidden');
  elTabBoard.classList.add('hidden');
  elViewAuth.classList.toggle('hidden', view !== 'auth');
  elViewHub.classList.toggle('hidden', view !== 'hub');
  elViewRoom.classList.toggle('hidden', view !== 'room');
  updateHostVisibility();
}

// --- Auth View Wiring (Login / Sign Up / Guest) ---
const elTabLogin = document.getElementById('tab-login');
const elTabSignup = document.getElementById('tab-signup');
const elFormLogin = document.getElementById('form-login');
const elFormSignup = document.getElementById('form-signup');
const elAuthErr = document.getElementById('auth-error');
const elSignupErr = document.getElementById('signup-error');

function switchAuthTab(tab) {
  const isLogin = tab === 'login';
  elViewAuth.classList.toggle('auth-mode-login', isLogin);
  elViewAuth.classList.toggle('auth-mode-signup', !isLogin);
  elTabLogin.classList.toggle('selected', isLogin);
  elTabSignup.classList.toggle('selected', !isLogin);
  elFormLogin.classList.toggle('hidden', !isLogin);
  elFormSignup.classList.toggle('hidden', isLogin);
  elAuthErr.classList.add('hidden');
  elSignupErr.classList.add('hidden');
  const h = document.getElementById('auth-heading');
  const sub = document.getElementById('auth-sub');
  if (h) h.innerHTML = isLogin ? 'Welcome <span>Back!</span>' : 'Join the <span>Arena!</span>';
  if (sub) sub.textContent = isLogin
    ? 'Sign in to save your progress and join the action.'
    : 'Create your account and start playing today.';
}
elTabLogin.addEventListener('click', () => switchAuthTab('login'));
elTabSignup.addEventListener('click', () => switchAuthTab('signup'));

// Forgot Password note
document.getElementById('btn-forgot-pw')?.addEventListener('click', () => {
  elAuthErr.textContent = 'Ask the host to reset your password in Supabase, or continue as Guest.';
  elAuthErr.classList.remove('hidden');
});

function applySignedInUser(user, token, remember = true) {
  authToken = token;
  authMode = 'account';
  authUsername = user.email || user.username || '';
  authPlayerUid = user.playerUid || '';
  myName = user.displayName || authUsername.split('@')[0] || 'Player';
  stats = user.stats || { trophies: 0, wins: 0, matches: 0 };
  if (remember) {
    localStorage.setItem('ra_token', token);
    localStorage.setItem('ra_auth_mode', 'account');
    localStorage.setItem('ra_email', authUsername);
    localStorage.setItem('ra_account_stats', JSON.stringify(stats));
  } else {
    localStorage.removeItem('ra_token');
    localStorage.removeItem('ra_auth_mode');
    localStorage.removeItem('ra_email');
    localStorage.removeItem('ra_account_stats');
  }
  localStorage.setItem('ra_name', myName);
  renderStats();
  showPortalView('hub');
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DISPLAY_NAME_RE = /^[A-Za-z0-9 _-]{2,16}$/;

function setFieldState(inputEl, errEl, msg, optional = false) {
  if (!inputEl || !errEl) return !msg;
  if (msg) {
    inputEl.classList.add('input-invalid');
    inputEl.classList.remove('input-valid');
    errEl.textContent = msg;
    errEl.classList.remove('hidden');
    return false;
  }
  inputEl.classList.remove('input-invalid');
  inputEl.classList.toggle('input-valid', !optional || inputEl.value.trim().length > 0);
  errEl.textContent = '';
  errEl.classList.add('hidden');
  return true;
}

function clearFormValidation(ids) {
  for (const id of ids) {
    const inp = document.getElementById(id);
    const err = document.getElementById('err-' + id);
    inp?.classList.remove('input-invalid', 'input-valid');
    if (err) { err.textContent = ''; err.classList.add('hidden'); }
  }
}

function validateLoginField(id) {
  const inp = document.getElementById(id);
  const err = document.getElementById('err-' + id);
  const val = inp.value;
  if (id === 'login-email') {
    const t = val.trim();
    if (!t) return setFieldState(inp, err, 'Email address is required.');
    if (t.length > 80 || !EMAIL_RE.test(t)) return setFieldState(inp, err, 'Enter a valid email (e.g. name@example.com).');
    return setFieldState(inp, err, '');
  }
  if (id === 'login-pass') {
    if (!val) return setFieldState(inp, err, 'Password is required.');
    if (val.length < 4) return setFieldState(inp, err, 'Password must be at least 4 characters.');
    return setFieldState(inp, err, '');
  }
  return true;
}

function validateSignupField(id) {
  const inp = document.getElementById(id);
  const err = document.getElementById('err-' + id);
  const val = inp.value;
  if (id === 'signup-email') {
    const t = val.trim();
    if (!t) return setFieldState(inp, err, 'Email address is required.');
    if (t.length > 80 || !EMAIL_RE.test(t)) return setFieldState(inp, err, 'Enter a valid email (e.g. name@example.com).');
    return setFieldState(inp, err, '');
  }
  if (id === 'signup-display') {
    const t = val.trim();
    if (t && !DISPLAY_NAME_RE.test(t)) return setFieldState(inp, err, '2–16 chars: letters, numbers, spaces, _ or -.', true);
    return setFieldState(inp, err, '', true);
  }
  if (id === 'signup-pass') {
    if (!val) return setFieldState(inp, err, 'Password is required.');
    if (val.trim().length < 4 || val.length > 32) return setFieldState(inp, err, 'Password must be 4–32 characters (not just spaces).');
    return setFieldState(inp, err, '');
  }
  if (id === 'signup-pass2') {
    const p1 = document.getElementById('signup-pass').value;
    if (!val) return setFieldState(inp, err, 'Please re-enter your password.');
    if (val !== p1) return setFieldState(inp, err, 'Passwords do not match.');
    return setFieldState(inp, err, '');
  }
  return true;
}

// Live validation as user types or leaves each field
['login-email', 'login-pass'].forEach((id) => {
  const el = document.getElementById(id);
  el?.addEventListener('blur', () => validateLoginField(id));
  el?.addEventListener('input', () => {
    if (el.classList.contains('input-invalid') || el.value.length > 0) validateLoginField(id);
  });
});
['signup-email', 'signup-display', 'signup-pass', 'signup-pass2'].forEach((id) => {
  const el = document.getElementById(id);
  el?.addEventListener('blur', () => validateSignupField(id));
  el?.addEventListener('input', () => {
    if (el.classList.contains('input-invalid') || el.value.length > 0) validateSignupField(id);
    if (id === 'signup-pass' && document.getElementById('signup-pass2').value.length > 0) {
      validateSignupField('signup-pass2');
    }
  });
});

elFormLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  audio.unlock();
  elAuthErr.classList.add('hidden');
  const okEmail = validateLoginField('login-email');
  const okPass = validateLoginField('login-pass');
  if (!okEmail) { document.getElementById('login-email').focus(); return; }
  if (!okPass) { document.getElementById('login-pass').focus(); return; }

  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-pass').value;
  try {
    const res = await fetch(apiUrl('/api/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.fieldErrors?.email) setFieldState(document.getElementById('login-email'), document.getElementById('err-login-email'), data.fieldErrors.email);
      if (data.fieldErrors?.password) setFieldState(document.getElementById('login-pass'), document.getElementById('err-login-pass'), data.fieldErrors.password);
      elAuthErr.textContent = data.error || 'Login failed.';
      elAuthErr.classList.remove('hidden');
      return;
    }
    const remember = document.getElementById('login-remember')?.checked !== false;
    clearFormValidation(['login-email', 'login-pass']);
    applySignedInUser(data.user, data.token, remember);
  } catch {
    elAuthErr.textContent = 'Cannot reach server. Make sure npm start is running.';
    elAuthErr.classList.remove('hidden');
  }
});

elFormSignup.addEventListener('submit', async (e) => {
  e.preventDefault();
  audio.unlock();
  elSignupErr.classList.add('hidden');
  const checks = [
    ['signup-email', validateSignupField('signup-email')],
    ['signup-display', validateSignupField('signup-display')],
    ['signup-pass', validateSignupField('signup-pass')],
    ['signup-pass2', validateSignupField('signup-pass2')],
  ];
  const firstBad = checks.find(([, ok]) => !ok);
  if (firstBad) { document.getElementById(firstBad[0]).focus(); return; }

  const email = document.getElementById('signup-email').value.trim();
  const displayName = document.getElementById('signup-display').value.trim();
  const password = document.getElementById('signup-pass').value;
  const confirmPassword = document.getElementById('signup-pass2').value;
  try {
    const res = await fetch(apiUrl('/api/auth/signup'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, displayName, password, confirmPassword }),
    });
    const data = await res.json();
    if (!res.ok || data.needsConfirmation || !data.user || !data.token) {
      if (data.fieldErrors?.email) setFieldState(document.getElementById('signup-email'), document.getElementById('err-signup-email'), data.fieldErrors.email);
      if (data.fieldErrors?.displayName) setFieldState(document.getElementById('signup-display'), document.getElementById('err-signup-display'), data.fieldErrors.displayName);
      if (data.fieldErrors?.password) setFieldState(document.getElementById('signup-pass'), document.getElementById('err-signup-pass'), data.fieldErrors.password);
      if (data.fieldErrors?.confirmPassword) setFieldState(document.getElementById('signup-pass2'), document.getElementById('err-signup-pass2'), data.fieldErrors.confirmPassword);
      elSignupErr.textContent = data.error || 'Sign up failed.';
      elSignupErr.classList.remove('hidden');
      return;
    }
    clearFormValidation(['signup-email', 'signup-display', 'signup-pass', 'signup-pass2']);
    applySignedInUser(data.user, data.token, true);
  } catch (err) {
    elSignupErr.textContent = err?.message || 'Cannot reach server. Make sure npm start is running.';
    elSignupErr.classList.remove('hidden');
  }
});

document.getElementById('btn-guest').addEventListener('click', () => {
  audio.unlock();
  authMode = 'guest';
  authUsername = '';
  authToken = '';
  localStorage.removeItem('ra_token');
  localStorage.removeItem('ra_email');
  localStorage.removeItem('ra_account_stats');
  localStorage.removeItem('ra_stats');
  localStorage.setItem('ra_auth_mode', 'guest');
  let guestName = localStorage.getItem('ra_guest_name');
  if (!guestName) {
    guestName = pickRandomFootballer();
    localStorage.setItem('ra_guest_name', guestName);
  }
  myName = guestName;
  stats = loadGuestStats();
  renderStats();
  showPortalView('hub');
});

// Restore saved Guest or Account session across reloads (without kicking on temporary network/sleep errors!)
async function bootstrapAuth() {
  const savedMode = localStorage.getItem('ra_auth_mode');

  if (!authToken) {
    if (savedMode === 'guest') {
      authMode = 'guest';
      let guestName = localStorage.getItem('ra_guest_name');
      if (!guestName) {
        guestName = pickRandomFootballer();
        localStorage.setItem('ra_guest_name', guestName);
      }
      myName = guestName;
      stats = loadGuestStats();
      renderStats();
      showPortalView('hub');
      return;
    }
    authMode = 'none';
    renderStats();
    showPortalView('auth');
    return;
  }

  // Optimistically restore saved account immediately so reloads never flash/kick to Login
  authMode = 'account';
  authUsername = localStorage.getItem('ra_email') || '';
  myName = localStorage.getItem('ra_name') || authUsername.split('@')[0] || 'Player';
  try {
    const cached = JSON.parse(localStorage.getItem('ra_account_stats') || '{}');
    stats = {
      trophies: Number(cached.trophies) || 0,
      wins: Number(cached.wins) || 0,
      matches: Number(cached.matches) || 0,
    };
  } catch {
    stats = { trophies: 0, wins: 0, matches: 0 };
  }
  renderStats();
  showPortalView('hub');

  try {
    const res = await fetch(apiUrl('/api/auth/me'), {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.status === 401) {
      // Token explicitly rejected by server — sign out cleanly
      authToken = '';
      authMode = 'none';
      localStorage.removeItem('ra_token');
      localStorage.removeItem('ra_auth_mode');
      localStorage.removeItem('ra_email');
      localStorage.removeItem('ra_account_stats');
      renderStats();
      showPortalView('auth');
      return;
    }
    if (!res.ok) return; // Temporary 5xx / waking up — stay signed in
    const data = await res.json();
    if (data?.user) applySignedInUser(data.user, authToken, true);
  } catch {
    // Temporary network error / Render waking up — keep session alive!
  }
}
bootstrapAuth();

// --- Modal Wiring ---
elBtnOpenCreate.addEventListener('click', () => {
  audio.unlock();
  elCreateErr.classList.add('hidden');
  elCreateName.value = '';
  elCreatePw.value = '';
  elModalCreate.classList.remove('hidden');
  elCreateName.focus();
});
document.getElementById('btn-close-create').addEventListener('click', () => elModalCreate.classList.add('hidden'));

document.querySelectorAll('#create-size-row .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#create-size-row .seg-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    createSize = Number(btn.dataset.size);
  });
});
document.querySelectorAll('#create-dur-row .dur-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#create-dur-row .dur-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    createDuration = Number(btn.dataset.dur);
  });
});
document.querySelectorAll('#create-diff-row .diff-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#create-diff-row .diff-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    createDifficulty = btn.dataset.diff;
  });
});

let createWaitTimer = null;
function submitCreateRoom() {
  audio.unlock();
  elCreateErr.classList.add('hidden');
  if (!ws || ws.readyState !== 1) {
    elCreateErr.textContent = 'Not connected to server. Make sure npm start is running.';
    elCreateErr.classList.remove('hidden');
    return;
  }
  send({
    type: 'create_room',
    name: elCreateName.value.trim(),
    password: elCreatePw.value.trim(),
    maxPlayers: createSize,
    duration: createDuration,
    difficulty: createDifficulty,
    profile: myProfile(),
  });
  clearTimeout(createWaitTimer);
  createWaitTimer = setTimeout(() => {
    if (!elModalCreate.classList.contains('hidden')) {
      elCreateErr.textContent = 'Server did not respond — restart "npm start" in your terminal and refresh.';
      elCreateErr.classList.remove('hidden');
    }
  }, 1500);
}

document.getElementById('btn-confirm-create').addEventListener('click', submitCreateRoom);
elCreateName.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitCreateRoom(); });
elCreatePw.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitCreateRoom(); });

// Password prompt modal
function openPasswordModal(roomId, roomName) {
  pendingPwRoomId = roomId;
  elPwLabel.textContent = `${roomName} (${roomId})`;
  elPwInput.value = '';
  elPwErr.classList.add('hidden');
  elModalPw.classList.remove('hidden');
  elPwInput.focus();
}
document.getElementById('btn-close-pw').addEventListener('click', () => {
  elModalPw.classList.add('hidden');
  pendingPwRoomId = null;
});
document.getElementById('btn-confirm-pw').addEventListener('click', () => {
  if (!pendingPwRoomId) return;
  send({
    type: 'join_room',
    roomId: pendingPwRoomId,
    password: elPwInput.value.trim(),
    profile: myProfile(),
  });
});
elPwInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('btn-confirm-pw').click();
});

// Password visibility eye buttons across all forms & modals
document.querySelectorAll('.eye-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = document.getElementById(btn.dataset.target);
    if (!target) return;
    const isPw = target.type === 'password';
    target.type = isPw ? 'text' : 'password';
    btn.style.opacity = isPw ? '1' : '0.65';
  });
});

// Profile modal (accessible via both trophy chip and avatar button in top-right corner)
const openProfileModal = () => {
  if (authMode === 'none') { showPortalView('auth'); return; }
  elInputName.value = myName;
  renderStats();
  elModalProfile.classList.remove('hidden');
};
document.getElementById('btn-open-profile').addEventListener('click', openProfileModal);
document.getElementById('btn-avatar-profile')?.addEventListener('click', openProfileModal);
document.getElementById('btn-close-profile').addEventListener('click', () => elModalProfile.classList.add('hidden'));
document.getElementById('btn-save-profile').addEventListener('click', () => {
  const clean = elInputName.value.trim().slice(0, 16);
  if (clean) {
    myName = clean;
    localStorage.setItem('ra_name', myName);
    if (authMode === 'guest') localStorage.setItem('ra_guest_name', myName);
    renderStats();
    send({ type: 'profile', name: myName });
    if (authMode === 'account' && authToken) {
      fetch(apiUrl('/api/auth/profile'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ displayName: myName }),
      }).catch(() => { });
    }
  }
  elModalProfile.classList.add('hidden');
});
function performLogout() {
  elModalProfile.classList.add('hidden');
  if (currentRoomId) send({ type: 'leave_room' });
  authToken = '';
  authMode = 'none';
  authUsername = '';
  authPlayerUid = '';
  localStorage.removeItem('ra_token');
  localStorage.removeItem('ra_auth_mode');
  localStorage.removeItem('ra_email');
  localStorage.removeItem('ra_account_stats');
  renderStats();
  showPortalView('auth');
}
document.getElementById('btn-logout').addEventListener('click', performLogout);
elBtnNavLogout.addEventListener('click', performLogout);

// Car accent swatches inside Room Lobby (unique per player in each room!)
const swatchList = document.getElementById('swatch-list');
const takenColors = new Map(); // hex -> playerName

function updateSwatchStates() {
  swatchList.querySelectorAll('.swatch').forEach((sw) => {
    const hex = sw.dataset.color;
    const owner = takenColors.get(hex);
    sw.classList.toggle('active', hex === myColor);
    sw.classList.toggle('taken', !!owner);
    sw.title = owner ? `Taken by ${owner}` : hex;
  });
}

for (const hex of CAR_ACCENTS) {
  const sw = document.createElement('div');
  sw.className = 'swatch' + (hex === myColor ? ' active' : '');
  sw.dataset.color = hex;
  sw.style.background = hex;
  sw.addEventListener('click', () => {
    if (takenColors.has(hex)) {
      showToast(`Color already taken by ${takenColors.get(hex)}.`);
      return;
    }
    myColor = hex;
    localStorage.setItem('ra_color', hex);
    updateSwatchStates();
    send({ type: 'profile', color: hex });
  });
  swatchList.appendChild(sw);
}

// Join by 6-char room code + inline optional password
document.getElementById('btn-join-by-code').addEventListener('click', () => {
  const code = elInputJoinCode.value.trim().toUpperCase();
  const inlinePw = elInputJoinPw ? elInputJoinPw.value.trim() : '';
  if (!code) { showToast('Enter a 6-character room code.'); return; }
  const found = roomsList.find((r) => r.id === code);
  if (found && found.hasPassword && !inlinePw) {
    openPasswordModal(found.id, found.name);
    return;
  }
  send({ type: 'join_room', roomId: code, password: inlinePw, profile: myProfile() });
});
elInputJoinCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('btn-join-by-code').click();
});
elInputJoinPw?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('btn-join-by-code').click();
});

// Hub quick solo buttons
document.getElementById('btn-quick-bot').addEventListener('click', () => {
  audio.unlock();
  localTrainingActive = false;
  send({
    type: 'start',
    name: 'Quick 1v1',
    profile: myProfile(),
    options: { mode: 'match', duration: 180, difficulty: 'pro', autoFillBot: true },
  });
});
document.getElementById('btn-quick-freeplay').addEventListener('click', () => {
  audio.unlock();
  localTrainingActive = false;
  send({
    type: 'start',
    name: 'Freeplay',
    profile: myProfile(),
    options: { mode: 'freeplay' },
  });
});

// Room lobby buttons
elBtnCopyCode.addEventListener('click', async () => {
  if (!currentRoomId) return;
  try { await navigator.clipboard.writeText(currentRoomId); } catch { }
  elBtnCopyCode.textContent = 'COPIED!';
  setTimeout(() => { elBtnCopyCode.textContent = currentRoomId || '------'; }, 1000);
});
document.getElementById('btn-leave-room').addEventListener('click', () => send({ type: 'leave_room' }));
document.getElementById('btn-join-blue').addEventListener('click', () => { myTeam = 0; send({ type: 'profile', team: 0 }); });
document.getElementById('btn-join-orange').addEventListener('click', () => { myTeam = 1; send({ type: 'profile', team: 1 }); });
document.getElementById('btn-bot-add-blue').addEventListener('click', () => send({ type: 'add_bot', team: 0 }));
document.getElementById('btn-bot-rem-blue').addEventListener('click', () => send({ type: 'remove_bot', team: 0 }));
document.getElementById('btn-bot-add-orange').addEventListener('click', () => send({ type: 'add_bot', team: 1 }));
document.getElementById('btn-bot-rem-orange').addEventListener('click', () => send({ type: 'remove_bot', team: 1 }));
document.getElementById('btn-fill-bots')?.addEventListener('click', () => send({ type: 'fill_bots' }));

document.getElementById('btn-add-bot-start')?.addEventListener('click', () => {
  audio.unlock();
  localTrainingActive = false;
  send({
    type: 'start',
    options: { mode: 'match', duration: lobbyState?.duration || 180, difficulty: lobbyState?.difficulty || 'pro', autoFillBot: true },
  });
});

document.getElementById('btn-start-match').addEventListener('click', () => {
  audio.unlock();
  localTrainingActive = false;
  send({ type: 'start', options: { mode: 'match', duration: lobbyState?.duration || 180, difficulty: lobbyState?.difficulty || 'pro' } });
});
document.getElementById('btn-freeplay').addEventListener('click', () => {
  audio.unlock();
  localTrainingActive = false;
  send({ type: 'start', options: { mode: 'freeplay' } });
});

// HUD, Pause Menu & End overlay buttons
document.getElementById('btn-menu').addEventListener('click', () => {
  if (!elModalPause.classList.contains('hidden')) closePauseMenu();
  else openPauseMenu();
});
document.getElementById('btn-close-pause').addEventListener('click', closePauseMenu);
document.getElementById('btn-pause-resume').addEventListener('click', closePauseMenu);
const elBtnPauseBloom = document.getElementById('btn-pause-bloom');
elBtnPauseBloom.addEventListener('click', () => {
  const next = stadium.setBloom(!stadium.isBloom());
  elBtnPauseBloom.textContent = next ? '✨ Bloom FX: ON' : '✨ Bloom FX: OFF (Fast)';
});
elBtnPauseLobby.addEventListener('click', () => { closePauseMenu(); send({ type: 'lobby' }); });
elBtnPauseExitDrill.addEventListener('click', () => { closePauseMenu(); exitTrainingToHub(); });
elBtnPauseLeave.addEventListener('click', () => { closePauseMenu(); send({ type: 'leave_room' }); });
elBtnCam.addEventListener('click', () => {
  ballCamOn = !ballCamOn;
  elBtnCam.classList.toggle('active-cam', ballCamOn);
  if (elCamLabel) elCamLabel.textContent = ballCamOn ? 'Ball Cam [Q]' : 'Car Cam [Q]';
  else elBtnCam.textContent = ballCamOn ? 'Ball Cam [Q]' : 'Car Cam [Q]';
});
elBtnMute.addEventListener('click', toggleMute);
document.getElementById('btn-hint').addEventListener('click', () => elControlsHint.classList.toggle('hidden'));

// Fullscreen toggle (HUD + Navbar) with optional landscape lock on mobile!
function isFullscreenActive() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}
function syncFullscreenState() {
  document.body.classList.toggle('is-fullscreen', isFullscreenActive());
}
async function toggleFullscreen() {
  try {
    if (isFullscreenActive()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
      try { screen.orientation?.unlock?.(); } catch { }
    } else {
      const root = document.documentElement;
      if (root.requestFullscreen) await root.requestFullscreen();
      else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
      try { await screen.orientation?.lock?.('landscape'); } catch { }
    }
  } catch { }
  syncFullscreenState();
}
document.getElementById('btn-fullscreen')?.addEventListener('click', toggleFullscreen);
document.getElementById('btn-nav-fullscreen')?.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', syncFullscreenState);
document.addEventListener('webkitfullscreenchange', syncFullscreenState);

// --- Quick Chat System (Keys 1–6 on laptop, 💬 drawer & lobby bar on mobile!) ---
const elQcFeed = document.getElementById('qc-feed');
const elQcDrawer = document.getElementById('qc-drawer');
const elQcLobbyBar = document.getElementById('qc-lobby-bar');
const elBtnQc = document.getElementById('btn-qc');
let lastQcSentAt = 0;

function sendQuickChat(chatId) {
  if (!currentRoomId) return;
  const now = performance.now();
  if (now - lastQcSentAt < 900) return;
  lastQcSentAt = now;
  send({ type: 'quick_chat', chatId });
  elQcDrawer?.classList.add('hidden');
}

function showQuickChatMessage(msg) {
  if (!elQcFeed) return;
  const div = document.createElement('div');
  div.className = 'qc-msg' + (msg.team === 1 ? ' is-orange' : '');
  div.innerHTML = `<span class="qc-name">${escapeHtml(msg.name || 'Pilot')}:</span> <span>${escapeHtml(msg.text || '')}</span> <span class="qc-emoji">${escapeHtml(msg.emoji || '')}</span>`;
  elQcFeed.appendChild(div);
  while (elQcFeed.children.length > 4) elQcFeed.firstElementChild.remove();
  audio.playQuickChat();
  setTimeout(() => {
    div.classList.add('fade-out');
    setTimeout(() => div.remove(), 380);
  }, 4200);
}

function populateQuickChatButtons(container) {
  if (!container) return;
  container.innerHTML = '';
  for (const q of QUICK_CHATS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'qc-btn';
    b.innerHTML = `<span class="qc-key">${q.key}</span><span>${q.emoji} ${q.text}</span>`;
    b.addEventListener('click', () => {
      audio.unlock();
      sendQuickChat(q.id);
    });
    container.appendChild(b);
  }
}
populateQuickChatButtons(elQcDrawer);
populateQuickChatButtons(elQcLobbyBar);

elBtnQc?.addEventListener('click', () => elQcDrawer?.classList.toggle('hidden'));
window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (!currentRoomId) return;
  const m = /^Digit([1-6])$/.exec(e.code);
  if (m) sendQuickChat(Number(m[1]));
});
elBtnResetBall.addEventListener('click', () => {
  if (localTrainingActive) startTrainingDrill(trainingIndex);
  else send({ type: 'reset_ball' });
});
document.getElementById('btn-rematch').addEventListener('click', () => {
  rewardedForCurrentMatch = false;
  send({ type: 'start', options: { mode: 'match', duration: lobbyState?.duration || 180, difficulty: lobbyState?.difficulty || 'pro' } });
});
document.getElementById('btn-end-lobby').addEventListener('click', () => send({ type: 'lobby' }));
document.getElementById('btn-end-leave').addEventListener('click', () => send({ type: 'leave_room' }));
document.getElementById('btn-drill-next').addEventListener('click', () => {
  startTrainingDrill((trainingIndex + 1) % TRAINING_DRILLS.length);
});

// Build vibrant 5-card Training Drills row (matches esports reference UI!)
const DRILL_META = [
  { icon: '⚡', sub: 'Score the most goals!' },
  { icon: '🏁', sub: 'Make the perfect cross!' },
  { icon: '⚽', sub: 'Go high, score big!' },
  { icon: '⛳', sub: 'Bounce & score!' },
  { icon: '⏱', sub: 'Quick goals, fast!' },
];
const drillListEl = document.getElementById('drill-list');
TRAINING_DRILLS.forEach((drill, idx) => {
  const meta = DRILL_META[idx] || { icon: '⚡', sub: drill.desc };
  const b = document.createElement('button');
  b.className = `drill-card d${idx}`;
  b.innerHTML = `
    <span class="drill-ico">${meta.icon}</span>
    <span class="drill-meta">
      <span class="drill-title" style="display:block;">${idx + 1}. ${escapeHtml(drill.name)}</span>
      <span class="drill-sub" style="display:block;">${escapeHtml(meta.sub)}</span>
    </span>
    <span class="drill-arrow">→</span>
  `;
  b.addEventListener('click', () => {
    audio.unlock();
    startTrainingDrill(idx);
  });
  drillListEl.appendChild(b);
});

// Quick Play | Training Drills visual tab toggle
const elModeQuick = document.getElementById('mode-tab-quick');
const elModeDrills = document.getElementById('mode-tab-drills');
const elQuickRow = document.querySelector('.quick-cards-row');
elModeQuick?.addEventListener('click', () => {
  elModeQuick.classList.add('active');
  elModeDrills.classList.remove('active');
  elQuickRow?.classList.remove('hidden');
});
elModeDrills?.addEventListener('click', () => {
  elModeDrills.classList.add('active');
  elModeQuick.classList.remove('active');
  elQuickRow?.classList.add('hidden');
});

// Fetch room limits & active rooms
fetch(apiUrl('/api/info'))
  .then((r) => r.json())
  .then((info) => {
    if (info.maxRooms) maxRooms = info.maxRooms;
    if (Array.isArray(info.rooms)) renderRoomsList(info.rooms);
  })
  .catch(() => { });

// --- Local Zero-Latency Training Drills ---
function startTrainingDrill(idx) {
  localTrainingActive = true;
  trainingIndex = idx;
  const drill = TRAINING_DRILLS[idx];
  trainingCar = createCar('local-train', TEAM_BLUE, myName, myColor, false);
  trainingBall = createBall();
  trainingPads = createBoostPadStates();
  resetCar(trainingCar, drill.car.x, drill.car.y, drill.car.z, drill.car.yaw, drill.boost);
  resetBall(trainingBall, drill.ball.x, drill.ball.y, drill.ball.z);
  trainingBall.vel.x = drill.ball.vx;
  trainingBall.vel.y = drill.ball.vy;
  trainingBall.vel.z = drill.ball.vz;
  trainingTimer = drill.timeLimit;
  trainingGoalPause = 0;
  trainingEvents = [];

  elPortal.classList.add('hidden');
  elEnd.classList.add('hidden');
  elHud.classList.remove('hidden');
  inputCtrl.setVisible(true);
  elDrillHud.classList.remove('hidden');
  elBtnResetBall.classList.remove('hidden');
  elReplayBar.classList.add('hidden');
  elDrillName.textContent = drill.name;
  elDrillProgress.textContent = `${idx + 1}/${TRAINING_DRILLS.length}`;
  showBanner(drill.name.toUpperCase(), drill.desc, 1.5, '#fde047');
}

function exitTrainingToHub() {
  localTrainingActive = false;
  elDrillHud.classList.add('hidden');
  elBtnResetBall.classList.add('hidden');
  showPortalView(currentRoomId ? 'room' : 'hub');
}

function stepTraining(dt) {
  if (trainingGoalPause > 0) {
    trainingGoalPause -= dt;
    if (trainingGoalPause <= 0) startTrainingDrill((trainingIndex + 1) % TRAINING_DRILLS.length);
    return;
  }
  trainingSimTime += dt;
  trainingCar.input = inputCtrl.readInput();
  stepCar(trainingCar, dt, trainingSimTime, trainingEvents);
  stepBall(trainingBall, dt);
  resolveCarBallCollision(trainingCar, trainingBall, trainingSimTime, trainingEvents);
  stepBoostPads(trainingPads, [trainingCar], dt, trainingEvents);
  if (trainingEvents.length > 0) {
    handleEvents(trainingEvents, 'local-train');
    trainingEvents.length = 0;
  }
  trainingTimer -= dt;
  elDrillTimer.textContent = `${Math.max(0, trainingTimer).toFixed(1)}s`;
  if (trainingBall.visible && checkGoalScored(trainingBall.pos, trainingBall.radius) === TEAM_BLUE) {
    trainingBall.visible = false;
    effects.onGoalExplosion(trainingBall.pos.x, trainingBall.pos.y, trainingBall.pos.z, TEAM_BLUE);
    stadium.triggerGoalFlash(trainingBall.pos.x, trainingBall.pos.y, trainingBall.pos.z, TEAM_BLUE);
    triggerGoalScreenFlash(TEAM_BLUE);
    audio.playGoal();
    shakeAmount = 1.0;
    showBanner('GREAT SHOT!', 'Loading next drill…', 1.7, '#38bdf8');
    trainingGoalPause = 1.8;
  } else if (trainingTimer <= 0) {
    showBanner('TIME UP', 'Press R to retry!', 1.2, '#fb923c');
    startTrainingDrill(trainingIndex);
  }
}

// --- WebSocket Connection ---
function connect() {
  ws = new WebSocket(wsUrl());

  ws.onopen = () => {
    elConn.classList.remove('offline');
    if (elConnText) elConnText.textContent = 'Online';
  };

  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }

    if (msg.type === 'welcome') {
      myId = msg.id;
      if (msg.maxRooms) maxRooms = msg.maxRooms;
      renderRoomsList(msg.rooms || []);
      if (authMode === 'none') showPortalView('auth');
      else showPortalView(currentRoomId ? 'room' : 'hub');
    } else if (msg.type === 'rooms_list') {
      if (msg.maxRooms) maxRooms = msg.maxRooms;
      renderRoomsList(msg.rooms || []);
    } else if (msg.type === 'room_joined') {
      clearTimeout(createWaitTimer);
      elModalCreate.classList.add('hidden');
      elModalPw.classList.add('hidden');
      pendingPwRoomId = null;
      currentRoomId = msg.roomId;
      currentHostId = msg.hostId;
      myTeam = msg.team;
      rewardedForCurrentMatch = false;
      renderLobby(msg.lobby);
      showPortalView('room');
    } else if (msg.type === 'room_left') {
      celebrationActive = false;
      victoryMvpId = null;
      stopVictoryConfetti();
      closePauseMenu();
      currentRoomId = null;
      currentHostId = null;
      serverState = null;
      pruneCarMeshes(new Set());
      if (msg.reason) showToast(msg.reason, 5);
      showPortalView(authMode === 'none' ? 'auth' : 'hub');
    } else if (msg.type === 'room_error') {
      clearTimeout(createWaitTimer);
      if (msg.code === 'WRONG_PASSWORD' && !elModalPw.classList.contains('hidden')) {
        elPwErr.textContent = msg.error;
        elPwErr.classList.remove('hidden');
      } else if (!elModalCreate.classList.contains('hidden')) {
        elCreateErr.textContent = msg.error;
        elCreateErr.classList.remove('hidden');
      } else {
        showToast(msg.error || 'Room error.');
      }
    } else if (msg.type === 'lobby') {
      currentRoomId = msg.roomId || currentRoomId;
      currentHostId = msg.hostId || currentHostId;
      renderLobby(msg);
      updateHostVisibility();
    } else if (msg.type === 'quick_chat') {
      showQuickChatMessage(msg);
    } else if (msg.type === 'pong') {
      pingMs = Math.max(1, Math.round(performance.now() - msg.t));
      if (elPingVal) elPingVal.textContent = `${pingMs}ms`;
      else elPing.textContent = `${pingMs} ms`;
    } else if (msg.type === 'state') {
      serverState = msg;
      if (!localTrainingActive) {
        syncPhaseUI(msg);
        if (msg.events) handleEvents(msg.events, myId);
      }
    }
  };

  ws.onclose = () => {
    elConn.classList.add('offline');
    if (elConnText) elConnText.textContent = 'Reconnecting…';
    setTimeout(connect, 1500);
  };
}

connect();
setInterval(() => {
  if (ws && ws.readyState === 1) send({ type: 'ping', t: performance.now() });
}, 2000);

// --- Renderers ---
const EMPTY_ROOMS_HTML = elRoomsList.innerHTML;

function renderRoomsList(list) {
  roomsList = Array.isArray(list) ? list : [];
  elRoomsCount.textContent = `${roomsList.length} / ${maxRooms}`;
  elBtnOpenCreate.disabled = roomsList.length >= maxRooms;
  elBtnOpenCreate.textContent = roomsList.length >= maxRooms ? '5/5 Full' : '+ Create Room';

  if (roomsList.length === 0) {
    elRoomsList.innerHTML = EMPTY_ROOMS_HTML;
    return;
  }

  elRoomsList.innerHTML = '';
  for (const r of roomsList) {
    const card = document.createElement('div');
    card.className = 'room-card';

    const format = r.maxPlayers === 2 ? '1v1' : r.maxPlayers === 4 ? '2v2' : '3v3';
    const status = r.phase === 'lobby'
      ? 'Lobby'
      : r.phase === 'ended'
        ? 'Finished'
        : r.mode === 'freeplay'
          ? 'Freeplay'
          : `Live ${r.scores[0]}–${r.scores[1]}`;

    const top = document.createElement('div');
    top.className = 'room-card-top';
    top.innerHTML = `
      <div>
        <div class="room-card-name">${escapeHtml(r.name)} ${r.hasPassword ? '🔒' : ''}</div>
        <div class="room-card-meta">${format} • Host: ${escapeHtml(r.hostName || '—')}</div>
      </div>
      <span class="room-code-pill">${escapeHtml(r.id)}</span>
    `;

    const foot = document.createElement('div');
    foot.className = 'room-card-foot';
    foot.innerHTML = `<span class="room-card-meta">${r.humans}/${r.maxPlayers} players • ${status}</span>`;

    const joinBtn = document.createElement('button');
    if (r.humans >= r.maxPlayers) {
      joinBtn.className = 'btn btn-ghost';
      joinBtn.textContent = 'Full';
      joinBtn.disabled = true;
    } else {
      joinBtn.className = 'btn btn-primary';
      joinBtn.style.padding = '6px 12px';
      joinBtn.textContent = r.hasPassword ? 'Unlock' : 'Join';
      joinBtn.addEventListener('click', () => {
        audio.unlock();
        if (r.hasPassword) openPasswordModal(r.id, r.name);
        else send({ type: 'join_room', roomId: r.id, profile: myProfile() });
      });
    }
    foot.appendChild(joinBtn);
    card.appendChild(top);
    card.appendChild(foot);
    elRoomsList.appendChild(card);
  }
}

function renderLobby(lobby) {
  lobbyState = lobby;
  elActiveRoomName.textContent = lobby.roomName || 'Arena';
  elBtnCopyCode.textContent = lobby.roomId || '------';
  elActiveRoomLock.classList.toggle('hidden', !lobby.hasPassword);
  const fmt = lobby.maxPlayers === 2 ? '1v1' : lobby.maxPlayers === 4 ? '2v2' : '3v3';
  elActiveRoomMeta.textContent = `${fmt} • ${Math.round((lobby.duration || 180) / 60)} min • Auto-closes if idle 5m`;

  elListBlue.innerHTML = '';
  elListOrange.innerHTML = '';
  const tabRows = [];

  takenColors.clear();
  for (const p of lobby.players) {
    if (p.id === myId) {
      myTeam = p.team;
      myColor = p.color;
    } else if (p.color) {
      takenColors.set(p.color, p.name);
    }
    const item = document.createElement('div');
    item.className = 'player-item';
    const youPlain = p.id === myId ? ' (you)' : '';
    const you = p.id === myId ? '<span class="rl-player-you">(you)</span>' : '';
    const ringStyle = p.color ? `style="border-color:${p.color};"` : '';
    const avatarSvg = p.isBot
      ? `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2a1.2 1.2 0 011.2 1.2v1.8h2.3A3.5 3.5 0 0119 8.5v7a3.5 3.5 0 01-3.5 3.5h-7A3.5 3.5 0 015 15.5v-7A3.5 3.5 0 018.5 5h2.3V3.2A1.2 1.2 0 0112 2zM9.2 10.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3zm5.6 0a1.5 1.5 0 100 3 1.5 1.5 0 000-3z"/></svg>`
      : `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm0 2c-4.2 0-7.5 2.2-7.5 5v1h15v-1c0-2.8-3.3-5-7.5-5z"/></svg>`;
    const badge = p.isHost
      ? '<span class="host-badge"><svg viewBox="0 0 24 24" width="12" height="12" fill="#facc15" aria-hidden="true"><path d="M3 18L1 7l6 4 5-7 5 7 6-4-2 11H3z"/></svg>HOST</span>'
      : p.isBot
        ? '<span class="bot-badge">BOT</span>'
        : '';
    const rankHtml = p.isBot ? '' : rankBadgeHtml(p.id === myId ? stats.trophies : (p.trophies || 0), true);
    item.innerHTML = `<span class="rl-player-left"><span class="rl-avatar-dot" ${ringStyle}>${avatarSvg}</span><span class="rl-player-name">${escapeHtml(p.name)}${you}</span>${rankHtml}</span>${badge}`;
    (p.team === 0 ? elListBlue : elListOrange).appendChild(item);
    tabRows.push(`<tr><td>${escapeHtml(p.name)}${youPlain} ${rankHtml}</td><td style="color:${p.team === 0 ? '#60a5fa' : '#fb923c'}">${p.team === 0 ? 'BLUE' : 'ORANGE'}</td><td>${p.goals}</td><td>${p.score}</td></tr>`);
  }
  elTabBody.innerHTML = tabRows.join('');
  updateSwatchStates();

  // Hide the "Switch to …" button for the team you're already on
  document.getElementById('btn-join-blue').classList.toggle('hidden', myTeam === 0);
  document.getElementById('btn-join-orange').classList.toggle('hidden', myTeam === 1);

  // Insufficient players check: prompt host clearly to add a bot or share room code
  const blueCount = lobby.players.filter((p) => p.team === 0).length;
  const orangeCount = lobby.players.filter((p) => p.team === 1).length;
  const needsOpponent = blueCount === 0 || orangeCount === 0;
  const isHost = currentRoomId && myId && currentHostId === myId;
  const perTeamMax = Math.max(1, Math.floor((lobby.maxPlayers || 6) / 2));
  const needsFill = blueCount < perTeamMax || orangeCount < perTeamMax;
  document.getElementById('lobby-bot-banner')?.classList.toggle('hidden', !needsOpponent);
  document.getElementById('btn-add-bot-start')?.classList.toggle('hidden', !(needsOpponent && isHost));
  document.getElementById('btn-fill-bots')?.classList.toggle('hidden', !(needsFill && isHost));
}

function renderLiveScoreboard(carsObj) {
  if (!carsObj) return;
  const rows = Object.entries(carsObj)
    .map(([id, c]) => ({ id, ...c }))
    .sort((a, b) => (a.team - b.team) || ((b.score || 0) - (a.score || 0)));
  elTabBody.innerHTML = rows.map((p) => {
    const you = p.id === myId ? ' (you)' : '';
    const teamColor = p.team === 0 ? '#60a5fa' : '#fb923c';
    const teamName = p.team === 0 ? 'BLUE' : 'ORANGE';
    const rankHtml = p.bot ? '' : rankBadgeHtml(p.id === myId ? stats.trophies : (p.trophies || 0), true);
    return `<tr><td>${escapeHtml(p.name)}${you} ${rankHtml}</td><td style="color:${teamColor}">${teamName}</td><td>${p.goals ?? 0}</td><td>${p.score ?? 0}</td></tr>`;
  }).join('');
}

function syncPhaseUI(st) {
  const phase = st.phase;
  if (phase === 'lobby') {
    if (celebrationActive) {
      celebrationActive = false;
      victoryMvpId = null;
      stopVictoryConfetti();
    }
    closePauseMenu();
    rewardedForCurrentMatch = false;
    showPortalView(currentRoomId ? 'room' : 'hub');
  } else if (phase === 'ended') {
    inputCtrl.setVisible(false);
    elPortal.classList.add('hidden');
    elHud.classList.remove('hidden');
    elEnd.classList.remove('hidden');
    elReplayBar.classList.add('hidden');
    updateHostVisibility();

    const [b, o] = st.scores;
    const isForfeit = st.endReason === 'forfeit';
    const winner = (st.winner === 0 || st.winner === 1) ? st.winner : (b > o ? 0 : o > b ? 1 : -1);

    elEnd.classList.toggle('theme-blue', winner === 0);
    elEnd.classList.toggle('theme-orange', winner === 1);
    elEnd.classList.toggle('theme-draw', winner === -1);

    document.getElementById('end-kicker').textContent = winner === -1
      ? 'FULL TIME'
      : isForfeit
        ? 'VICTORY BY FORFEIT'
        : 'CHAMPIONS OF THE ARENA';
    document.getElementById('end-title').textContent = winner === 0
      ? 'BLUE WINS!'
      : winner === 1
        ? 'ORANGE WINS!'
        : 'DRAW MATCH!';
    document.getElementById('end-score').textContent = `${b} — ${o}`;
    document.getElementById('end-score-b').textContent = String(b);
    document.getElementById('end-score-o').textContent = String(o);

    // Pick Match MVP (highest score on winning team; tie-break by goals; overall on draw)
    const carList = Object.entries(st.cars || {}).map(([id, c]) => ({ id, ...c }));
    const winPool = (winner === 0 || winner === 1) ? carList.filter((c) => c.team === winner) : carList;
    const mvpPool = winPool.length > 0 ? winPool : carList;
    mvpPool.sort((a, x) => ((x.score || 0) - (a.score || 0)) || ((x.goals || 0) - (a.goals || 0)));
    const mvp = mvpPool[0] || null;

    const elMvpCard = document.getElementById('mvp-card');
    if (mvp) {
      victoryMvpId = mvp.id;
      elMvpCard.classList.remove('hidden');
      const mvpAv = document.getElementById('mvp-avatar');
      mvpAv.style.background = mvp.color || (mvp.team === 0 ? '#0ea5e9' : '#f97316');
      mvpAv.textContent = (mvp.name || '?').slice(0, 1).toUpperCase();
      document.getElementById('mvp-name').textContent = `${mvp.name || 'Pilot'}${mvp.id === myId ? ' (YOU)' : ''}`;
      const mvpTeamEl = document.getElementById('mvp-team-label');
      const mvpRank = !mvp.bot ? ` • ${getRankTier(mvp.id === myId ? stats.trophies : (mvp.trophies || 0)).icon} ${getRankTier(mvp.id === myId ? stats.trophies : (mvp.trophies || 0)).name.toUpperCase()}` : '';
      mvpTeamEl.textContent = (mvp.team === 0 ? 'BLUE TEAM' : 'ORANGE TEAM') + mvpRank;
      mvpTeamEl.classList.toggle('is-orange', mvp.team === 1);
      document.getElementById('mvp-goals').textContent = String(mvp.goals ?? 0);
      document.getElementById('mvp-score').textContent = String(mvp.score ?? 0);
    } else {
      victoryMvpId = null;
      elMvpCard.classList.add('hidden');
    }

    // Winning team roster strip (exclude MVP since they're featured above)
    const rosterEl = document.getElementById('victory-roster');
    const teammates = mvpPool.filter((p) => p.id !== mvp?.id);
    rosterEl.innerHTML = teammates.map((p) => `
      <span class="v-roster-chip">
        <span class="v-roster-dot" style="background:${p.color || '#38bdf8'}"></span>
        ${escapeHtml(p.name || 'Pilot')}${p.id === myId ? ' (you)' : ''} • ${p.goals ?? 0}G / ${p.score ?? 0}P
      </span>
    `).join('');

    const myCar = st.cars?.[myId];
    const didWin = !!(myCar && winner === myCar.team);
    const isMvp = !!(didWin && mvp && mvp.id === myId);
    const trophyGain = didWin ? (isMvp ? 60 : 40) : 0;
    if (!rewardedForCurrentMatch && myCar) {
      rewardedForCurrentMatch = true;
      stats.matches++;
      if (didWin) {
        stats.wins++;
        stats.trophies += trophyGain;
      }
      saveStats(didWin, isMvp);
    }
    if (!celebrationActive) {
      celebrationActive = true;
      victoryFireworkTimer = 0.05;
      replayVictoryAnimations();
      startVictoryConfetti(winner);
      audio.playVictoryFanfare();
    }
    const elEndReward = document.getElementById('end-reward');
    elEndReward.classList.toggle('hidden', !didWin);
    if (didWin) {
      elEndReward.textContent = isMvp
        ? '+60 TROPHIES 🏆 (+40 WIN • +20 MVP)'
        : '+40 TROPHIES 🏆';
    }
    document.getElementById('end-sub').textContent = isForfeit
      ? `All opponents left — automatic victory! Lobby in ${st.postGame || 0}s…`
      : `Returning to room lobby in ${st.postGame || 0}s…`;
  } else {
    if (celebrationActive) {
      celebrationActive = false;
      victoryMvpId = null;
      stopVictoryConfetti();
    }
    inputCtrl.setVisible(phase !== 'replay');
    elPortal.classList.add('hidden');
    elEnd.classList.add('hidden');
    elHud.classList.remove('hidden');
    elDrillHud.classList.add('hidden');
    elBtnResetBall.classList.toggle('hidden', st.mode !== 'freeplay');
    elReplayBar.classList.toggle('hidden', phase !== 'replay');
    if (phase === 'replay' && st.replay) {
      elReplayScorer.textContent = st.replay.scorer ? `SCORED BY ${st.replay.scorer}` : '';
    }
  }

  elScoreBlue.textContent = st.scores[0];
  elScoreOrange.textContent = st.scores[1];
  elClock.textContent = st.mode === 'freeplay' ? 'FREE' : (st.ot ? `+${formatClock(st.clock)}` : formatClock(st.clock));
  elOT.classList.toggle('hidden', !st.ot);
  if (!elTabBoard.classList.contains('hidden') && st.cars) {
    renderLiveScoreboard(st.cars);
  }
}

function handleEvents(events, localCarId) {
  for (const ev of events) {
    switch (ev.type) {
      case 'jump': if (ev.id === localCarId) audio.playJump(); break;
      case 'flip': if (ev.id === localCarId) audio.playFlip(); break;
      case 'supersonic':
        effects.onSupersonic(ev.x, ev.y, ev.z);
        if (ev.id === localCarId) audio.playSupersonic();
        break;
      case 'strike':
        effects.onStrike(ev.x, ev.y, ev.z, ev.tier);
        audio.playStrike(ev.power, ev.tier);
        if (ev.tier >= 2 && ev.id === localCarId) shakeAmount = Math.max(shakeAmount, 0.35);
        break;
      case 'pad':
        effects.onPadPickup(ev.x, ev.y, ev.z, ev.big);
        if (ev.id === localCarId) audio.playPad(ev.big);
        break;
      case 'countdown':
        audio.playCountdown(ev.value);
        showBanner(String(ev.value), '', 0.85, ev.value === 1 ? '#fde047' : '#ffffff');
        break;
      case 'kickoff_go':
        audio.playCountdown(0);
        showBanner('GO!', '', 0.85, '#39ff14');
        break;
      case 'goal':
        effects.onGoalExplosion(ev.x, ev.y, ev.z, ev.team);
        stadium.triggerGoalFlash(ev.x, ev.y, ev.z, ev.team);
        triggerGoalScreenFlash(ev.team);
        audio.playGoal();
        shakeAmount = 1.25;
        showBanner(
          ev.team === 0 ? 'BLUE SCORES!' : 'ORANGE SCORES!',
          `${ev.scorer}  •  ${ev.speed} km/h`,
          2.2,
          ev.team === 0 ? '#38bdf8' : '#fb923c',
        );
        break;
      case 'overtime':
        audio.playWhistle();
        showBanner('OVERTIME!', 'NEXT GOAL WINS', 2.0, '#ffd000');
        break;
      case 'match_end':
        audio.playWhistle();
        break;
      default: break;
    }
  }
}

// --- Car Mesh Helpers ---
function ensureCarMesh(id, team, name, color, isLocal) {
  let cm = carMeshes.get(id);
  if (!cm) {
    cm = createCarMesh(id, team, name, color, isLocal);
    stadium.scene.add(cm.root);
    carMeshes.set(id, cm);
  } else {
    cm.setStyle(team, name, color);
  }
  return cm;
}

function pruneCarMeshes(activeIds) {
  for (const [id, cm] of carMeshes) {
    if (!activeIds.has(id)) {
      stadium.scene.remove(cm.root);
      cm.dispose();
      carMeshes.delete(id);
    }
  }
}

// --- Camera Helpers (zero per-frame allocations!) ---
const tmpVec = new THREE.Vector3();
const tmpForward = new THREE.Vector3();
const tmpHoriz = new THREE.Vector3();
const tmpBallTarget = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpBallQuat = new THREE.Quaternion();
const desiredCamPos = new THREE.Vector3();
const desiredCamLook = new THREE.Vector3();

function updateCarCamera(carPos, carQuat, carSpeed, ballPos, dt) {
  tmpForward.set(0, 0, 1).applyQuaternion(carQuat);
  let lookDir;
  if (ballCamOn && ballPos) {
    lookDir = tmpVec.subVectors(ballPos, carPos);
    if (lookDir.lengthSq() > 0.2) lookDir.normalize();
    else lookDir.copy(tmpForward);
  } else {
    lookDir = tmpVec.copy(tmpForward);
  }
  tmpHoriz.set(lookDir.x, 0, lookDir.z);
  if (tmpHoriz.lengthSq() < 0.01) tmpHoriz.set(tmpForward.x, 0, tmpForward.z);
  tmpHoriz.normalize();

  const camDist = 7.4;
  const camHeight = ballCamOn ? Math.max(2.6, 3.0 - lookDir.y * 1.4) : 2.8;
  desiredCamPos.set(
    Math.max(-ARENA.halfWidth + 1.2, Math.min(ARENA.halfWidth - 1.2, carPos.x - tmpHoriz.x * camDist)),
    Math.max(1.1, Math.min(ARENA.height - 1.2, carPos.y + camHeight)),
    Math.max(-ARENA.halfLength + 1.2, Math.min(ARENA.halfLength - 1.2, carPos.z - tmpHoriz.z * camDist)),
  );
  if (ballCamOn && ballPos) {
    desiredCamLook.set(
      carPos.x * 0.3 + ballPos.x * 0.7,
      Math.max(0.8, carPos.y * 0.28 + ballPos.y * 0.72),
      carPos.z * 0.3 + ballPos.z * 0.7,
    );
  } else {
    desiredCamLook.set(carPos.x + tmpForward.x * 10, carPos.y + 1.1, carPos.z + tmpForward.z * 10);
  }

  const alpha = 1 - Math.exp(-(ballCamOn ? 9.5 : 13) * dt);
  smoothCamPos.lerp(desiredCamPos, alpha);
  smoothCamLook.lerp(desiredCamLook, alpha);

  const speedFrac = Math.max(0, Math.min(1, (carSpeed - CAR_CFG.maxDriveSpeed) / (CAR_CFG.maxBoostSpeed - CAR_CFG.maxDriveSpeed)));
  const targetFov = 72 + speedFrac * 15;
  smoothFov += (targetFov - smoothFov) * Math.min(1, dt * 6);
  if (Math.abs(stadium.camera.fov - smoothFov) > 0.08) {
    stadium.camera.fov = smoothFov;
    stadium.camera.updateProjectionMatrix();
  }

  let sx = 0, sy = 0;
  if (shakeAmount > 0.01) {
    sx = (Math.random() - 0.5) * shakeAmount * 1.4;
    sy = (Math.random() - 0.5) * shakeAmount * 1.4;
    shakeAmount = Math.max(0, shakeAmount - dt * 2.2);
  }
  stadium.camera.position.set(smoothCamPos.x + sx, smoothCamPos.y + sy, smoothCamPos.z);
  stadium.camera.lookAt(smoothCamLook);
}

// --- Main Render Loop ---
let lastFrame = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const timeSec = now * 0.001;

  if (bannerTimer > 0) {
    bannerTimer -= dt;
    if (bannerTimer <= 0) elBanner.classList.add('hidden');
  }
  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) elGlobalToast.classList.add('hidden');
  }

  if (localTrainingActive) {
    stepTraining(dt);
    pruneCarMeshes(new Set(['local-train']));
    const cm = ensureCarMesh('local-train', TEAM_BLUE, myName, myColor, true);
    cm.root.position.set(trainingCar.pos.x, trainingCar.pos.y, trainingCar.pos.z);
    cm.root.quaternion.set(trainingCar.quat.x, trainingCar.quat.y, trainingCar.quat.z, trainingCar.quat.w);
    cm.updateEffects(trainingCar.boostTier, trainingCar.wheelSteer, trainingCar.wheelSpin, timeSec);
    if (trainingCar.boostTier >= 1) effects.onBoostTrail(cm.root.position, cm.root.quaternion, trainingCar.boostTier, 'local-train', timeSec);
    if (trainingCar.sliding && trainingCar.grounded) effects.onDriftSpark(trainingCar.pos.x, trainingCar.pos.y - 0.25, trainingCar.pos.z);

    stadium.ballMesh.visible = trainingBall.visible;
    stadium.ballMesh.position.set(trainingBall.pos.x, trainingBall.pos.y, trainingBall.pos.z);
    stadium.ballMesh.quaternion.set(trainingBall.quat.x, trainingBall.quat.y, trainingBall.quat.z, trainingBall.quat.w);
    if (trainingBall.visible) effects.onBallTrail(trainingBall.pos, Math.hypot(trainingBall.vel.x, trainingBall.vel.y, trainingBall.vel.z), trainingBall.lastHitTeam, timeSec);
    stadium.updateBallIndicator(trainingBall.pos, trainingBall.visible);
    stadium.updatePads(trainingPads.map((p) => p.available), timeSec);

    const spd = Math.hypot(trainingCar.vel.x, trainingCar.vel.y, trainingCar.vel.z);
    updateBoostGauge(trainingCar.boost, trainingCar.boostTier);
    updateSpeedHud(spd, trainingCar.boostTier);
    audio.updateCar(Math.min(1, spd / CAR_CFG.maxBoostSpeed), trainingCar.boostTier, true);

    updateCarCamera(cm.root.position, cm.root.quaternion, spd, stadium.ballMesh.position, dt);
    effects.update(dt);
    stadium.render(timeSec, dt);
    return;
  }

  if (ws && ws.readyState === 1 && serverState && serverState.phase !== 'lobby' && serverState.phase !== 'ended') {
    const inp = inputCtrl.readInput();
    if (inp.jumpPressed) lastJumpEdge = true;
    const key = `${inp.throttle.toFixed(2)},${inp.steer.toFixed(2)},${inp.airPitch.toFixed(2)},${inp.boost?1:0},${inp.jump?1:0},${inp.powerslide?1:0},${inp.airRoll?1:0}`;
    if (lastJumpEdge || (key !== lastInputKey && now - lastInputSentAt > 20) || now - lastInputSentAt > 50) {
      lastInputSentAt = now;
      lastInputKey = key;
      ws.send(JSON.stringify({ type: 'input', input: { ...inp, jumpPressed: lastJumpEdge } }));
      lastJumpEdge = false;
    }
  }

  if (serverState) {
    const activeIds = new Set();
    let localPos = null, localQuat = null, localSpd = 0, localBoost = 0, localTier = 0;

    for (const [id, c] of Object.entries(serverState.cars)) {
      activeIds.add(id);
      const cm = ensureCarMesh(id, c.team, c.name, c.color, id === myId);
      const targetPos = tmpVec.set(c.p[0], c.p[1], c.p[2]);
      tmpQuat.set(c.q[0], c.q[1], c.q[2], c.q[3]);
      if (cm.root.position.distanceTo(targetPos) > 8) {
        cm.root.position.copy(targetPos);
        cm.root.quaternion.copy(tmpQuat);
      } else {
        const lerpF = 1 - Math.exp(-18 * dt);
        cm.root.position.lerp(targetPos, lerpF);
        cm.root.quaternion.slerp(tmpQuat, lerpF);
      }
      cm.updateEffects(c.b, c.ws || 0, c.sp || 0, timeSec);
      if (c.b >= 1) effects.onBoostTrail(cm.root.position, cm.root.quaternion, c.b, id, timeSec);
      if (c.sl && c.p[1] < 0.7) effects.onDriftSpark(c.p[0], c.p[1] - 0.25, c.p[2]);
      if (id === myId) {
        localPos = cm.root.position;
        localQuat = cm.root.quaternion;
        localSpd = c.v ? Math.hypot(c.v[0], c.v[1], c.v[2]) : 0;
        localBoost = c.boost;
        localTier = c.b;
      }
    }
    pruneCarMeshes(activeIds);

    const b = serverState.ball;
    const bVis = b.vis !== false && b.v !== false;
    stadium.ballMesh.visible = bVis;
    tmpBallTarget.set(b.p[0], b.p[1], b.p[2]);
    if (stadium.ballMesh.position.distanceTo(tmpBallTarget) > 10) stadium.ballMesh.position.copy(tmpBallTarget);
    else stadium.ballMesh.position.lerp(tmpBallTarget, 1 - Math.exp(-20 * dt));
    tmpBallQuat.set(b.q[0], b.q[1], b.q[2], b.q[3]);
    stadium.ballMesh.quaternion.slerp(tmpBallQuat, 1 - Math.exp(-20 * dt));
    if (bVis && b.v) effects.onBallTrail(stadium.ballMesh.position, Math.hypot(b.v[0], b.v[1], b.v[2]), -1, timeSec);
    stadium.updateBallIndicator(stadium.ballMesh.position, bVis);
    stadium.updatePads(serverState.pads, timeSec);

    if (serverState.phase === 'lobby') {
      const angle = timeSec * 0.18;
      stadium.camera.position.set(Math.cos(angle) * 38, 15 + Math.sin(angle * 0.7) * 3, Math.sin(angle) * 46);
      stadium.camera.lookAt(0, 2.2, 0);
      elSpeedVignette?.classList.remove('active');
      audio.updateCar(0, 0, false);
    } else if (serverState.phase === 'ended') {
      // Grand hero camera orbiting around the Match MVP's car + celebratory sky fireworks!
      const mvpMesh = victoryMvpId ? carMeshes.get(victoryMvpId) : null;
      const focusX = mvpMesh ? mvpMesh.root.position.x : 0;
      const focusY = mvpMesh ? mvpMesh.root.position.y + 0.9 : 2.0;
      const focusZ = mvpMesh ? mvpMesh.root.position.z : 0;
      const orbitR = mvpMesh ? 9.5 : 34;
      const orbitH = mvpMesh ? 3.8 + Math.sin(timeSec * 0.9) * 1.1 : 14;
      const angle = timeSec * 0.55;
      stadium.camera.position.set(focusX + Math.cos(angle) * orbitR, orbitH, focusZ + Math.sin(angle) * orbitR);
      stadium.camera.lookAt(focusX, focusY, focusZ);
      elSpeedVignette?.classList.remove('active');
      audio.updateCar(0, 0, false);

      victoryFireworkTimer -= dt;
      if (victoryFireworkTimer <= 0) {
        victoryFireworkTimer = 1.15;
        const winTeam = serverState.winner === 1 ? 1 : 0;
        effects.onGoalExplosion(
          focusX + (Math.random() - 0.5) * 24,
          7 + Math.random() * 8,
          focusZ + (Math.random() - 0.5) * 24,
          Math.random() < 0.35 ? (1 - winTeam) : winTeam,
        );
      }
    } else if (serverState.phase === 'replay' && serverState.replay) {
      const r = serverState.replay;
      const push = 1 - (r.progress || 0) * 0.24;
      const signZ = r.cz >= 0 ? -1 : 1;
      stadium.camera.position.set(r.cx + 15 * push, Math.max(4.5, r.cy + 6.5 * push), r.cz + signZ * 20 * push);
      stadium.camera.lookAt(stadium.ballMesh.position.x, stadium.ballMesh.position.y, stadium.ballMesh.position.z);
      stadium.camera.fov = 56;
      stadium.camera.updateProjectionMatrix();
      elSpeedVignette?.classList.remove('active');
      audio.updateCar(0, 0, false);
    } else if (localPos && localQuat) {
      updateCarCamera(localPos, localQuat, localSpd, stadium.ballMesh.position, dt);
      updateBoostGauge(localBoost, localTier);
      updateSpeedHud(localSpd, localTier);
      audio.updateCar(Math.min(1, localSpd / CAR_CFG.maxBoostSpeed), localTier, true);
    }
  } else {
    const angle = timeSec * 0.2;
    stadium.camera.position.set(Math.cos(angle) * 40, 16, Math.sin(angle) * 46);
    stadium.camera.lookAt(0, 2, 0);
  }

  effects.update(dt);
  stadium.render(timeSec, dt);
}

requestAnimationFrame(animate);
