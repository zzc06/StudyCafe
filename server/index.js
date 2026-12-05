const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { get, all, run } = require('./db');
const sheets = require('./sheets');
const C = require('./catalog');
const { ITEMS, WORLD } = C;

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 25000, pingTimeout: 60000 });

// ---------- 小工具 ----------
const pad = n => String(n).padStart(2, '0');
const dayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const yesterdayStr = () => dayStr(new Date(Date.now() - 86400000));
const hashPass = (pass, salt) => crypto.scryptSync(pass, salt, 32).toString('hex');
const parse = (s, fallback) => { try { return JSON.parse(s) || fallback; } catch { return fallback; } };
const room = hid => 'h' + hid;

const sockets = new Map(); // uid -> socket
const where = new Map();   // uid -> 目前所在的自習室 hid（斷線保留期間也算）
const away = new Map();    // uid -> 斷線後的保留計時器
const GRACE_SEATED = 15 * 60 * 1000; // 坐著讀書時斷線：座位保留 15 分鐘，期間照常計時
const GRACE_WALKING = 2 * 60 * 1000; // 沒坐下時斷線：保留 2 分鐘
const live = new Map();    // hid -> { players: Map<uid, P>, seats: Map<key, uid>, music }

function destroyHouseRows(hid) {
  run('DELETE FROM houses WHERE id = ?', hid);
  run('DELETE FROM members WHERE hid = ?', hid);
  run('DELETE FROM house_items WHERE hid = ?', hid);
}

function logRow(uid) {
  const day = dayStr();
  run('INSERT OR IGNORE INTO study_log (uid, day) VALUES (?, ?)', uid, day);
  return get('SELECT * FROM study_log WHERE uid = ? AND day = ?', uid, day);
}

function invOf(uid) {
  const inv = {};
  for (const r of all('SELECT item, qty FROM inventory WHERE uid = ?', uid)) inv[r.item] = r.qty;
  return inv;
}
function houseItems(hid) {
  const inv = {};
  for (const r of all('SELECT item, qty FROM house_items WHERE hid = ?', hid)) inv[r.item] = r.qty;
  return inv;
}

function meState(uid) {
  const u = get('SELECT * FROM users WHERE id = ?', uid);
  const log = logRow(uid);
  return {
    id: u.id, name: u.name, coins: u.coins, streak: u.streak,
    avatar: parse(u.avatar, C.DEFAULT_AVATAR), room: parse(u.room, C.DEFAULT_LAYOUT), locked: !!u.locked,
    inv: invOf(uid), today: log.seconds, todoRewards: log.todo_rewards, fish: fishOf(uid), plants: plantBrief(uid),
  };
}
// 魚缸：每個人一缸魚，跟著帳號走
// 每隻魚各自記錄：h 是上次結算時的飢餓值、at 是結算時間、r 是個體差異（越大越耐餓）
const fishState = raw => {
  const f = parse(raw, null) || {};
  const list = (Array.isArray(f.list) ? f.list : []).map(x => ({ t: x.t, h: x.h || 0, at: x.at || f.fed || Date.now(), r: x.r || 1 }));
  return { list, fed: f.fed || 0, rewardDay: f.rewardDay || '' };
};
const fishOf = uid => fishState(get('SELECT fish FROM users WHERE id = ?', uid)?.fish);
const houseFish = hid => fishState(get('SELECT fish FROM houses WHERE id = ?', hid)?.fish);
const msPerPoint = x => (C.FISH[x.t]?.hours || 24) * x.r * 36000; // 飢餓值每漲 1 點要多少毫秒
const fishHunger = (x, now = Date.now()) => Math.min(100, x.h + (now - x.at) / msPerPoint(x));
const hungerOf = f => f.list.reduce((m, x) => Math.max(m, fishHunger(x)), 0); // 整缸裡最餓的那隻
// 給場景用的摘要：幾隻魚、最快什麼時候會有魚餓壞
const fishBrief = f => ({ n: f.list.length, starveAt: f.list.length ? Math.min(...f.list.map(x => x.at + (100 - x.h) * msPerPoint(x))) : 0 });
// ----- 植物：每一盆（以房間裡的位置當編號）記錄水分 w、成長 g、肥料有效到 fu、上次結算時間 at -----
const plantsOf = uid => parse(get('SELECT plants FROM users WHERE id = ?', uid)?.plants, null) || {};
const savePlants = (uid, m) => run('UPDATE users SET plants = ? WHERE id = ?', JSON.stringify(m), uid);
const dryMs = t => (C.PLANTS[t]?.hours || 40) * 3600000;
// 把上次結算到現在的變化算進去：水分隨時間下降；有水的期間才會成長，有肥料時長得快一倍
function settlePlant(p, now = Date.now()) {
  const el = Math.max(0, now - p.at), total = dryMs(p.t);
  const wetMs = Math.min(el, p.w / 100 * total), fertMs = Math.max(0, Math.min(wetMs, p.fu - p.at));
  p.g += (wetMs + fertMs) / 3600000;
  p.w = Math.max(0, p.w - el / total * 100);
  p.at = now;
  return p;
}
const plantStage = p => C.PLANT_STAGES.filter(v => p.g >= v).length - 1;
// 給場景用的摘要：每一盆什麼時候會乾掉
function plantBrief(uid) {
  const out = {};
  for (const [k, p] of Object.entries(plantsOf(uid))) out[k] = { t: p.t, dryAt: p.at + p.w / 100 * dryMs(p.t) };
  return out;
}
const saveFish = (uid, f) => run('UPDATE users SET fish = ? WHERE id = ?', JSON.stringify(f), uid);
const saveCup = p => run('UPDATE users SET cup = ? WHERE id = ?', p.cup ? JSON.stringify(p.cup) : null, p.id);
function pushMe(uid) {
  const s = sockets.get(uid);
  if (s) s.emit('me', meState(uid));
}
function addCoins(uid, n) { run('UPDATE users SET coins = coins + ? WHERE id = ?', n, uid); }
function notify(uid, text) {
  const s = sockets.get(uid);
  if (s) s.emit('notice', text);
}

