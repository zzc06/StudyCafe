// 所有像素圖都在這裡用程式畫出來（1 倍大小），遊戲繪製時再整數倍放大
const INK = '#7a6d63';

function mk(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function R(g, x, y, w, h, col) { g.fillStyle = tone(col); g.fillRect(x, y, w, h); }

// 文青色調：所有顏色在上色前都先降低飽和度、把最深的顏色提亮一點，整體變成柔和的莫蘭迪色
const toned = new Map();
export function tone(hex) {
  let v = toned.get(hex);
  if (v) return v;
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const gray = r * 0.3 + g * 0.59 + b * 0.11, k = 0.5;
  const f = c => Math.round(Math.min(255, (gray + (c - gray) * k) * 0.78 + 60));
  r = f(r) + 3; g = f(g); b = f(b) - 5; // 微微偏暖
  v = '#' + [r, g, b].map(c => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('');
  toned.set(hex, v);
  return v;
}

export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = s => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}

// 幫不透明像素加上 1px 深色描邊，這是像素風的關鍵
function outline(c, col = INK) {
  const g = c.getContext('2d'), w = c.width, h = c.height;
  const img = g.getImageData(0, 0, w, h), a = img.data, hit = [];
  const op = (x, y) => x >= 0 && y >= 0 && x < w && y < h && a[(y * w + x) * 4 + 3] > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (!op(x, y) && (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1))) hit.push(x, y);
  g.fillStyle = col;
  for (let i = 0; i < hit.length; i += 2) g.fillRect(hit[i], hit[i + 1], 1, 1);
  return c;
}

// 等角菱形（2:1），中心 (cx, cy)，半寬 hw
function dia(g, cx, cy, hw, col) {
  const hh = hw / 2;
  g.fillStyle = tone(col);
  for (let i = 0; i < hh; i++) {
    const w = (i + 1) * 4;
    g.fillRect(cx - w / 2, cy - hh + i, w, 1);
    g.fillRect(cx - w / 2, cy + hh - 1 - i, w, 1);
  }
}
// 等角方塊：底面菱形中心 (cx, cy)、半寬 hw、高 H
function box(g, cx, cy, hw, H, top, left, right) {
  const hh = hw / 2;
  for (let x = cx - hw; x < cx; x++) R(g, x, cy + Math.floor((x - (cx - hw)) / 2) - H, 1, H + 1, left || shade(top, 0.78));
  for (let x = cx; x < cx + hw; x++) R(g, x, cy + hh - 1 - Math.floor((x - cx) / 2) - H, 1, H + 1, right || shade(top, 0.62));
  dia(g, cx, cy - H, hw, top);
}

// ---------- 地板與牆 ----------
const FLOORS = {
  floor_wood: ['#d9b98c', '#d2b183'],
  floor_tatami: ['#b9c47a', '#aeb96e'],
  floor_pink: ['#f0b7c6', '#eaa9ba'],
  floor_check: ['#f1ece0', '#57526a'],
  floor_cafe: ['#fbf7ee', '#efe6d6'],
};
const WALLS = { wall_cream: '#f6efe2', wall_blue: '#a9d3ee', wall_mint: '#b5e0c4', wall_pink: '#f6c3cf', wall_cafe: '#faf6ee' };
const WAINSCOT = { wall_cafe: '#d9c7ae' }; // 下半部貼木牆板的牆

const cache = new Map();
function memo(key, fn) {
  let v = cache.get(key);
  if (!v) { v = fn(); cache.set(key, v); }
  return v;
}

export function tile(floor, alt) {
  return memo(`t:${floor}:${alt}`, () => {
    const col = (FLOORS[floor] || FLOORS.floor_wood)[alt ? 1 : 0];
    const [c, g] = mk(32, 17);
    dia(g, 16, 9, 16, shade(col, 0.8));
    dia(g, 16, 8, 16, col);
    if (floor === 'floor_wood') { g.fillStyle = tone(shade(col, 0.9)); for (let i = 0; i < 6; i++) g.fillRect(8 + i * 2, 5 + i, 2, 1); }
    if (floor === 'floor_tatami') { g.fillStyle = tone(shade(col, 0.9)); for (let i = 0; i < 5; i++) g.fillRect(20 - i * 2, 5 + i, 2, 1); }
    return c;
  });
}

// side: 'A' = 右上牆（沿 gy=0），'B' = 左上牆（沿 gx=0）
const WALL_H = 44;
function wallBase(g, side, wallId) {
  const col = WALLS[wallId] || WALLS.wall_cream, wood = WAINSCOT[wallId];
  const base = side === 'A' ? shade(col, 0.9) : col;
  for (let x = 0; x < 16; x++) {
    const y = side === 'A' ? Math.floor(x / 2) : 7 - Math.floor(x / 2);
    R(g, x, y, 1, WALL_H, base);
    R(g, x, y, 1, 2, shade(base, 1.08));
    R(g, x, y + WALL_H - 4, 1, 4, shade(base, 0.7));
    if (wood) {
      const w = side === 'A' ? shade(wood, 0.85) : wood;
      R(g, x, y + WALL_H - 19, 1, 19, x % 4 === 0 ? shade(w, 0.8) : w);
      R(g, x, y + WALL_H - 20, 1, 2, shade(w, 1.3));
      R(g, x, y + WALL_H - 3, 1, 3, shade(w, 0.6));
      R(g, x, y + 5, 1, 1, shade(base, 0.9)); // 牆上的細飾條
    }
  }
}
export function wall(wallId, side) {
  return memo(`w:${wallId}:${side}`, () => {
    const [c, g] = mk(16, WALL_H + 8);
    wallBase(g, side, wallId);
    return c;
  });
}
// state: 'empty' 空房, 'open' 可進入, 'locked' 上鎖；lit = 主人在線
export function door(wallId, side, state, lit) {
  return memo(`d:${wallId}:${side}:${state}:${lit}`, () => {
    const [c, g] = mk(16, WALL_H + 8);
    wallBase(g, side, wallId);
    const wood = state === 'empty' ? '#b9b2a6' : '#b98a5e';
    for (let x = 3; x < 13; x++) {
      const y = (side === 'A' ? Math.floor(x / 2) : 7 - Math.floor(x / 2)) + WALL_H;
      R(g, x, y - 30, 1, 30, x === 3 || x === 12 ? shade(wood, 0.65) : wood);
      R(g, x, y - 31, 1, 1, shade(wood, 0.65));
      if (state !== 'empty' && x >= 5 && x <= 10) R(g, x, y - 26, 1, 7, lit ? '#ffe9a8' : '#8f8578');
      if (state === 'empty' && x >= 5 && x <= 10) R(g, x, y - 18, 1, 2, '#a39b8e');
      if (state !== 'empty' && x === 10) R(g, x, y - 13, 1, 2, '#f2c14e');
      if (state === 'locked' && x >= 6 && x <= 9) { R(g, x, y - 12, 1, 4, '#d9dbe6'); if (x === 6 || x === 9) R(g, x, y - 15, 1, 3, '#d9dbe6'); else R(g, x, y - 15, 1, 1, '#d9dbe6'); }
    }
    return c;
  });
}
export const WALL_HEIGHT = WALL_H;

