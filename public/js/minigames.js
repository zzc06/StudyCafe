// 魚缸與泡咖啡的互動視窗
import * as S from './sprites.js';

export function initMinigames({ st, call, act, toast, el, applyMe }) {
  const modal = document.querySelector('#modal'), body = document.querySelector('#modal-body');
  let raf = 0, cleanup = null;
  function close() {
    cancelAnimationFrame(raf); raf = 0;
    if (cleanup) { cleanup(); cleanup = null; }
    modal.classList.add('hidden'); body.replaceChildren(); st.modal = false;
  }
  function open(...kids) { close(); body.replaceChildren(...kids.flat().filter(Boolean)); modal.classList.remove('hidden'); st.modal = true; }
  document.querySelector('#modal-x').onclick = close;
  modal.addEventListener('mousedown', e => { if (e.target === modal) close(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && st.modal) close(); });
  const R = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  const oval = (g, cx, cy, rx, ry, c) => { for (let dy = -ry; dy <= ry; dy++) { const w = Math.round(rx * Math.sqrt(1 - (dy / (ry + 0.5)) ** 2)); if (w > 0) R(g, cx - w, cy + dy, w * 2, 1, c); } };
  const mkCanvas = (w, h) => { const c = el('canvas', { class: 'mg-canvas', width: w, height: h }); const g = c.getContext('2d'); g.imageSmoothingEnabled = false; return [c, g]; };
  const ago = ms => { const m = Math.floor(ms / 60000); return m < 1 ? '剛剛' : m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.floor(m / 60)} 小時前` : `${Math.floor(m / 1440)} 天前`; };

  // 閃動的虛線框：標出現在可以拿起來的東西
  function dashed(g, [x, y, w, h], now) {
    g.fillStyle = `rgba(176, 113, 79, ${(0.45 + 0.4 * Math.sin(now / 220)).toFixed(2)})`;
    for (let i = 0; i < w; i += 6) { g.fillRect(x + i, y, 3, 1); g.fillRect(x + i, y + h - 1, 3, 1); }
    for (let i = 0; i < h; i += 6) { g.fillRect(x, y + i, 1, 3); g.fillRect(x + w - 1, y + i, 1, 3); }
  }

  // ================= 魚缸 =================
  // where: { slot } 個人房間的魚缸，或 { house: true } 公共區的魚缸
  // 餵魚：按住右上角的飼料罐，拖到水面上方左右搖晃，飼料才會撒下去；魚吃到的那一顆才扣錢
  async function openFish(where) {
    const r = await act('fish:get', where);
    if (!r) return;
    const W = 176, TOP = 26, TH = 110, H = TOP + TH, FLOOR = TH - 14, C = st.catalog, JAR = [W - 30, 3, 16, 20];
    const [cv, g] = mkCanvas(W, H);
    let data = r.fish, skew = r.now - Date.now(), warned = false;
    const swim = [], food = [], bubbles = [];
    const jar = { drag: false, x: 0, y: 0, lastX: 0, shake: 0 };
    const hungerOf = f => Math.min(100, f.h + (Date.now() + skew - f.at) / ((C.FISH[f.t]?.hours || 24) * f.r * 36000));
    const label = h => (h >= 100 ? '餓壞了' : h >= 60 ? '很餓' : h >= 25 ? '有點餓' : '吃飽了');
    const sync = () => {
      while (swim.length > data.list.length) swim.pop();
      data.list.forEach((f, i) => {
        if (!swim[i] || swim[i].t !== f.t) swim[i] = { t: f.t, x: 20 + Math.random() * (W - 40), y: 16 + Math.random() * (FLOOR - 30), tx: 0, ty: 0, wait: 0, dir: 1, busy: false };
      });
    };
    const apply = rr => { data = rr.fish; skew = rr.now - Date.now(); sync(); renderSide(); };
    const pos = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * H]; };
    cv.addEventListener('pointerdown', e => {
      const [x, y] = pos(e);
      if (x < JAR[0] - 4 || x > JAR[0] + JAR[2] + 4 || y > JAR[1] + JAR[3] + 4) return;
      e.preventDefault(); cv.setPointerCapture(e.pointerId);
      Object.assign(jar, { drag: true, x, y, lastX: x, shake: 0 });
    });
    cv.addEventListener('pointermove', e => {
      const [x, y] = pos(e);
      cv.style.cursor = jar.drag ? 'grabbing' : (x >= JAR[0] - 4 && x <= JAR[0] + JAR[2] + 4 && y <= JAR[1] + JAR[3] + 4 ? 'grab' : 'default');
      if (!jar.drag) return;
      // 罐子在水面上方時，左右每搖一小段距離就掉一顆
      if (y < TOP + 34 && x > 6 && x < W - 6) {
        jar.shake += Math.abs(x - jar.lastX);
        while (jar.shake > 13) { jar.shake -= 13; if (food.length < 14) food.push({ x: x + (Math.random() * 8 - 4), y: 2, v: 8 + Math.random() * 3, claim: null, dead: false, age: 0 }); }
      }
      jar.x = x; jar.y = y; jar.lastX = x;
    });
    const up = () => { jar.drag = false; };
    addEventListener('pointerup', up);
    const status = el('p', { class: 'note', style: 'margin:10px 0' }), rows = el('div', { class: 'fishrows' }), side = el('div', {});
    let meters = [];
    function renderMeters() {
      meters.forEach(([bar, txt], i) => {
        const f = data.list[i]; if (!f) return;
        const h = hungerOf(f);
        bar.firstChild.style.width = h + '%';
        bar.className = 'meter' + (h >= 100 ? ' bad' : h >= 60 ? ' warn' : '');
        txt.textContent = label(h);
      });
    }
    function renderSide() {
      const n = data.list.length;
      status.textContent = !n ? (r.canBuy ? '魚缸還是空的，從下面挑幾隻魚來養吧。' : '這個魚缸還沒有養魚。')
        : `按住右上角的飼料罐，拖到水面上方左右搖晃，飼料就會撒下去。餓的魚會游過去吃，吃掉一顆扣 ${C.FEED_PRICE} 金幣；沒被吃掉的飼料不用錢。`;
      meters = [];
      rows.replaceChildren(...data.list.map((f, i) => {
        const bar = el('div', { class: 'meter' }, el('i', {})), txt = el('b', {});
        meters.push([bar, txt]);
        return el('div', { class: 'fishrow' }, el('img', { src: S.fish(f.t).toDataURL(), alt: '' }), el('span', {}, C.FISH[f.t]?.name || '魚'), bar, txt,
          r.canRelease ? el('button', { class: 'note-del', title: '送給別人養（不會退金幣）', onclick: async () => { const rr = await act('fish:release', { ...where, i }); if (rr) { food.length = 0; apply(rr); } } }, '×') : null);
      }));
      renderMeters();
      const kids = [];
      if (r.house) kids.push(el('p', { class: 'note' }, '這是整間自習室共用的魚缸，大家都可以買魚放進來、幫忙餵。'));
      else if (!r.mine) kids.push(el('p', { class: 'note' }, `這是 ${r.owner} 的魚缸，你可以幫忙餵魚。`));
      if (r.canBuy) {
        const speed = hrs => (hrs <= 14 ? '很容易餓' : hrs <= 20 ? '容易餓' : hrs <= 26 ? '普通' : '很耐餓');
        kids.push(el('h3', {}, '挑魚來養'),
          el('div', { class: 'grid' }, Object.entries(C.FISH).map(([id, d]) => el('button', { class: 'item', onclick: async () => {
            const rr = await act('fish:buy', { ...where, type: id });
            if (rr) { apply(rr); toast(`${d.name}游進魚缸了`); }
          } }, el('img', { src: S.fish(id).toDataURL(), alt: '', style: 'height:36px' }), el('div', {}, d.name), el('div', { class: 'price' }, d.price + ' 金幣'), el('small', {}, speed(d.hours))))));
      }
      side.replaceChildren(...kids);
    }
    // 魚碰到飼料：這時才向伺服器結帳
    async function eat(i, p) {
      const s = swim[i];
      s.busy = true;
      const rr = await call('fish:feed', { ...where, i });
      s.busy = false;
      if (rr && rr.ok) {
        const k = food.indexOf(p); if (k >= 0) food.splice(k, 1);
        if (rr.reward) toast(`今天第一次餵魚，獲得 ${rr.reward} 金幣`);
        apply(rr);
      } else {
        p.dead = true; p.claim = null; // 這顆沒人吃得了（例如金幣不夠），留在水裡慢慢沉下去
        if (rr && rr.error && !warned && !rr.error.includes('吃飽')) { warned = true; toast(rr.error); }
      }
    }
    open(el('h2', {}, r.house ? '公共區的魚缸' : r.mine ? '我的魚缸' : `${r.owner} 的魚缸`), cv, status, rows, side);
    cleanup = () => removeEventListener('pointerup', up);
    sync(); renderSide();
    let last = performance.now(), tick = 0;
    const loop = now => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if ((tick += dt) > 1) { tick = 0; renderMeters(); }
      // 魚缸上方的層板與飼料罐的位置
      R(g, 0, 0, W, TOP, '#f4efe5'); R(g, 0, TOP - 3, W, 3, '#d9c2a0');
      g.save(); g.translate(0, TOP);
      R(g, 0, 0, W, TH, '#cfe3e6'); R(g, 0, 0, W, 5, '#e3f0f1'); R(g, 0, 50, W, TH - 50, '#c3dadd');
      for (let x = 0; x < W; x += 2) R(g, x, FLOOR + ((x * 7) % 3 === 0 ? 1 : 0), 2, 14, '#ead9bd');
      R(g, 0, FLOOR + 5, W, 9, '#e0cdaf');
      [[18, 30], [26, 20], [W - 30, 36], [W - 22, 24], [84, 14]].forEach(([x, hh], i) => { for (let k = 0; k < hh; k += 3) R(g, x + Math.round(Math.sin(now / 700 + i + k / 6) * 2), FLOOR - k, 3, 3, k % 6 ? '#8fb08a' : '#a5c29e'); });
      oval(g, 120, FLOOR + 1, 9, 5, '#b3a698'); oval(g, 126, FLOOR - 2, 5, 3, '#c4b8ab'); oval(g, 52, FLOOR + 2, 6, 3, '#b3a698');
      if (Math.random() < dt * 1.5) bubbles.push({ x: 60 + Math.random() * 8, y: FLOOR });
      for (let i = bubbles.length - 1; i >= 0; i--) { const b = bubbles[i]; b.y -= 14 * dt; R(g, b.x + Math.sin(b.y / 6) * 2, b.y, 2, 2, '#f1f8f9'); if (b.y < 5) bubbles.splice(i, 1); }
      for (let i = food.length - 1; i >= 0; i--) {
        const p = food[i];
        p.y = Math.min(FLOOR - 1, p.y + p.v * dt);
        if (p.y >= FLOOR - 1) p.age += dt;
        if (p.age > 9 || (p.claim !== null && !data.list[p.claim])) { food.splice(i, 1); continue; } // 沉到底沒人吃的會慢慢化掉
        g.globalAlpha = p.age > 6 ? Math.max(0.15, 1 - (p.age - 6) / 3) : 1;
        R(g, p.x, p.y, 2, 2, '#b98a5a');
        g.globalAlpha = 1;
      }
      swim.forEach((s, i) => {
        const f = data.list[i]; if (!f) return;
        const h = hungerOf(f), starving = h >= 100, bottom = s.t === 'shrimp', f2 = Math.floor(now / (starving ? 700 : 300)) % 2;
        const sp = 18 * (1 - 0.65 * h / 100) * (bottom ? 0.5 : 1); // 越餓游得越慢
        let tgt = food.find(p => p.claim === i);
        // 餓的魚才會去追飼料：挑最近、還沒被別隻魚盯上的那一顆
        if (!tgt && h >= 10 && !s.busy) {
          let best = null, bd = 1e9;
          for (const p of food) { if (p.claim !== null || p.dead) continue; const d = Math.hypot(p.x - s.x - 8, p.y - s.y - 6); if (d < bd) { bd = d; best = p; } }
          if (best) { best.claim = i; tgt = best; }
        }
        if (tgt) { s.tx = tgt.x - 8; s.ty = tgt.y - 6; }
        else if ((s.wait -= dt) <= 0) {
          s.wait = 1.5 + Math.random() * 3; s.tx = 12 + Math.random() * (W - 40);
          s.ty = bottom ? FLOOR - 14 + Math.random() * 4 : starving ? 6 + Math.random() * 10 : 10 + Math.random() * (FLOOR - 34); // 餓壞了會浮在水面附近討食
        }
        const dx = s.tx - s.x, dy = s.ty - s.y, d = Math.hypot(dx, dy);
        if (d > 1) { const v = Math.min(d, (tgt ? 46 : sp) * dt); s.x += dx / d * v; s.y += dy / d * v; if (Math.abs(dx) > 1) s.dir = dx > 0 ? 1 : -1; }
        if (tgt && d < 4 && !s.busy) eat(i, tgt);
        g.filter = starving ? 'grayscale(0.75) brightness(0.95)' : 'none';
        const img = S.fish(s.t, f2), bx = Math.round(s.x), by = Math.round(s.y + Math.sin(now / 500 + s.x) * 1.5);
        if (s.dir > 0) g.drawImage(img, bx, by); else { g.save(); g.translate(bx + 16, by); g.scale(-1, 1); g.drawImage(img, 0, 0); g.restore(); }
      });
      g.filter = 'none';
      R(g, 0, 0, W, 2, '#8fa3a6'); R(g, 0, TH - 2, W, 2, '#8fa3a6'); R(g, 0, 0, 2, TH, '#8fa3a6'); R(g, W - 2, 0, 2, TH, '#8fa3a6');
      g.restore();
      // 飼料罐：沒拿著時放在層板上，拿著時跟著滑鼠並微微傾斜
      const jx = jar.drag ? jar.x - 8 : JAR[0], jy = jar.drag ? jar.y - 10 : JAR[1];
      g.save();
      if (jar.drag) { g.translate(jx + 8, jy + 10); g.rotate(-0.5 + Math.sin(now / 60) * 0.12); g.translate(-(jx + 8), -(jy + 10)); }
      R(g, jx + 1, jy, 14, 4, '#b0714f'); R(g, jx, jy + 4, 16, 16, '#f7efd8'); R(g, jx, jy + 4, 16, 1, '#d9cdb8'); R(g, jx + 2, jy + 9, 12, 7, '#e8c98a');
      R(g, jx + 4, jy + 11, 3, 2, '#b98a5a'); R(g, jx + 9, jy + 12, 3, 2, '#b98a5a');
      g.restore();
      if (!jar.drag && data.list.length) dashed(g, [JAR[0] - 3, JAR[1] - 2, JAR[2] + 6, JAR[3] + 4], now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }

  // ================= 照顧植物 =================
  // 澆水：按住澆水壺拖到植物上方，停著就會一直澆；施肥：把肥料袋拖到花盆上放開
  async function openPlant(where) {
    const r = await act('plant:get', where);
    if (!r) return;
    const C = st.catalog, W = 200, H = 130, CAN = [14, 78, 38, 26], BAG = [156, 72, 28, 32], NAME = { plant: '盆栽', fern: '蕨類盆栽', monstera: '龜背芋', cactus: '仙人掌' }, STAGE = ['幼苗', '成長中', '茂盛', '開花'];
    const [cv, g] = mkCanvas(W, H);
    let plant = r.plant, skew = r.now - Date.now(), base = Date.now(), pending = 0, sprinkle = 0;
    const drag = { what: null, x: 0, y: 0 }, drops = [];
    const waterNow = () => Math.max(0, plant.w - (Date.now() - base) / ((C.PLANTS[plant.t]?.hours || 40) * 36000));
    const apply = rr => { plant = rr.plant; skew = rr.now - Date.now(); base = Date.now(); pending = 0; if (rr.reward) toast(`植物開花了，獲得 ${rr.reward} 金幣`); renderInfo(); };
    const wBar = el('div', { class: 'meter water' }, el('i', {})), wTxt = el('b', {}), info = el('p', { class: 'note', style: 'margin:8px 0 0' });
    function renderInfo() {
      const w = Math.min(100, waterNow() + pending), left = plant.fu - (Date.now() + skew), next = C.PLANT_STAGES[plant.stage + 1];
      wBar.firstChild.style.width = w + '%';
      wBar.className = 'meter water' + (w < 15 ? ' bad' : w > 96 ? ' warn' : '');
      wTxt.textContent = w < 15 ? '缺水' : w < 45 ? '有點乾' : w <= 96 ? '剛剛好' : '太濕了';
      info.textContent = `${STAGE[plant.stage]}${next ? `（再照顧約 ${Math.max(1, Math.ceil(next - plant.g))} 小時會長大）` : '，已經長到最大了'} · 肥料：${left > 0 ? `還有 ${Math.ceil(left / 86400000)} 天，成長加倍中` : `沒有，拖肥料袋過來施肥（${C.FERT_PRICE} 金幣）`}`;
    }
    const pos = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * H]; };
    const hit = (p, h) => p[0] >= h[0] - 3 && p[0] <= h[0] + h[2] + 3 && p[1] >= h[1] - 3 && p[1] <= h[1] + h[3] + 3;
    const overPlant = () => drag.x > 62 && drag.x < 150 && drag.y < 96;
    cv.addEventListener('pointerdown', e => {
      const p = pos(e), what = hit(p, CAN) ? 'can' : hit(p, BAG) ? 'bag' : null;
      if (!what) return;
      e.preventDefault(); cv.setPointerCapture(e.pointerId);
      Object.assign(drag, { what, x: p[0], y: p[1] });
    });
    cv.addEventListener('pointermove', e => {
      const p = pos(e);
      cv.style.cursor = drag.what ? 'grabbing' : (hit(p, CAN) || hit(p, BAG) ? 'grab' : 'default');
      if (drag.what) { drag.x = p[0]; drag.y = p[1]; }
    });
    const up = async () => {
      const what = drag.what, over = overPlant();
      drag.what = null;
      if (what === 'can' && pending > 0.5) { const rr = await act('plant:water', { ...where, amount: pending }); if (rr) apply(rr); else { pending = 0; renderInfo(); } }
      if (what === 'bag' && over) { const rr = await act('plant:fert', where); if (rr) { sprinkle = 1.2; apply(rr); toast('施肥完成，接下來幾天會長得比較快'); } }
    };
    addEventListener('pointerup', up);
    open(el('h2', {}, NAME[plant.t] || '植物'), cv,
      el('div', { class: 'row', style: 'margin-top:12px' }, el('span', { class: 'note', style: 'margin:0;white-space:nowrap' }, '水分'), wBar, wTxt), info,
      el('p', { class: 'note', style: 'margin:8px 0 0' }, '按住左邊的澆水壺拖到植物上方，停著就會一直澆水，水分到「剛剛好」就放開。把右邊的肥料袋拖到花盆上放開就是施肥。'));
    cleanup = () => removeEventListener('pointerup', up);
    renderInfo();
    let last = performance.now(), tick = 0;
    const loop = now => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const pouring = drag.what === 'can' && overPlant();
      if (pouring) { pending = Math.min(100 - Math.min(100, waterNow()) + 6, pending + 24 * dt); if (Math.random() < dt * 30) drops.push({ x: drag.x + 12 + Math.random() * 4, y: drag.y + 4, v: 60 }); }
      if ((tick += dt) > 0.25) { tick = 0; renderInfo(); }
      sprinkle = Math.max(0, sprinkle - dt);
      const w = Math.min(100, waterNow() + pending), dry = w < 15, st2 = plant.stage;
      R(g, 0, 0, W, H, '#f4efe5'); R(g, 0, 104, W, 26, '#e3d5bf'); R(g, 0, 104, W, 2, '#cdbda5');
      R(g, 26, 20, 40, 34, '#fffdf8'); R(g, 28, 22, 36, 30, '#d7ecf5'); R(g, 45, 22, 2, 30, '#fffdf8'); R(g, 28, 36, 36, 2, '#fffdf8'); // 窗戶
      // 植物：階段越高長得越大，缺水時顏色變黃、垂下來
      const G1 = dry ? '#b9b07a' : '#6fa85a', G2 = dry ? '#cfc48f' : '#93c47a', G3 = dry ? '#a39a66' : '#4f8a40', k = dry ? 0.8 : 1, top = 82;
      const sway = Math.sin(now / 900) * (dry ? 0.4 : 1.2);
      if (plant.t === 'cactus') {
        const h = (16 + st2 * 9) * k;
        R(g, 95, top - h, 10, h, G1); R(g, 96, top - h - 2, 8, 2, G1); R(g, 98, top - h, 2, h, G2);
        if (st2 >= 1) { R(g, 87, top - h * 0.55, 4, h * 0.3, G1); R(g, 87, top - h * 0.28, 8, 3, G1); }
        if (st2 >= 2) { R(g, 109, top - h * 0.7, 4, h * 0.3, G1); R(g, 105, top - h * 0.43, 8, 3, G1); }
        if (st2 >= 3) { R(g, 97, top - h - 6, 6, 5, '#f08fb0'); R(g, 99, top - h - 4, 2, 2, '#f7dc8a'); R(g, 86, top - h * 0.55 - 4, 5, 4, '#f08fb0'); }
      } else if (plant.t === 'fern') {
        const n = 5 + st2 * 2, len = (16 + st2 * 7) * k;
        for (let i = 0; i < n; i++) { const a = -1.25 + 2.5 * i / (n - 1); for (let s = 2; s < len; s += 2) { const droop = (s / len) ** 2 * (dry ? 14 : 6); R(g, 100 + Math.sin(a) * s + sway * s / len, top - Math.cos(a) * s + droop, 3, 2, s % 4 ? G1 : G2); } }
        if (st2 >= 3) for (let i = 0; i < 4; i++) R(g, 84 + i * 10, top - 30 + (i % 2) * 6, 3, 3, '#f7dc8a');
      } else if (plant.t === 'monstera') {
        const n = 2 + st2;
        for (let i = 0; i < n; i++) {
          const a = -0.9 + 1.8 * i / Math.max(1, n - 1), l = (20 + st2 * 6 + (i % 2) * 6) * k, x = 100 + Math.sin(a) * l + sway, y = top - Math.cos(a) * l + (dry ? 6 : 0);
          for (let s = 0; s < l; s += 2) R(g, 100 + Math.sin(a) * s, top - Math.cos(a) * s, 2, 2, G3);
          oval(g, Math.round(x), Math.round(y), 9 + st2, 6 + (st2 >> 1), i % 2 ? G1 : G2); R(g, x - 1, y - 4, 2, 8, G3); R(g, x - 6, y - 1, 3, 2, '#f4efe5'); R(g, x + 3, y + 1, 3, 2, '#f4efe5');
        }
        if (st2 >= 3) { R(g, 98, top - 46, 5, 9, '#fffdf8'); R(g, 100, top - 44, 2, 6, '#f7dc8a'); }
      } else {
        const s = (10 + st2 * 4) * k;
        R(g, 99, top - s, 2, s, G3);
        oval(g, 100 + Math.round(sway), Math.round(top - s - 2), Math.round(s * 0.9), Math.round(s * 0.7), G1);
        oval(g, 94 + Math.round(sway), Math.round(top - s - 6), Math.round(s * 0.5), Math.round(s * 0.4), G2);
        if (st2 >= 1) oval(g, 108 + Math.round(sway), Math.round(top - s + 1), Math.round(s * 0.45), Math.round(s * 0.35), G2);
        if (st2 >= 3) [[-8, -8], [6, -12], [10, -2], [-2, -16], [-12, 0]].forEach(([dx, dy], i) => { R(g, 100 + dx + sway, top - s + dy, 3, 3, i % 2 ? '#f08fb0' : '#f7dc8a'); });
      }
      R(g, 84, 82, 32, 4, '#c98f6e'); for (let i = 0; i < 9; i++) R(g, 86 + i * 0.6, 86 + i * 2, 28 - i * 1.2, 2, '#d9a482');   // 花盆
      R(g, 87, 82, 26, 2, w > 45 ? '#6b5444' : '#9a826c');                                                                 // 土：濕的顏色深
      if (sprinkle > 0) for (let i = 0; i < 10; i++) R(g, 88 + (i * 7 + Math.floor(now / 70)) % 24, 78 - ((i * 5 + now / 40) % 12), 2, 2, '#b98a5a');
      for (let i = drops.length - 1; i >= 0; i--) { const d = drops[i]; d.y += d.v * dt; d.x += (100 - d.x) * dt * 2.5; R(g, d.x, d.y, 2, 3, '#9bd6f2'); if (d.y > 80) drops.splice(i, 1); }
      // 澆水壺
      const cx = drag.what === 'can' ? drag.x - 18 : CAN[0], cy = drag.what === 'can' ? drag.y - 12 : CAN[1];
      g.save(); if (pouring) { g.translate(cx + 18, cy + 12); g.rotate(0.5); g.translate(-(cx + 18), -(cy + 12)); }
      R(g, cx + 6, cy + 6, 20, 18, '#9fb8c8'); R(g, cx + 6, cy + 6, 20, 3, '#86a2b4'); R(g, cx + 26, cy + 12, 10, 3, '#86a2b4'); R(g, cx + 34, cy + 9, 4, 8, '#86a2b4'); R(g, cx, cy + 8, 3, 12, '#86a2b4'); R(g, cx, cy + 8, 6, 3, '#86a2b4'); R(g, cx, cy + 17, 6, 3, '#86a2b4');
      g.restore();
      // 肥料袋
      const bx = drag.what === 'bag' ? drag.x - 14 : BAG[0], by = drag.what === 'bag' ? drag.y - 16 : BAG[1];
      R(g, bx + 2, by, 24, 4, '#c9b08a'); R(g, bx, by + 4, 28, 28, '#e6d3b5'); R(g, bx + 4, by + 10, 20, 14, '#fffdf8'); R(g, bx + 12, by + 13, 4, 8, '#6fa85a'); R(g, bx + 9, by + 14, 4, 3, '#93c47a'); R(g, bx + 15, by + 16, 4, 3, '#93c47a');
      if (!drag.what) { dashed(g, [CAN[0] - 3, CAN[1] + 2, CAN[2] + 6, CAN[3]], now); dashed(g, [BAG[0] - 3, BAG[1] - 3, BAG[2] + 6, BAG[3] + 6], now); }
      else if (!overPlant()) dashed(g, [66, 20, 68, 70], now); // 提示要拖到哪裡
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }

  // ================= 泡咖啡 =================
  // 每個步驟都是直接在畫面上操作器具：hot 是可以點的範圍 [x, y, 寬, 高]（畫布座標 200x130）
  const ART = { heart: '愛心', leaf: '葉子', bear: '小熊' };
  const KETTLE = [134, 12, 54, 46], POT = [60, 52, 74, 54], CADDY = [10, 58, 40, 46];
  const TEA_STEPS = ['warm', 'leaf', 'tpour', 'steep', 'serve'];
  const FLOWS = {
    pourover: [
      { id: 'grind', title: '磨豆', desc: '用滑鼠按住磨豆機上方的把手，繞著圈轉動，把咖啡豆磨成粉。', kind: 'crank', hot: [66, 6, 68, 54], turns: 6 },
      { id: 'filter', title: '放濾紙、倒咖啡粉', desc: '依序點選：左下的濾紙放進濾杯 → 右邊的手沖壺把濾紙沖濕 → 左上的咖啡粉倒進濾杯。', kind: 'clicks', hots: [[14, 76, 40, 28], KETTLE, [14, 38, 40, 30]] },
      { id: 'bloom', title: '悶蒸', desc: '按住手沖壺倒一點點水，剛好浸濕咖啡粉就放開。水量要停在右邊綠色的範圍裡。', kind: 'zone', hot: KETTLE, rate: 0.3, zone: [0.18, 0.34] },
      { id: 'rest', title: '等待悶蒸', desc: '咖啡粉吸水膨脹、排出氣體，等它靜置一下。', kind: 'wait', time: 3.5 },
      { id: 'pour', title: '繞圈注水', desc: '再按住手沖壺慢慢注水，玻璃壺裡的咖啡到綠色標記的高度就放開，倒太多味道會變淡。', kind: 'zone', hot: KETTLE, rate: 0.26, zone: [0.8, 0.94], start: 0.26 },
    ],
    latte: [
      { id: 'grind', title: '磨豆', desc: '用滑鼠按住磨豆機上方的把手，繞著圈轉動，把咖啡豆磨成細粉。', kind: 'crank', hot: [66, 6, 68, 54], turns: 5 },
      { id: 'tamp', title: '填壓', desc: '按住填壓器往下壓，把把手裡的咖啡粉壓實壓平。', kind: 'hold', hot: [70, 6, 60, 90], rate: 0.7 },
      { id: 'shot', title: '萃取濃縮', desc: '點一下咖啡機左邊的開關，等濃縮咖啡流進杯子。', kind: 'wait', time: 4, hot: [56, 24, 24, 16] },
      { id: 'milk', title: '打奶泡', desc: '按住鋼杯讓蒸氣打進牛奶。溫度到綠色範圍（60 到 65 度）就放開，太燙奶泡會變粗。', kind: 'zone', hot: [62, 6, 66, 100], rate: 0.26, zone: [0.6, 0.72] },
      { id: 'art', title: '拉花', desc: '把奶泡倒進濃縮咖啡，選一個想拉的圖案。', kind: 'choose', options: ART },
    ],
    tea: [
      { id: 'warm', title: '溫壺', desc: '先點右邊的熱水壺，把熱水倒進茶壺溫一下；再點茶壺，把溫壺的水倒掉。', kind: 'clicks', hots: [KETTLE, POT] },
      { id: 'leaf', title: '置茶', desc: '點左邊的茶葉罐，把茶葉放進溫好的茶壺。', kind: 'clicks', hots: [CADDY] },
      { id: 'tpour', title: '注水', desc: '按住熱水壺往茶壺裡注水，水位到綠色範圍就放開。', kind: 'zone', hot: KETTLE, rate: 0.3, zone: [0.72, 0.92] },
      { id: 'steep', title: '浸泡', desc: '茶湯的顏色會慢慢變深。等右邊的指針走到綠色範圍，點一下茶壺就起壺；太早會太淡，太晚會澀。', kind: 'timing', hot: POT, rate: 0.15, zone: [0.55, 0.8] },
      { id: 'serve', title: '倒茶', desc: '按住茶壺把茶倒進杯子，倒到杯子上的綠色刻度就放開。', kind: 'zone', hot: POT, rate: 0.32, zone: [0.7, 0.9] },
    ],
  };

  function drawCoffee(g, step, s, now) {
    const W = 200, H = 130, v = s.v, pouring = s.holding;
    R(g, 0, 0, W, H, '#f4efe5'); R(g, 0, 104, W, 26, '#e3d5bf'); R(g, 0, 104, W, 2, '#cdbda5');
    const wob = Math.sin(now / 90) * 1.2;
    if (step.id === 'grind') {
      R(g, 72, 58, 56, 46, '#d9c2a0'); R(g, 72, 58, 56, 3, '#c2a882'); R(g, 78, 84, 44, 16, '#b8a37e'); R(g, 96, 90, 8, 3, '#8a7662');
      R(g, 80, 86 + 12 * (1 - v), 40, 12 * v, '#6b4a3a');
      R(g, 76, 38, 48, 20, '#e6dccd'); R(g, 76, 38, 48, 2, '#cfc4b8');
      for (let i = 0; i < 14; i++) if (i / 14 >= v) R(g, 80 + (i * 11) % 40, 44 + (i * 5) % 10, 4, 3, '#7a5a44');
      const a = s.angle, cx = 100, cy = 32;
      R(g, cx - 1, cy - 2, 3, 8, '#8a8078');
      for (let k = 0; k <= 18; k++) R(g, cx + Math.cos(a) * k, cy + Math.sin(a) * k * 0.5, 2, 2, '#8a8078');
      oval(g, Math.round(cx + Math.cos(a) * 19), Math.round(cy + Math.sin(a) * 19 * 0.5), 4, 4, s.dragging ? '#b0714f' : '#d4a9a4');
    } else if (['filter', 'bloom', 'rest', 'pour'].includes(step.id)) {
      const stage = step.id === 'filter' ? s.clicks : 3, level = step.id === 'pour' ? Math.max(0, (v - 0.26) / 0.7) : step.id === 'rest' ? 0.04 + v * 0.06 : 0;
      R(g, 76, 72, 48, 32, '#e9f1f2'); R(g, 76, 72, 2, 32, '#b9c7c9'); R(g, 122, 72, 2, 32, '#b9c7c9'); R(g, 76, 102, 48, 2, '#b9c7c9');
      R(g, 78, 102 - 28 * Math.min(1, level), 44, 28 * Math.min(1, level), '#7a5a44');
      if (step.id === 'pour') R(g, 126, 102 - 28 * ((step.zone[1] - 0.26) / 0.7), 5, 28 * ((step.zone[1] - step.zone[0]) / 0.7), '#a3b796');
      for (let i = 0; i < 14; i++) R(g, 72 + i * 2, 46 + i * 1.8, 56 - i * 4, 2, '#fffdf8');
      R(g, 68, 44, 64, 3, '#e6dccd'); R(g, 94, 70, 12, 4, '#e6dccd');
      if (stage >= 1) for (let i = 1; i < 12; i++) R(g, 75 + i * 2, 47 + i * 1.8, 50 - i * 4, 2, stage >= 2 ? '#efe6d6' : '#fbf7ee');
      if (stage >= 3) for (let i = 5; i < 12; i++) R(g, 75 + i * 2, 47 + i * 1.8, 50 - i * 4, 2, step.id === 'bloom' && v < 0.12 ? '#7a5a44' : '#5d4030');
      if (step.id === 'rest') for (let i = 0; i < 5; i++) oval(g, 88 + i * 6, Math.round(54 + Math.sin(now / 200 + i) * 2), 2, 2, '#8a6a52');
      if (step.id === 'bloom') { R(g, 128, 60, 5, 44, '#e6dccd'); R(g, 128, 104 - 44 * step.zone[1], 5, 44 * (step.zone[1] - step.zone[0]), '#a3b796'); R(g, 127, 104 - 44 * Math.min(1, v), 7, 2, '#6b625a'); }
      if (step.id === 'filter') {
        if (stage < 1) for (let i = 0; i < 4; i++) { R(g, 20, 96 - i * 3, 28, 2, '#fffdf8'); R(g, 20, 98 - i * 3, 28, 1, '#e6dccd'); }           // 濾紙
        if (stage < 3) { R(g, 22, 48, 24, 18, '#fffdf8'); R(g, 46, 52, 4, 8, '#fffdf8'); R(g, 24, 48, 20, 5, '#6b4a3a'); R(g, 22, 66, 24, 2, '#e6dccd'); } // 咖啡粉
      }
      const kx = 150 + (pouring ? Math.sin(now / 250) * 5 : 0), ky = pouring ? 20 : 28;                                                        // 手沖壺
      R(g, kx, ky, 28, 22, '#b9c0c7'); R(g, kx, ky, 28, 3, '#9aa3ab'); R(g, kx + 28, ky + 4, 4, 12, '#9aa3ab'); R(g, kx - 16, ky + 12, 16, 2, '#9aa3ab'); R(g, kx - 18, ky + 12, 2, 4, '#9aa3ab');
      if (pouring || (step.id === 'filter' && s.flash > 0)) R(g, kx - 18 + wob, ky + 16, 2, 50 - ky, '#cfe3e6');
    } else if (step.id === 'tamp') {
      R(g, 70, 84, 60, 10, '#9aa3ab'); R(g, 130, 86, 30, 5, '#4a4552'); R(g, 74, 80 + 3 * v, 52, 6, '#5d4030');
      R(g, 78, 40 + 34 * v, 44, 8, '#b9c0c7'); R(g, 94, 14 + 34 * v, 12, 26, '#d9c2a0'); oval(g, 100, Math.round(14 + 34 * v), 9, 5, '#d9c2a0');
    } else if (step.id === 'shot') {
      R(g, 50, 18, 100, 44, '#d9dbe0'); R(g, 50, 18, 100, 4, '#c0c4cb'); R(g, 60, 28, 16, 8, '#4a4552'); R(g, 62, 30, 12, 4, s.running ? '#a3b796' : '#c98a8a');
      R(g, 124, 26, 8, 8, '#d4a9a4'); R(g, 136, 26, 8, 8, '#e8c98a'); R(g, 84, 62, 32, 6, '#4a4552'); R(g, 116, 64, 26, 3, '#4a4552'); R(g, 46, 96, 108, 8, '#c0c4cb');
      if (s.running && v < 1) { R(g, 96 + wob * 0.3, 68, 2, 20, '#5d4030'); R(g, 102 - wob * 0.3, 68, 2, 20, '#5d4030'); }
      R(g, 86, 80, 28, 16, '#fffdf8'); R(g, 114, 84, 4, 8, '#fffdf8'); R(g, 88, 94 - 12 * v, 24, 12 * v, '#5d4030'); if (v > 0.3) R(g, 88, 94 - 12 * v, 24, 2, '#b98a5a');
    } else if (step.id === 'milk') {
      R(g, 96, 10, 3, 60, '#9aa3ab'); R(g, 80, 10, 19, 3, '#9aa3ab');
      R(g, 72, 58, 44, 46, '#c7ccd2'); R(g, 72, 58, 44, 3, '#aab0b8'); R(g, 116, 68, 6, 22, '#aab0b8'); R(g, 68, 58, 6, 4, '#c7ccd2');
      R(g, 76, 74 - 8 * v, 36, 28 + 8 * v, '#fffdf8');
      if (pouring) for (let i = 0; i < 6; i++) oval(g, 80 + ((i * 13 + Math.floor(now / 80)) % 30), Math.round(72 - 8 * v + (i % 2)), 2, 1, '#f1eadc');
      R(g, 140, 24, 8, 80, '#e6dccd'); R(g, 140, 104 - 80 * step.zone[1], 8, 80 * (step.zone[1] - step.zone[0]), '#a3b796'); R(g, 141, 104 - 80 * Math.min(1, v), 6, 80 * Math.min(1, v), v > step.zone[1] ? '#c98a8a' : '#d9a86c');
      g.fillStyle = '#6b625a'; g.font = '10px sans-serif'; g.fillText(Math.round(20 + v * 70) + '°C', 152, 30);
    }
    if (TEA_STEPS.includes(step.id)) {
      const teaCol = s.bean === 'green' ? '#b9c47a' : s.bean === 'oolong' ? '#c9a45c' : '#b0623a';
      const tilt = step.id === 'serve' && pouring, flash = s.flash > 0;
      // 茶葉罐（置茶之前才在桌上）
      if (step.id === 'warm' || (step.id === 'leaf' && s.clicks < 1)) { R(g, 16, 72, 28, 30, '#8fa58a'); R(g, 16, 72, 28, 4, '#6f8a6a'); R(g, 14, 68, 32, 5, '#b9a383'); R(g, 21, 82, 18, 12, '#f7f1e6'); R(g, 27, 85, 6, 6, '#6f8a6a'); }
      // 茶杯（倒茶時才出現）
      if (step.id === 'serve') {
        R(g, 20, 84, 30, 18, '#fffdf8'); R(g, 50, 88, 5, 9, '#fffdf8'); R(g, 20, 100, 30, 2, '#e6dccd');
        R(g, 22, 100 - 14 * Math.min(1, v), 26, 14 * Math.min(1, v), teaCol);
        R(g, 14, 100 - 14 * step.zone[1], 4, 14 * (step.zone[1] - step.zone[0]), '#a3b796');
      }
      // 茶壺
      g.save();
      if (tilt) { g.translate(92, 88); g.rotate(-0.5); g.translate(-92, -88); }
      oval(g, 100, 86, 26, 17, '#d9cdb8'); oval(g, 100, 84, 25, 16, '#f4efe5'); oval(g, 92, 78, 8, 4, '#fffdf8');
      R(g, 86, 64, 28, 5, '#d9cdb8'); R(g, 90, 62, 20, 3, '#e6dccd'); R(g, 97, 57, 6, 5, '#b9a383');
      R(g, 66, 80, 10, 5, '#e6dccd'); R(g, 62, 76, 6, 6, '#e6dccd'); R(g, 60, 74, 4, 3, '#d9cdb8');
      R(g, 126, 76, 5, 16, '#d9cdb8'); R(g, 122, 74, 8, 3, '#d9cdb8'); R(g, 122, 91, 8, 3, '#d9cdb8');
      g.restore();
      if (tilt) R(g, 52 + wob * 0.3, 74, 2, 100 - 14 * Math.min(1, v) - 74, teaCol);      // 倒出來的茶
      if (step.id === 'warm' && s.clicks >= 2 && flash) for (let i = 0; i < 6; i++) R(g, 58 - i * 3, 84 + i * 3, 2, 3, '#cfe3e6'); // 倒掉溫壺的水
      if (step.id === 'leaf' && s.clicks >= 1 && flash) for (let i = 0; i < 8; i++) R(g, 60 + i * 5, 50 + ((i * 7 + Math.floor(now / 60)) % 12), 3, 2, '#6f8a6a'); // 茶葉落進壺裡
      if (step.id === 'steep' || step.id === 'serve') for (let i = 0; i < 3; i++) R(g, 92 + i * 8 + Math.sin(now / 300 + i) * 2, 52 - ((now / 70 + i * 9) % 12), 2, 5, '#d6cdc3'); // 熱氣
      // 右側的量表：注水看水位，浸泡看時間
      if (step.id === 'tpour' || step.id === 'steep') {
        R(g, 140, 62, 7, 42, '#e6dccd'); R(g, 140, 104 - 42 * step.zone[1], 7, 42 * (step.zone[1] - step.zone[0]), '#a3b796');
        if (step.id === 'tpour') R(g, 141, 104 - 42 * Math.min(1, v), 5, 42 * Math.min(1, v), '#9bd6f2');
        else { R(g, 138, 104 - 42 * Math.min(1, v) - 1, 11, 2, '#6b625a'); R(g, 152, 66, 12, 12, '#fffdf8'); g.globalAlpha = Math.min(1, v * 1.2); R(g, 153, 67, 10, 10, teaCol); g.globalAlpha = 1; }
      }
      // 熱水壺（溫壺與注水時用得到）
      if (step.id === 'warm' || step.id === 'tpour') {
        const kx = 150 + (pouring ? Math.sin(now / 250) * 4 : 0), ky = pouring ? 20 : 28;
        R(g, kx, ky, 28, 22, '#b9c0c7'); R(g, kx, ky, 28, 3, '#9aa3ab'); R(g, kx + 28, ky + 4, 4, 12, '#9aa3ab'); R(g, kx - 16, ky + 12, 16, 2, '#9aa3ab'); R(g, kx - 18, ky + 12, 2, 4, '#9aa3ab');
        if (pouring || (step.id === 'warm' && s.clicks === 1 && flash)) R(g, kx - 18 + wob, ky + 16, 2, 62 - ky, '#cfe3e6');
      }
    }
    if (step.id === 'art' || step.id === 'done') {
      const latte = s.type === 'latte', art = s.art;
      oval(g, 100, 66, 46, 30, '#e6dccd'); oval(g, 100, 62, 40, 26, '#fffdf8'); R(g, 144, 56, 16, 12, '#fffdf8'); R(g, 150, 60, 6, 4, '#f4efe5');
      const tea = s.type === 'tea', teaC = s.bean === 'green' ? '#b9c47a' : s.bean === 'oolong' ? '#c9a45c' : '#b0623a';
      oval(g, 100, 62, 34, 21, latte ? '#b98a5a' : tea ? teaC : '#4a3226'); if (!latte) oval(g, 90, 56, 10, 4, tea ? '#fff6e0' : '#5d4030');
      const P = (x, y, w, h) => R(g, 100 + x, 62 + y, w, h, '#fffdf8');
      if (art === 'heart') { P(-12, -8, 10, 8); P(2, -8, 10, 8); P(-14, -4, 28, 6); P(-10, 2, 20, 4); P(-6, 6, 12, 4); P(-2, 10, 4, 3); }
      if (art === 'leaf') { for (let i = 0; i < 6; i++) P(-3 - i * 2.4, -12 + i * 4, 6 + i * 4.8, 2); P(-1, -14, 2, 30); }
      if (art === 'bear') { oval(g, 100, 64, 12, 9, '#fffdf8'); oval(g, 89, 54, 5, 4, '#fffdf8'); oval(g, 111, 54, 5, 4, '#fffdf8'); R(g, 95, 61, 2, 2, '#4a3226'); R(g, 103, 61, 2, 2, '#4a3226'); R(g, 99, 66, 2, 2, '#4a3226'); }
      if (step.id === 'done') for (let i = 0; i < 3; i++) R(g, 86 + i * 14 + Math.sin(now / 300 + i) * 2, 22 - ((now / 60 + i * 9) % 14), 2, 6, '#d6cdc3');
    }
    // 現在可以點的器具：用一圈閃動的虛線標出來
    const hot = s.hot;
    if (hot && !s.holding && !s.dragging) {
      g.fillStyle = `rgba(176, 113, 79, ${(0.45 + 0.4 * Math.sin(now / 220)).toFixed(2)})`;
      const [x, y, w, h] = hot;
      for (let i = 0; i < w; i += 6) { g.fillRect(x + i, y, 3, 1); g.fillRect(x + i, y + h - 1, 3, 1); }
      for (let i = 0; i < h; i += 6) { g.fillRect(x, y + i, 1, 3); g.fillRect(x + w - 1, y + i, 1, 3); }
    }
  }

  function openCoffee() {
    if (st.players.get(st.myId)?.cup) return toast('手上還有一杯，喝完才能再泡');
    const [cv, g] = mkCanvas(200, 130);
    const title = el('h2', {}, '吧台'), desc = el('p', { class: 'note', style: 'min-height:44px;margin:10px 0' }), ctrl = el('div', { class: 'row', style: 'flex-wrap:wrap;justify-content:center;min-height:38px' }), prog = el('div', { class: 'steps' });
    const s = { type: 'pourover', bean: 'medium', art: null, v: 0, clicks: 0, angle: -1, holding: false, dragging: false, running: false, hot: null, flash: 0 };
    let flow = null, idx = -1, misses = 0, lastA = 0;
    const cur = () => (flow && flow[idx]) || null;
    const chips = (obj, c, set) => el('div', { class: 'chips', style: 'justify-content:center' }, Object.entries(obj).map(([k, n]) => el('button', { class: k === c ? 'sel' : '', onclick: () => { set(k); menu(); } }, n.name || n)));
    function menu() {
      idx = -1; flow = null; s.hot = null; misses = 0; s.art = null;
      title.textContent = '吧台'; desc.textContent = '選好想喝的咖啡或茶後開始。接下來每個步驟都要直接在畫面上操作器具，閃動的虛線框就是現在可以點的地方。';
      prog.replaceChildren();
      ctrl.replaceChildren(el('div', { style: 'width:100%' }, el('h3', {}, '想喝什麼'), chips(st.catalog.COFFEE, s.type, k => { s.type = k; s.bean = Object.keys(k === 'tea' ? st.catalog.TEAS : st.catalog.BEANS)[k === 'tea' ? 0 : 1]; }),
        el('h3', {}, s.type === 'tea' ? '茶葉' : '豆子'), chips(s.type === 'tea' ? st.catalog.TEAS : st.catalog.BEANS, s.bean, k => { s.bean = k; }),
        el('div', { style: 'text-align:center;margin-top:16px' }, el('button', { class: 'btn primary', onclick: () => { flow = FLOWS[s.type].slice(); next(); } }, '開始'))));
    }
    function setHot() { const c = cur(); s.hot = !c ? null : c.kind === 'clicks' ? c.hots[s.clicks] : (c.kind === 'wait' && s.running ? null : c.hot || null); }
    function next() {
      idx++; s.holding = s.dragging = false; s.running = false; s.clicks = 0;
      const c = cur();
      if (!c) return finish();
      s.v = c.start || 0;
      title.textContent = `${idx + 1}. ${c.title}`; desc.textContent = c.desc;
      prog.replaceChildren(...flow.map((f, i) => el('span', { class: i < idx ? 'ok' : i === idx ? 'on' : '' }, f.title)));
      ctrl.replaceChildren();
      if ((c.kind === 'wait' && !c.hot) || c.kind === 'timing') s.running = true;
      if (c.kind === 'choose') ctrl.replaceChildren(el('div', { class: 'chips', style: 'justify-content:center' }, Object.entries(c.options).map(([k, n]) => el('button', { onclick: () => { s.art = k; next(); } }, n))));
      setHot();
    }
    function finish() {
      flow.push({ id: 'done' }); s.hot = null;
      title.textContent = '完成了'; prog.replaceChildren();
      desc.textContent = misses === 0 ? '每個步驟都剛剛好，香氣很足。' : misses === 1 ? '有一個步驟稍微過頭，但還是一杯好咖啡。' : '手法還有點生疏，多泡幾次就會更順。';
      ctrl.replaceChildren(el('button', { class: 'btn primary', onclick: async () => {
        const r = await act('coffee:brew', { type: s.type, bean: s.bean });
        if (r) { applyMe(r.p); toast(`${s.type === 'tea' ? st.catalog.TEAS[s.bean] : st.catalog.COFFEE[s.type].name}泡好了，找個位子坐下慢慢喝`); close(); }
      } }, '端走'), el('button', { class: 'btn', onclick: menu }, '重泡一杯'));
    }
    // 滑鼠位置換算成畫布座標
    const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 200, (e.clientY - r.top) / r.height * 130]; };
    const inHot = (p, h) => h && p[0] >= h[0] && p[0] <= h[0] + h[2] && p[1] >= h[1] && p[1] <= h[1] + h[3];
    const crankAngle = p => Math.atan2((p[1] - 32) * 2, p[0] - 100);
    cv.addEventListener('pointerdown', e => {
      const c = cur(), p = pos(e);
      if (!c || !inHot(p, s.hot)) return;
      e.preventDefault();
      if (c.kind === 'crank') { s.dragging = true; lastA = crankAngle(p); s.angle = lastA; cv.setPointerCapture(e.pointerId); }
      else if (c.kind === 'hold' || c.kind === 'zone') { s.holding = true; cv.setPointerCapture(e.pointerId); }
      else if (c.kind === 'clicks') { s.clicks++; s.flash = 0.5; if (s.clicks >= c.hots.length) setTimeout(() => { if (cur() === c) next(); }, 450); setHot(); }
      else if (c.kind === 'timing') {
        if (s.v < c.zone[0]) desc.textContent = c.desc + ' 顏色還太淡，再等一下。';
        else { if (s.v > c.zone[1]) { misses++; toast('泡得有點久，會比較澀'); } next(); }
      }
      else if (c.kind === 'wait' && !s.running) { s.running = true; setHot(); }
    });
    cv.addEventListener('pointermove', e => {
      const c = cur(), p = pos(e);
      cv.style.cursor = inHot(p, s.hot) || s.dragging || s.holding ? 'pointer' : 'default';
      if (!c || c.kind !== 'crank' || !s.dragging) return;
      const a = crankAngle(p);
      let d = a - lastA; if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      lastA = a; s.angle = a;
      s.v = Math.min(1, s.v + Math.abs(d) / (Math.PI * 2 * c.turns));
      if (s.v >= 1) { s.dragging = false; next(); }
    });
    const up = () => {
      const c = cur();
      s.dragging = false;
      if (!s.holding) return;
      s.holding = false;
      if (!c || c.kind !== 'zone') return;
      if (s.v < c.zone[0]) { desc.textContent = c.desc + ' 還不夠，再按住繼續。'; return; }
      if (s.v > c.zone[1]) { misses++; toast(c.id === 'milk' ? '有點太燙了' : '倒得有點多'); }
      next();
    };
    addEventListener('pointerup', up);
    open(title, cv, prog, desc, ctrl);
    cleanup = () => removeEventListener('pointerup', up);
    menu();
    let last = performance.now();
    const loop = now => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const c = cur();
      s.flash = Math.max(0, s.flash - dt);
      if (c) {
        if ((c.kind === 'hold' || c.kind === 'zone') && s.holding) { s.v = Math.min(1.08, s.v + c.rate * dt); if (c.kind === 'hold' && s.v >= 1) { s.holding = false; next(); } }
        if (c.kind === 'wait' && s.running) { s.v = Math.min(1, s.v + dt / c.time); if (s.v >= 1) next(); }
        if (c.kind === 'timing' && s.running) { s.v = Math.min(1.1, s.v + c.rate * dt); if (s.v >= 1.1) { misses++; toast('泡太久了，茶變得很澀'); next(); } }
      }
      drawCoffee(g, cur() || { id: 'done' }, cur() ? s : { ...s, art: s.type === 'latte' ? 'heart' : null, hot: null }, now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }

  return { openFish, openCoffee, openPlant, close };
}
