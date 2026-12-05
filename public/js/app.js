import { createGame } from './game.js';
import * as S from './sprites.js';
import { initMinigames } from './minigames.js';

const socket = io();
const $ = s => document.querySelector(s);
const call = (ev, data = {}) => new Promise(res => socket.emit(ev, data, res));

const st = {
  active: false, catalog: null, me: null, myId: null, house: null, players: new Map(),
  scene: 'public', edit: { on: false, sel: null }, bubbles: new Map(), music: null, musicAt: 0, phase: 'day', modal: false, fx: [], sky: null, zoom: Number(localStorage.getItem('zoom')) || 1,
};
let todos = [], shopCat = 'look', sitSince = 0;

// ---------- 小工具 ----------
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') e.style.cssText = v;
    else if (v !== false && v !== null && v !== undefined) e[k] = v;
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
}
const fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
function toast(text) {
  const t = el('div', { class: 'toast' }, text);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3200);
}
async function act(ev, data) {
  const r = await call(ev, data);
  if (r && r.error) toast(r.error);
  return r && !r.error ? r : null;
}
function show(name) {
  for (const id of ['auth', 'lobby', 'game']) $('#' + id).classList.toggle('hidden', id !== name);
  st.active = name === 'game';
}
const fmt = sec => {
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  return h ? `${h} 小時 ${m % 60} 分` : `${m} 分`;
};
const clock = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const me = () => st.players.get(st.myId);
const ITEMS = () => st.catalog.ITEMS;
const icon = (id, base) => el('img', { src: S.iconURL(id, ITEMS()[id], base), alt: '' });

// ---------- 登入 ----------
function onAuthed(r) {
  localStorage.setItem('token', r.token);
  st.me = r.me; st.myId = r.me.id; st.catalog = r.catalog;
  if (r.house) return enterHouse(r.house, true);
  show('lobby');
  loadLobby();
}
// 記住自己在哪間自習室、哪個場景、坐在哪：伺服器重新啟動後可以自己走回去
function savePlace() {
  const m = me();
  if (st.house && m) sessionStorage.setItem('place', JSON.stringify({ hid: st.house.id, scene: st.scene, sit: m.sit }));
}
async function auth(ev) {
  const r = await call(ev, { name: $('#a-name').value, pass: $('#a-pass').value });
  if (r.error) { $('#a-err').textContent = r.error; return; }
  $('#a-err').textContent = '';
  onAuthed(r);
}
$('#a-login').onclick = () => auth('login');
$('#a-reg').onclick = () => auth('register');
$('#a-pass').addEventListener('keydown', e => { if (e.key === 'Enter') auth('login'); });
$('#l-logout').onclick = async () => {
  await call('logout', { token: localStorage.getItem('token') });
  localStorage.removeItem('token'); sessionStorage.removeItem('place');
  show('auth');
};
// 斷線時不離開畫面，只顯示提示；重新連上後回到原本的位置
let offline = false;
socket.on('disconnect', () => { offline = true; if (st.active) $('#net').classList.remove('hidden'); });
socket.on('connect', async () => {
  $('#net').classList.add('hidden');
  const token = localStorage.getItem('token');
  if (!token) return show('auth');
  const r = await call('resume', { token });
  if (r.error) { localStorage.removeItem('token'); return show('auth'); }
  const wasActive = st.active, wasOffline = offline;
  offline = false;
  let place = null;
  try { place = JSON.parse(sessionStorage.getItem('place')); } catch { /* 沒有記錄 */ }
  onAuthed(r);
  if (r.house) { if (wasOffline) toast('已重新連線，位置和計時都還在'); return; }
  // 伺服器那邊已經沒有我的位置（例如伺服器重新啟動過）：自己走回去
  if (place) {
    const j = await call('house:join', { id: place.hid });
    if (j && j.ok) {
      enterHouse(j.house, true);
      if (place.scene !== 'public') { const g = await call('scene:go', { scene: place.scene }); if (g && g.ok) applyMe(g.p); }
      if (place.sit !== null && place.sit !== undefined) { const s = await call('sit', { desk: place.sit }); if (s && s.ok) applyMe(s.p); }
      if (wasOffline) toast('連線中斷過，已幫你回到原本的位置');
      return;
    }
    sessionStorage.removeItem('place');
  }
  if (wasActive) toast('連線中斷過，已回到大廳');
});
// 請瀏覽器不要把這個分頁凍結（讀書時分頁通常在背景）
if (navigator.locks) navigator.locks.request('study-room-keepalive', { mode: 'shared' }, () => new Promise(() => {})).catch(() => {});
socket.on('kicked', msg => { toast(msg); localStorage.removeItem('token'); show('auth'); });

{ // 登入頁的小圖示
  const g = $('#logo').getContext('2d');
  const looks = [
    { skin: 0, hair: 'short', hairColor: 0, shirt: 'shirt_blue', hat: null, glasses: 'glasses_round' },
    { skin: 1, hair: 'long', hairColor: 4, shirt: 'shirt_pink', hat: 'hat_cat', glasses: null },
    { skin: 2, hair: 'spiky', hairColor: 1, shirt: 'shirt_green', hat: 'hat_phones', glasses: null },
    { skin: 0, hair: 'twin', hairColor: 3, shirt: 'shirt_sailor', hat: null, glasses: null },
    { skin: 3, hair: 'curly', hairColor: 1, shirt: 'shirt_suit', hat: null, glasses: 'glasses_sun' },
  ];
  looks.forEach((a, i) => g.drawImage(S.avatar(a, 'front', 0, false), i * 20, 0));
}

// ---------- 大廳 ----------
async function loadLobby() {
  $('#l-me').textContent = `${st.me.name} · ${st.me.coins} 金幣`;
  const r = await call('lobby:list');
  if (!r || r.error) return;
  const row = (h, extra) => el('li', {},
    el('span', { class: 'grow' }, h.name, ' ', el('small', {}, extra)),
    el('button', { class: 'btn small primary', onclick: () => join('house:join', { id: h.id }) }, '進入'));
  $('#l-mine').replaceChildren(...(r.mine.length ? r.mine.map(h => row(h, `${h.isOwner ? '你是房主' : '房主 ' + h.owner} · ${h.count}/10 人 · ${h.online} 人在線`))
    : [el('li', { class: 'empty' }, '還沒有加入任何有代碼的自習室')]));
  $('#l-pub').replaceChildren(...(r.pub.length ? r.pub.map(h => row(h, `房主 ${h.owner} · ${h.count}/10 人`))
    : [el('li', { class: 'empty' }, '目前沒有公開的自習室，自己開一間吧')]));
}
async function join(ev, data) {
  const r = await act(ev, data);
  if (r) enterHouse(r.house);
}
$('#c-go').onclick = () => join('house:create', { name: $('#c-name').value, code: $('#c-code').value });
$('#j-go').onclick = () => join('house:joinCode', { code: $('#j-code').value });
$('#l-refresh').onclick = loadLobby;