// ---------- 家具（畫布 34x52，格子中心在 17,43） ----------
const FW = 34, FH = 52, CX = 17, CY = 43;
// 等角視角下的圓（橢圓），用來畫圓桌和圓地毯
function oval(g, cx, cy, rx, ry, col) {
  for (let dy = -Math.floor(ry); dy <= Math.floor(ry); dy++) {
    const w = Math.round(rx * Math.sqrt(1 - (dy / (ry + 0.5)) ** 2));
    if (w > 0) R(g, cx - w, cy + dy, w * 2, 1, col);
  }
}
// 在方塊「面向畫面左下」的那一面上畫東西：a..b 是橫向第幾欄，h0..h1 是離地高度
function faceL(g, hw, a, b, h0, h1, col) {
  for (let i = a; i < b; i++) R(g, CX - hw + i, CY + (i >> 1) - h1, 1, h1 - h0, col);
}
const EYE_C = '#1f1b24';
// 任意大小的等角長方體。(ox, oy) 是底面最上方的角；ax 是沿畫面右下方向的長度、bx 是沿左下方向的長度（像素，bx 要是偶數）
function slab(g, ox, oy, ax, bx, H, top, left, right) {
  left = left || shade(top, 0.86); right = right || shade(top, 0.74);
  for (let i = 0; i < ax; i++) R(g, ox - bx + i, oy + bx / 2 + (i >> 1) - H, 1, H + 1, left);
  for (let i = 0; i < bx; i++) R(g, ox - bx + ax + i, oy + bx / 2 + (ax >> 1) - 1 - (i >> 1) - H, 1, H + 1, right);
  for (let x = ox - bx; x < ox + ax; x++) {
    const up = x < ox ? oy + ((ox - x) >> 1) : oy + ((x - ox) >> 1);
    const lo = x < ox - bx + ax ? oy + bx / 2 + ((x - (ox - bx)) >> 1) : oy + bx / 2 + (ax >> 1) - 1 - ((x - (ox - bx + ax)) >> 1);
    R(g, x, up - H, 1, Math.max(1, lo - up + 1), top);
  }
}
function drawCat(g, f, c, d, o = {}) {
  R(g, CX - 4, CY - 8, 10, 6, c); R(g, CX - 3, CY - 2, 2, 2, o.mask || d); R(g, CX + 3, CY - 2, 2, 2, o.mask || d);
  R(g, CX - 8, CY - 14, 8, 7, c); R(g, CX - 8, CY - 16, 2, 2, o.mask || c); R(g, CX - 2, CY - 16, 2, 2, o.mask || c);
  if (o.mask) R(g, CX - 7, CY - 12, 6, 4, o.mask);
  if (o.stripe) { R(g, CX - 1, CY - 8, 1, 3, o.stripe); R(g, CX + 2, CY - 8, 1, 3, o.stripe); R(g, CX - 6, CY - 14, 1, 2, o.stripe); R(g, CX - 4, CY - 14, 1, 2, o.stripe); }
  R(g, CX - 6, CY - 11, 1, 2, o.eye || EYE_C); R(g, CX - 3, CY - 11, 1, 2, o.eye || EYE_C); R(g, CX - 5, CY - 9, 2, 1, '#f08fb0');
  const tc = o.mask || c;
  if (f) { R(g, CX + 6, CY - 13, 2, 7, tc); R(g, CX + 8, CY - 15, 2, 3, tc); } else { R(g, CX + 6, CY - 9, 4, 2, tc); R(g, CX + 9, CY - 12, 2, 4, tc); }
}
function drawDog(g, f, c, d, o = {}) {
  R(g, CX - 4, CY - 9, 11, 7, c); R(g, CX - 3, CY - 2, 2, 2, d); R(g, CX + 4, CY - 2, 2, 2, d);
  if (o.chest) R(g, CX - 4, CY - 6, 4, 4, o.chest);
  R(g, CX - 9, CY - 16, 9, 8, c);
  if (o.pointy) { R(g, CX - 9, CY - 19, 2, 3, d); R(g, CX - 2, CY - 19, 2, 3, d); } else { R(g, CX - 10, CY - 15, 2, 6, d); R(g, CX - 1, CY - 15, 2, 6, d); }
  if (o.mask) { R(g, CX - 7, CY - 13, 5, 5, o.mask); R(g, CX - 5, CY - 15, 1, 2, o.mask); }
  if (o.chest && !o.mask) R(g, CX - 7, CY - 11, 5, 3, o.chest);
  if (o.fluffy) { R(g, CX - 10, CY - 18, 11, 3, c); R(g, CX - 11, CY - 16, 3, 7, c); R(g, CX, CY - 16, 3, 7, c); R(g, CX + 7, CY - 15, 4, 4, c); R(g, CX - 4, CY - 3, 4, 3, c); R(g, CX + 3, CY - 3, 4, 3, c); }
  R(g, CX - 7, CY - 13, 1, 2, o.eye || EYE_C); R(g, CX - 4, CY - 13, 1, 2, o.eye || EYE_C); R(g, CX - 6, CY - 10, 2, 1, EYE_C);
  if (f) R(g, CX - 6, CY - 9, 2, 2, '#e0607e');
  if (o.curl) { R(g, CX + 6, CY - 13, 3, 2, c); R(g, CX + 8, CY - 12, 2, 3, c); } else if (!o.fluffy) R(g, CX + 7, CY - (f ? 13 : 11), 2, 4, c);
}
function counterBase(g) {
  box(g, CX, CY, 15, 14, '#fffdf8', '#e6d8c2', '#cdbda5');
  for (let i = 1; i < 15; i += 3) faceL(g, 15, i, i + 1, 1, 12, '#b9a383'); // 正面的直木條
  faceL(g, 15, 0, 15, 12, 14, '#fffdf8'); faceL(g, 15, 0, 15, 0, 1, '#b9a88e');
}
// 佔兩格的家具（畫布 52x50，起始格最上方的角在 34,22），往畫面左下方延伸一格
const LONG = {
  bed(g) {
    const ox = 34, oy = 23;
    for (let i = 0; i < 14; i++) R(g, ox + i, oy + (i >> 1) - 18, 1, 15, i === 0 || i === 13 ? '#b8a37e' : '#d9c2a0'); // 床頭板
    slab(g, ox, oy, 14, 30, 4, '#d9c2a0', '#c2a882', '#a98f6a');            // 床架
    slab(g, ox, oy - 4, 14, 30, 5, '#fffdf8', '#ece5d8', '#dcd3c3');        // 床墊
    slab(g, ox - 1, oy - 8, 10, 6, 3, '#f7f1e6', '#e6dccd', '#d6cab8');     // 枕頭
    slab(g, ox - 10, oy + 2, 14, 20, 8, '#a9bccb', '#93a8b9', '#7f95a8');   // 棉被
    slab(g, ox - 10, oy - 6, 14, 4, 1, '#fffdf8', '#fffdf8', '#fffdf8');    // 反摺的被單
  },
  couch(g) {
    const ox = 34, oy = 23, c = '#e9dfcf', l = '#d2c5b2', r = '#bfb19c';
    slab(g, ox, oy, 5, 30, 17, c, l, r);                 // 椅背
    slab(g, ox + 4, oy + 2, 10, 4, 11, '#ece3d5', l, r); // 遠端扶手
    slab(g, ox + 4, oy + 2, 10, 30, 6, '#f1e9dc', l, r); // 椅座
    slab(g, ox + 2, oy - 5, 8, 12, 1, '#f7f1e6', '#f7f1e6', '#f7f1e6'); slab(g, ox - 12, oy + 2, 8, 12, 1, '#f7f1e6', '#f7f1e6', '#f7f1e6'); // 坐墊
    slab(g, ox - 22, oy + 15, 10, 4, 11, '#ece3d5', l, r); // 近端扶手
    slab(g, ox - 2, oy - 6, 5, 6, 4, '#d4a9a4');          // 抱枕
  },
};
export const LONG_ANCHOR = { x: 34, y: 23 };
export const isLong = id => !!LONG[id];
export function furn2(id) {
  return memo('l:' + id, () => { const [c, g] = mk(52, 50); LONG[id](g); return outline(c); });
}

// 魚（畫布 16x12，頭朝右）
const FISHES = {
  goldfish(g, f) { R(g, 6, 4, 7, 5, '#f08a3a'); R(g, 7, 3, 5, 1, '#f08a3a'); R(g, 7, 9, 4, 1, '#f7b070'); R(g, 2, f ? 2 : 3, 4, f ? 9 : 7, '#f7b070'); R(g, 4, 5, 2, 3, '#f08a3a'); R(g, 8, 2, 3, 1, '#f7b070'); R(g, 11, 5, 1, 1, EYE_C); },
  guppy(g, f) { R(g, 8, 5, 5, 3, '#9fb8c8'); R(g, 2, f ? 2 : 3, 6, f ? 8 : 7, '#e0607e'); R(g, 3, 4, 3, 4, '#f2c14e'); R(g, 11, 6, 1, 1, EYE_C); R(g, 9, 4, 2, 1, '#7d9bb5'); },
  shrimp(g, f) { R(g, 5, 6, 7, 2, '#f08fb0'); R(g, 4, 7, 2, 2, '#f08fb0'); R(g, 3, 8, 2, 2, '#e0607e'); R(g, 11, 5, 2, 2, '#f08fb0'); R(g, 13, f ? 3 : 4, 2, 1, '#e0607e'); R(g, 12, 5, 1, 1, EYE_C); R(g, 6, 8, 1, f ? 2 : 1, '#e0607e'); R(g, 8, 8, 1, f ? 1 : 2, '#e0607e'); R(g, 10, 8, 1, f ? 2 : 1, '#e0607e'); },
  clown(g, f) { R(g, 5, 4, 8, 5, '#f08a3a'); R(g, 6, 3, 6, 1, '#f08a3a'); R(g, 6, 9, 6, 1, '#f08a3a'); R(g, 7, 3, 1, 7, '#fffdf8'); R(g, 10, 3, 1, 7, '#fffdf8'); R(g, 2, f ? 4 : 5, 3, f ? 5 : 3, '#f08a3a'); R(g, 2, f ? 4 : 5, 1, f ? 5 : 3, '#3a3546'); R(g, 12, 5, 1, 1, EYE_C); },
  betta(g, f) { R(g, 8, 5, 5, 3, '#7b5ea7'); R(g, 2, f ? 1 : 2, 7, f ? 10 : 9, '#c0483f'); R(g, 4, 3, 4, 6, '#d96a60'); R(g, 8, 3, 4, 2, '#c0483f'); R(g, 8, 8, 4, 2, '#c0483f'); R(g, 12, 6, 1, 1, EYE_C); },
  tang(g, f) { R(g, 5, 3, 8, 7, '#3f7fd0'); R(g, 6, 2, 6, 1, '#3f7fd0'); R(g, 6, 10, 6, 1, '#3f7fd0'); R(g, 6, 4, 5, 1, '#1f1b24'); R(g, 6, 5, 1, 3, '#1f1b24'); R(g, 2, f ? 3 : 4, 3, f ? 7 : 5, '#f2c14e'); R(g, 12, 5, 1, 1, EYE_C); },
  angel(g, f) { R(g, 7, 3, 5, 7, '#f4f0e6'); R(g, 8, 1, 3, 2, '#f4f0e6'); R(g, 8, 10, 3, 2, '#f4f0e6'); R(g, 9, 0, 1, 12, '#f4f0e6'); R(g, 8, 2, 1, 9, '#3a3546'); R(g, 10, 2, 1, 9, '#3a3546'); R(g, 4, f ? 4 : 5, 3, f ? 5 : 3, '#e6dccd'); R(g, 12, 5, 1, 2, '#f4f0e6'); R(g, 11, 5, 1, 1, EYE_C); },
  puffer(g, f) { const s = f ? 1 : 0; R(g, 5 - s, 3 - s, 8 + s * 2, 7 + s * 2, '#e8c36a'); R(g, 6, 7, 6, 3 + s, '#fffdf8'); R(g, 3 - s, 5, 2, 2, '#d9ad4a'); R(g, 7, 2 - s, 1, 1, '#b08a3a'); R(g, 10, 2 - s, 1, 1, '#b08a3a'); R(g, 4 - s, 4, 1, 1, '#b08a3a'); R(g, 11, 4, 2, 2, '#fffdf8'); R(g, 12, 5, 1, 1, EYE_C); },
};
export function fish(type, frame = 0) {
  return memo(`fish:${type}:${frame}`, () => { const [c, g] = mk(16, 14); g.translate(0, 1); (FISHES[type] || FISHES.goldfish)(g, frame); return outline(c); });
}
// 咖啡杯（畫布 8x8）
export function cup(type) {
  return memo('cup:' + type, () => {
    const [c, g] = mk(8, 8);
    R(g, 1, 2, 5, 5, '#fffdf8'); R(g, 6, 3, 1, 3, '#fffdf8'); R(g, 1, 2, 5, 1, type === 'latte' ? '#d9b98c' : type === 'tea' ? '#c9824a' : '#7a5a44');
    if (type === 'latte') R(g, 3, 2, 1, 1, '#fffdf8');
    return outline(c);
  });
}

