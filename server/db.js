// SQLite（Node 內建的 node:sqlite，不需要另外安裝資料庫）
// 本機：資料存在 data/study.db。
// 雲端（有設定 Google 試算表）：SQLite 只放在記憶體，資料由 sheets.js 與試算表同步。
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const useSheets = !!(process.env.GOOGLE_SHEET_ID && process.env.GOOGLE_SERVICE_ACCOUNT);
let file = ':memory:';
if (!useSheets) {
  const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  fs.mkdirSync(dir, { recursive: true });
  file = path.join(dir, 'study.db');
}
const db = new DatabaseSync(file);

db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, salt TEXT, hash TEXT,
  coins INTEGER DEFAULT 0, avatar TEXT, room TEXT, locked INTEGER DEFAULT 0,
  streak INTEGER DEFAULT 0, last_day TEXT
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, uid INTEGER);
CREATE TABLE IF NOT EXISTS inventory (uid INTEGER, item TEXT, qty INTEGER, PRIMARY KEY (uid, item));
CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY, uid INTEGER, text TEXT, done INTEGER DEFAULT 0,
  rewarded INTEGER DEFAULT 0, day TEXT, done_day TEXT
);
CREATE TABLE IF NOT EXISTS study_log (
  uid INTEGER, day TEXT, seconds INTEGER DEFAULT 0, todo_rewards INTEGER DEFAULT 0, PRIMARY KEY (uid, day)
);
CREATE TABLE IF NOT EXISTS houses (id INTEGER PRIMARY KEY, name TEXT, code TEXT UNIQUE, owner INTEGER, layout TEXT);
CREATE TABLE IF NOT EXISTS members (hid INTEGER, uid INTEGER, slot INTEGER, PRIMARY KEY (hid, uid));
CREATE TABLE IF NOT EXISTS house_items (hid INTEGER, item TEXT, qty INTEGER, PRIMARY KEY (hid, item));
`);

// 後來才加的欄位：舊資料庫補上
for (const col of ['fish', 'cup', 'plants']) { try { db.exec(`ALTER TABLE users ADD COLUMN ${col} TEXT`); } catch { /* 已經有了 */ } }
try { db.exec('ALTER TABLE houses ADD COLUMN fish TEXT'); } catch { /* 已經有了 */ }

const TABLES = ['users', 'sessions', 'inventory', 'todos', 'study_log', 'houses', 'members', 'house_items'];
const dirty = new Set(); // 有變動、還沒寫回試算表的資料表

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    const m = sql.match(/^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE|DELETE\s+FROM)\s+(\w+)/i);
    s = { q: db.prepare(sql), table: m ? m[1] : null };
    cache.set(sql, s);
  }
  return s;
}
const get = (sql, ...a) => stmt(sql).q.get(...a);
const all = (sql, ...a) => stmt(sql).q.all(...a);
const run = (sql, ...a) => {
  const s = stmt(sql);
  if (s.table) dirty.add(s.table);
  return s.q.run(...a);
};

module.exports = { db, get, all, run, dirty, TABLES };