// ---------- 進入自習室 ----------
function enterHouse(h, quiet) {
  st.house = h;
  st.players = new Map(h.players.map(p => [p.id, p]));
  const mine = st.players.get(st.myId);
  st.scene = mine ? mine.scene : 'public';
  if (mine) mine.todayAt = Date.now();
  sitSince = mine && mine.sit !== null ? Date.now() - (mine.session || 0) * 1000 : 0;
  st.edit = { on: false, sel: null };
  st.bubbles.clear();
  setMusic(h.music);
  if (!quiet || !$('#chat-log').children.length) {
    $('#chat-log').replaceChildren();
    sysMsg(`歡迎來到「${h.name}」。走到沙發旁按 E 坐下，就會開始計時賺金幣；吧台可以泡咖啡和泡茶。`);
  }
  show('game');
  savePlace();
  renderAll();
  call('todo:list').then(r => { if (r.ok) { todos = r.todos; renderTodos(); } });
}
function leaveToLobby() {
  st.active = false; st.house = null; st.players.clear(); mini.close(); sessionStorage.removeItem('place');
  stopPlayer();
  show('lobby');
  loadLobby();
}
function applyMe(p) {
  const m = me();
  if (!m) return;
  const sceneChanged = st.scene !== p.scene;
  Object.assign(m, p);
  m.rx = p.x; m.ry = p.y; m.todayAt = Date.now();
  st.scene = p.scene;
  if (p.sit !== null && !sitSince) sitSince = Date.now() - (p.session || 0) * 1000;
  if (p.sit === null) sitSince = 0;
  if (sceneChanged) { st.edit = { on: false, sel: null }; syncMusic(); renderAll(); }
  renderHud();
  savePlace();
}

socket.on('me', m => { st.me = m; if (st.active) { renderHud(); renderShop(); renderBag(); renderTodos(); } });
socket.on('house:update', d => { if (!st.house) return; Object.assign(st.house, d); renderMembers(); renderBag(); });
socket.on('house:closed', msg => { toast(msg); leaveToLobby(); });
socket.on('player:join', p => { st.players.set(p.id, p); sysMsg(`${p.name} 進來了`); renderMembers(); });
socket.on('player:leave', id => {
  const p = st.players.get(id);
  if (p) sysMsg(`${p.name} 離開了`);
  st.players.delete(id); renderMembers();
});
socket.on('player:update', p => {
  const old = st.players.get(p.id);
  if (p.id === st.myId && old) {
    old.today = p.today; old.todayAt = Date.now(); old.avatar = p.avatar; old.cup = p.cup; old.away = p.away;
    if (old.sit !== p.sit) applyMe(p);
  } else if (old) {
    const snap = old.scene !== p.scene;
    Object.assign(old, p);
    if (snap) { old.rx = p.x; old.ry = p.y; }
  } else st.players.set(p.id, p);
  renderMembers();
});
socket.on('p:move', d => { const p = st.players.get(d.id); if (p && p.id !== st.myId) Object.assign(p, d); });
socket.on('notice', text => { toast(text); sysMsg(text); });

// ---------- HUD ----------
function sceneName() {
  if (st.scene === 'public') return '公共區';
  const m = st.house.members.find(mm => mm.slot === Number(st.scene.slice(1)));
  return m ? (m.id === st.myId ? '我的房間' : `${m.name} 的房間`) : '房間';
}
function renderHud() {
  if (!st.house || !st.me) return;
  const m = me();
  $('#h-house').textContent = st.house.name;
  $('#h-scene').textContent = sceneName();
  $('#h-coins').textContent = st.me.coins;
  $('#h-streak').textContent = st.me.streak;
  const sitting = m && m.sit !== null;
  // 伺服器每分鐘才送一次今日累計；中間的秒數用「距離上次更新過了多久」補上，不靠計數器累加
  const today = m ? m.today + (sitting && m.todayAt ? (Date.now() - m.todayAt) / 1000 : 0) : st.me.today;
  $('#h-today').textContent = fmt(today);
  $('#h-status').replaceChildren(el('span', { class: 'dot ' + (sitting ? 'focus' : 'break') }),
    sitting ? `專注中 ${clock(Math.max(0, Date.now() - sitSince) / 1000)}` : '休息中');
  const cup = m && m.cup;
  $('#h-cup').classList.toggle('hidden', !cup);
  if (cup) $('#h-cup').textContent = `${cup.type === 'tea' ? (st.catalog.TEAS[cup.bean] || '熱茶') : (st.catalog.COFFEE[cup.type]?.name || '咖啡')} ${cup.left}/4`;
}
setInterval(() => { if (st.active) renderHud(); }, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && st.active) renderHud(); });

// 點狀態列上的咖啡可以把它倒掉（想換一杯的時候用）
$('#h-cup').onclick = async () => {
  if (!confirm('要把手上這杯倒掉嗎？')) return;
  const r = await act('coffee:drop');
  if (r) applyMe(r.p);
};