// 金幣（畫布 14x14）：圓形、有外框、亮面和中間的星形刻痕。不套用柔和色調，保持金色
export function coin() {
  return memo('coin', () => {
    const [c, g] = mk(14, 14);
    const row = (y, x0, x1, col) => { g.fillStyle = col; g.fillRect(x0, y, x1 - x0 + 1, 1); };
    const shape = [[5, 8], [3, 10], [2, 11], [1, 12], [1, 12], [0, 13], [0, 13], [0, 13], [0, 13], [1, 12], [1, 12], [2, 11], [3, 10], [5, 8]];
    shape.forEach(([a, b], y) => row(y, a, b, '#b8862a'));                                  // 外框
    shape.forEach(([a, b], y) => { if (y > 0 && y < 13) row(y, a + 1, b - 1, '#f2c14e'); }); // 金色面
    shape.forEach(([a, b], y) => { if (y > 1 && y < 7) row(y, a + 2, Math.min(a + 3, b - 2), '#fff0b8'); }); // 左上亮面
    shape.forEach(([a, b], y) => { if (y > 7 && y < 12) row(y, Math.max(b - 3, a + 2), b - 2, '#dba63a'); }); // 右下暗面
    g.fillStyle = '#b8862a'; g.fillRect(6, 3, 2, 8); g.fillRect(4, 5, 6, 1); g.fillRect(4, 8, 6, 1); g.fillRect(5, 4, 4, 1); g.fillRect(5, 9, 4, 1); // 中間的符號
    g.fillStyle = '#fff0b8'; g.fillRect(6, 4, 1, 1);
    return c;
  });
}

export function bigRug() {
  return memo('bigrug', () => {
    const [c, g] = mk(96, 48);
    oval(g, 48, 24, 46, 22, '#e3d8c8'); oval(g, 48, 24, 42, 20, '#f1eadc'); oval(g, 48, 24, 34, 16, '#e9dfd0');
    return c;
  });
}
export const FURN_ANCHOR = { x: CX, y: CY };