function membersOf(hid) {
  const h = live.get(hid);
  return all(`SELECT m.slot, u.id, u.name, u.room, u.locked, u.avatar FROM members m JOIN users u ON u.id = m.uid
              WHERE m.hid = ? ORDER BY m.slot`, hid).map(m => ({
    slot: m.slot, id: m.id, name: m.name, locked: !!m.locked,
    room: parse(m.room, C.DEFAULT_LAYOUT), avatar: parse(m.avatar, C.DEFAULT_AVATAR), fish: fishBrief(fishOf(m.id)),
    online: !!(h && h.players.has(m.id)),
  }));
}

function musicState(h) {
  let n = 0;
  for (const p of h.players.values()) if (p.scene === 'public') n++;
  return { current: h.music.current, queue: h.music.queue, votes: h.music.votes.size, need: Math.floor(n / 2) + 1, now: Date.now() };
}
function pushMusic(hid) {
  const h = live.get(hid);
  if (h) io.to(room(hid)).emit('music', musicState(h));
}
function advanceMusic(hid) {
  const h = live.get(hid);
  if (!h) return;
  const next = h.music.queue.shift() || null;
  if (next) next.startedAt = Date.now();
  h.music.current = next;
  h.music.votes.clear();
  pushMusic(hid);
}
function checkVotes(hid) {
  const h = live.get(hid);
  if (h && h.music.current && h.music.votes.size >= musicState(h).need) advanceMusic(hid);
}

function snapshot(hid, uid) {
  const row = get('SELECT * FROM houses WHERE id = ?', hid);
  const h = live.get(hid);
  return {
    id: row.id, name: row.name, hasCode: !!row.code, code: row.owner === uid ? row.code : undefined, owner: row.owner,
    layout: parse(row.layout, C.DEFAULT_PUBLIC), items: houseItems(hid), fish: fishBrief(fishState(row.fish)),
    members: membersOf(hid), players: [...h.players.values()], music: musicState(h),
  };
}
function pushHouse(hid) {
  const row = get('SELECT * FROM houses WHERE id = ?', hid);
  if (!row) return;
  io.to(room(hid)).emit('house:update', { layout: parse(row.layout, C.DEFAULT_PUBLIC), items: houseItems(hid), members: membersOf(hid), fish: fishBrief(fishState(row.fish)) });
}

function validateLayout(l, own, kind) {
  const W = WORLD[kind];
  const base = kind === 'public' ? C.DEFAULT_PUBLIC : C.DEFAULT_LAYOUT;
  const out = { floor: base.floor, wall: base.wall, items: [] };
  if (kind === 'room') out.desk = { ...W.defaultDesk }; else out.v = 5;
  if (!l || typeof l !== 'object') return out;
  for (const k of ['floor', 'wall']) {
    const def = ITEMS[l[k]];
    if (def && def.type === k && (def.price === 0 || own[l[k]])) out[k] = l[k];
  }
  const used = {}, occ = new Set(W.reserved), wallOcc = new Set();
  if (kind === 'room') {
    // 書桌可以搬，椅子固定在書桌後面一格；兩格都不能壓到門口
    const d = l.desk, x = d && Number.isInteger(d.x) ? d.x : -1, y = d && Number.isInteger(d.y) ? d.y : -1;
    if (x >= 0 && x < W.w && y >= 1 && y < W.h && !occ.has(`${x},${y}`) && !occ.has(`${x},${y - 1}`)) out.desk = { x, y };
    occ.add(`${out.desk.x},${out.desk.y}`); occ.add(`${out.desk.x},${out.desk.y - 1}`);
  }
  for (const it of (Array.isArray(l.items) ? l.items.slice(0, 120) : [])) {
    const def = it && ITEMS[it.i];
    if (!def) continue;
    const x = it.x | 0, y = it.y | 0;
    if ((used[it.i] || 0) >= (own[it.i] || 0)) continue;
    if (def.type === 'wallitem') {
      if (kind !== 'room' || x < 0 || x >= W.w || wallOcc.has(x)) continue;
      wallOcc.add(x); out.items.push({ i: it.i, x, w: 1 });
    } else if (C.PLACEABLE.includes(def.type)) {
      // 佔兩格的家具（床、雙人沙發）往 y+1 延伸
      const cells = [`${x},${y}`];
      if (def.len === 2) cells.push(`${x},${y + 1}`);
      if (x < 0 || y < 0 || x >= W.w || y + (def.len || 1) - 1 >= W.h || cells.some(k => occ.has(k))) continue;
      cells.forEach(k => occ.add(k)); out.items.push({ i: it.i, x, y });
    } else continue;
    used[it.i] = (used[it.i] || 0) + 1;
  }
  return out;
}

function chairOf(hid, scene, desk) {
  // 公共區：座位是沙發椅本身那一格；個人房間：椅子在書桌後面一格
  if (scene === 'public') {
    const s = WORLD.public.seats[desk];
    return s ? { x: s.x + 0.5, y: s.y + 0.5, face: s.face } : null;
  }
  const m = get('SELECT u.room FROM members m JOIN users u ON u.id = m.uid WHERE m.hid = ? AND m.slot = ?', hid, Number(scene.slice(1)));
  const d = desk === 0 ? (parse(m && m.room, C.DEFAULT_LAYOUT).desk || WORLD.room.defaultDesk) : null;
  return d ? { x: d.x + 0.5, y: d.y - 0.5, face: 'front' } : null;
}

function standUp(hid, p) {
  const h = live.get(hid);
  if (!h || p.sit === null) return;
  h.seats.delete(p.scene + ':' + p.sit);
  p.sit = null; p.session = 0; p.acc = 0;
}