// ---------- 天色：依時間連續變化 ----------
// 每一列：[幾點, 天空上方顏色, 天空下方顏色, 疊在場景上的色調 rgba, 燈光亮度, 星星亮度, 介面主題]
const SKY = [
  [0, '#23253a', '#34323e', [38, 36, 62, 0.5], 1, 1, 'night'],
  [4.6, '#23253a', '#34323e', [38, 36, 62, 0.5], 1, 1, 'night'],
  [5.4, '#4a4f7a', '#b98f9c', [84, 74, 118, 0.34], 0.7, 0.35, 'night'],
  [6.2, '#9fb0cf', '#f1c4a8', [250, 176, 140, 0.16], 0.25, 0, 'dusk'],
  [7.5, '#d6e0e8', '#efe6da', [255, 226, 196, 0.05], 0, 0, 'day'],
  [9, '#dfe6ea', '#e9e4dc', [255, 255, 255, 0], 0, 0, 'day'],
  [15.5, '#dfe6ea', '#e9e4dc', [255, 255, 255, 0], 0, 0, 'day'],
  [16.6, '#e6dccb', '#f3dcbc', [255, 196, 120, 0.09], 0.05, 0, 'day'],
  [17.4, '#e3c6a8', '#f6c896', [255, 170, 92, 0.16], 0.3, 0, 'dusk'],
  [18.1, '#c79aae', '#f2a37e', [240, 128, 100, 0.2], 0.6, 0, 'dusk'],
  [18.7, '#8273a6', '#d98f92', [130, 96, 140, 0.28], 0.85, 0.15, 'dusk'],
  [19.3, '#4c4d80', '#8f7696', [70, 62, 104, 0.4], 1, 0.5, 'night'],
  [20.3, '#2e3052', '#4a4660', [46, 42, 76, 0.47], 1, 0.9, 'night'],
  [21.5, '#23253a', '#34323e', [38, 36, 62, 0.5], 1, 1, 'night'],
  [24, '#23253a', '#34323e', [38, 36, 62, 0.5], 1, 1, 'night'],
];
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lerp = (a, b, k) => a + (b - a) * k;
const mixHex = (a, b, k) => { const x = hexRgb(a), y = hexRgb(b); return 'rgb(' + x.map((v, i) => Math.round(lerp(v, y[i], k))).join(',') + ')'; };
const PHASE_NAME = { auto: '自動', day: '白天', dusk: '黃昏', night: '夜晚' };
const PHASE_HOUR = { day: 12, dusk: 18.1, night: 22 };
function applyPhase() {
  const mode = localStorage.getItem('phase') || 'auto', d = new Date();
  const hour = mode === 'auto' ? d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 : PHASE_HOUR[mode];
  let i = 0;
  while (i < SKY.length - 2 && SKY[i + 1][0] <= hour) i++;
  const a = SKY[i], b = SKY[i + 1], k = Math.min(1, Math.max(0, (hour - a[0]) / (b[0] - a[0])));
  st.sky = { tint: a[3].map((v, n) => lerp(v, b[3][n], k)), light: lerp(a[4], b[4], k), stars: lerp(a[5], b[5], k) };
  $('#stage').style.background = `linear-gradient(${mixHex(a[1], b[1], k)}, ${mixHex(a[2], b[2], k)})`;
  st.phase = k < 0.5 ? a[6] : b[6];
  document.body.dataset.phase = st.phase; // 側邊面板的淺色、暖色、深色主題
  $('#h-phase').textContent = mode === 'auto' ? `氛圍：自動（${PHASE_NAME[st.phase]}）` : `氛圍：${PHASE_NAME[mode]}`;
}
$('#h-phase').onclick = () => {
  const order = ['auto', 'day', 'dusk', 'night'], cur = localStorage.getItem('phase') || 'auto';
  localStorage.setItem('phase', order[(order.indexOf(cur) + 1) % order.length]);
  applyPhase();
};
applyPhase();
setInterval(applyPhase, 20000);

// ---------- 視角縮放 ----------
function setZoom(z) {
  st.zoom = Math.min(4, Math.max(0.5, z));
  localStorage.setItem('zoom', st.zoom.toFixed(3));
  $('#z-val').textContent = Math.round(st.zoom * 100) + '%';
}
$('#z-in').onclick = () => setZoom(st.zoom * 1.25);
$('#z-out').onclick = () => setZoom(st.zoom / 1.25);
$('#z-val').onclick = () => setZoom(1);
setZoom(st.zoom);

// ---------- 便條紙：可以拖曳位置、拉右下角調整大小 ----------
{
  const note = $('#note'), stage = $('#stage');
  const saved = (() => { try { return JSON.parse(localStorage.getItem('noteBox')); } catch { return null; } })();
  const box = { x: 22, y: 104, w: 214, h: 0, ...(saved || {}) };
  const apply = () => {
    const sw = stage.clientWidth || 800, sh = stage.clientHeight || 600;
    box.w = Math.min(Math.max(150, box.w), Math.max(150, sw - 20));
    if (box.h) box.h = Math.min(Math.max(120, box.h), Math.max(120, sh - 20));
    box.x = Math.min(Math.max(0, box.x), Math.max(0, sw - 60));
    box.y = Math.min(Math.max(0, box.y), Math.max(0, sh - 40));
    note.style.left = box.x + 'px'; note.style.top = box.y + 'px'; note.style.width = box.w + 'px'; note.style.height = box.h ? box.h + 'px' : '';
  };
  const save = () => localStorage.setItem('noteBox', JSON.stringify(box));
  const track = (ev, onMove, onEnd) => {
    ev.preventDefault();
    const sx = ev.clientX, sy = ev.clientY; let moved = false;
    const mv = e => { if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 4) moved = true; if (moved) { onMove(e.clientX - sx, e.clientY - sy); apply(); } };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); note.classList.remove('moving'); if (moved) save(); onEnd(moved); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  // 拖標題移動；只是點一下（沒有拖）就收合或展開
  $('#note-toggle').addEventListener('pointerdown', ev => {
    const ox = box.x, oy = box.y;
    note.classList.add('moving');
    track(ev, (dx, dy) => { box.x = ox + dx; box.y = oy + dy; }, moved => {
      if (!moved) { note.classList.toggle('closed'); localStorage.setItem('noteClosed', note.classList.contains('closed') ? '1' : ''); }
    });
  });
  $('#note-grip').addEventListener('pointerdown', ev => {
    const ow = note.offsetWidth, oh = note.offsetHeight;
    track(ev, (dx, dy) => { box.w = ow + dx; box.h = oh + dy; }, () => {});
  });
  if (localStorage.getItem('noteClosed')) note.classList.add('closed');
  apply();
  addEventListener('resize', apply);
}

// ---------- 分頁 ----------
$('#tabs').addEventListener('click', e => { if (e.target.dataset.tab) openTab(e.target.dataset.tab); });
function openTab(name) {
  for (const b of $('#tabs').children) b.classList.toggle('on', b.dataset.tab === name);
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('hidden', t.id !== 'tab-' + name);
}
function renderAll() { renderHud(); renderMembers(); renderMusic(); renderShop(); renderBag(); renderEmotes(); }

// ---------- 聊天 ----------
function addLine(node) {
  const log = $('#chat-log');
  log.append(node);
  while (log.children.length > 200) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}
function sysMsg(text) { addLine(el('p', { class: 'sys' }, '· ' + text)); }
socket.on('chat', m => {
  if (m.sys) return sysMsg(m.text);
  addLine(el('p', {}, el('span', { class: 'who' }, m.name + '：'), m.text));
  st.bubbles.set(m.id, { text: m.text, until: Date.now() + 4500 });
});
socket.on('emote', m => st.bubbles.set(m.id, { emote: m.e, until: Date.now() + 3000 }));
$('#chat-form').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#chat-in').value.trim();
  if (v) socket.emit('chat', { text: v }, () => {});
  $('#chat-in').value = '';
});
const EMOTE_LABEL = { heart: '♥', star: '★', ok: 'OK!', sweat: ';;;', zzz: 'Zzz', question: '?' };
function renderEmotes() {
  $('#emotes').replaceChildren(...st.catalog.EMOTES.map(e =>
    el('button', { class: 'btn small', title: '表情貼圖', onclick: () => socket.emit('emote', { e }, () => {}) }, EMOTE_LABEL[e])));
}