const FURN = {
  desk(g) {
    box(g, CX, CY, 15, 12, '#dcb98c', '#c49f70', '#ad895c');
    for (let x = CX - 12; x < CX - 3; x++) R(g, x, CY + Math.floor((x - (CX - 15)) / 2) - 8, 1, 1, '#6b4428');
    dia(g, CX - 4, CY - 13, 4, '#f4f0e6');
    R(g, CX - 5, CY - 14, 2, 1, '#9db4d6');
    R(g, CX + 5, CY - 19, 3, 5, '#e0607e'); R(g, CX + 6, CY - 21, 1, 2, '#f2c14e');
  },
  stool(g) { box(g, CX, CY, 6, 6, '#d98f6a'); },
  nightstand(g) {
    box(g, CX, CY, 9, 10, '#e6d3b5', '#cdb894', '#b8a37e'); faceL(g, 9, 2, 8, 4, 5, '#a8926c'); faceL(g, 9, 4, 6, 6, 8, '#8a7662');
    R(g, CX - 1, CY - 15, 2, 5, '#8a8078'); R(g, CX - 4, CY - 21, 8, 2, '#fffdf8'); R(g, CX - 5, CY - 19, 10, 4, '#f7e6b8');
  },
  wardrobe(g) {
    box(g, CX, CY, 13, 34, '#eadfca', '#d6c8ae', '#c2b398');
    faceL(g, 13, 6, 7, 2, 33, '#a8977c'); faceL(g, 13, 4, 5, 15, 19, '#8a7662'); faceL(g, 13, 8, 9, 15, 19, '#8a7662'); faceL(g, 13, 0, 13, 0, 2, '#a8977c');
  },
  mirror(g) {
    dia(g, CX, CY, 7, '#b9a383');
    for (let i = 0; i < 10; i++) { const x = CX - 5 + i, y = CY - 3 + (i >> 1); R(g, x, y - 32, 1, 32, '#c9ae8c'); if (i > 0 && i < 9) R(g, x, y - 30, 1, 27, '#d7ecf5'); }
    for (let i = 2; i < 5; i++) R(g, CX - 5 + i, CY - 3 + (i >> 1) - 26, 1, 8, '#f4fbfe');
  },
  tv(g, f) {
    box(g, CX, CY, 14, 8, '#e6d3b5', '#cdb894', '#b8a37e'); faceL(g, 14, 2, 12, 3, 4, '#a8926c');
    for (let i = 0; i < 20; i++) { const x = CX - 11 + i, y = CY - 12 + (i >> 1); R(g, x, y - 16, 1, 16, '#4a4552'); if (i > 0 && i < 19) R(g, x, y - 15, 1, 13, '#9fb8c8'); }
    for (let i = 3; i < 8; i++) R(g, CX - 11 + i, CY - 12 + (i >> 1) - 12, 1, 5, '#d4a9a4');
    R(g, CX + 2, CY - 9, 3, 2, '#4a4552');
  },
  guitar(g) {
    dia(g, CX, CY, 5, '#b9a383'); R(g, CX - 1, CY - 3, 2, 3, '#8a8078');
    R(g, CX - 1, CY - 34, 2, 20, '#8a6a4a'); R(g, CX - 2, CY - 37, 4, 4, '#6b4a3a');
    R(g, CX - 4, CY - 17, 8, 5, '#d9a25e'); R(g, CX - 5, CY - 12, 10, 8, '#d9a25e'); R(g, CX - 4, CY - 4, 8, 1, '#d9a25e');
    R(g, CX - 1, CY - 11, 2, 3, '#5d3622'); R(g, CX - 2, CY - 6, 4, 1, '#8a6a4a');
  },
  easel(g) {
    R(g, CX - 7, CY - 28, 1, 30, '#b9a383'); R(g, CX + 6, CY - 26, 1, 30, '#b9a383'); R(g, CX, CY - 32, 1, 28, '#a8926c');
    for (let i = 0; i < 14; i++) { const x = CX - 7 + i, y = CY - 12 + (i >> 2); R(g, x, y - 17, 1, 17, '#fffdf8'); }
    R(g, CX - 5, CY - 26, 4, 5, '#9fb0bf'); R(g, CX - 1, CY - 22, 5, 6, '#d4a9a4'); R(g, CX - 4, CY - 18, 3, 3, '#e8c98a'); R(g, CX - 8, CY - 11, 16, 2, '#b9a383');
  },
  cattree(g) {
    box(g, CX, CY, 11, 3, '#e6dccd'); R(g, CX - 2, CY - 28, 4, 25, '#d9c2a0');
    for (let y = CY - 26; y < CY - 4; y += 3) R(g, CX - 2, y, 4, 1, '#b9a383');
    box(g, CX - 4, CY - 14, 7, 2, '#e6dccd'); box(g, CX, CY - 28, 9, 3, '#e6dccd');
    R(g, CX - 3, CY - 36, 6, 4, '#8d8a96'); R(g, CX - 3, CY - 38, 2, 2, '#8d8a96'); R(g, CX + 1, CY - 38, 2, 2, '#8d8a96'); R(g, CX - 2, CY - 35, 1, 1, EYE_C); R(g, CX + 1, CY - 35, 1, 1, EYE_C);
    R(g, CX + 6, CY - 12, 1, 5, '#8a8078'); R(g, CX + 5, CY - 7, 3, 3, '#d4a9a4');
  },
  fridge(g) {
    box(g, CX, CY, 10, 24, '#f4f0e6', '#e0d9cc', '#ccc4b5');
    faceL(g, 10, 0, 10, 15, 16, '#b9b0a2'); faceL(g, 10, 7, 8, 17, 22, '#8a8078'); faceL(g, 10, 7, 8, 6, 13, '#8a8078');
    R(g, CX - 3, CY - 29, 5, 3, '#d4a9a4'); R(g, CX + 2, CY - 30, 2, 4, '#7fae6a');
  },
  coatrack(g) {
    dia(g, CX, CY, 6, '#b9a383'); R(g, CX - 1, CY - 36, 2, 36, '#b9a383');
    R(g, CX - 5, CY - 33, 4, 1, '#b9a383'); R(g, CX + 1, CY - 33, 4, 1, '#b9a383'); R(g, CX - 5, CY - 34, 1, 1, '#b9a383'); R(g, CX + 4, CY - 34, 1, 1, '#b9a383');
    R(g, CX + 1, CY - 31, 6, 13, '#9fb0bf'); R(g, CX + 2, CY - 31, 1, 13, '#b9c7d4'); R(g, CX - 7, CY - 33, 6, 3, '#d9c59a'); R(g, CX - 6, CY - 35, 4, 2, '#d9c59a');
  },
  xmastree(g, f) {
    box(g, CX, CY, 4, 4, '#c9a57a');
    R(g, CX - 10, CY - 13, 20, 6, '#4f8a56'); R(g, CX - 8, CY - 19, 16, 6, '#5f9a62'); R(g, CX - 6, CY - 25, 12, 6, '#4f8a56'); R(g, CX - 4, CY - 30, 8, 5, '#5f9a62'); R(g, CX - 2, CY - 33, 4, 3, '#4f8a56');
    R(g, CX - 1, CY - 37, 2, 4, '#f2c14e'); R(g, CX - 2, CY - 36, 4, 2, '#f2c14e');
    const a = f ? '#f2c14e' : '#d0483f', b = f ? '#d0483f' : '#f2c14e';
    R(g, CX - 7, CY - 11, 2, 2, a); R(g, CX + 4, CY - 10, 2, 2, b); R(g, CX - 1, CY - 16, 2, 2, b); R(g, CX - 5, CY - 21, 2, 2, a); R(g, CX + 3, CY - 22, 2, 2, a); R(g, CX, CY - 27, 2, 2, b);
    R(g, CX - 9, CY - 8, 18, 1, '#fffdf8'); R(g, CX - 6, CY - 15, 12, 1, '#fffdf8');
  },
  heater(g, f) {
    box(g, CX, CY, 8, 14, '#eee6d8', '#d9d0c0', '#c4baa8');
    for (let h = 3; h < 12; h += 3) faceL(g, 8, 1, 7, h, h + 2, f ? '#f0a070' : '#e8843a');
    R(g, CX - 1, CY - 20, 3, 2, '#8a8078');
  },
  cushion(g) { oval(g, CX, CY, 9, 4.5, '#c89a94'); oval(g, CX, CY - 2, 9, 4.5, '#d4a9a4'); oval(g, CX, CY - 2, 5, 2.5, '#e2c0bb'); },
  rug_round(g) { oval(g, CX, CY, 15, 7.5, '#d6c9b6'); oval(g, CX, CY, 13, 6.5, '#efe6d6'); oval(g, CX, CY, 8, 4, '#e3d8c8'); },
  // 沙發椅（和桌子沿格線對齊）。_back：坐在桌子後方、面向鏡頭；_front：坐在桌子前方、背向鏡頭，椅背另外畫在人物前面
  armchair_back(g) {
    slab(g, CX, CY - 6, 12, 4, 17, '#e9dfcf', '#d2c5b2', '#bfb19c');
    slab(g, CX - 4, CY - 4, 3, 8, 10, '#ece3d5', '#d2c5b2', '#bfb19c');
    slab(g, CX - 4, CY - 4, 12, 8, 6, '#f1e9dc', '#d2c5b2', '#bfb19c');
    slab(g, CX + 5, CY + 1, 3, 8, 10, '#ece3d5', '#d2c5b2', '#bfb19c');
  },
  armchair_front(g) {
    slab(g, CX, CY - 6, 3, 8, 10, '#ece3d5', '#d2c5b2', '#bfb19c');
    slab(g, CX, CY - 6, 12, 8, 6, '#f1e9dc', '#d2c5b2', '#bfb19c');
    slab(g, CX + 9, CY - 1, 3, 8, 10, '#ece3d5', '#d2c5b2', '#bfb19c');
  },
  armchair_front_top(g) { slab(g, CX - 8, CY - 2, 12, 4, 17, '#e9dfcf', '#d2c5b2', '#bfb19c'); },
  // ----- 咖啡廳 -----
  roundtable(g) {
    dia(g, CX, CY + 1, 6, '#8a8078'); R(g, CX - 1, CY - 11, 2, 12, '#8a8078');   // 桌腳
    oval(g, CX, CY - 11, 13, 6.5, '#b9ab9a'); oval(g, CX, CY - 13, 13, 6.5, '#fffdf8'); // 白色圓桌面
    oval(g, CX - 5, CY - 13, 3, 1.5, '#e6dccd'); R(g, CX - 6, CY - 17, 3, 3, '#fffdf8'); R(g, CX - 6, CY - 17, 3, 1, '#a07850'); R(g, CX - 3, CY - 16, 1, 1, '#e6dccd'); // 咖啡杯
    R(g, CX + 4, CY - 17, 2, 3, '#e8ddc8'); R(g, CX + 4, CY - 21, 1, 4, '#4f9d4a'); R(g, CX + 5, CY - 23, 2, 3, '#4f9d4a'); R(g, CX + 3, CY - 20, 1, 2, '#6cc24a'); // 小花瓶
    R(g, CX - 1, CY - 12, 4, 1, '#e6dccd');
  },
  // 單人沙發椅：預設朝向畫面右邊，放在桌子左側；右側那張用水平翻轉
  armchair(g) {
    box(g, CX - 7, CY, 6, 17, '#e9dfcf', '#d2c5b2', '#bfb19c');          // 椅背
    box(g, CX, CY, 11, 6, '#e9dfcf', '#d2c5b2', '#bfb19c');              // 椅座
    box(g, CX - 3, CY - 6, 3, 3, '#f1e9dc', '#ddd1c0', '#cabca8'); box(g, CX + 1, CY + 2 - 6, 3, 3, '#f1e9dc', '#ddd1c0', '#cabca8'); // 扶手
    dia(g, CX + 2, CY - 7, 5, '#f7f1e6');                                // 坐墊
  },
  pendant(g) {
    R(g, CX, 0, 1, 6, '#8a8078');
    R(g, CX - 2, 6, 5, 2, '#f4eee2'); R(g, CX - 4, 8, 9, 2, '#f4eee2'); R(g, CX - 5, 10, 11, 2, '#e6dccd');
    R(g, CX - 1, 12, 3, 1, '#ffe9a8');
  },
  monstera(g) {
    box(g, CX, CY, 6, 8, '#fffdf8', '#e6dccd', '#d6cab8');
    R(g, CX - 1, CY - 20, 1, 10, '#3f8f4a'); R(g, CX + 2, CY - 24, 1, 14, '#3f8f4a');
    R(g, CX - 9, CY - 24, 8, 6, '#3f8f4a'); R(g, CX - 8, CY - 26, 5, 2, '#3f8f4a'); R(g, CX - 6, CY - 22, 1, 3, '#f4f0e6');
    R(g, CX + 2, CY - 31, 8, 7, '#4f9d4a'); R(g, CX + 3, CY - 33, 5, 2, '#4f9d4a'); R(g, CX + 6, CY - 29, 1, 4, '#f4f0e6');
    R(g, CX - 5, CY - 34, 6, 6, '#6cc24a'); R(g, CX - 4, CY - 36, 4, 2, '#6cc24a'); R(g, CX - 3, CY - 32, 1, 3, '#f4f0e6');
    R(g, CX + 4, CY - 19, 6, 4, '#3f8f4a');
  },
  fern(g) {
    box(g, CX, CY, 5, 5, '#d8c9b4', '#c4b49c', '#b0a088');
    for (const [dx, h] of [[-7, 8], [-5, 12], [-3, 15], [-1, 17], [1, 16], [3, 13], [5, 10], [7, 7]]) R(g, CX + dx, CY - 6 - h, 1, h, dx % 4 === 1 || dx % 4 === -3 ? '#6cc24a' : '#4f9d4a');
    R(g, CX - 8, CY - 13, 2, 1, '#4f9d4a'); R(g, CX + 7, CY - 12, 2, 1, '#4f9d4a');
  },
  signboard(g) {
    R(g, CX - 7, CY - 22, 1, 24, '#b08a62'); R(g, CX + 6, CY - 20, 1, 24, '#b08a62');
    for (let x = 0; x < 13; x++) { const y = CY - 22 + Math.floor(x / 6); R(g, CX - 6 + x, y, 1, 18, '#b08a62'); if (x > 0 && x < 12) R(g, CX - 6 + x, y + 1, 1, 16, '#5a6b60'); }
    R(g, CX - 3, CY - 18, 7, 1, '#f4f0e6'); R(g, CX - 3, CY - 15, 5, 1, '#f2c14e'); R(g, CX - 3, CY - 12, 6, 1, '#f4f0e6'); R(g, CX - 1, CY - 9, 3, 2, '#f08fb0');
  },
  cafetable(g) {
    dia(g, CX, CY + 1, 7, '#3a2a22');                       // 桌腳底座
    R(g, CX - 1, CY - 11, 3, 12, '#4a352a');                // 桌柱
    box(g, CX, CY - 11, 14, 2, '#d9b384', '#c09866', '#a98252'); // 桌面
    dia(g, CX, CY - 13, 10, '#e2c096');
    dia(g, CX - 5, CY - 13, 3, '#f4f0e6');                  // 盤子
    R(g, CX - 6, CY - 16, 3, 3, '#f4f0e6'); R(g, CX - 6, CY - 16, 3, 1, '#6b4428'); R(g, CX - 3, CY - 15, 1, 1, '#f4f0e6'); // 咖啡杯
    R(g, CX + 2, CY - 15, 6, 1, '#d9dbe6'); R(g, CX + 3, CY - 19, 5, 4, '#57526a'); R(g, CX + 4, CY - 18, 3, 2, '#9bd6f2'); // 筆電
  },
  cafechair(g) {
    R(g, CX - 5, CY - 1, 1, 4, '#4a352a'); R(g, CX + 4, CY - 1, 1, 4, '#4a352a'); R(g, CX - 1, CY + 2, 1, 3, '#4a352a');
    box(g, CX, CY - 3, 7, 3, '#7f9a72', '#64805a', '#52694a');
    R(g, CX - 2, CY - 8, 4, 1, '#a9c29c');
  },
  counter_plain(g) {
    counterBase(g); faceL(g, 15, 3, 12, 5, 10, '#fffdf8'); faceL(g, 15, 5, 10, 7, 8, '#a07850');
    R(g, CX - 2, CY - 19, 3, 4, '#f4f0e6'); R(g, CX + 2, CY - 18, 3, 4, '#f4f0e6'); R(g, CX - 6, CY - 17, 3, 4, '#f4f0e6');
    R(g, CX - 2, CY - 19, 3, 1, '#d0483f'); R(g, CX + 2, CY - 18, 3, 1, '#3f8f88'); R(g, CX - 6, CY - 17, 3, 1, '#f2c14e');
  },
  counter_machine(g) {
    counterBase(g);
    box(g, CX, CY - 14, 9, 12, '#d9dbe6', '#9aa0b4', '#7d8398');
    R(g, CX - 7, CY - 22, 5, 3, '#2b2140'); R(g, CX - 6, CY - 18, 1, 3, '#57526a'); R(g, CX - 4, CY - 17, 1, 3, '#57526a');
    R(g, CX - 6, CY - 15, 3, 2, '#f4f0e6'); R(g, CX + 2, CY - 22, 2, 2, '#d0483f'); R(g, CX + 5, CY - 23, 2, 2, '#6cc24a');
  },
  counter_case(g) {
    counterBase(g);
    box(g, CX, CY - 14, 12, 9, '#dff3fb', '#a9dcf0', '#8cc9e2');
    R(g, CX - 9, CY - 17, 3, 2, '#f08fb0'); R(g, CX - 5, CY - 15, 3, 2, '#f2c14e'); R(g, CX - 9, CY - 21, 3, 2, '#b97848');
    R(g, CX + 3, CY - 16, 3, 2, '#f4f0e6'); R(g, CX + 7, CY - 18, 3, 2, '#d0683f'); R(g, CX + 3, CY - 16, 3, 1, '#d0483f');
  },
  counter_register(g) {
    counterBase(g);
    box(g, CX - 2, CY - 14, 6, 5, '#57526a');
    R(g, CX - 5, CY - 26, 6, 5, '#3a3546'); R(g, CX - 4, CY - 25, 4, 3, '#8fd0c6');
    R(g, CX + 6, CY - 21, 4, 5, '#d0683f'); R(g, CX + 5, CY - 26, 6, 5, '#3f8f4a'); R(g, CX + 6, CY - 28, 4, 2, '#6cc24a'); // 櫃台上的小盆栽
  },
  turntable(g, f) {
    box(g, CX, CY, 13, 12, '#c9ae8c', '#b09472', '#977c5c');
    R(g, CX - 9, CY - 4, 3, 3, '#f2c14e'); R(g, CX + 5, CY - 3, 4, 2, '#2b2140');
    dia(g, CX, CY - 13, 9, '#1f1b24');
    dia(g, CX, CY - 13, 5, '#3a3546');
    R(g, CX - 1, CY - 14, 2, 2, '#e0607e');
    R(g, CX + (f ? 4 : 5), CY - 16, 1, 1, '#f4f0e6');
    R(g, CX + 8, CY - 20, 1, 6, '#d9dbe6'); R(g, CX + 5, CY - 15, 4, 1, '#d9dbe6');
  },
  plant(g) {
    box(g, CX, CY, 5, 6, '#d0683f');
    R(g, CX - 7, CY - 20, 14, 10, '#3f8f4a'); R(g, CX - 5, CY - 24, 10, 4, '#3f8f4a'); R(g, CX - 9, CY - 16, 2, 4, '#3f8f4a'); R(g, CX + 7, CY - 17, 2, 4, '#3f8f4a');
    R(g, CX - 4, CY - 22, 4, 3, '#6cc24a'); R(g, CX + 1, CY - 17, 4, 3, '#6cc24a'); R(g, CX - 6, CY - 15, 3, 2, '#2f6f3a');
  },
  cactus(g) {
    box(g, CX, CY, 5, 5, '#e8b083');
    R(g, CX - 3, CY - 24, 6, 18, '#4f9d4a'); R(g, CX - 2, CY - 25, 4, 1, '#4f9d4a');
    R(g, CX - 8, CY - 18, 3, 6, '#4f9d4a'); R(g, CX - 8, CY - 13, 5, 2, '#4f9d4a');
    R(g, CX + 5, CY - 21, 3, 6, '#4f9d4a'); R(g, CX + 3, CY - 16, 5, 2, '#4f9d4a');
    R(g, CX - 1, CY - 23, 1, 15, '#7fd06a'); R(g, CX - 1, CY - 27, 2, 2, '#f08fb0');
  },
  lamp(g) {
    dia(g, CX, CY, 6, '#57526a');
    R(g, CX - 1, CY - 28, 2, 28, '#57526a');
    R(g, CX - 4, CY - 38, 8, 2, '#f7dc8a'); R(g, CX - 6, CY - 36, 12, 4, '#f2c14e'); R(g, CX - 7, CY - 32, 14, 4, '#e8a93a');
  },
  table(g) {
    box(g, CX, CY, 11, 7, '#e3b98a');
    R(g, CX - 2, CY - 12, 4, 4, '#f4f0e6'); R(g, CX + 2, CY - 11, 1, 2, '#f4f0e6'); R(g, CX - 1, CY - 12, 2, 1, '#7a4a32');
  },
  beanbag(g) {
    box(g, CX, CY, 12, 6, '#7fa6e0');
    R(g, CX - 7, CY - 14, 14, 6, '#9dbdf0'); R(g, CX - 5, CY - 16, 10, 2, '#9dbdf0'); R(g, CX - 4, CY - 13, 6, 2, '#b9d2f7');
  },
  bookshelf(g) {
    const H = 32, cols = ['#d0483f', '#3f7fd0', '#f2c14e', '#4f9d4a', '#8a5fc0', '#f4f0e6'];
    box(g, CX, CY, 13, H, '#d9c2a0', '#c2a882', '#a98f6a');
    for (let x = CX - 11; x < CX - 2; x++) {
      const yb = CY + Math.floor((x - (CX - 13)) / 2);
      for (let k = 0; k < 3; k++) {
        R(g, x, yb - H + 3 + k * 10, 1, 8, '#8a7662');
        R(g, x, yb - H + 4 + k * 10 + ((x + k) % 3 === 0 ? 1 : 0), 1, 7, cols[(x * 7 + k * 3) % cols.length]);
      }
    }
  },
  sofa(g) {
    box(g, CX, CY - 2, 14, 15, '#c0564a');
    box(g, CX, CY + 2, 11, 7, '#e07a6c', '#c0564a', '#a34238');
    R(g, CX - 3, CY - 6, 5, 3, '#f7dc8a');
  },
  fishtank(g, f) {
    box(g, CX, CY, 12, 8, '#d9c2a0');
    box(g, CX, CY - 8, 11, 13, '#c9eefa', '#7ec8e8', '#5fb0d6');
    R(g, CX - 7 + (f ? 2 : 0), CY - 12, 3, 2, '#f08a3a'); R(g, CX - 8 + (f ? 2 : 0), CY - 12, 1, 2, '#f7dc8a');
    R(g, CX + 4 - (f ? 2 : 0), CY - 15, 2, 2, '#e0607e');
    R(g, CX - 9, CY - 6, 1, 3, '#3f8f4a'); R(g, CX + 7, CY - 7, 1, 3, '#3f8f4a');
  },
  rug_teal(g) { dia(g, CX, CY, 14, '#3f8f88'); dia(g, CX, CY, 10, '#8fd0c6'); dia(g, CX, CY, 4, '#3f8f88'); },
  rug_pink(g) { dia(g, CX, CY, 14, '#d0607e'); dia(g, CX, CY, 10, '#f6c3cf'); dia(g, CX, CY, 4, '#d0607e'); },
  cat(g, f) { drawCat(g, f, '#8d8a96', '#6b6875'); },
  cat_orange(g, f) { drawCat(g, f, '#e0a060', '#c07f40', { stripe: '#c07f40' }); },
  cat_black(g, f) { drawCat(g, f, '#4a4552', '#353040', { eye: '#f2c14e' }); },
  cat_white(g, f) { drawCat(g, f, '#fffdf8', '#e6dccd', { eye: '#3f7fd0' }); },
  cat_siamese(g, f) { drawCat(g, f, '#efe2c4', '#6b4a3a', { mask: '#6b4a3a', eye: '#3f7fd0' }); },
  dog(g, f) { drawDog(g, f, '#d9a25e', '#a06a32'); },
  dog_shiba(g, f) { drawDog(g, f, '#e0a060', '#c07f40', { chest: '#fffdf8', curl: true }); },
  dog_husky(g, f) { drawDog(g, f, '#8d93a6', '#6b7186', { chest: '#fffdf8', mask: '#fffdf8', eye: '#3f7fd0', pointy: true }); },
  dog_poodle(g, f) { drawDog(g, f, '#fffdf8', '#e6dccd', { fluffy: true }); },
  lizard(g, f) {
    oval(g, CX, CY, 10, 4, '#b9ab9a'); oval(g, CX, CY - 1, 9, 3.5, '#cfc4b8');             // 石頭
    R(g, CX - 5, CY - 6, 11, 3, '#6fa85a'); R(g, CX - 9, CY - 8, 5, 4, '#6fa85a'); R(g, CX + 6, CY - 5, 4, 2, '#6fa85a'); R(g, CX + 9, CY - 6, 3, 1, '#6fa85a');
    R(g, CX - 4, CY - 3, 2, 2, '#4f8a40'); R(g, CX + 3, CY - 3, 2, 2, '#4f8a40'); R(g, CX - 3, CY - 6, 7, 1, '#9fd088');
    R(g, CX - 8, CY - 7, 1, 1, EYE_C); if (f) R(g, CX - 11, CY - 6, 2, 1, '#e0607e');
  },
  turtle(g, f) {
    const hx = f ? -10 : -9;
    R(g, CX + hx, CY - 6, 3, 3, '#a8c08a'); R(g, CX + hx, CY - 5, 1, 1, EYE_C);
    R(g, CX - 6, CY - 2, 2, 2, '#a8c08a'); R(g, CX + 4, CY - 2, 2, 2, '#a8c08a'); R(g, CX + 6, CY - 4, 2, 1, '#a8c08a');
    oval(g, CX, CY - 5, 7, 4, '#5f8a52'); oval(g, CX, CY - 6, 5, 3, '#7fae6a'); R(g, CX - 1, CY - 8, 2, 4, '#5f8a52'); R(g, CX - 4, CY - 6, 8, 1, '#5f8a52');
  },
  rabbit(g, f) {
    const c = '#fffdf8', d = '#e6dccd';
    R(g, CX - 3, CY - 8, 9, 7, c); R(g, CX - 2, CY - 1, 2, 2, d); R(g, CX + 3, CY - 1, 2, 2, d); R(g, CX + 6, CY - 6, 2, 2, c);
    R(g, CX - 8, CY - 13, 7, 6, c); R(g, CX - 7, CY - 20, 2, 7, c); R(g, CX - 7, CY - 19, 1, 5, '#f6c3cf');
    if (f) { R(g, CX - 4, CY - 17, 2, 4, c); R(g, CX - 3, CY - 18, 3, 2, c); } else { R(g, CX - 4, CY - 20, 2, 7, c); R(g, CX - 4, CY - 19, 1, 5, '#f6c3cf'); }
    R(g, CX - 6, CY - 11, 1, 2, EYE_C); R(g, CX - 8, CY - 9, 1, 1, '#f08fb0');
  },
  parrot(g, f) {
    dia(g, CX, CY, 6, '#b9a383'); R(g, CX - 1, CY - 20, 2, 20, '#b9a383'); R(g, CX - 7, CY - 21, 14, 2, '#c9ae8c');
    const y = f ? 1 : 0;
    R(g, CX - 3, CY - 31 + y, 6, 10, '#6fae5a'); R(g, CX + 1, CY - 29 + y, 3, 7, '#3f7fd0'); R(g, CX + 1, CY - 21, 2, 6, '#3f7fd0');
    R(g, CX - 3, CY - 36 + y, 6, 6, '#d0483f'); R(g, CX - 5, CY - 33 + y, 2, 2, '#f2c14e'); R(g, CX - 2, CY - 34 + y, 1, 1, EYE_C); R(g, CX - 2, CY - 26 + y, 3, 3, '#f2c14e');
  },
  hamster(g, f) {
    box(g, CX, CY, 11, 3, '#7fa6e0');
    dia(g, CX, CY - 3, 9, '#f1e4c0');
    const x = CX - 4 + (f ? 1 : 0);
    R(g, x, CY - 9, 8, 6, '#e8b083'); R(g, x + 1, CY - 5, 6, 2, '#f4f0e6');
    R(g, x, CY - 10, 2, 2, '#e8b083'); R(g, x + 6, CY - 10, 2, 2, '#e8b083');
    R(g, x + 2, CY - 7, 1, 1, INK); R(g, x + 5, CY - 7, 1, 1, INK);
  },
};