// 真的把人從自習室移除（主動離開，或斷線超過保留時間）
function removeFromHouse(uid, hid) {
  clearTimeout(away.get(uid)); away.delete(uid);
  if (where.get(uid) === hid) where.delete(uid);
  const h = live.get(hid);
  if (!h) return;
  const p = h.players.get(uid);
  if (p) { standUp(hid, p); saveCup(p); }
  h.players.delete(uid);
  h.music.votes.delete(uid);
  io.to(room(hid)).emit('player:leave', uid);
  const row = get('SELECT * FROM houses WHERE id = ?', hid);
  if (row && !row.code && row.owner === uid) {
    // 沒設代碼：房主離開，自習室消失
    io.to(room(hid)).emit('house:closed', '房主離開了，這間自習室已關閉');
    for (const other of h.players.keys()) {
      clearTimeout(away.get(other)); away.delete(other); where.delete(other);
      const s = sockets.get(other);
      if (s) { s.data.hid = null; s.leave(room(hid)); }
    }
    live.delete(hid);
    destroyHouseRows(hid);
    return;
  }
  if (h.players.size === 0) live.delete(hid);
  else { checkVotes(hid); pushMusic(hid); pushHouse(hid); }
}
function leaveHouse(socket) {
  const hid = socket.data.hid, uid = socket.data.uid;
  if (!hid) return;
  socket.data.hid = null;
  socket.leave(room(hid));
  removeFromHouse(uid, hid);
}

function enterHouse(socket, hid) {
  const uid = socket.data.uid;
  leaveHouse(socket);
  if (where.has(uid)) removeFromHouse(uid, where.get(uid)); // 還掛在別間的保留座位：先放掉
  if (!live.has(hid)) live.set(hid, { players: new Map(), seats: new Map(), music: { queue: [], current: null, votes: new Set(), seq: 0 } });
  const h = live.get(hid);
  const u = get('SELECT * FROM users WHERE id = ?', uid);
  const p = {
    id: uid, name: u.name, avatar: parse(u.avatar, C.DEFAULT_AVATAR), scene: 'public',
    x: 5.2 + Math.random() * 1.2, y: 6.2 + Math.random() * 1.2, face: 'front', flip: false, moving: false,
    cup: parse(u.cup, null), sit: null, today: logRow(uid).seconds, acc: 0, session: 0,
  };
  h.players.set(uid, p);
  where.set(uid, hid);
  socket.data.hid = hid;
  socket.join(room(hid));
  socket.to(room(hid)).emit('player:join', p);
  const mine = fishOf(uid);
  if (mine.list.length && hungerOf(mine) >= 100) setTimeout(() => notify(uid, '你的魚缸裡有魚餓壞了，記得回房間餵魚'), 1500);
  pushHouse(hid);
  pushMusic(hid);
  return snapshot(hid, uid);
}

function addMember(hid, uid) {
  if (get('SELECT 1 AS x FROM members WHERE hid = ? AND uid = ?', hid, uid)) return true;
  const taken = new Set(all('SELECT slot FROM members WHERE hid = ?', hid).map(r => r.slot));
  if (taken.size >= WORLD.maxMembers) return false;
  let slot = 0;
  while (taken.has(slot)) slot++;
  run('INSERT INTO members (hid, uid, slot) VALUES (?, ?, ?)', hid, uid, slot);
  return true;
}