// ---------- 待辦 ----------
function renderTodos() {
  $('#todo-note').textContent = `完成一項 +5 金幣 · 今天 ${st.me.todoRewards}/10`;
  $('#todo-list').replaceChildren(...(todos.length ? todos.map(t => el('li', { class: t.done ? 'done' : '' },
    el('input', { type: 'checkbox', checked: !!t.done, onchange: async () => {
      const r = await act('todo:toggle', { id: t.id });
      if (r) { todos = r.todos; if (r.reward) toast(`完成待辦，獲得 ${r.reward} 金幣`); renderTodos(); }
    } }),
    el('span', { class: 'todo-text' }, t.text),
    el('button', { class: 'note-del', title: '刪除', onclick: async () => { const r = await act('todo:del', { id: t.id }); if (r) { todos = r.todos; renderTodos(); } } }, '×')))
    : [el('li', { class: 'empty' }, '今天想完成什麼？')]));
}
$('#todo-form').addEventListener('submit', async e => {
  e.preventDefault();
  const r = await act('todo:add', { text: $('#todo-in').value });
  if (r) { todos = r.todos; $('#todo-in').value = ''; renderTodos(); }
});

// ---------- 成員 ----------
function renderMembers() {
  if (!st.house) return;
  const rows = [];
  for (let slot = 0; slot < 10; slot++) {
    const m = st.house.members.find(mm => mm.slot === slot);
    if (!m) { rows.push(el('div', { class: 'member empty-slot' }, el('span', { class: 'dot' }), `房間 ${slot + 1}　空房`)); continue; }
    const p = st.players.get(m.id);
    const where = !p ? '離線' : p.away ? '連線中斷，座位保留中' : (p.sit !== null ? '專注中' : '休息中') + ' · ' + (p.scene === 'public' ? '公共區' : (p.scene === 'r' + slot ? '自己房間' : '串門子中'));
    rows.push(el('div', { class: 'member' },
      el('span', { class: 'dot ' + (!p ? '' : p.sit !== null ? 'focus' : 'break') }),
      el('span', { class: 'grow' }, m.name, m.id === st.house.owner ? '（房主）' : '', m.locked ? ' [鎖]' : '', el('br'), el('small', {}, where)),
      p ? el('small', {}, '今日 ' + fmt(p.today)) : null));
  }
  fill($('#tab-members'), 
    el('div', { class: 'row', style: 'margin-bottom:8px;flex-wrap:wrap' },
      el('button', { class: 'btn small' + (st.me.locked ? ' on' : ''), onclick: () => act('room:lock', { locked: !st.me.locked }) }, st.me.locked ? '我的房間：已上鎖' : '我的房間：開放串門子'),
      el('button', { class: 'btn small', onclick: async () => { await call('house:leave'); leaveToLobby(); } }, '回大廳')),
    st.house.code ? el('p', { class: 'note' }, `自習室代碼：${st.house.code}（把它給朋友就能加入）`) :
      (!st.house.hasCode ? el('p', { class: 'note' }, '這是公開自習室，房主離開就會關閉') : null),
    ...rows);
}

// ---------- 音樂 ----------
let player = null, ytReady = false, loadedKey = null;
const listenMode = () => localStorage.getItem('pubListen') || 'shared';
// 在公共區而且選擇「和大家一起聽」時，才聽共用的唱片機；其他情況都聽自己的
const usingShared = () => st.scene === 'public' && listenMode() === 'shared';
function myMusic() {
  try { const m = JSON.parse(localStorage.getItem('myMusic2')); if (m && (m.v || m.list)) return m; } catch { /* 沒設定 */ }
  const old = localStorage.getItem('myMusic');
  return old ? { v: old } : null;
}
const askWhich = () => (confirm('這個連結同時包含一首歌和一整份清單。\n按「確定」播整份清單，按「取消」只播這一首。') ? 'list' : 'video');
function setMyMusic(m) { localStorage.removeItem('myMusic'); if (m) localStorage.setItem('myMusic2', JSON.stringify(m)); else localStorage.removeItem('myMusic2'); }
// 連結可以是單一影片，也可以是播放清單（合輯）
function parseYT(url) {
  const s = String(url || '').trim();
  const l = s.match(/[?&]list=([\w-]{12,})/), v = s.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/) || s.match(/^([\w-]{11})$/);
  // YouTube Music 的連結格式相同。RD 開頭的是自動產生的個人化電台，無法嵌入；RDCLAK 是官方編輯歌單，可以播
  const list = l && (!l[1].startsWith('RD') || l[1].startsWith('RDCLAK')) ? l[1] : null;
  return list || v ? { v: v ? v[1] : null, list } : null;
}
window.onYouTubeIframeAPIReady = () => {
  player = new YT.Player('yt', {
    playerVars: { playsinline: 1, rel: 0 },
    events: {
      onReady: () => { ytReady = true; player.setVolume(Number($('#m-vol').value)); syncMusic(); },
      onStateChange: e => {
        const shared = usingShared(), cur = st.music && st.music.current;
        if (e.data === 1 && shared && cur && cur.kind === 'playlist') {
          // 合輯播到下一首了：告訴伺服器，讓其他人跟上
          const i = player.getPlaylistIndex();
          if (i >= 0 && i !== cur.index) { cur.index = i; socket.emit('music:pl', { id: cur.id, index: i }, () => {}); }
        }
        if (e.data !== 0) return;
        if (shared && cur) {
          if (cur.kind === 'playlist') { const pl = player.getPlaylist() || []; if (player.getPlaylistIndex() < pl.length - 1) return; } // 合輯還沒播完
          socket.emit('music:ended', { id: cur.id }, () => {});
        } else if (!shared) {
          const m = myMusic();
          if (m && m.v) { player.seekTo(0); player.playVideo(); } else if (m && m.list) player.playVideoAt(0);
        }
      },
      onError: e => {
        if (!st.active) return;
        toast(`這首歌無法在網頁內播放，已跳過（YouTube 錯誤碼 ${e.data}）`);
        const cur = st.music && st.music.current;
        if (usingShared() && cur) { const id = cur.id; setTimeout(() => socket.emit('music:ended', { id }, () => {}), 1200); }
        else { setMyMusic(null); loadedKey = null; syncMusic(); renderMusic(); }
      },
    },
  });
};
document.head.append(el('script', { src: 'https://www.youtube.com/iframe_api' }));
$('#m-vol').value = localStorage.getItem('vol') || 60;
$('#m-vol').addEventListener('input', e => { localStorage.setItem('vol', e.target.value); if (ytReady) player.setVolume(Number(e.target.value)); noiseVolume(); });