export function furn(id, frame = 0) {
  return memo(`f:${id}:${frame}`, () => {
    const [c, g] = mk(FW, FH);
    (FURN[id] || FURN.plant)(g, frame);
    return outline(c);
  });
}
export const ANIMATED = new Set(['fishtank', 'hamster', 'turntable', 'cat', 'cat_orange', 'cat_black', 'cat_white', 'cat_siamese',
  'dog', 'dog_shiba', 'dog_husky', 'dog_poodle', 'lizard', 'turtle', 'rabbit', 'parrot', 'xmastree', 'heater']);

// ---------- 牆面裝飾：先畫平面圖，再沿牆面斜切 ----------
const WALLART = {
  poster(g) { R(g, 1, 1, 12, 15, '#f4f0e6'); R(g, 2, 2, 10, 13, '#7ec8e8'); R(g, 2, 10, 10, 5, '#4f9d4a'); R(g, 4, 7, 4, 3, '#6cc24a'); R(g, 8, 4, 3, 3, '#f2c14e'); },
  clock(g) { R(g, 2, 2, 10, 10, '#f4f0e6'); R(g, 1, 3, 12, 8, '#f4f0e6'); R(g, 3, 1, 8, 12, '#f4f0e6'); R(g, 6, 4, 1, 4, INK); R(g, 7, 7, 3, 1, '#d0483f'); },
  lights(g) {
    const ys = [2, 3, 4, 5, 5, 6, 6, 6, 6, 5, 5, 4, 3, 2];
    ys.forEach((y, x) => R(g, x, y, 1, 1, '#8a8078'));
    [[1, '#f2c14e'], [4, '#f08fb0'], [7, '#f2c14e'], [10, '#9bd6f2'], [12, '#f2c14e']].forEach(([x, c]) => R(g, x, ys[x] + 1, 2, 2, c));
  },
  frame(g) {
    R(g, 1, 1, 12, 16, '#c9b08a'); R(g, 2, 2, 10, 14, '#fffdf8');
    R(g, 7, 5, 1, 9, '#4f9d4a'); R(g, 4, 6, 3, 2, '#4f9d4a'); R(g, 8, 8, 3, 2, '#6cc24a'); R(g, 4, 10, 3, 2, '#6cc24a'); R(g, 8, 4, 2, 2, '#4f9d4a');
  },
  frame2(g) {
    R(g, 1, 2, 12, 14, '#8a8078'); R(g, 2, 3, 10, 12, '#f6efe2');
    R(g, 3, 9, 8, 5, '#d4a9a4'); R(g, 6, 5, 4, 4, '#e8c98a'); R(g, 3, 6, 3, 3, '#9fb0bf');
  },
  shelf(g) {
    R(g, 0, 12, 14, 2, '#c9a57a'); R(g, 1, 14, 1, 3, '#a8845c'); R(g, 12, 14, 1, 3, '#a8845c');
    R(g, 1, 8, 3, 4, '#fffdf8'); R(g, 1, 5, 1, 3, '#4f9d4a'); R(g, 2, 3, 2, 5, '#6cc24a'); R(g, 0, 6, 1, 2, '#4f9d4a');
    R(g, 6, 6, 2, 6, '#d4a9a4'); R(g, 8, 5, 2, 7, '#9fb0bf'); R(g, 10, 7, 2, 5, '#e8c98a'); R(g, 12, 9, 1, 3, '#fffdf8');
  },
  hangplant(g) {
    R(g, 7, 0, 1, 6, '#8a8078'); R(g, 4, 6, 7, 4, '#fffdf8'); R(g, 5, 10, 5, 1, '#e6dccd');
    R(g, 3, 5, 9, 2, '#4f9d4a'); R(g, 2, 7, 2, 7, '#4f9d4a'); R(g, 11, 7, 2, 5, '#6cc24a'); R(g, 5, 11, 1, 6, '#6cc24a'); R(g, 9, 11, 1, 4, '#4f9d4a'); R(g, 1, 12, 1, 4, '#6cc24a');
  },
  menu(g) {
    R(g, 0, 0, 14, 20, '#7a4a2c'); R(g, 1, 1, 12, 18, '#2f4a3c');
    R(g, 3, 3, 8, 1, '#f4f0e6'); R(g, 3, 6, 5, 1, '#f2c14e'); R(g, 10, 6, 1, 1, '#f4f0e6');
    R(g, 3, 9, 6, 1, '#f4f0e6'); R(g, 10, 9, 1, 1, '#f4f0e6'); R(g, 3, 12, 4, 1, '#f08fb0'); R(g, 10, 12, 1, 1, '#f4f0e6');
    R(g, 4, 15, 4, 2, '#f4f0e6'); R(g, 8, 15, 1, 1, '#f4f0e6'); R(g, 5, 14, 2, 1, '#b97848');
  },
  window(g) { R(g, 0, 0, 14, 20, '#f4f0e6'); R(g, 2, 2, 10, 16, '#9bd6f2'); R(g, 6, 2, 2, 16, '#f4f0e6'); R(g, 2, 9, 10, 2, '#f4f0e6'); R(g, 3, 3, 2, 3, '#e6f6fd'); R(g, 9, 12, 2, 4, '#c5e9f8'); },
};
export function wallArt(id) {
  return memo(`a:${id}`, () => {
    const [flat, fg] = mk(14, 20);
    (WALLART[id] || WALLART.poster)(fg);
    const [c, g] = mk(16, 30);
    for (let x = 0; x < 14; x++) g.drawImage(flat, x, 0, 1, 20, x + 1, 1 + Math.floor(x / 2), 1, 20);
    return outline(c);
  });
}

