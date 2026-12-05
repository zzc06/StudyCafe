// 等角場景：繪製、移動、互動偵測
import * as S from './sprites.js';

const KEY = { KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
const EMOTE_TEXT = { heart: '♥', star: '★', ok: 'OK!', sweat: ';;;', zzz: 'Zzz', question: '?' };
const EMOTE_COLOR = { heart: '#c98a8a', star: '#c9a45c', ok: '#7f9a72', sweat: '#7d9bb5', zzz: '#9a8cb0', question: '#b0714f' };
const iso = (x, y) => [(x - y) * 16, (x + y) * 8];
const DEFAULT_LAYOUT = { floor: 'floor_wood', wall: 'wall_cream', items: [] };
const BG = '#e6e2dc', STROKE = '#fdfbf5', INK = '#6b625a', ACCENT = '#a8826a';

export function createGame(canvas, st, hooks) {
  const ctx = canvas.getContext('2d');
  const keys = new Set();
  let Z = 3, ox = 0, oy = 0, last = performance.now(), sendAcc = 0, lastSent = '', target = null, hover = null, standing = false;

  const typing = () => {
    const e = document.activeElement;
    return e && (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.isContentEditable);
  };
  // 只有這個分頁在前景、而且沒有在輸入框打字時，WASD 才有作用
  addEventListener('keydown', e => {
    if (!st.active || st.modal || typing() || e.ctrlKey || e.altKey || e.metaKey) return;
    if (KEY[e.code]) { keys.add(KEY[e.code]); e.preventDefault(); }
    else if (e.code === 'KeyE' && !e.repeat && target) hooks.interact(target);
  });
  addEventListener('keyup', e => keys.delete(KEY[e.code]));
  addEventListener('blur', () => keys.clear());
  document.addEventListener('visibilitychange', () => keys.clear());

  function info() {
    const pub = st.scene === 'public';
    const W = st.catalog.WORLD[pub ? 'public' : 'room'];
    let layout = st.house.layout, slot = null, owner = null;
    if (!pub) {
      slot = Number(st.scene.slice(1));
      owner = st.house.members.find(m => m.slot === slot) || null;
      layout = owner ? owner.room : DEFAULT_LAYOUT;
    }
    layout = layout || DEFAULT_LAYOUT;
    // 公共區的桌子位置固定；個人房間的書桌位置存在房間佈置裡，可以搬
    // tables 會擋路；seats 是可以坐下的位置（編號就是坐下時送給伺服器的 desk）
    const desk = layout.desk || W.defaultDesk;
    const tables = pub ? W.tables : [desk];
    const seats = pub ? W.seats : [{ x: desk.x, y: desk.y - 1, flip: false }];
    return { pub, W, layout, slot, owner, tables, seats };
  }

  function blockedSet(sc) {
    const b = new Set();
    for (const d of sc.tables) b.add(d.x + ',' + d.y);
    if (sc.pub) {
      b.add(sc.W.turntable.x + ',' + sc.W.turntable.y);
      for (const d of sc.W.decor) b.add(d.x + ',' + d.y);
    }
    for (const it of sc.layout.items) {
      const def = st.catalog.ITEMS[it.i];
      if (!it.w && def && def.type !== 'rug') { b.add(it.x + ',' + it.y); if (def.len === 2) b.add(it.x + ',' + (it.y + 1)); }
    }
    return b;
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(200, Math.round(canvas.clientWidth * dpr)), h = Math.max(200, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  let camX = null, camY = null, camScene = null;
  function fit(sc, dt) {
    const { w, h } = sc.W;
    const bw = (w + h) * 16 + 24, bh = (w + h) * 8 + S.WALL_HEIGHT + 56;
    const m = Math.min(canvas.width / bw, canvas.height / bh);
    const base = m >= 2 ? Math.min(6, Math.floor(m)) : Math.max(1, Math.floor(m * 4) / 4); // 剛好放得下整個場景的倍率
    const zoom = st.zoom || 1;
    Z = Math.max(0.5, Math.round(base * zoom * 4) / 4);
    // 鏡頭對準的場景座標：沒放大時看整個場景的中心，放大後跟著自己
    let tx = (w - h) * 8, ty = ((w + h) * 8 - S.WALL_HEIGHT) / 2 - 10;
    const me = st.players.get(st.myId);
    if (zoom > 1.05 && me && me.rx !== undefined) { const [X, Y] = iso(me.rx, me.ry); tx = X; ty = Y - 14; }
    if (camX === null || camScene !== st.scene) { camX = tx; camY = ty; camScene = st.scene; }
    const k = Math.min(1, dt * 7);
    camX += (tx - camX) * k; camY += (ty - camY) * k;
    ox = Math.round(canvas.width / 2 - Z * camX);
    oy = Math.round(canvas.height / 2 - Z * camY);
  }
  canvas.addEventListener('wheel', ev => {
    if (!st.active) return;
    ev.preventDefault();
    hooks.zoom(ev.deltaY < 0 ? 1.12 : 1 / 1.12);
  }, { passive: false });

  function pick(ev) {
    const r = canvas.getBoundingClientRect(), dpr = canvas.width / r.width;
    const sx = ((ev.clientX - r.left) * dpr - ox) / Z, sy = ((ev.clientY - r.top) * dpr - oy) / Z;
    const gx = (sx / 16 + sy / 8) / 2, gy = (sy / 8 - sx / 16) / 2;
    const sc = info();
    if (gy < 0 && gx - gy >= 0 && gx - gy < sc.W.w && gy > -3) return { x: Math.floor(gx - gy), y: -1, wall: true };
    const x = Math.floor(gx), y = Math.floor(gy);
    if (x < 0 || y < 0 || x >= sc.W.w || y >= sc.W.h) return null;
    return { x, y, wall: false };
  }
  canvas.addEventListener('mousemove', ev => { hover = st.edit.on ? pick(ev) : null; });
  canvas.addEventListener('mouseleave', () => { hover = null; });
  canvas.addEventListener('click', ev => {
    if (!st.active) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (st.edit.on) { const t = pick(ev); if (t) hooks.editClick(t); }
  });

  function update(dt, sc, blocked) {
    const me = st.players.get(st.myId);
    if (!me) return;
    let sxv = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0), syv = (keys.has('d') ? 1 : 0) - (keys.has('u') ? 1 : 0);
    if (me.sit !== null && me.sit !== undefined) {
      if ((sxv || syv) && !standing) { standing = true; hooks.stand(() => { standing = false; }); }
      sxv = syv = 0;
    }
    const moving = !!(sxv || syv);
    if (moving) {
      let dx = sxv + syv, dy = syv - sxv;
      const len = Math.hypot(dx, dy) || 1, sp = 3.4 * dt;
      dx = dx / len * sp; dy = dy / len * sp;
      const ok = (x, y) => {
        for (const [ax, ay] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) {
          const tx = Math.floor(x + ax), ty = Math.floor(y + ay);
          if (x + ax < 0 || y + ay < 0 || tx >= sc.W.w || ty >= sc.W.h || blocked.has(tx + ',' + ty)) return false;
        }
        return true;
      };
      if (ok(me.x + dx, me.y)) me.x += dx;
      if (ok(me.x, me.y + dy)) me.y += dy;
      if (syv < 0) me.face = 'back'; else if (syv > 0) me.face = 'front';
      if (sxv) me.flip = sxv < 0;
    }
    me.moving = moving;
    me.rx = me.x; me.ry = me.y;
    sendAcc += dt;
    if (sendAcc > 0.08) {
      sendAcc = 0;
      const sig = `${me.x.toFixed(2)},${me.y.toFixed(2)},${me.face},${me.flip},${moving}`;
      if (sig !== lastSent && me.sit === null) { lastSent = sig; hooks.move({ x: me.x, y: me.y, face: me.face, flip: me.flip, moving }); }
    }
    for (const p of st.players.values()) {
      if (p.id === st.myId) continue;
      if (p.rx === undefined || p.sit !== null) { p.rx = p.x; p.ry = p.y; }
      const k = Math.min(1, dt * 14);
      p.rx += (p.x - p.rx) * k; p.ry += (p.y - p.ry) * k;
    }
    // 找出身邊可以互動的東西
    const near = (x, y, r) => Math.hypot(me.x - x, me.y - y) < r;
    let t = null;
    if (me.sit !== null) t = { type: 'stand', x: me.x, y: me.y, label: '按 E 或方向鍵起身休息' };
    else if (sc.pub) {
      st.catalog.WORLD.doorPos.forEach((pos, i) => {
        for (const slot of [i, i + 5]) {
          const dx = slot < 5 ? pos + 0.5 : 0.5, dy = slot < 5 ? 0.5 : pos + 0.5;
          if (!t && near(dx, dy, 0.8)) {
            const m = st.house.members.find(mm => mm.slot === slot);
            if (m) t = { type: 'door', slot, x: dx, y: dy, label: m.id === st.myId ? '按 E 進入自己的房間' : (m.locked ? `${m.name} 的房間上鎖了` : `按 E 拜訪 ${m.name} 的房間`) };
            else t = { type: 'none', x: dx, y: dy, label: '這間房間還沒有主人' };
          }
        }
      });
      const tt = sc.W.turntable;
      if (!t && near(tt.x + 0.5, tt.y + 0.5, 1.5)) t = { type: 'turntable', x: tt.x + 0.5, y: tt.y + 0.5, label: '按 E 打開唱片機點歌' };
      const cf = sc.W.coffee;
      if (!t && near(cf.x + 0.5, cf.y + 0.5, 0.9)) t = { type: 'coffee', x: cf.x + 0.5, y: cf.y - 0.5, label: me.cup ? '手上還有一杯，喝完才能再泡' : '按 E 泡咖啡或泡茶' };
    } else if (near(0.5, 3.5, 0.8)) t = { type: 'exit', x: 0.5, y: 3.5, label: '按 E 回到公共區' };
    if (!t) for (const it of [...sc.layout.items, ...(sc.pub ? sc.W.decor : [])]) {
      if (it.i === 'fishtank' && !it.w && near(it.x + 0.5, it.y + 0.5, 1.35)) { t = { type: 'fishtank', slot: sc.slot, house: sc.pub, x: it.x + 0.5, y: it.y + 0.5, label: sc.pub ? '按 E 看看公共區的魚缸' : '按 E 看看魚缸' }; break; }
    }
    if (!t) sc.seats.forEach((d, i) => {
      if (t || !near(d.x + 0.5, d.y + 0.5, 0.9)) return;
      const taken = [...st.players.values()].some(p => p.scene === st.scene && p.sit === i);
      t = taken ? { type: 'none', x: d.x + 0.5, y: d.y + 0.5, label: '這個位子有人坐了' } : { type: 'sit', desk: i, x: d.x + 0.5, y: d.y + 0.5, label: '按 E 坐下開始專注' };
    });
    if (!t) for (const it of sc.layout.items) {
      const def = st.catalog.ITEMS[it.i];
      if (!it.w && def && def.type === 'pet' && near(it.x + 0.5, it.y + 0.5, 1.15)) { t = { type: 'pet', id: it.i, x: it.x + 0.5, y: it.y + 0.5, label: `按 E 摸摸${def.name}` }; break; }
    }
    if (!t && !sc.pub && sc.owner && sc.owner.id === st.myId) for (const it of sc.layout.items) {
      if (!it.w && st.catalog.PLANTS[it.i] && near(it.x + 0.5, it.y + 0.5, 1.25)) { t = { type: 'plant', px: it.x, py: it.y, x: it.x + 0.5, y: it.y + 0.5, label: '按 E 照顧植物' }; break; }
    }
    target = t;
    hooks.hint(st.edit.on ? (st.edit.sel === '__desk' ? '搬動桌椅：點地板上的新位置，椅子會跟著擺在書桌後面'
      : '佈置模式：先點右側物品，再點地板擺放；點已擺放的物品可以收回') : (t ? t.label : 'WASD 或方向鍵移動'));
  }

  const SKY_DAY = { tint: [255, 255, 255, 0], light: 0, stars: 0 };
  const sky = { tint: [255, 255, 255, 0], light: 0, stars: 0 };
  let dtFrame = 0.016;
  function render(now, sc) {
    const frame = Math.floor(now / 500) % 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // 天色用漸進的方式追上目標值，手動切換時也會慢慢過渡
    const want = st.sky || SKY_DAY, kk = Math.min(1, dtFrame * 1.6);
    for (let i = 0; i < 4; i++) sky.tint[i] += (want.tint[i] - sky.tint[i]) * kk;
    sky.light += (want.light - sky.light) * kk; sky.stars += (want.stars - sky.stars) * kk;
    if (sky.stars > 0.02) {
      for (let i = 0; i < 70; i++) {
        const x = ((i * 7919) % 1000) / 1000 * canvas.width, y = ((i * 104729) % 1000) / 1000 * canvas.height * 0.8, tw = 0.55 + 0.45 * Math.sin(now / 900 + i * 1.7);
        ctx.fillStyle = `rgba(255, 246, 220, ${(sky.stars * tw * (i % 5 === 0 ? 0.9 : 0.5)).toFixed(3)})`;
        const s = (i % 7 === 0 ? 2 : 1) * Math.max(1, Math.round((window.devicePixelRatio || 1)));
        ctx.fillRect(Math.round(x), Math.round(y), s, s);
      }
    }
    ctx.setTransform(Z, 0, 0, Z, ox, oy);
    ctx.imageSmoothingEnabled = false;
    const { W, layout, pub } = sc;
    { // 房間底下的地基，讓場景看起來是一塊立體的平台
      const p = [iso(0, 0), iso(W.w, 0), iso(W.w, W.h), iso(0, W.h)];
      ctx.fillStyle = '#c4bab0'; ctx.beginPath(); ctx.moveTo(p[3][0], p[3][1]); ctx.lineTo(p[2][0], p[2][1]); ctx.lineTo(p[1][0], p[1][1]);
      ctx.lineTo(p[1][0], p[1][1] + 9); ctx.lineTo(p[2][0], p[2][1] + 9); ctx.lineTo(p[3][0], p[3][1] + 9); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d6cdc3'; ctx.beginPath(); ctx.moveTo(p[3][0], p[3][1]); ctx.lineTo(p[2][0], p[2][1]); ctx.lineTo(p[1][0], p[1][1]);
      ctx.lineTo(p[1][0], p[1][1] + 5); ctx.lineTo(p[2][0], p[2][1] + 5); ctx.lineTo(p[3][0], p[3][1] + 5); ctx.closePath(); ctx.fill();
    }
    const labels = [];
    const img = (c, x, y, flip) => {
      if (flip) { ctx.save(); ctx.translate(Math.round(x) + c.width, Math.round(y)); ctx.scale(-1, 1); ctx.drawImage(c, 0, 0); ctx.restore(); }
      else ctx.drawImage(c, Math.round(x), Math.round(y));
    };
    // 牆與門
    const doorAt = (side, pos) => {
      if (pub) {
        const i = st.catalog.WORLD.doorPos.indexOf(pos);
        if (i < 0) return null;
        const slot = side === 'A' ? i : i + 5, m = st.house.members.find(mm => mm.slot === slot);
        return { state: !m ? 'empty' : (m.locked && m.id !== st.myId ? 'locked' : 'open'), lit: !!(m && m.online), name: m ? m.name : '', mine: m && m.id === st.myId };
      }
      return side === 'B' && pos === 3 ? { state: 'open', lit: true, name: '公共區' } : null;
    };
    for (let i = 0; i < W.w; i++) {
      const [X, Y] = iso(i, 0), d = doorAt('A', i);
      img(d ? S.door(layout.wall, 'A', d.state, d.lit) : S.wall(layout.wall, 'A'), X, Y - S.WALL_HEIGHT);
      if (d && d.name) labels.push({ x: X + 8, y: Y - 34, text: d.name, door: true, mine: d.mine });
    }
    for (let j = 0; j < W.h; j++) {
      const [X, Y] = iso(0, j), d = doorAt('B', j);
      img(d ? S.door(layout.wall, 'B', d.state, d.lit) : S.wall(layout.wall, 'B'), X - 16, Y - S.WALL_HEIGHT);
      if (d && d.name) labels.push({ x: X - 8, y: Y - 34, text: d.name, door: true, mine: d.mine });
    }
    for (const it of layout.items) if (it.w) { const [X, Y] = iso(it.x, 0); img(S.wallArt(it.i), X, Y - S.WALL_HEIGHT + 5); }
    if (pub) for (const d of W.wallDecor) {
      if (d.side === 'A') { const [X, Y] = iso(d.pos, 0); img(S.wallArt(d.i), X, Y - S.WALL_HEIGHT + 5); }
      else { const [X, Y] = iso(0, d.pos); img(S.wallArt(d.i), X - 16, Y - S.WALL_HEIGHT + 5, true); }
    }
    // 地板
    for (let y = 0; y < W.h; y++) for (let x = 0; x < W.w; x++) { const [X, Y] = iso(x, y); img(S.tile(layout.floor, (x + y) % 2), X - 16, Y); }
    const at = (c, x, y) => { const [X, Y] = iso(x + 0.5, y + 0.5); img(c, X - S.FURN_ANCHOR.x, Y - S.FURN_ANCHOR.y); };
    if (pub) for (const t of W.tables) { const [X, Y] = iso(t.x + 0.5, t.y + 0.5), r = S.bigRug(); img(r, X - r.width / 2, Y - r.height / 2); }
    for (const it of layout.items) if (!it.w && st.catalog.ITEMS[it.i]?.type === 'rug') at(S.furn(it.i), it.x, it.y);
    // 需要前後排序的東西
    const ents = [];
    const atFlip = (c, x, y) => { const [X, Y] = iso(x + 0.5, y + 0.5); img(c, X - (c.width - S.FURN_ANCHOR.x), Y - S.FURN_ANCHOR.y, true); };
    const lights = []; // 晚上會發光的東西：[格子 x, 格子 y, 離地高度, 光暈半徑]
    for (const d of sc.tables) {
      ents.push({ d: d.x + d.y + 1, pr: 0, draw: () => at(S.furn(pub ? 'roundtable' : 'desk'), d.x, d.y) });
      if (pub) { ents.push({ d: d.x + d.y + 2.6, pr: 2, draw: () => at(S.furn('pendant'), d.x, d.y) }); lights.push([d.x + 0.5, d.y + 0.5, 34, 34]); } // 桌子上方的吊燈
      else lights.push([d.x + 0.5, d.y + 0.5, 18, 22]);
    }
    const GLOW = { lamp: [30, 40], nightstand: [18, 24], xmastree: [18, 26], heater: [8, 20], tv: [16, 22], fishtank: [14, 18] };
    const tankFish = pub ? st.house.fish : (sc.owner && sc.owner.fish);
    const tankHungry = tankFish && tankFish.n > 0 && tankFish.starveAt && Date.now() >= tankFish.starveAt;
    const glowOf = (i, x, y) => {
      if (GLOW[i]) lights.push([x + 0.5, y + 0.5, GLOW[i][0], GLOW[i][1]]);
      if (i === 'fishtank' && tankHungry) { const [X, Y] = iso(x + 0.5, y + 0.5); labels.push({ x: X, y: Y - 30, text: '魚餓了', door: true, mine: true }); }
    };
    for (const s of sc.seats) {
      if (!pub) { ents.push({ d: s.x + s.y, pr: 0, draw: () => at(S.furn('stool'), s.x, s.y) }); continue; }
      const back = s.face === 'back';
      ents.push({ d: s.x + s.y + 1, pr: 0, draw: () => at(S.furn(back ? 'armchair_front' : 'armchair_back'), s.x, s.y) });
      if (back) ents.push({ d: s.x + s.y + 1, pr: 2, draw: () => at(S.furn('armchair_front_top'), s.x, s.y) }); // 椅背蓋在人物前面
    }
    if (pub) {
      ents.push({ d: W.turntable.x + W.turntable.y + 1, pr: 0, draw: () => at(S.furn('turntable', st.music && st.music.current ? frame : 0), W.turntable.x, W.turntable.y) });
      for (const d of W.decor) { ents.push({ d: d.x + d.y + 1, pr: 0, draw: () => at(S.furn(d.i), d.x, d.y) }); glowOf(d.i, d.x, d.y); }
      lights.push([W.coffee.x + 0.5, W.coffee.y - 0.5, 22, 30]);
    }
    for (const it of layout.items) {
      const def = st.catalog.ITEMS[it.i];
      if (it.w || !def || def.type === 'rug') continue;
      glowOf(it.i, it.x, it.y);
      if (!pub && sc.owner && sc.owner.id === st.myId && st.me.plants) {
        const pl = st.me.plants[it.x + ',' + it.y];
        if (pl && pl.t === it.i && Date.now() >= pl.dryAt) { const [X, Y] = iso(it.x + 0.5, it.y + 0.5); labels.push({ x: X, y: Y - 30, text: '缺水', door: true, mine: true }); }
      }
      if (S.isLong(it.i)) ents.push({ d: it.x + it.y + 1.5, pr: 0, draw: () => { const [X, Y] = iso(it.x, it.y); img(S.furn2(it.i), X - S.LONG_ANCHOR.x, Y - S.LONG_ANCHOR.y); } });
      else ents.push({ d: it.x + it.y + 1, pr: 0, draw: () => at(S.furn(it.i, S.ANIMATED.has(it.i) ? frame : 0), it.x, it.y) });
    }
    for (const p of st.players.values()) {
      if (p.scene !== st.scene || p.rx === undefined) continue;
      const sit = p.sit !== null && p.sit !== undefined;
      ents.push({
        d: p.rx + p.ry, pr: 1, draw: () => {
          const [X, Y] = iso(p.rx, p.ry);
          const f = p.moving ? [1, 0, 2, 0][Math.floor(now / 130) % 4] : 0;
          const bob = sit ? 0 : (p.moving && f ? -1 : 0);
          if (p.away) ctx.globalAlpha = 0.5;
          img(S.avatar(p.avatar, p.face, f, sit), X - S.CHAR_ANCHOR.x, Y - S.CHAR_ANCHOR.y + (sit ? -2 : bob), p.flip);
          ctx.globalAlpha = 1;
          labels.push({ x: X, y: Y - 31 - (sit ? 2 : 0), text: p.away ? p.name + '（斷線中）' : p.name, sit, id: p.id });
        },
      });
    }
    for (const p of st.players.values()) {
      if (p.scene !== st.scene || p.rx === undefined || !p.cup) continue;
      const sit = p.sit !== null && p.sit !== undefined, c = S.cup(p.cup.type);
      // 走路時拿在手上；坐下時放在面前的桌上
      const [dx, dy, dd] = !sit ? [p.flip ? -12 : 5, -17, 0.01] : (p.face === 'back' ? [9, -29, -0.5] : [-14, -14, 1.2]);
      ents.push({ d: p.rx + p.ry + dd, pr: 3, draw: () => {
        const [X, Y] = iso(p.rx, p.ry);
        img(c, X + dx, Y + dy);
        ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(Math.round(X + dx + 2 + (frame ? 1 : 0)), Math.round(Y + dy - 2), 1, 2); ctx.fillRect(Math.round(X + dx + 4 - (frame ? 1 : 0)), Math.round(Y + dy - 3), 1, 2);
      } });
    }
    ents.sort((a, b) => a.d - b.d || a.pr - b.pr);
    for (const e of ents) e.draw();
    if (sky.tint[3] > 0.01 || sky.light > 0.02) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-atop'; // 只疊在已經畫出來的場景上，不影響背景的天空
      const [tr, tg, tb, ta] = sky.tint;
      ctx.fillStyle = `rgba(${tr | 0}, ${tg | 0}, ${tb | 0}, ${ta.toFixed(3)})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const L = sky.light;
      if (L > 0.02) for (const [gx, gy, h, r] of lights) {
        const [X, Y] = iso(gx, gy), x = ox + Z * X, yf = oy + Z * Y, yb = oy + Z * (Y - h);
        // 地上的光圈：等角視角下是扁的橢圓，範圍小、邊緣柔，燈與燈之間不會糊成一片
        ctx.save(); ctx.translate(x, yf); ctx.scale(1, 0.5);
        const R1 = r * Z, g1 = ctx.createRadialGradient(0, 0, 0, 0, 0, R1);
        g1.addColorStop(0, `rgba(255, 224, 170, ${(0.46 * L).toFixed(3)})`);
        g1.addColorStop(0.55, `rgba(255, 214, 150, ${(0.2 * L).toFixed(3)})`);
        g1.addColorStop(1, 'rgba(255, 210, 140, 0)');
        ctx.fillStyle = g1; ctx.beginPath(); ctx.arc(0, 0, R1, 0, 7); ctx.fill(); ctx.restore();
        // 燈泡本身的小光暈
        const R2 = 11 * Z, g2 = ctx.createRadialGradient(x, yb, 0, x, yb, R2);
        g2.addColorStop(0, `rgba(255, 244, 214, ${(0.9 * L).toFixed(3)})`);
        g2.addColorStop(0.4, `rgba(255, 228, 176, ${(0.32 * L).toFixed(3)})`);
        g2.addColorStop(1, 'rgba(255, 220, 160, 0)');
        ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(x, yb, R2, 0, 7); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.setTransform(Z, 0, 0, Z, ox, oy);
    }
    // 佈置模式的游標格
    if (st.edit.on && hover) {
      ctx.fillStyle = 'rgba(168, 130, 106, 0.35)';
      ctx.beginPath();
      if (hover.wall) { const [X, Y] = iso(hover.x, 0); ctx.moveTo(X, Y); ctx.lineTo(X + 16, Y + 8); ctx.lineTo(X + 16, Y + 8 - 34); ctx.lineTo(X, Y - 34); }
      else { const p = [iso(hover.x, hover.y), iso(hover.x + 1, hover.y), iso(hover.x + 1, hover.y + 1), iso(hover.x, hover.y + 1)]; ctx.moveTo(...p[0]); for (let i = 1; i < 4; i++) ctx.lineTo(...p[i]); }
      ctx.closePath(); ctx.fill();
    }
    // 文字用螢幕座標畫，才不會被放大成糊的
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dpr = window.devicePixelRatio || 1, fs = Math.round(12 * dpr);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
    const text = (s, x, y, fill, size = fs) => {
      ctx.font = `500 ${size}px "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif`;
      ctx.lineWidth = Math.max(3, size / 3.2); ctx.strokeStyle = STROKE; ctx.strokeText(s, x, y);
      ctx.fillStyle = fill; ctx.fillText(s, x, y);
    };
    const nowMs = Date.now();
    for (const l of labels) {
      const x = ox + Z * l.x, y = oy + Z * l.y;
      if (l.door) { text(l.text, x, y, l.mine ? ACCENT : '#8a8178', Math.round(11 * dpr)); continue; }
      text(l.text, x, y, l.id === st.myId ? ACCENT : INK);
      const tw = ctx.measureText(l.text).width;
      ctx.fillStyle = STROKE; ctx.beginPath(); ctx.arc(x - tw / 2 - 9 * dpr, y - 4 * dpr, 5 * dpr, 0, 7); ctx.fill();
      ctx.fillStyle = l.sit ? '#a3b796' : '#dcb98a'; ctx.beginPath(); ctx.arc(x - tw / 2 - 9 * dpr, y - 4 * dpr, 3.5 * dpr, 0, 7); ctx.fill();
      const b = st.bubbles.get(l.id);
      if (b && b.until > nowMs) {
        const s = b.emote ? EMOTE_TEXT[b.emote] : (b.text.length > 18 ? b.text.slice(0, 18) + '…' : b.text);
        ctx.font = `500 ${b.emote ? Math.round(16 * dpr) : fs}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
        const w = ctx.measureText(s).width + 16 * dpr, h = (b.emote ? 26 : 22) * dpr, by = y - 18 * dpr - h;
        ctx.fillStyle = '#cfc5b6'; ctx.fillRect(x - w / 2 - dpr, by - dpr, w + 2 * dpr, h + 2 * dpr);
        ctx.fillStyle = '#fffdf9'; ctx.fillRect(x - w / 2, by, w, h);
        ctx.fillStyle = b.emote ? EMOTE_COLOR[b.emote] : INK;
        ctx.fillText(s, x, by + h - 7 * dpr);
      }
    }
    if (st.fx && st.fx.length) {
      st.fx = st.fx.filter(f => f.until > nowMs);
      for (const f of st.fx) {
        const [X, Y] = iso(f.x, f.y), k = 1 - (f.until - nowMs) / 1600;
        ctx.globalAlpha = Math.max(0, 1 - k * k);
        text(f.text, ox + Z * X, oy + Z * (Y - 24 - k * 16), '#d98a8a', Math.round(18 * dpr));
        ctx.globalAlpha = 1;
      }
    }
    if (target && target.type !== 'none' && target.type !== 'stand' && !st.edit.on) {
      const [X, Y] = iso(target.x, target.y);
      const x = ox + Z * X, y = oy + Z * (Y - (target.type === 'sit' ? 22 : 40)) + Math.sin(now / 200) * 3 * dpr, r = 10 * dpr;
      ctx.fillStyle = STROKE; ctx.beginPath(); ctx.arc(x, y, r + 2 * dpr, 0, 7); ctx.fill();
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.font = `bold ${Math.round(13 * dpr)}px sans-serif`; ctx.fillStyle = '#fbf8f2'; ctx.fillText('E', x, y + 5 * dpr);
    }
    if (pub && st.music && st.music.current) {
      const tt = W.turntable, [X, Y] = iso(tt.x + 0.5, tt.y + 0.5), k = (now / 1400) % 1;
      ctx.globalAlpha = 1 - k;
      text('♪', ox + Z * (X + 6 + Math.sin(now / 300) * 3), oy + Z * (Y - 30 - k * 14), ACCENT, Math.round(16 * dpr));
      ctx.globalAlpha = 1;
    }
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (st.active && st.house && st.catalog) {
      resize();
      const sc = info();
      fit(sc, dt);
      dtFrame = dt;
      update(dt, sc, blockedSet(sc));
      render(now, sc);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  return { blocked: () => blockedSet(info()), info };
}