// 背景聲：沒有音樂在播的時候才出聲，直接用瀏覽器合成，不需要下載音檔。
// 原始的白噪音又尖又刺耳，所以每一種都先濾掉高頻、做成頭尾無縫的循環，再用幾秒鐘慢慢淡入。
const NOISE = { off: '關閉', cafe: '咖啡廳人聲', rain: '雨聲', stream: '溪流', birds: '鳥鳴', ocean: '海浪（合成）', soft: '柔和白噪音（合成）', fan: '低沉風聲（合成）' };
// 錄音檔：維基共享資源上標示為公有領域或 CC0 的檔案，可以自由使用、不需標示出處
const WM = 'https://upload.wikimedia.org/wikipedia/commons/transcoded/';
const REC = {
  cafe: WM + '5/54/Cafe_ambiance.ogg/Cafe_ambiance.ogg.mp3',
  rain: WM + '4/41/Rain_against_the_window.ogg/Rain_against_the_window.ogg.mp3',
  stream: WM + '5/54/433589_jackthemurray_stream-river-water-up-close.wav/433589_jackthemurray_stream-river-water-up-close.wav.mp3',
  birds: WM + '7/75/Birdsong_mild_sunny_day.ogg/Birdsong_mild_sunny_day.ogg.mp3',
};
let recAudio = null;
const recLevel = () => Number($('#m-vol').value) / 100 * 0.6;
function fadeTo(a, target, done) {
  const step = () => {
    const d = target - a.volume;
    if (Math.abs(d) < 0.03) { a.volume = target; if (done) done(); return; }
    a.volume = Math.max(0, Math.min(1, a.volume + Math.sign(d) * 0.03));
    setTimeout(step, 50);
  };
  step();
}
function startRec(kind) {
  const a = new Audio(REC[kind]);
  a.loop = true; a.volume = 0;
  a.onerror = () => { if (recAudio === a) { recAudio = null; noiseKind = null; toast('這個背景聲載入失敗，請換一種試試'); } };
  a.play().then(() => fadeTo(a, recLevel())).catch(() => { /* 瀏覽器還不允許自動播放，等使用者點一下 */ });
  recAudio = a;
}
function stopRec() { const a = recAudio; recAudio = null; if (a) fadeTo(a, 0, () => a.pause()); }

// 寵物叫聲（同樣是公有領域 / CC0 的錄音）。rate 用來讓不同品種的音調有點差異，max 是最多播幾秒
const PET_SOUND = {
  cat: { u: 'c/c0/Maullido_de_gata_hembra_joven.ogg/Maullido_de_gata_hembra_joven.ogg.mp3' },
  cat_orange: { u: 'c/c0/Maullido_de_gata_hembra_joven.ogg/Maullido_de_gata_hembra_joven.ogg.mp3', rate: 0.92 },
  cat_black: { u: 'c/c0/Maullido_de_gata_hembra_joven.ogg/Maullido_de_gata_hembra_joven.ogg.mp3', rate: 0.85 },
  cat_white: { u: 'c/c0/Maullido_de_gata_hembra_joven.ogg/Maullido_de_gata_hembra_joven.ogg.mp3', rate: 1.1 },
  cat_siamese: { u: '8/81/Meow_of_a_Siamese_cat_-_freemaster2.wav/Meow_of_a_Siamese_cat_-_freemaster2.wav.mp3' },
  dog: { u: '9/9c/Dog_in_Antefasy.wav/Dog_in_Antefasy.wav.mp3' },
  dog_shiba: { u: '9/9c/Dog_in_Antefasy.wav/Dog_in_Antefasy.wav.mp3', rate: 1.12 },
  dog_poodle: { u: '9/9c/Dog_in_Antefasy.wav/Dog_in_Antefasy.wav.mp3', rate: 1.3 },
  dog_husky: { u: 'c/c2/Jem_howls.ogg/Jem_howls.ogg.mp3', max: 4 },
  parrot: { u: '8/83/Budgerigar_chirping.ogg/Budgerigar_chirping.ogg.mp3', max: 4 },
  lizard: { u: '9/91/Mating_call_of_a_male_Tokay_gecko_%28Gekko_gecko%29.ogg/Mating_call_of_a_male_Tokay_gecko_%28Gekko_gecko%29.ogg.mp3', max: 4 },
  rabbit: { u: '4/49/Rabbit_oinks_and_squeaks.wav/Rabbit_oinks_and_squeaks.wav.mp3', max: 3 },
};
const PURR = 'd/db/Purring_cat.oga/Purring_cat.oga.mp3';
let petAudio = null;
function petSound(id) {
  let s = PET_SOUND[id];
  if (!s) return false; // 倉鼠、烏龜沒有合適的錄音，安靜地互動
  if (id.startsWith('cat') && Math.random() < 0.35) s = { u: PURR, max: 4 }; // 貓有時候是呼嚕
  if (petAudio) petAudio.pause();
  const a = new Audio(WM + s.u);
  a.playbackRate = s.rate || 1; a.preservesPitch = false;
  a.volume = Math.min(1, Number($('#m-vol').value) / 100 * 0.9 + 0.1);
  a.play().catch(() => {});
  if (s.max) setTimeout(() => fadeTo(a, 0, () => a.pause()), s.max * 1000);
  petAudio = a;
  return true;
}
let actx = null, noiseSrc = null, noiseOut = null, noiseLfo = null, noiseKind = null;
const noisePref = () => { const k = localStorage.getItem('noise'); return NOISE[k] ? k : (k === 'brown' ? 'fan' : k ? 'soft' : 'cafe'); };
const noiseLevel = () => Number($('#m-vol').value) / 100 * 0.3;
function noiseVolume() { if (noiseOut && actx) noiseOut.gain.setTargetAtTime(noiseLevel(), actx.currentTime, 0.3); if (recAudio) recAudio.volume = recLevel(); }
// 產生一段可以無縫循環的粉紅噪音（或棕色噪音）：把尾巴和開頭交叉混合，接縫處聽不出斷點
function loopNoise(seconds, brown) {
  const sr = actx.sampleRate, n = Math.floor(sr * seconds), xf = Math.floor(sr * 1.5), raw = new Float32Array(n + xf);
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < raw.length; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + 0.02 * w) / 1.02; raw[i] = last * 2.6; }
    else { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11; }
  }
  const buf = actx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = raw[i];
  for (let i = 0; i < xf; i++) { const k = i / xf; d[i] = raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k); }
  return buf;
}
function stopNoise() {
  const src = noiseSrc, out = noiseOut, lfo = noiseLfo;
  noiseSrc = noiseOut = noiseLfo = null;
  if (!src || !actx) return;
  out.gain.setTargetAtTime(0, actx.currentTime, 0.25); // 淡出，不要突然斷掉
  setTimeout(() => { try { src.stop(); if (lfo) lfo.stop(); out.disconnect(); } catch { /* 已經停了 */ } }, 1200);
}
function updateNoise(silent) {
  const want = silent && st.active && noisePref() !== 'off' ? noisePref() : null;
  if (want === noiseKind) return noiseVolume();
  stopNoise(); stopRec();
  noiseKind = want;
  if (!want) return;
  if (REC[want]) return startRec(want);
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    actx.resume();
    const filter = (type, freq, q) => { const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = freq; if (q) f.Q.value = q; return f; };
    const src = actx.createBufferSource(); src.buffer = loopNoise(12, want === 'fan' || want === 'ocean'); src.loop = true;
    // 每種聲音的濾波：都把刺耳的高頻拿掉
    const chain = { rain: [filter('highpass', 500), filter('lowpass', 5200)], stream: [filter('bandpass', 1400, 0.6), filter('lowpass', 4200)],
      soft: [filter('lowpass', 1800)], fan: [filter('lowpass', 420)], ocean: [filter('lowpass', 900)] }[want];
    let node = src;
    for (const f of chain) { node.connect(f); node = f; }
    const body = actx.createGain(); body.gain.value = { rain: 1.1, stream: 1.3, soft: 0.9, fan: 1.4, ocean: 1.2 }[want];
    node.connect(body);
    let lfo = null;
    if (want === 'ocean' || want === 'stream') {
      // 海浪：音量每十幾秒緩緩起伏一次；溪流：輕微而較快的起伏
      lfo = actx.createOscillator(); lfo.frequency.value = want === 'ocean' ? 0.085 : 0.6;
      const depth = actx.createGain(); depth.gain.value = body.gain.value * (want === 'ocean' ? 0.7 : 0.12);
      lfo.connect(depth); depth.connect(body.gain); lfo.start();
    }
    const out = actx.createGain(); out.gain.value = 0;
    body.connect(out); out.connect(actx.destination);
    out.gain.setTargetAtTime(noiseLevel(), actx.currentTime, 1.2); // 慢慢淡入
    src.start();
    noiseSrc = src; noiseOut = out; noiseLfo = lfo;
  } catch { noiseKind = null; }
}