// ---------- 角色（畫布 20x30，腳底在 10,28） ----------
const SKIN = ['#f6cfa8', '#e8b088', '#c68958', '#8d5a3b'];
const HAIR = ['#4a2f27', '#1f1b24', '#b5651d', '#e8c36a', '#c0483f', '#7b5ea7'];
// c 主色、c2 配色、s 款式、pants 褲子顏色
const SHIRT = {
  shirt_blue: { c: '#3f7fd0' }, shirt_red: { c: '#d0483f' }, shirt_green: { c: '#4f9d4a' }, shirt_yellow: { c: '#e8b83a' },
  shirt_purple: { c: '#8a5fc0' }, shirt_black: { c: '#3a3546' },
  shirt_pink: { c: '#f08fb0', s: 'hoodie' }, shirt_hoodie: { c: '#9aa0b4', s: 'hoodie' },
  shirt_stripe: { c: '#f4f0e6', c2: '#2f4f8f', s: 'stripe' },
  shirt_sweater: { c: '#efe2c4', c2: '#d0483f', s: 'sweater' },
  shirt_jersey: { c: '#e8843a', c2: '#f4f0e6', s: 'jersey' },
  shirt_overall: { c: '#f4f0e6', c2: '#4a6fa8', s: 'overall', pants: '#4a6fa8' },
  shirt_sailor: { c: '#f4f0e6', c2: '#2f4f8f', s: 'sailor', pants: '#2f4f8f' },
  shirt_lab: { c: '#f4f0e6', c2: '#7ec8e8', s: 'lab' },
  shirt_dress: { c: '#e0607e', c2: '#f6c3cf', s: 'dress' },
  shirt_suit: { c: '#33303f', c2: '#f4f0e6', s: 'suit', pants: '#33303f' },
  shirt_pj_blue: { c: '#a9c4e0', c2: '#fffdf8', s: 'pj', pants: '#a9c4e0', shoe: '#fffdf8' },
  shirt_pj_pink: { c: '#f2b8c6', c2: '#fffdf8', s: 'dots', pants: '#f2b8c6', shoe: '#fffdf8' },
  shirt_robe: { c: '#fffdf8', c2: '#d9cdb8', s: 'robe', shoe: '#e6dccd' },
  shirt_pj_bear: { c: '#c9a57a', c2: '#f1e4c8', s: 'bear', pants: '#c9a57a', shoe: '#c9a57a' },
};
const EYE = '#1f1b24';
const BIG_HATS = ['hat_cap', 'hat_beanie', 'hat_straw', 'hat_grad', 'hat_crown', 'hat_nightcap'];
export const SKIN_COLORS = SKIN, HAIR_COLORS = HAIR;
export const CHAR_ANCHOR = { x: 10, y: 28 };

