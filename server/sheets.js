// Google 試算表同步層
// 伺服器平常都在記憶體裡的 SQLite 讀寫（快、不受 API 配額限制），
// 啟動時把試算表的資料整份載入，之後每 20 秒把有變動的資料表寫回試算表。
// 沒有設定環境變數時這個檔案什麼都不做，本機照常用 data/study.db。
const crypto = require('crypto');
const { db, dirty, TABLES } = require('./db');

const SHEET_ID = process.env.GOOGLE_SHEET_ID;
let creds = null;
if (process.env.GOOGLE_SERVICE_ACCOUNT) {
  try { creds = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT); }
  catch { console.error('GOOGLE_SERVICE_ACCOUNT 不是合法的 JSON，請貼上服務帳戶金鑰檔的完整內容'); }
}
const enabled = !!(SHEET_ID && creds && creds.client_email && creds.private_key);
const API = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}`;

const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
let token = null, tokenExp = 0;
async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (token && now < tokenExp - 60) return token;
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: creds.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  });
  const key = creds.private_key.replace(/\\n/g, '\n');
  const jwt = unsigned + '.' + crypto.createSign('RSA-SHA256').update(unsigned).sign(key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error('取得 Google 授權失敗：' + JSON.stringify(j).slice(0, 300));
  token = j.access_token; tokenExp = now + (j.expires_in || 3600);
  return token;
}
async function api(path, method = 'GET', body) {
  const r = await fetch(API + path, {
    method, headers: { Authorization: 'Bearer ' + await accessToken(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`Sheets API ${r.status}：${(await r.text()).slice(0, 300)}`);
  return r.json();
}

const columns = t => db.prepare(`PRAGMA table_info(${t})`).all();
const tabs = new Map(); // 分頁名稱 -> { sheetId, rows }
async function readTabs() {
  const meta = await api('?fields=sheets.properties(sheetId,title,gridProperties.rowCount)');
  tabs.clear();
  for (const s of meta.sheets) tabs.set(s.properties.title, { sheetId: s.properties.sheetId, rows: s.properties.gridProperties.rowCount });
}

// 啟動時：確保每張資料表都有對應分頁，然後把試算表內容載入 SQLite
async function load() {
  await readTabs();
  const missing = TABLES.filter(t => !tabs.has(t));
  if (missing.length) {
    await api(':batchUpdate', 'POST', { requests: missing.map(title => ({ addSheet: { properties: { title } } })) });
    await readTabs();
    missing.forEach(t => dirty.add(t)); // 讓新分頁寫上標題列
  }
  const q = TABLES.map(t => 'ranges=' + encodeURIComponent(t)).join('&');
  const res = await api(`/values:batchGet?${q}&valueRenderOption=UNFORMATTED_VALUE`);
  let total = 0;
  res.valueRanges.forEach((vr, i) => {
    const t = TABLES[i], rows = vr.values || [];
    if (rows.length < 2) return;
    const head = rows[0].map(String);
    const use = columns(t).filter(c => head.includes(c.name));
    const ins = db.prepare(`INSERT OR REPLACE INTO ${t} (${use.map(c => c.name).join(', ')}) VALUES (${use.map(() => '?').join(', ')})`);
    for (const row of rows.slice(1)) {
      if (!row.length || row.every(v => v === '')) continue;
      ins.run(...use.map(c => {
        const v = row[head.indexOf(c.name)];
        if (v === undefined || v === '') return null;
        return c.type === 'INTEGER' ? Math.round(Number(v)) : String(v);
      }));
      total++;
    }
  });
  console.log(`已從 Google 試算表載入 ${total} 筆資料`);
}

// 把有變動的資料表整張寫回去（先寫新內容，再清掉後面多餘的舊資料列）
let flushing = false;
async function flush() {
  if (!enabled || flushing || !dirty.size) return;
  flushing = true;
  const tables = [...dirty];
  tables.forEach(t => dirty.delete(t));
  try {
    const data = [], clear = [], grow = [];
    for (const t of tables) {
      const cols = columns(t).map(c => c.name);
      const rows = db.prepare(`SELECT * FROM ${t}`).all();
      const tab = tabs.get(t), need = rows.length + 1;
      if (need > tab.rows) { grow.push({ appendDimension: { sheetId: tab.sheetId, dimension: 'ROWS', length: need - tab.rows + 200 } }); tab.rows = need + 200; }
      data.push({ range: `${t}!A1`, values: [cols, ...rows.map(r => cols.map(c => (r[c] === null ? '' : r[c])))] });
      if (need < tab.rows) clear.push(`${t}!A${need + 1}:Z`);
    }
    if (grow.length) await api(':batchUpdate', 'POST', { requests: grow });
    await api('/values:batchUpdate', 'POST', { valueInputOption: 'RAW', data });
    if (clear.length) await api('/values:batchClear', 'POST', { ranges: clear });
  } catch (e) {
    tables.forEach(t => dirty.add(t)); // 失敗就留到下一輪再試
    console.error('寫入 Google 試算表失敗：', e.message);
  } finally { flushing = false; }
}

module.exports = { enabled, load, flush };