function stopPlayer() { if (ytReady && loadedKey) player.stopVideo(); loadedKey = null; $('#yt-empty').classList.remove('hidden'); updateNoise(false); }
function setMusic(m) { st.music = m; st.musicAt = Date.now(); syncMusic(); renderMusic(); }
socket.on('music', setMusic);

function syncMusic() {
  if (!st.active && !st.house) return;
  const shared = usingShared(), cur = st.music && st.music.current, mine = myMusic();
  const key = shared ? (cur ? 'pub:' + cur.id : null) : (mine ? 'own:' + (mine.v || mine.list) : null);
  const bg = noisePref() === 'off' ? '' : `，播放${NOISE[noisePref()]}中`;
  $('#m-now').textContent = shared ? (cur ? `大家一起聽：${cur.title}（${cur.by} 點的）` : '唱片機沒有歌' + bg)
    : (mine ? '聽自己的音樂（只有你聽得到）' : '沒有設定自己的音樂' + bg);
  $('#yt-empty').classList.toggle('hidden', !!key);
  $('#yt-empty').textContent = key ? '' : (noisePref() === 'off' ? '沒有在播放' : NOISE[noisePref()]);
  updateNoise(!key);
  if (!ytReady) return;
  if (key === loadedKey) {
    // 同一份合輯，但別人已經播到別首了：跟上
    if (shared && cur && cur.kind === 'playlist' && player.getPlaylistIndex && player.getPlaylistIndex() >= 0 && player.getPlaylistIndex() !== cur.index) player.playVideoAt(cur.index);
    return;
  }
  loadedKey = key;
  if (!key) return player.stopVideo();
  if (shared) {
    const startSeconds = Math.max(0, (st.music.now - cur.startedAt + Date.now() - st.musicAt) / 1000);
    if (cur.kind === 'playlist') player.loadPlaylist({ list: cur.listId, listType: 'playlist', index: cur.index || 0, startSeconds });
    else player.loadVideoById({ videoId: cur.videoId, startSeconds });
  } else if (mine.list) player.loadPlaylist({ list: mine.list, listType: 'playlist' });
  else player.loadVideoById({ videoId: mine.v });
}
function renderMusic() {
  if (!st.house) return;
  const pub = st.scene === 'public', shared = usingShared(), kids = [];
  const chip = (label, on, fn) => el('button', { class: on ? 'sel' : '', onclick: fn }, label);
  if (pub) kids.push(el('h3', {}, '在公共區要聽什麼'), el('div', { class: 'chips' },
    chip('和大家一起聽', shared, () => { localStorage.setItem('pubListen', 'shared'); syncMusic(); renderMusic(); }),
    chip('聽自己的音樂', !shared, () => { localStorage.setItem('pubListen', 'own'); syncMusic(); renderMusic(); })));
  const input = el('input', { placeholder: '貼上 YouTube 或 YouTube Music 連結', autocomplete: 'off' });
  if (shared) {
    const m = st.music || { queue: [], votes: 0, need: 1 };
    const add = async e => {
      e.preventDefault();
      const m = parseYT(input.value);
      if (!m) return toast('看不懂這個連結，請貼 YouTube 或 YouTube Music 的網址');
      const r = await act('music:add', { url: input.value, only: m.v && m.list ? askWhich() : undefined });
      if (r) { input.value = ''; toast('已加入排隊'); }
    };
    kids.push(
      el('h3', {}, '公共區唱片機'),
      el('form', { class: 'row', onsubmit: add }, input, el('button', { class: 'btn primary' }, '點歌')),
      el('p', { class: 'note', style: 'margin-top:8px' }, 'YouTube 和 YouTube Music 的網址都可以，單曲、專輯、播放清單（合輯）都行。整份清單會播完才輪到下一個點播，投票跳過會跳過整份。'),
      el('h3', {}, '正在播放'),
      m.current ? el('div', {}, el('p', { style: 'margin:0 0 6px' }, m.current.title, ' ', el('small', { style: 'color:var(--dim)' }, m.current.by + ' 點的')),
        el('button', { class: 'btn small', onclick: () => act('music:vote') }, `投票跳過（${m.votes}/${m.need}）`)) : el('p', { class: 'note' }, '沒有在播放'),
      el('h3', {}, `排隊中（${m.queue.length}）`),
      el('ul', { class: 'list' }, m.queue.length ? m.queue.map((q, i) => el('li', {}, el('span', { class: 'grow' }, `${i + 1}. ${q.title}`), el('small', {}, q.by)))
        : el('li', { class: 'empty' }, '沒有排隊的歌')));
  } else {
    const set = () => {
      const m = parseYT(input.value);
      if (!m) return toast('看不懂這個連結，請貼 YouTube 或 YouTube Music 的網址');
      const which = m.v && m.list ? askWhich() : (m.list ? 'list' : 'video');
      setMyMusic(which === 'list' ? { list: m.list } : { v: m.v }); syncMusic(); renderMusic();
    };
    kids.push(
      el('h3', {}, '自己的音樂'),
      el('p', { class: 'note' }, pub ? '只有你聽得到，不會影響公共區的唱片機，別人點的歌你也聽不到。' : '在房間裡每個人各聽各的，公共區的音樂傳不進來，你的音樂也不會傳出去。'),
      el('div', { class: 'row' }, input, el('button', { class: 'btn primary', onclick: set }, '播放')),
      myMusic() ? el('button', { class: 'btn', style: 'margin-top:8px', onclick: () => { setMyMusic(null); syncMusic(); renderMusic(); } }, '停止播放') : null);
  }
  kids.push(el('h3', {}, '沒有音樂時的背景聲'), el('div', { class: 'chips' }, Object.entries(NOISE).map(([k, n]) =>
    chip(n, noisePref() === k, () => { localStorage.setItem('noise', k); noiseKind = noiseKind === k ? k : noiseKind; syncMusic(); renderMusic(); }))));
  fill($('#tab-music'), ...kids);
}