// face: 'front' | 'back'；frame: 0 站立, 1/2 走路；sit: 坐下（不畫腿）
export function avatar(a, face = 'front', frame = 0, sit = false) {
  const key = `c:${a.skin}:${a.hair}:${a.hairColor}:${a.shirt}:${a.hat}:${a.glasses}:${face}:${frame}:${sit}`;
  return memo(key, () => {
    const [c, g] = mk(20, 30);
    const X = (x, y, w, h, col) => R(g, 2 + x, 6 + y, w, h, col);
    const skin = SKIN[a.skin] || SKIN[0], hair = HAIR[a.hairColor] || HAIR[0];
    const sh = SHIRT[a.shirt] || SHIRT.shirt_blue, col = sh.c, c2 = sh.c2, dark = shade(col, 0.75);
    const front = face === 'front', tall = !BIG_HATS.includes(a.hat);

    // 後面的頭髮
    if (a.hair === 'long') X(2, 4, 12, 9, hair);
    if (a.hair === 'curly') X(1, 3, 14, 7, hair);

    // 腿
    if (!sit) {
      const legCol = sh.s === 'dress' || sh.s === 'robe' ? skin : (sh.pants || '#6f7f95'), shoe = sh.shoe || (sh.s === 'suit' ? '#3a3546' : '#fffdf8');
      const l = frame === 1 ? 1 : 0, r = frame === 2 ? 1 : 0;
      X(5, 17, 2, 3 - l, legCol); X(5, 20 - l, 2, 1, shoe);
      X(9, 17, 2, 3 - r, legCol); X(9, 20 - r, 2, 1, shoe);
    }

    // 身體
    X(4, 11, 8, 6, col); X(4, 16, 8, 1, dark);
    X(3, 12, 1, 4, col); X(12, 12, 1, 4, col); X(3, 16, 1, 1, skin); X(12, 16, 1, 1, skin);
    switch (sh.s) {
      case 'hoodie':
        X(6, 11, 4, 1, dark); X(6, 15, 4, 1, dark);
        if (front) { X(6, 12, 1, 2, '#f4f0e6'); X(9, 12, 1, 2, '#f4f0e6'); } else X(5, 11, 6, 2, dark);
        break;
      case 'stripe':
        for (const y of [12, 14, 16]) X(4, y, 8, 1, c2);
        X(3, 13, 1, 1, c2); X(12, 13, 1, 1, c2); X(3, 15, 1, 1, c2); X(12, 15, 1, 1, c2);
        break;
      case 'sweater':
        X(6, 11, 4, 1, c2); X(3, 15, 1, 1, c2); X(12, 15, 1, 1, c2);
        for (let i = 0; i < 4; i++) { X(4 + i * 2, 13, 1, 1, c2); X(5 + i * 2, 14, 1, 1, c2); }
        break;
      case 'jersey':
        X(4, 11, 1, 6, c2); X(11, 11, 1, 6, c2); X(3, 12, 1, 1, c2); X(12, 12, 1, 1, c2);
        X(7, 13, 2, 3, c2); if (front) X(7, 13, 1, 1, col);
        break;
      case 'overall':
        X(5, 13, 6, 4, c2); X(5, 11, 1, 2, c2); X(10, 11, 1, 2, c2);
        if (front) { X(5, 13, 1, 1, '#f2c14e'); X(10, 13, 1, 1, '#f2c14e'); X(7, 14, 2, 2, shade(c2, 0.8)); }
        break;
      case 'sailor':
        X(4, 11, 8, 1, c2); X(4, 12, 2, 1, c2); X(10, 12, 2, 1, c2); X(3, 15, 1, 1, c2); X(12, 15, 1, 1, c2);
        if (front) X(7, 12, 2, 2, '#d0483f'); else X(5, 12, 6, 2, c2);
        break;
      case 'lab':
        if (!sit) { X(4, 17, 8, 2, col); X(4, 18, 8, 1, dark); }
        if (front) { X(7, 11, 2, 5, c2); X(7, 11, 2, 1, skin); X(5, 14, 2, 1, dark); X(9, 13, 1, 1, '#3f7fd0'); } else X(7, 14, 2, 4, dark);
        break;
      case 'dress':
        X(4, 14, 8, 1, c2); X(3, 16, 10, 1, col);
        if (!sit) { X(3, 17, 10, 1, col); X(2, 18, 12, 1, col); X(2, 18, 12, 1, dark); X(3, 17, 10, 1, col); }
        if (front) X(6, 11, 4, 1, c2);
        break;
      case 'pj':
        for (const x of [5, 7, 9, 11]) X(x, 11, 1, 6, c2);
        X(6, 11, 4, 1, c2); if (front) { X(8, 13, 1, 1, dark); X(8, 15, 1, 1, dark); }
        if (!sit) { X(5, 18, 1, 1, c2); X(10, 18, 1, 1, c2); }
        break;
      case 'dots':
        for (const [x, y] of [[5, 12], [8, 13], [10, 12], [6, 15], [9, 15], [11, 14]]) X(x, y, 1, 1, c2);
        X(6, 11, 4, 1, c2); X(3, 14, 1, 1, c2); X(12, 13, 1, 1, c2);
        break;
      case 'robe':
        if (!sit) { X(4, 17, 8, 2, col); X(4, 18, 8, 1, c2); }
        X(4, 14, 8, 1, '#c9b08a'); X(3, 15, 1, 1, c2); X(12, 15, 1, 1, c2);
        if (front) { X(7, 11, 2, 1, skin); X(6, 11, 1, 3, c2); X(9, 11, 1, 3, c2); X(7, 12, 1, 2, c2); X(8, 15, 1, 2, '#c9b08a'); } else X(5, 11, 6, 1, c2);
        break;
      case 'bear':
        if (front) { X(6, 12, 4, 4, c2); X(7, 11, 2, 1, c2); } else X(7, 16, 2, 2, c2);
        break;
      case 'suit':
        if (front) { X(7, 11, 2, 5, c2); X(7, 12, 2, 3, '#d0483f'); X(6, 11, 1, 2, shade(col, 1.5)); X(9, 11, 1, 2, shade(col, 1.5)); }
        else X(7, 15, 2, 2, shade(col, 1.4));
        break;
    }

    // 頭
    X(3, 3, 10, 7, front ? skin : hair); X(4, 10, 8, 1, skin);
    X(4, 0, 8, 1, hair); X(3, 1, 10, 1, hair); X(2, 2, 12, 2, hair);
    X(2, 4, 1, 4, hair); X(13, 4, 1, 4, hair);
    if (front) { X(3, 4, 3, 1, hair); X(10, 4, 3, 1, hair); X(3, 5, 1, 1, hair); X(12, 5, 1, 1, hair); }
    switch (a.hair) {
      case 'long': X(2, 4, 1, 9, hair); X(13, 4, 1, 9, hair); if (!front) X(3, 10, 10, 3, hair); break;
      case 'bob': X(2, 4, 1, 7, hair); X(13, 4, 1, 7, hair); X(1, 6, 1, 4, hair); X(14, 6, 1, 4, hair); if (front) X(3, 4, 10, 1, hair); else X(3, 10, 10, 1, hair); break;
      case 'pony':
        if (front) { X(14, 3, 2, 2, hair); X(15, 5, 1, 5, hair); X(13, 3, 1, 1, '#e0607e'); }
        else { X(7, 9, 2, 1, '#e0607e'); X(7, 10, 2, 5, hair); }
        break;
      case 'twin':
        X(0, 5, 2, 8, hair); X(14, 5, 2, 8, hair); X(1, 5, 1, 1, '#e0607e'); X(14, 5, 1, 1, '#e0607e'); if (front) X(3, 4, 10, 1, hair);
        break;
      case 'bun': if (tall) { X(5, -3, 6, 3, hair); X(6, -4, 4, 1, hair); X(6, -2, 1, 1, shade(hair, 1.3)); } break;
      case 'curly':
        X(1, 1, 14, 3, hair); X(1, 4, 2, 5, hair); X(13, 4, 2, 5, hair);
        if (tall) { X(2, 0, 12, 1, hair); X(3, -1, 3, 1, hair); X(8, -1, 4, 1, hair); }
        if (front) { X(3, 4, 10, 1, hair); X(5, 5, 1, 1, hair); X(9, 5, 1, 1, hair); }
        break;
      case 'spiky': if (tall) { X(3, -1, 2, 2, hair); X(7, -1, 2, 1, hair); X(11, -1, 2, 2, hair); X(5, 0, 1, 1, hair); X(10, 0, 1, 1, hair); } break;
      case 'mohawk': if (tall) { X(7, -4, 2, 4, hair); X(6, -3, 1, 3, hair); X(9, -2, 1, 2, hair); } X(7, 0, 2, 3, shade(hair, 1.25)); break;
    }
    if (front) {
      X(5, 6, 1, 2, EYE); X(10, 6, 1, 2, EYE);
      X(4, 8, 1, 1, '#ee8f8f'); X(11, 8, 1, 1, '#ee8f8f'); X(7, 9, 2, 1, '#c9785f');
      if (a.glasses === 'glasses_round') { X(4, 6, 3, 2, '#d8f0fa'); X(9, 6, 3, 2, '#d8f0fa'); X(5, 6, 1, 2, EYE); X(10, 6, 1, 2, EYE); X(7, 6, 2, 1, INK); X(3, 6, 1, 1, INK); X(12, 6, 1, 1, INK); }
      if (a.glasses === 'glasses_sun') { X(4, 6, 3, 2, '#1f1b24'); X(9, 6, 3, 2, '#1f1b24'); X(3, 6, 10, 1, '#1f1b24'); }
    }

    // 小熊睡衣的帽兜（沒戴大帽子時才畫）
    if (sh.s === 'bear' && tall) {
      X(2, 0, 12, 3, col); X(3, -1, 10, 1, col); X(1, 2, 2, 7, col); X(13, 2, 2, 7, col); X(2, -2, 3, 2, col); X(11, -2, 3, 2, col); X(3, -1, 1, 1, c2); X(12, -1, 1, 1, c2);
      if (!front) X(3, 3, 10, 7, col);
    }
    // 頭飾
    switch (a.hat) {
      case 'hat_nightcap': X(3, -1, 10, 3, '#a9c4e0'); X(2, 2, 12, 1, '#fffdf8'); X(11, -2, 3, 2, '#a9c4e0'); X(13, -1, 2, 4, '#a9c4e0'); X(13, 3, 2, 2, '#fffdf8'); break;
      case 'hat_eyemask': X(2, 2, 12, 1, '#57526a'); X(3, 1, 10, 3, '#6f7f95'); if (front) { X(5, 2, 2, 1, '#57526a'); X(9, 2, 2, 1, '#57526a'); } break;
      case 'hat_cap': X(3, -1, 10, 3, '#d0483f'); X(2, 2, 12, 1, '#a33a32'); if (front) X(1, 3, 8, 1, '#a33a32'); break;
      case 'hat_beanie': X(3, -1, 10, 4, '#4f9d4a'); X(2, 3, 12, 1, '#f4f0e6'); X(7, -3, 2, 2, '#f4f0e6'); break;
      case 'hat_phones': X(3, -1, 10, 1, '#3a3546'); X(2, 0, 1, 4, '#3a3546'); X(13, 0, 1, 4, '#3a3546'); X(1, 4, 2, 4, '#3a3546'); X(13, 4, 2, 4, '#3a3546'); X(1, 5, 1, 2, '#e0607e'); X(14, 5, 1, 2, '#e0607e'); break;
      case 'hat_cat': X(2, -2, 3, 3, hair); X(11, -2, 3, 3, hair); X(3, -1, 1, 1, '#f08fb0'); X(12, -1, 1, 1, '#f08fb0'); break;
      case 'hat_crown': X(4, -1, 8, 2, '#f2c14e'); X(4, -3, 1, 2, '#f2c14e'); X(7, -3, 2, 2, '#f2c14e'); X(11, -3, 1, 2, '#f2c14e'); X(7, -1, 2, 1, '#d0483f'); break;
      case 'hat_bow': X(4, -2, 3, 3, '#e0607e'); X(9, -2, 3, 3, '#e0607e'); X(7, -1, 2, 1, '#a33a52'); X(5, -1, 1, 1, '#f6c3cf'); X(10, -1, 1, 1, '#f6c3cf'); break;
      case 'hat_straw': X(3, -2, 10, 4, '#e8c36a'); X(3, 0, 10, 1, '#d0483f'); X(0, 2, 16, 1, '#d9ad4a'); X(1, 1, 14, 1, '#e8c36a'); break;
      case 'hat_grad': X(1, -2, 14, 1, '#2b2140'); X(2, -1, 12, 1, '#3a3546'); X(4, 0, 8, 2, '#3a3546'); X(13, -1, 1, 4, '#f2c14e'); X(13, 3, 1, 1, '#d9a93a'); break;
    }
    return outline(c);
  });
}

// 給商店、背包用的圖示
export function iconURL(id, def, baseAvatar) {
  return memo(`i:${id}:${JSON.stringify(baseAvatar || 0)}`, () => {
    let src;
    if (def.type === 'floor') src = tile(id, 0);
    else if (def.type === 'wall') src = wall(id, 'A');
    else if (def.type === 'wallitem') src = wallArt(id);
    else if (def.type === 'shirt' || def.type === 'hat' || def.type === 'glasses') {
      const a = { skin: 0, hair: 'short', hairColor: 0, shirt: 'shirt_blue', hat: null, glasses: null, ...(baseAvatar || {}) };
      a[def.type] = id;
      src = avatar(a, 'front', 0, false);
    } else src = LONG[id] ? furn2(id) : furn(id, 0);
    return src.toDataURL();
  });
}