// 播放清單（合輯）的 list 參數；RD 開頭的是 YouTube 自動產生的個人化電台，無法嵌入同步，不當成清單
function playlistId(url) {
  const m = String(url || '').match(/[?&]list=([\w-]{12,})/);
  return m && (!m[1].startsWith('RD') || m[1].startsWith('RDCLAK')) ? m[1] : null;
}
function videoId(url) {
  const s = String(url || '').trim();
  const m = s.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/) || s.match(/^([\w-]{11})$/);
  return m ? m[1] : null;
}
async function videoTitle(id) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(id.startsWith('http') ? id : 'https://www.youtube.com/watch?v=' + id)}`, { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    return String((await r.json()).title || '').slice(0, 80) || null;
  } catch { return null; }
}

// ---------- 連線 ----------
io.on('connection', socket => {
  const authed = fn => (data, cb) => {
    if (typeof data === 'function') { cb = data; data = {}; }
    if (typeof cb !== 'function') cb = () => {};
    if (!socket.data.uid) return cb({ error: '請先登入' });
    try {
      const r = fn(data || {}, cb);
      if (r !== undefined && !(r instanceof Promise)) cb(r);
    } catch (e) { console.error(e); cb({ error: '伺服器發生錯誤' }); }
  };
  const inHouse = fn => authed((data, cb) => {
    const hid = socket.data.hid, h = live.get(hid);
    const p = h && h.players.get(socket.data.uid);
    if (!p) return { error: '你不在自習室裡' };
    return fn(data, { hid, h, p, uid: socket.data.uid }, cb);
  });

  function loginAs(uid, token) {
    const old = sockets.get(uid);
    if (old && old !== socket) {
      // 同一個帳號的舊連線：只切斷舊連線，自習室裡的位置交給新連線接手
      old.emit('kicked', '這個帳號在別處登入了');
      const oh = old.data.hid;
      old.data.uid = null; old.data.hid = null;
      if (oh) old.leave(room(oh));
    }
    sockets.set(uid, socket);
    socket.data.uid = uid;
    clearTimeout(away.get(uid)); away.delete(uid);
    // 斷線保留期間回來：直接接回原本的自習室、場景和座位
    let house = null;
    const hid = where.get(uid), h = hid && live.get(hid), p = h && h.players.get(uid);
    if (p) {
      socket.data.hid = hid;
      socket.join(room(hid));
      p.away = false;
      io.to(room(hid)).emit('player:update', p);
      house = snapshot(hid, uid);
    } else where.delete(uid);
    return { ok: true, token, house, me: meState(uid), catalog: { ITEMS, WORLD, SINGLE: C.SINGLE, HAIR_STYLES: C.HAIR_STYLES, EMOTES: C.EMOTES, FISH: C.FISH, MAX_FISH: C.MAX_FISH, FEED_PRICE: C.FEED_PRICE, FEED_POWER: C.FEED_POWER, PLANTS: C.PLANTS, PLANT_STAGES: C.PLANT_STAGES, FERT_PRICE: C.FERT_PRICE, FERT_DAYS: C.FERT_DAYS, COFFEE: C.COFFEE, BEANS: C.BEANS, TEAS: C.TEAS } };
  }
  function newToken(uid) {
    const token = crypto.randomBytes(24).toString('hex');
    run('INSERT INTO sessions (token, uid) VALUES (?, ?)', token, uid);
    return token;
  }

  socket.on('register', (d, cb) => {
    if (typeof cb !== 'function') return;
    const name = String(d?.name || '').trim(), pass = String(d?.pass || '');
    if (name.length < 1 || name.length > 12) return cb({ error: '暱稱長度需為 1 到 12 個字' });
    if (pass.length < 4) return cb({ error: '密碼至少 4 個字元' });
    if (get('SELECT 1 AS x FROM users WHERE name = ?', name)) return cb({ error: '這個暱稱已經有人用了' });
    const salt = crypto.randomBytes(12).toString('hex');
    const r = run('INSERT INTO users (name, salt, hash, coins, avatar, room) VALUES (?, ?, ?, 100, ?, ?)',
      name, salt, hashPass(pass, salt), JSON.stringify(C.DEFAULT_AVATAR), JSON.stringify(C.DEFAULT_LAYOUT));
    const uid = Number(r.lastInsertRowid);
    cb(loginAs(uid, newToken(uid)));
  });
  socket.on('login', (d, cb) => {
    if (typeof cb !== 'function') return;
    const u = get('SELECT * FROM users WHERE name = ?', String(d?.name || '').trim());
    if (!u || hashPass(String(d?.pass || ''), u.salt) !== u.hash) return cb({ error: '暱稱或密碼不正確' });
    cb(loginAs(u.id, newToken(u.id)));
  });
  socket.on('resume', (d, cb) => {
    if (typeof cb !== 'function') return;
    const s = get('SELECT uid FROM sessions WHERE token = ?', String(d?.token || ''));
    if (!s || !get('SELECT 1 AS x FROM users WHERE id = ?', s.uid)) return cb({ error: '登入已過期' });
    cb(loginAs(s.uid, d.token));
  });
  socket.on('logout', (d, cb) => {
    if (d?.token) run('DELETE FROM sessions WHERE token = ?', String(d.token));
    leaveHouse(socket);
    if (socket.data.uid) sockets.delete(socket.data.uid);
    socket.data.uid = null;
    if (typeof cb === 'function') cb({ ok: true });
  });

  // ----- 大廳 -----
  socket.on('lobby:list', authed(() => {
    const uid = socket.data.uid;
    const count = hid => get('SELECT COUNT(*) AS n FROM members WHERE hid = ?', hid).n;
    const pub = all('SELECT h.id, h.name, u.name AS owner FROM houses h JOIN users u ON u.id = h.owner WHERE h.code IS NULL')
      .filter(h => live.has(h.id)).map(h => ({ ...h, count: count(h.id), online: live.get(h.id).players.size }));
    const mine = all(`SELECT h.id, h.name, h.owner, u.name AS ownerName FROM members m JOIN houses h ON h.id = m.hid
                      JOIN users u ON u.id = h.owner WHERE m.uid = ? AND h.code IS NOT NULL`, uid)
      .map(h => ({ id: h.id, name: h.name, owner: h.ownerName, isOwner: h.owner === uid, count: count(h.id), online: live.has(h.id) ? live.get(h.id).players.size : 0 }));
    return { ok: true, pub, mine };
  }));
  socket.on('house:create', authed(d => {
    const uid = socket.data.uid;
    const name = String(d.name || '').trim().slice(0, 16);
    const code = String(d.code || '').trim();
    if (!name) return { error: '請幫自習室取個名字' };
    if (code && !/^[A-Za-z0-9]{4,12}$/.test(code)) return { error: '代碼需為 4 到 12 個英數字' };
    if (code && get('SELECT 1 AS x FROM houses WHERE code = ?', code)) return { error: '這個代碼已被使用，請換一個' };
    if (get('SELECT COUNT(*) AS n FROM houses WHERE owner = ? AND code IS NOT NULL', uid).n >= 3 && code) return { error: '每人最多建立 3 間有代碼的自習室' };
    const old = get('SELECT id FROM houses WHERE owner = ? AND code IS NULL', uid);
    if (old && !code) return { error: '你已經有一間開著的公開自習室' };
    const r = run('INSERT INTO houses (name, code, owner, layout) VALUES (?, ?, ?, ?)', name, code || null, uid, JSON.stringify(C.DEFAULT_PUBLIC));
    const hid = Number(r.lastInsertRowid);
    addMember(hid, uid);
    return { ok: true, house: enterHouse(socket, hid) };
  }));
  socket.on('house:joinCode', authed(d => {
    const h = get('SELECT * FROM houses WHERE code = ?', String(d.code || '').trim());
    if (!h) return { error: '找不到這個代碼的自習室' };
    if (!addMember(h.id, socket.data.uid)) return { error: '這間自習室已經滿 10 人了' };
    return { ok: true, house: enterHouse(socket, h.id) };
  }));
  socket.on('house:join', authed(d => {
    const uid = socket.data.uid;
    const h = get('SELECT * FROM houses WHERE id = ?', d.id | 0);
    if (!h) return { error: '這間自習室已經不存在了' };
    const isMember = !!get('SELECT 1 AS x FROM members WHERE hid = ? AND uid = ?', h.id, uid);
    if (h.code && !isMember) return { error: '這間自習室需要代碼' };
    if (!h.code && !live.has(h.id)) return { error: '這間自習室已經關閉了' };
    if (!addMember(h.id, uid)) return { error: '這間自習室已經滿 10 人了' };
    return { ok: true, house: enterHouse(socket, h.id) };
  }));
  socket.on('house:leave', authed(() => { leaveHouse(socket); return { ok: true }; }));

  // ----- 場景與移動 -----
  socket.on('scene:go', inHouse((d, { hid, h, p, uid }) => {
    const scene = String(d.scene);
    let from = p.scene;
    if (scene !== 'public') {
      const slot = Number(scene.slice(1));
      const m = scene[0] === 'r' && get('SELECT m.uid, u.locked, u.name FROM members m JOIN users u ON u.id = m.uid WHERE m.hid = ? AND m.slot = ?', hid, slot);
      if (!m) return { error: '這間房間還沒有主人' };
      if (m.uid !== uid && m.locked) return { error: `${m.name} 的房間上鎖了` };
    }
    standUp(hid, p);
    h.music.votes.delete(uid);
    p.scene = scene; p.moving = false;
    if (scene === 'public') {
      const slot = Number(String(from).slice(1));
      const pos = WORLD.doorPos[slot % 5];
      if (from !== 'public' && pos !== undefined) { p.x = slot < 5 ? pos + 0.5 : 1.5; p.y = slot < 5 ? 1.5 : pos + 0.5; }
      else { p.x = 6; p.y = 6; }
    } else { p.x = 1.5; p.y = 3.5; }
    io.to(room(hid)).emit('player:update', p);
    checkVotes(hid); pushMusic(hid);
    return { ok: true, p };
  }));
  socket.on('move', d => {
    const h = live.get(socket.data.hid), p = h && h.players.get(socket.data.uid);
    if (!p || p.sit !== null || !d) return;
    const W = WORLD[p.scene === 'public' ? 'public' : 'room'];
    const x = Number(d.x), y = Number(d.y);
    if (!(x >= 0 && y >= 0 && x <= W.w && y <= W.h)) return;
    p.x = x; p.y = y; p.face = d.face === 'back' ? 'back' : 'front'; p.flip = !!d.flip; p.moving = !!d.moving;
    socket.to(room(socket.data.hid)).volatile.emit('p:move', { id: p.id, x, y, face: p.face, flip: p.flip, moving: p.moving });
  });
  socket.on('sit', inHouse((d, { hid, h, p, uid }) => {
    const desk = d.desk | 0, chair = chairOf(hid, p.scene, desk);
    if (!chair) return { error: '沒有這張書桌' };
    const key = p.scene + ':' + desk;
    if (h.seats.has(key) && h.seats.get(key) !== uid) return { error: '這個位子有人坐了' };
    standUp(hid, p);
    h.seats.set(key, uid);
    p.sit = desk; p.x = chair.x; p.y = chair.y; p.face = chair.face; p.flip = false; p.moving = false; p.acc = 0; p.session = 0;
    io.to(room(hid)).emit('player:update', p);
    return { ok: true, p };
  }));
  socket.on('stand', inHouse((d, { hid, p }) => {
    standUp(hid, p);
    p.y += 0; io.to(room(hid)).emit('player:update', p);
    return { ok: true, p };
  }));

  // ----- 聊天 -----
  socket.on('chat', inHouse((d, { hid, p }) => {
    const text = String(d.text || '').trim().slice(0, 200);
    if (text) io.to(room(hid)).emit('chat', { id: p.id, name: p.name, text, t: Date.now() });
    return { ok: true };
  }));
  socket.on('emote', inHouse((d, { hid, p }) => {
    if (C.EMOTES.includes(d.e)) io.to(room(hid)).emit('emote', { id: p.id, e: d.e });
    return { ok: true };
  }));

  // ----- 公共區唱片機 -----
  socket.on('music:add', inHouse((d, { hid, h, p }, cb) => {
    if (p.scene !== 'public') return { error: '要在公共區才能點歌' };
    // 連結同時有單曲和清單時，由點歌的人決定播哪一個（only: 'video' 或 'list'）
    const id = d.only === 'list' ? null : videoId(d.url), list = d.only === 'video' && videoId(d.url) ? null : playlistId(d.url);
    if (!id && !list) return { error: '看不懂這個 YouTube 連結' };
    if (h.music.queue.length >= 30) return { error: '排隊的歌太多了，等一下再點' };
    return videoTitle(list ? 'https://www.youtube.com/playlist?list=' + list : id).then(title => {
      const hh = live.get(hid);
      if (!hh) return cb({ error: '自習室已關閉' });
      if (list) hh.music.queue.push({ id: ++hh.music.seq, kind: 'playlist', listId: list, index: 0, title: (title || 'YouTube 合輯') + '（合輯）', by: p.name });
      else hh.music.queue.push({ id: ++hh.music.seq, videoId: id, title: title || 'YouTube 影片 ' + id, by: p.name });
      if (!hh.music.current) advanceMusic(hid); else pushMusic(hid);
      cb({ ok: true });
    });
  }));
  // 合輯播到下一首時，由播放中的人回報目前是第幾首，其他人跟著切
  socket.on('music:pl', inHouse((d, { hid, h }) => {
    const cur = h.music.current, index = d.index | 0;
    if (cur && cur.kind === 'playlist' && cur.id === d.id && index >= 0 && index !== cur.index) { cur.index = index; cur.startedAt = Date.now(); pushMusic(hid); }
    return { ok: true };
  }));
  socket.on('music:vote', inHouse((d, { hid, h, p, uid }) => {
    if (p.scene !== 'public') return { error: '要在公共區才能投票' };
    if (!h.music.current) return { error: '現在沒有在播歌' };
    h.music.votes.add(uid);
    if (h.music.votes.size >= musicState(h).need) advanceMusic(hid); else pushMusic(hid);
    return { ok: true };
  }));
  socket.on('music:ended', inHouse((d, { hid, h }) => {
    if (h.music.current && h.music.current.id === d.id) advanceMusic(hid);
    return { ok: true };
  }));

  // ----- 待辦 -----
  const todoList = uid => all('SELECT id, text, done FROM todos WHERE uid = ? AND (done = 0 OR done_day = ?) ORDER BY id', uid, dayStr());
  socket.on('todo:list', authed(() => ({ ok: true, todos: todoList(socket.data.uid) })));
  socket.on('todo:add', authed(d => {
    const uid = socket.data.uid, text = String(d.text || '').trim().slice(0, 100);
    if (!text) return { error: '請輸入內容' };
    if (get('SELECT COUNT(*) AS n FROM todos WHERE uid = ? AND done = 0', uid).n >= 50) return { error: '待辦太多了，先完成一些吧' };
    run('INSERT INTO todos (uid, text, day) VALUES (?, ?, ?)', uid, text, dayStr());
    return { ok: true, todos: todoList(uid) };
  }));
  socket.on('todo:toggle', authed(d => {
    const uid = socket.data.uid;
    const t = get('SELECT * FROM todos WHERE id = ? AND uid = ?', d.id | 0, uid);
    if (!t) return { error: '找不到這個待辦' };
    let reward = 0;
    if (!t.done) {
      const log = logRow(uid);
      if (!t.rewarded && log.todo_rewards < 10) {
        reward = 5;
        addCoins(uid, 5);
        run('UPDATE study_log SET todo_rewards = todo_rewards + 1 WHERE uid = ? AND day = ?', uid, dayStr());
      }
      run('UPDATE todos SET done = 1, rewarded = ?, done_day = ? WHERE id = ?', t.rewarded || reward ? 1 : 0, dayStr(), t.id);
    } else run('UPDATE todos SET done = 0, done_day = NULL WHERE id = ?', t.id);
    pushMe(uid);
    return { ok: true, todos: todoList(uid), reward };
  }));
  socket.on('todo:del', authed(d => {
    run('DELETE FROM todos WHERE id = ? AND uid = ?', d.id | 0, socket.data.uid);
    return { ok: true, todos: todoList(socket.data.uid) };
  }));

  // ----- 商店、外觀、佈置 -----
  socket.on('shop:buy', authed(d => {
    const uid = socket.data.uid, def = ITEMS[d.item];
    if (!def || def.price <= 0) return { error: '沒有這個商品' };
    const have = get('SELECT qty FROM inventory WHERE uid = ? AND item = ?', uid, d.item)?.qty || 0;
    if (C.SINGLE.includes(def.type) && have >= 1) return { error: '你已經有這個了' };
    if (have >= 20) return { error: '這個買太多了' };
    if (get('SELECT coins FROM users WHERE id = ?', uid).coins < def.price) return { error: '金幣不夠' };
    addCoins(uid, -def.price);
    run('INSERT INTO inventory (uid, item, qty) VALUES (?, ?, 1) ON CONFLICT (uid, item) DO UPDATE SET qty = qty + 1', uid, d.item);
    pushMe(uid);
    return { ok: true };
  }));
  socket.on('avatar:set', authed(d => {
    const uid = socket.data.uid, inv = invOf(uid), a = d.avatar || {};
    const owns = (id, type) => ITEMS[id] && ITEMS[id].type === type && (ITEMS[id].price === 0 || inv[id]);
    const av = {
      skin: Math.min(3, Math.max(0, a.skin | 0)),
      hair: C.HAIR_STYLES.includes(a.hair) ? a.hair : 'short',
      hairColor: Math.min(5, Math.max(0, a.hairColor | 0)),
      shirt: owns(a.shirt, 'shirt') ? a.shirt : 'shirt_blue',
      hat: owns(a.hat, 'hat') ? a.hat : null,
      glasses: owns(a.glasses, 'glasses') ? a.glasses : null,
    };
    run('UPDATE users SET avatar = ? WHERE id = ?', JSON.stringify(av), uid);
    const h = live.get(socket.data.hid), p = h && h.players.get(uid);
    if (p) { p.avatar = av; io.to(room(socket.data.hid)).emit('player:update', p); }
    pushMe(uid);
    return { ok: true };
  }));
  socket.on('room:save', authed(d => {
    const uid = socket.data.uid;
    const layout = validateLayout(d.layout, invOf(uid), 'room');
    const old = parse(get('SELECT room FROM users WHERE id = ?', uid).room, C.DEFAULT_LAYOUT).desk || WORLD.room.defaultDesk;
    run('UPDATE users SET room = ? WHERE id = ?', JSON.stringify(layout), uid);
    const plants = plantsOf(uid), keep = {};
    for (const it of layout.items) { const k = `${it.x},${it.y}`; if (!it.w && plants[k] && plants[k].t === it.i) keep[k] = plants[k]; }
    if (Object.keys(keep).length !== Object.keys(plants).length) savePlants(uid, keep);
    pushMe(uid);
    const hid = socket.data.hid, h = live.get(hid);
    if (h && (old.x !== layout.desk.x || old.y !== layout.desk.y)) {
      // 書桌被搬走了：讓正坐在這個房間書桌前的人先站起來
      const slot = get('SELECT slot FROM members WHERE hid = ? AND uid = ?', hid, uid)?.slot;
      for (const p of h.players.values()) {
        if (p.scene === 'r' + slot && p.sit !== null) { standUp(hid, p); io.to(room(hid)).emit('player:update', p); }
      }
    }
    if (socket.data.hid) pushHouse(socket.data.hid);
    return { ok: true };
  }));
  socket.on('room:lock', authed(d => {
    run('UPDATE users SET locked = ? WHERE id = ?', d.locked ? 1 : 0, socket.data.uid);
    pushMe(socket.data.uid);
    if (socket.data.hid) pushHouse(socket.data.hid);
    return { ok: true };
  }));
  socket.on('public:donate', inHouse((d, { hid, p, uid }) => {
    const def = ITEMS[d.item];
    if (!def || !(C.PLACEABLE.includes(def.type) || def.type === 'floor' || def.type === 'wall') || def.price === 0) return { error: '這個不能捐給公共區' };
    const have = get('SELECT qty FROM inventory WHERE uid = ? AND item = ?', uid, d.item)?.qty || 0;
    const mine = parse(get('SELECT room FROM users WHERE id = ?', uid).room, C.DEFAULT_LAYOUT);
    const placed = mine.items.filter(i => i.i === d.item).length + (mine.floor === d.item || mine.wall === d.item ? 1 : 0);
    if (have - placed < 1) return { error: have ? '請先把它從自己房間收起來' : '你沒有這個物品' };
    if (have === 1) run('DELETE FROM inventory WHERE uid = ? AND item = ?', uid, d.item);
    else run('UPDATE inventory SET qty = qty - 1 WHERE uid = ? AND item = ?', uid, d.item);
    run('INSERT INTO house_items (hid, item, qty) VALUES (?, ?, 1) ON CONFLICT (hid, item) DO UPDATE SET qty = qty + 1', hid, d.item);
    pushMe(uid); pushHouse(hid);
    io.to(room(hid)).emit('chat', { sys: true, text: `${p.name} 捐了「${def.name}」給公共區`, t: Date.now() });
    return { ok: true };
  }));
  socket.on('public:save', inHouse((d, { hid, uid }) => {
    const row = get('SELECT owner FROM houses WHERE id = ?', hid);
    if (row.owner !== uid) return { error: '只有房主可以佈置公共區' };
    run('UPDATE houses SET layout = ? WHERE id = ?', JSON.stringify(validateLayout(d.layout, houseItems(hid), 'public')), hid);
    pushHouse(hid);
    return { ok: true };
  }));

  // ----- 養魚 -----
  // house: true → 公共區的魚缸（整間自習室共用）；slot 有給 → 那間房間主人的魚缸；都沒給 → 自己的
  const tank = d => {
    const uid = socket.data.uid, hid = socket.data.hid;
    if (d.house) {
      const row = hid && get('SELECT owner, fish FROM houses WHERE id = ?', hid);
      return row ? { house: true, hid, fish: fishState(row.fish), name: '公共區', canBuy: true, canRelease: row.owner === uid, save: f => run('UPDATE houses SET fish = ? WHERE id = ?', JSON.stringify(f), hid) } : null;
    }
    const owner = d.slot === undefined || d.slot === null ? uid : get('SELECT uid FROM members WHERE hid = ? AND slot = ?', hid, d.slot | 0)?.uid;
    if (!owner) return null;
    return { owner, fish: fishOf(owner), name: get('SELECT name FROM users WHERE id = ?', owner).name, canBuy: owner === uid, canRelease: owner === uid, save: f => saveFish(owner, f) };
  };
  const tankView = (t, extra = {}) => ({ ok: true, fish: t.fish, owner: t.name, house: !!t.house, mine: !t.house && t.owner === socket.data.uid, canBuy: t.canBuy, canRelease: t.canRelease, now: Date.now(), ...extra });
  socket.on('fish:get', authed(d => { const t = tank(d); return t ? tankView(t) : { error: '找不到這個魚缸' }; }));
  // 魚吃掉一顆飼料時才呼叫：這時才扣 1 金幣；沒被吃掉的飼料不用錢
  socket.on('fish:feed', authed(d => {
    const uid = socket.data.uid, t = tank(d), now = Date.now();
    if (!t) return { error: '找不到這個魚缸' };
    if (!t.fish.list.length) return { error: '魚缸裡還沒有魚' };
    let ate = 0;
    if (Number.isInteger(d.i) && t.fish.list[d.i]) ate = d.i; // 畫面上實際吃到飼料的那隻
    else t.fish.list.forEach((x, i) => { if (fishHunger(x, now) > fishHunger(t.fish.list[ate], now)) ate = i; });
    const x = t.fish.list[ate], cur = fishHunger(x, now);
    if (cur < 10) return { error: '這隻魚已經吃飽了' };
    if (get('SELECT coins FROM users WHERE id = ?', uid).coins < C.FEED_PRICE) return { error: '金幣不夠買飼料' };
    addCoins(uid, -C.FEED_PRICE);
    x.h = Math.max(0, cur - C.FEED_POWER); x.at = now;
    t.fish.fed = now;
    let reward = 0;
    if (!t.house && t.owner === uid && t.fish.rewardDay !== dayStr()) { t.fish.rewardDay = dayStr(); reward = 5; addCoins(uid, 5); }
    t.save(t.fish);
    pushMe(uid);
    if (socket.data.hid) pushHouse(socket.data.hid);
    return tankView(t, { reward, ate });
  }));
  socket.on('fish:buy', authed(d => {
    const uid = socket.data.uid, def = C.FISH[d.type], t = tank(d);
    if (!def) return { error: '沒有這種魚' };
    if (!t || !t.canBuy) return { error: '只能幫自己的魚缸或公共區的魚缸買魚' };
    if (!t.house && !invOf(uid).fishtank) return { error: '要先在商店買魚缸' };
    if (t.fish.list.length >= C.MAX_FISH) return { error: `魚缸最多養 ${C.MAX_FISH} 隻` };
    if (get('SELECT coins FROM users WHERE id = ?', uid).coins < def.price) return { error: '金幣不夠' };
    addCoins(uid, -def.price);
    t.fish.list.push({ t: d.type, h: 0, at: Date.now(), r: Math.round((0.8 + Math.random() * 0.45) * 100) / 100 }); // 新來的魚是飽的
    t.save(t.fish); pushMe(uid);
    if (socket.data.hid) pushHouse(socket.data.hid);
    return tankView(t);
  }));
  socket.on('fish:release', authed(d => {
    const t = tank(d), i = d.i | 0;
    if (!t || !t.canRelease) return { error: t && t.house ? '公共區的魚只有房主能送走' : '這不是你的魚缸' };
    if (!t.fish.list[i]) return { error: '找不到這隻魚' };
    t.fish.list.splice(i, 1);
    t.save(t.fish);
    if (socket.data.hid) pushHouse(socket.data.hid);
    return tankView(t);
  }));

  // ----- 照顧植物（只有自己房間裡的） -----
  const myPlant = d => {
    const uid = socket.data.uid, x = d.x | 0, y = d.y | 0, k = `${x},${y}`;
    const room = parse(get('SELECT room FROM users WHERE id = ?', uid).room, C.DEFAULT_LAYOUT);
    const it = room.items.find(i => !i.w && i.x === x && i.y === y && C.PLANTS[i.i]);
    if (!it) return null;
    const all = plantsOf(uid);
    if (!all[k] || all[k].t !== it.i) all[k] = { t: it.i, w: 35, g: 0, fu: 0, at: Date.now(), bloom: false }; // 新的一盆
    return { uid, k, all, p: settlePlant(all[k]) };
  };
  const plantView = (m, extra = {}) => {
    const p = m.p, stage = plantStage(p);
    let reward = 0;
    if (stage >= 3 && !p.bloom) { p.bloom = true; reward = C.BLOOM_REWARD; addCoins(m.uid, reward); } // 第一次開花的獎勵
    savePlants(m.uid, m.all); pushMe(m.uid);
    return { ok: true, plant: { t: p.t, w: p.w, g: p.g, fu: p.fu, stage }, now: Date.now(), reward, ...extra };
  };
  socket.on('plant:get', authed(d => { const m = myPlant(d); return m ? plantView(m) : { error: '這裡沒有可以照顧的植物' }; }));
  socket.on('plant:water', authed(d => {
    const m = myPlant(d);
    if (!m) return { error: '這裡沒有可以照顧的植物' };
    m.p.w = Math.min(100, m.p.w + Math.min(100, Math.max(0, Number(d.amount) || 0)));
    return plantView(m);
  }));
  socket.on('plant:fert', authed(d => {
    const m = myPlant(d), now = Date.now();
    if (!m) return { error: '這裡沒有可以照顧的植物' };
    if (m.p.fu - now > 86400000) return { error: '土裡的肥料還很足，過幾天再施肥' };
    if (get('SELECT coins FROM users WHERE id = ?', m.uid).coins < C.FERT_PRICE) return { error: '金幣不夠買肥料' };
    addCoins(m.uid, -C.FERT_PRICE);
    m.p.fu = now + C.FERT_DAYS * 86400000;
    return plantView(m);
  }));

  // ----- 泡咖啡 -----
  socket.on('coffee:brew', inHouse((d, { hid, p }) => {
    if (p.scene !== 'public') return { error: '要到公共區的吧台才能泡咖啡' };
    if (!C.COFFEE[d.type]) return { error: '沒有這種飲料' };
    if (p.cup) return { error: '你手上還有一杯沒喝完' };
    const kinds = d.type === 'tea' ? C.TEAS : C.BEANS;
    p.cup = { type: d.type, bean: kinds[d.bean] ? d.bean : Object.keys(kinds)[0], left: 4, acc: 0 };
    saveCup(p);
    io.to(room(hid)).emit('player:update', p);
    return { ok: true, p };
  }));
  socket.on('coffee:drop', inHouse((d, { hid, p }) => {
    p.cup = null; saveCup(p);
    io.to(room(hid)).emit('player:update', p);
    return { ok: true, p };
  }));

  // 斷線不等於離開：網路閃斷、分頁被瀏覽器凍結、筆電休眠都會斷線。
  // 先把人留在原位（坐著的照常計時），保留時間內重連就接回來，超過才真的移除。
  socket.on('disconnect', () => {
    const uid = socket.data.uid, hid = socket.data.hid;
    if (!uid || sockets.get(uid) !== socket) return; // 已經被新連線取代
    sockets.delete(uid);
    if (!hid) return;
    const h = live.get(hid), p = h && h.players.get(uid);
    if (!p) { where.delete(uid); return; }
    p.away = true; p.moving = false;
    io.to(room(hid)).emit('player:update', p);
    clearTimeout(away.get(uid));
    away.set(uid, setTimeout(() => removeFromHouse(uid, hid), p.sit !== null ? GRACE_SEATED : GRACE_WALKING));
  });
});

// ---------- 讀書計時：全部由伺服器計算 ----------
const TICK = 5;
setInterval(() => {
  const day = dayStr();
  for (const [hid, h] of live) {
    for (const p of h.players.values()) {
      if (p.sit === null) continue;
      const before = logRow(p.id).seconds;
      run('UPDATE study_log SET seconds = seconds + ? WHERE uid = ? AND day = ?', TICK, p.id, day);
      p.today = before + TICK; p.acc += TICK; p.session += TICK;
      let changed = false;
      // 坐著的時候慢慢喝咖啡：每半小時喝掉四分之一
      if (p.cup) {
        p.cup.acc += TICK;
        if (p.cup.acc >= 1800) {
          p.cup.acc = 0; p.cup.left -= 1;
          if (p.cup.left <= 0) { p.cup = null; notify(p.id, '這杯喝完了，可以再去吧台泡一杯'); }
          else notify(p.id, `喝了一些，還剩 ${p.cup.left}/4 杯`);
          saveCup(p);
          io.to(room(hid)).emit('player:update', p);
        }
      }
      if (p.acc >= 60) { p.acc -= 60; addCoins(p.id, 1); changed = true; io.to(room(hid)).emit('player:update', p); }
      if (p.session % 1500 === 0) { addCoins(p.id, 5); changed = true; notify(p.id, '完成一輪 25 分鐘專注，額外獲得 5 金幣'); }
      if (before < 1800 && p.today >= 1800) {
        const u = get('SELECT streak, last_day FROM users WHERE id = ?', p.id);
        if (u.last_day !== day) {
          const streak = u.last_day === yesterdayStr() ? u.streak + 1 : 1;
          const bonus = Math.min(streak, 7) * 5;
          run('UPDATE users SET streak = ?, last_day = ? WHERE id = ?', streak, day, p.id);
          addCoins(p.id, bonus); changed = true;
          notify(p.id, `今天讀滿 30 分鐘，連續第 ${streak} 天，獲得 ${bonus} 金幣`);
        }
      }
      if (p.session >= 3 * 3600) {
        standUp(hid, p);
        io.to(room(hid)).emit('player:update', p);
        notify(p.id, '已經連續專注 3 小時，起來動一動再繼續吧');
      }
      if (changed) pushMe(p.id);
    }
  }
}, TICK * 1000);

// ---------- 啟動 ----------
const PORT = process.env.PORT || 3000;
(async () => {
  if (sheets.enabled) {
    await sheets.load();
    setInterval(sheets.flush, 20000);
  } else if (process.env.GOOGLE_SHEET_ID || process.env.GOOGLE_SERVICE_ACCOUNT) {
    throw new Error('Google 試算表設定不完整：需要同時設定 GOOGLE_SHEET_ID 與 GOOGLE_SERVICE_ACCOUNT');
  }
  // 沒設代碼的自習室在房主下線時就該消失；伺服器重啟時清掉殘留的
  for (const h of all('SELECT id FROM houses WHERE code IS NULL')) destroyHouseRows(h.id);
  // 舊版建立的自習室：公共區換成咖啡廳的預設地板與牆，並收回壓到新擺設的家具（只做一次）
  for (const h of all('SELECT id, layout FROM houses')) {
    const l = parse(h.layout, C.DEFAULT_PUBLIC);
    if (l.v === 5) continue;
    if (!l.v && l.floor === 'floor_wood') l.floor = 'floor_cafe';
    if (!l.v && l.wall === 'wall_cream') l.wall = 'wall_cafe';
    run('UPDATE houses SET layout = ? WHERE id = ?', JSON.stringify(validateLayout(l, houseItems(h.id), 'public')), h.id);
  }
  server.listen(PORT, () => console.log(`線上自習室已啟動：http://localhost:${PORT}（資料儲存：${sheets.enabled ? 'Google 試算表' : '本機 SQLite'}）`));
})().catch(e => { console.error('啟動失敗：', e.message); process.exit(1); });

// 平台要關閉或重啟伺服器時，先把還沒寫回試算表的資料存好
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    try { await sheets.flush(); } finally { process.exit(0); }
  });
}