// ---------- 商店 ----------
const CATS = { look: ['外觀', ['shirt', 'hat', 'glasses']], furn: ['家具', ['furn', 'rug']], pet: ['寵物', ['pet']], deco: ['牆與地板', ['wallitem', 'floor', 'wall']] };
function renderShop() {
  if (!st.catalog || !st.me) return;
  const types = CATS[shopCat][1];
  const cards = Object.entries(ITEMS()).filter(([, d]) => types.includes(d.type) && d.price > 0).map(([id, d]) => {
    const owned = st.catalog.SINGLE.includes(d.type) && st.me.inv[id];
    return el('button', { class: 'item' + (owned ? ' owned' : ''), disabled: !!owned, onclick: async () => { if (await act('shop:buy', { item: id })) toast(`買到「${d.name}」了`); } },
      icon(id, st.me.avatar), el('div', {}, d.name), el('div', { class: 'price' }, owned ? '已擁有' : d.price + ' 金幣'),
      !owned && st.me.inv[id] ? el('span', { class: 'count' }, st.me.inv[id]) : null);
  });
  $('#tab-shop').replaceChildren(
    el('div', { class: 'chips', style: 'margin-bottom:10px' }, Object.entries(CATS).map(([k, [name]]) =>
      el('button', { class: k === shopCat ? 'sel' : '', onclick: () => { shopCat = k; renderShop(); } }, name))),
    el('p', { class: 'note' }, `你有 ${st.me.coins} 金幣。專注每分鐘 1 金幣，完成待辦 5 金幣。`),
    el('div', { class: 'grid' }, cards));
}

// ---------- 背包：外觀與佈置 ----------
function editCtx() {
  if (!st.house) return null;
  if (st.scene === 'public') {
    return st.house.owner === st.myId ? { kind: 'public', layout: st.house.layout, own: st.house.items, save: 'public:save', set: l => { st.house.layout = l; } } : null;
  }
  const m = st.house.members.find(mm => mm.slot === Number(st.scene.slice(1)));
  if (!m || m.id !== st.myId) return null;
  return { kind: 'room', layout: st.me.room, own: st.me.inv, save: 'room:save', set: l => { st.me.room = l; m.room = l; } };
}
const placedCount = (layout, id) => layout.items.filter(i => i.i === id).length;
async function saveLayout(ctx, layout) {
  ctx.set(layout);
  renderBag();
  await act(ctx.save, { layout });
}
function editClick(t) {
  const ctx = editCtx();
  if (!ctx) return;
  const desk = ctx.kind === 'room' ? (ctx.layout.desk || st.catalog.WORLD.room.defaultDesk) : null;
  if (st.edit.sel === '__desk' && desk) {
    // 搬動桌椅：椅子固定跟在書桌後面一格
    const res = st.catalog.WORLD.room.reserved;
    if (t.wall) return toast('書桌要放在地板上');
    if (t.y < 1) return toast('書桌後面要留一格放椅子，請往前一格');
    if (res.includes(`${t.x},${t.y}`) || res.includes(`${t.x},${t.y - 1}`)) return toast('這裡會擋到門口');
    if (ctx.layout.items.some(i => !i.w && i.x === t.x && (i.y === t.y || i.y === t.y - 1))) return toast('先把這格和後面一格的家具收起來');
    for (const p of st.players.values()) if (p.scene === st.scene && p.sit === null && Math.floor(p.x) === t.x && Math.floor(p.y) === t.y) return toast('有人站在這格上');
    return saveLayout(ctx, { ...ctx.layout, desk: { x: t.x, y: t.y } });
  }
  const layout = { ...ctx.layout, items: ctx.layout.items.slice() };
  const lenOf = id => (ITEMS()[id] && ITEMS()[id].len) || 1;
  const covers = (i, x, y) => !i.w && i.x === x && y >= i.y && y < i.y + lenOf(i.i);
  const idx = layout.items.findIndex(i => t.wall ? (i.w && i.x === t.x) : covers(i, t.x, t.y));
  if (idx >= 0) { layout.items.splice(idx, 1); return saveLayout(ctx, layout); }
  const id = st.edit.sel, def = id && ITEMS()[id];
  if (!def) return toast('先在右邊背包點選要擺放的物品');
  if (def.type === 'wallitem') {
    if (!t.wall || ctx.kind !== 'room') return toast('牆面裝飾要點右上方那面牆來掛');
    layout.items.push({ i: id, x: t.x, w: 1 });
  } else {
    if (t.wall) return toast('這個要放在地板上');
    if (st.catalog.WORLD[ctx.kind].reserved.includes(`${t.x},${t.y}`)) return toast('這格要留給桌椅、門口或走道');
    if (desk && t.x === desk.x && (t.y === desk.y || t.y === desk.y - 1)) return toast('這格是書桌和椅子的位置，想換位置請選「搬動桌椅」');
    const W = st.catalog.WORLD[ctx.kind];
    for (let k = 0; k < lenOf(id); k++) {
      const y = t.y + k;
      if (y >= W.h) return toast('這個家具佔兩格，這裡放不下');
      if (k && W.reserved.includes(`${t.x},${y}`)) return toast('這格要留給桌椅、門口或走道');
      if (k && desk && t.x === desk.x && (y === desk.y || y === desk.y - 1)) return toast('會壓到書桌或椅子');
      if (layout.items.some(i => covers(i, t.x, y))) return toast('這裡已經有東西了');
      for (const p of st.players.values()) if (p.scene === st.scene && Math.floor(p.x) === t.x && Math.floor(p.y) === y) return toast('有人站在這格上');
    }
    layout.items.push({ i: id, x: t.x, y: t.y });
  }
  if (placedCount(layout, id) > (ctx.own[id] || 0)) return toast('這個物品已經全部擺出來了');
  saveLayout(ctx, layout);
}
function renderBag() {
  if (!st.catalog || !st.me || !st.house) return;
  const a = st.me.avatar, inv = st.me.inv, I = ITEMS();
  const setAv = patch => act('avatar:set', { avatar: { ...a, ...patch } });
  const wear = (type, label) => {
    const ids = Object.keys(I).filter(id => I[id].type === type && (I[id].price === 0 || inv[id]));
    const cur = a[type];
    return [el('h3', {}, label), el('div', { class: 'chips' },
      type !== 'shirt' ? el('button', { class: cur ? '' : 'sel', onclick: () => setAv({ [type]: null }) }, '不戴') : null,
      ids.map(id => el('button', { class: cur === id ? 'sel' : '', onclick: () => setAv({ [type]: id }) }, I[id].name)))];
  };
  const HAIR_NAME = { short: '短髮', long: '長髮', bob: '鮑伯頭', pony: '馬尾', twin: '雙馬尾', bun: '丸子頭', curly: '捲髮', spiky: '刺蝟頭', mohawk: '龐克頭' };
  const look = [
    el('h3', {}, '膚色'),
    el('div', { class: 'chips' },
      S.SKIN_COLORS.map((c, i) => el('button', { class: 'swatch' + (a.skin === i ? ' sel' : ''), style: `background:${S.tone(c)}`, title: '膚色', onclick: () => setAv({ skin: i }) }))),
    el('h3', {}, '髮色'),
    el('div', { class: 'chips' },
      S.HAIR_COLORS.map((c, i) => el('button', { class: 'swatch' + (a.hairColor === i ? ' sel' : ''), style: `background:${S.tone(c)}`, title: '髮色', onclick: () => setAv({ hairColor: i }) }))),
    el('h3', {}, '髮型'),
    el('div', { class: 'chips' }, st.catalog.HAIR_STYLES.map(h => el('button', { class: a.hair === h ? 'sel' : '', onclick: () => setAv({ hair: h }) }, HAIR_NAME[h]))),
    ...wear('shirt', '上衣'), ...wear('hat', '頭飾'), ...wear('glasses', '眼鏡'),
  ];

  const ctx = editCtx();
  const deco = [el('h3', {}, st.scene === 'public' ? '佈置公共區' : '佈置房間')];
  if (!ctx) {
    st.edit.on = false;
    deco.push(el('p', { class: 'note' }, st.scene === 'public' ? '公共區只有房主能擺放。你可以把自己的家具捐給公共區。' : '這是別人的房間，回到自己的房間才能佈置。'));
  } else {
    deco.push(el('button', { class: 'btn' + (st.edit.on ? ' on' : ''), onclick: () => { st.edit.on = !st.edit.on; if (!st.edit.on) st.edit.sel = null; renderBag(); } }, st.edit.on ? '佈置模式：開啟中（點此結束）' : '開始佈置'));
    const themes = Object.keys(I).filter(id => (I[id].type === 'floor' || I[id].type === 'wall') && (I[id].price === 0 || ctx.own[id]));
    deco.push(el('div', { class: 'chips', style: 'margin-top:8px' }, themes.map(id =>
      el('button', { class: ctx.layout[I[id].type] === id ? 'sel' : '', onclick: () => saveLayout(ctx, { ...ctx.layout, [I[id].type]: id }) }, I[id].name))));
    const ids = Object.keys(ctx.own).filter(id => I[id] && ['furn', 'rug', 'pet', 'wallitem'].includes(I[id].type) && (ctx.kind === 'room' || I[id].type !== 'wallitem'));
    const pickItem = id => () => { st.edit.on = true; st.edit.sel = st.edit.sel === id ? null : id; renderBag(); };
    const cards = ids.map(id => el('button', { class: 'item' + (st.edit.sel === id ? ' sel' : ''), onclick: pickItem(id) },
      icon(id), el('div', {}, I[id].name), el('span', { class: 'count' }, ctx.own[id] - placedCount(ctx.layout, id))));
    if (ctx.kind === 'room') cards.unshift(el('button', { class: 'item' + (st.edit.sel === '__desk' ? ' sel' : ''), onclick: pickItem('__desk') },
      el('img', { src: S.furn('desk').toDataURL(), alt: '' }), el('div', {}, '搬動桌椅')));
    deco.push(cards.length ? el('div', { class: 'grid', style: 'margin-top:8px' }, cards) : el('p', { class: 'note' }, '公共區還沒有人捐家具。'));
    if (ctx.kind === 'room' && !ids.length) deco.push(el('p', { class: 'note' }, '還沒有家具，去商店逛逛吧。'));
  }
  const giftable = Object.keys(inv).filter(id => I[id] && ['furn', 'rug', 'pet', 'floor', 'wall'].includes(I[id].type));
  const gift = [el('h3', {}, '捐給公共區'),
    giftable.length ? el('div', { class: 'chips' }, giftable.map(id => el('button', { title: '捐出後會留在這間自習室', onclick: () => act('public:donate', { item: id }) }, `${I[id].name} ×${inv[id]}`)))
      : el('p', { class: 'note' }, '買了家具之後，可以在這裡捐給這間自習室的公共區。')];
  $('#tab-bag').replaceChildren(...deco, ...gift, ...look);
}

// ---------- 場景互動 ----------
document.documentElement.style.setProperty('--coin', `url(${S.coin().toDataURL()})`);
const mini = initMinigames({ st, call, act, toast, el, applyMe });
createGame($('#cv'), st, {
  move: d => socket.volatile.emit('move', d),
  hint: text => { const h = $('#hint'); if (h.textContent !== text) h.textContent = text; },
  stand: done => call('stand').then(r => { if (r.ok) applyMe(r.p); done(); }),
  editClick,
  zoom: f => setZoom(st.zoom * f),
  interact: async t => {
    if (t.type === 'door') { const r = await act('scene:go', { scene: 'r' + t.slot }); if (r) applyMe(r.p); }
    else if (t.type === 'exit') { const r = await act('scene:go', { scene: 'public' }); if (r) applyMe(r.p); }
    else if (t.type === 'sit') { const r = await act('sit', { desk: t.desk }); if (r) { applyMe(r.p); toast('開始專注，加油'); } }
    else if (t.type === 'stand') { const r = await act('stand'); if (r) applyMe(r.p); }
    else if (t.type === 'coffee') mini.openCoffee();
    else if (t.type === 'pet') { const loud = petSound(t.id); st.fx.push({ x: t.x, y: t.y, text: loud ? '♥' : '…♥', until: Date.now() + 1600 }); }
    else if (t.type === 'plant') mini.openPlant({ x: t.px, y: t.py });
    else if (t.type === 'fishtank') mini.openFish(t.house ? { house: true } : { slot: t.slot });
    else if (t.type === 'turntable') { openTab('music'); const i = $('#tab-music input'); if (i) i.focus(); }
  },
});
