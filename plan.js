'use strict';
// Раскладка плитки: геометрия, подсчёт, рисование развёрток и 3D.
// Все размеры в сантиметрах, шов плитки в миллиметрах.
// Стены нумеруются по часовой стрелке от дальней; у каждой «лево-право», как видит стоящий внутри.
(function (g) {
const EPS = 0.15;
const mod = (a, n) => ((a % n) + n) % n;
const r1 = x => Math.round(x * 10) / 10;
const fmt = x => r1(x).toLocaleString('ru-RU');

// тип: [название, ширина, глубина, высота, от пола, плитку под ним не кладём, облицован, цвет]
const TYPES = {
  box: ['Инсталляция (короб)', 100, 20, 120, 0, 0, 1, '#e4e2dc'],
  wc: ['Унитаз подвесной', 36, 53, 34, 8, 0, 0, '#ffffff'],
  sink: ['Раковина с тумбой', 60, 45, 85, 0, 0, 0, '#b58a5e'],
  tray: ['Душевой поддон', 90, 90, 12, 0, 0, 1, '#ffffff'],
  bath: ['Ванна', 170, 70, 58, 0, 0, 0, '#ffffff'],
  mirror: ['Зеркало', 60, 3, 80, 110, 0, 0, '#bfd9e2'],
  wash: ['Стиральная машина', 60, 55, 85, 0, 0, 0, '#f4f5f4'],
  dry: ['Сушильная машина', 60, 60, 85, 0, 0, 0, '#e8eaea'],
  glass: ['Душевое стекло', 90, 1, 200, 0, 0, 0, '#a9d3dc'],
  cab: ['Шкаф', 40, 35, 180, 0, 0, 0, '#8f7a63'],
  own: ['Свой предмет', 50, 50, 50, 0, 0, 0, '#c9cfc6']
};
const FACES = { tray: ['top', 'front', 'left', 'right'], bath: ['front', 'left', 'right'] };
const FNAME = { top: 'верх', front: 'перед', left: 'левый бок', right: 'правый бок' };
const SURF = ['w0', 'w1', 'w2', 'w3'];
const newLay = tile => ({ tile, rot: false, pat: 'grid', ox: 0, oy: 0, top: null });

function dims(r) {
  const d = r.dimensions, c = v => r1((v || 0) * 100);
  return { L: c(d.length || d.walls[0]), W: c(d.width || d.walls[1]), H: c(d.height) };
}
const wallLen = (D, i) => i % 2 ? D.W : D.L;

// Габарит предмета в координатах комнаты: x вдоль стены 1, z от стены 1, y вверх
function aabb(o, D) {
  const len = wallLen(D, o.wall), dep = o.wall % 2 ? D.L : D.W;
  const u = Math.max(0, Math.min(o.off || 0, len - o.w)), t = Math.max(0, Math.min(o.dist || 0, dep - o.d));
  const y0 = o.elev || 0, y1 = y0 + o.h;
  const b = [
    [u, u + o.w, t, t + o.d], [D.L - t - o.d, D.L - t, u, u + o.w],
    [D.L - u - o.w, D.L - u, D.W - t - o.d, D.W - t], [t, t + o.d, D.W - u - o.w, D.W - u]][o.wall];
  return { x0: b[0], x1: b[1], z0: b[2], z1: b[3], y0, y1, u, t };
}
// След предмета на поверхности, к которой он прижат вплотную
function touch(b, D) {
  const T = .5, out = {}, h = b.y1 - b.y0;
  if (b.y0 < T) out.floor = { x: b.x0, y: b.z0, w: b.x1 - b.x0, h: b.z1 - b.z0 };
  if (b.z0 < T) out.w0 = { x: b.x0, y: b.y0, w: b.x1 - b.x0, h };
  if (b.x1 > D.L - T) out.w1 = { x: b.z0, y: b.y0, w: b.z1 - b.z0, h };
  if (b.z1 > D.W - T) out.w2 = { x: D.L - b.x1, y: b.y0, w: b.x1 - b.x0, h };
  if (b.x0 < T) out.w3 = { x: D.W - b.z1, y: b.y0, w: b.z1 - b.z0, h };
  return out;
}
function cutOut(list, h) {
  const out = [];
  for (const a of list) {
    const x0 = Math.max(a.x, h.x), x1 = Math.min(a.x + a.w, h.x + h.w), y0 = Math.max(a.y, h.y), y1 = Math.min(a.y + a.h, h.y + h.h);
    if (x1 - x0 < 1e-6 || y1 - y0 < 1e-6) { out.push(a); continue; }
    const put = f => f.w > .6 && f.h > .6 && out.push(f); // щели до 6 мм у предмета закрывает затирка
    if (y0 > a.y) put({ x: a.x, y: a.y, w: a.w, h: y0 - a.y });
    if (y1 < a.y + a.h) put({ x: a.x, y: y1, w: a.w, h: a.y + a.h - y1 });
    if (x0 > a.x) put({ x: a.x, y: y0, w: x0 - a.x, h: y1 - y0 });
    if (x1 < a.x + a.w) put({ x: x1, y: y0, w: a.x + a.w - x1, h: y1 - y0 });
  }
  return out;
}

// Раскладывает плитку по прямоугольнику rect с вырезами holes
function lay(rect, holes, tile, l, thr) {
  const tw = l.rot ? tile.h : tile.w, th = l.rot ? tile.w : tile.h, j = tile.j / 10, px = tw + j, py = th + j;
  const res = { rect, tile, lay: l, tw, th, j, pieces: [], full: 0, area: 0, narrow: 0, edges: { l: Infinity, r: Infinity, b: Infinity, t: Infinity } };
  if (!(tw >= 1 && th >= 1) || rect.w <= 0 || rect.h <= 0) return res;
  if (rect.w / px * rect.h / py > 9000) { res.tooMany = true; return res; }
  const lx = Math.min(thr, tw / 2), ly = Math.min(thr, th / 2), shift = l.pat === 'half' ? 2 : l.pat === 'third' ? 3 : 1, E = res.edges;
  const hs = holes.filter(h => h.x < rect.x + rect.w && h.x + h.w > rect.x && h.y < rect.y + rect.h && h.y + h.h > rect.y);
  for (let r = -Math.ceil(l.oy / py) - 1, y; (y = l.oy + r * py) < rect.h - EPS; r++) {
    const c0 = Math.max(0, y), c1 = Math.min(rect.h, y + th); if (c1 - c0 < EPS) continue;
    const sx = l.ox + mod(r, shift) / shift * px;
    for (let x = mod(sx, px) - px; x < rect.w - EPS; x += px) {
      const a0 = Math.max(0, x), a1 = Math.min(rect.w, x + tw); if (a1 - a0 < EPS) continue;
      let fr = [{ x: rect.x + a0, y: rect.y + c0, w: a1 - a0, h: c1 - c0 }];
      for (const h of hs) fr = cutOut(fr, h);
      if (!fr.length) continue;
      if (a0 <= j + EPS) E.l = Math.min(E.l, a1 - a0); if (a1 >= rect.w - j - EPS) E.r = Math.min(E.r, a1 - a0);
      if (c0 <= j + EPS) E.b = Math.min(E.b, c1 - c0); if (c1 >= rect.h - j - EPS) E.t = Math.min(E.t, c1 - c0);
      const bx = Math.min(...fr.map(f => f.x)), by = Math.min(...fr.map(f => f.y)), bw = Math.max(...fr.map(f => f.x + f.w)) - bx, bh = Math.max(...fr.map(f => f.y + f.h)) - by;
      const ar = fr.reduce((s, f) => s + f.w * f.h, 0), full = ar > tw * th - .5 && bw > tw - .05 && bh > th - .05;
      const nar = bw < lx - .01 || bh < ly - .01;
      res.area += ar; if (full) res.full++; if (nar) res.narrow++;
      res.pieces.push({ cx: rect.x + x, cy: rect.y + y, fr, bx, by, bw, bh, full, nar });
    }
  }
  return res;
}

// Подбирает сдвиг сетки: сначала без узких полосок, потом меньше подрезок
function best(rect, holes, tile, l, thr, quick) {
  const tw = l.rot ? tile.h : tile.w, th = l.rot ? tile.w : tile.h, j = tile.j / 10, cur = { ...l, ox: 0, oy: 0 };
  if (tw * th * 9000 < rect.w * rect.h) return cur;
  const cost = c => { const r = lay(rect, holes, tile, c, thr); let mn = 30; for (const p of r.pieces) mn = Math.min(mn, p.bw, p.bh); return r.narrow * 1000 + (r.pieces.length - r.full) * 3 - mn; };
  const cand = (size, t) => { const p = t + j, s = [0, (size - t) / 2, (size + j) / 2, size - t]; if (!quick) for (let i = 1, st = Math.max(1, p / 40); i * st < p; i++) s.push(i * st); return s.map(v => r1(mod(v, p))); };
  for (let pass = 0; pass < 2; pass++) for (const [k, size, t] of [['ox', rect.w, tw], ['oy', rect.h, th]]) {
    let bc = cost(cur), bv = cur[k];
    for (const v of cand(size, t)) { const c = cost({ ...cur, [k]: v }); if (c < bc - 1e-6) { bc = c; bv = v; } }
    cur[k] = bv;
  }
  return cur;
}
function fitAll(room, p) {
  const b = build(room, p), P = room.plan, T = id => p.tiles.find(t => t.id === id); let base = null;
  for (const s of b.surfs) {
    if (s.side) continue; const l = s.id === 'floor' || s.id[0] === 'w' ? P.lays[s.id] : P[s.id[0] === 'z' ? 'zones' : 'objects'].find(o => o.id === s.id.slice(2)).lay, t = T(l.tile); if (!t) continue;
    const n = best(s.rect, s.holes, t, l, p.minCut); l.ox = n.ox; l.oy = n.oy;
    // Ряды на стенах с одной плиткой держим на одной высоте, если это не добавляет узких подрезок
    if (s.id[0] === 'w') { if (!base) base = l; else if (base.tile === l.tile && base.rot === l.rot && lay(s.rect, s.holes, t, { ...l, oy: base.oy }, p.minCut).narrow <= lay(s.rect, s.holes, t, l, p.minCut).narrow) l.oy = base.oy; }
  }
}
function align(rect, tile, l, how) {
  const tw = l.rot ? tile.h : tile.w, th = l.rot ? tile.w : tile.h, j = tile.j / 10;
  const f = (s, t) => how === 'tile' ? r1(mod((s - t) / 2, t + j)) : how === 'joint' ? r1(mod((s + j) / 2, t + j)) : 0;
  return { ox: f(rect.w, tw), oy: f(rect.h, th) };
}

// Собирает все поверхности помещения
function build(room, p) {
  const D = dims(room), P = room.plan, tiles = Object.fromEntries(p.tiles.map(t => [t.id, t])), thr = p.minCut;
  const ok = D.L >= 30 && D.W >= 30 && D.H >= 30; if (!ok) return { ok, D, surfs: [], objs: [] };
  const objs = P.objects.map(o => { const b = aabb(o, D); return { o, b, t: touch(b, D) }; });
  const ops = [];
  room.openings.forEach((o, i) => { const w = r1((o.w || 0) * 100), h = r1((o.h || 0) * 100), len = wallLen(D, o.wall); if (!w || !h) return; for (let k = 0; k < Math.min(20, o.n || 0); k++) { const x = Math.max(0, Math.min((o.x ?? (len - w) / 2) + k * (w + 10), len - w)); ops.push({ i, wall: o.wall, x, y: Math.min(o.y || 0, Math.max(0, D.H - h)), w, h, win: (o.y || 0) > 0 }); } });
  const surfs = [];
  for (const id of ['floor', ...SURF]) {
    const wall = id !== 'floor', i = wall ? +id[1] : -1, w = wall ? wallLen(D, i) : D.L, h = wall ? D.H : D.W;
    const op = ops.filter(o => o.wall === i), foot = objs.filter(x => x.o.cut && x.t[id]).map(x => x.t[id]);
    const zones = P.zones.filter(z => z.surf === id).map(z => { const x = Math.max(0, Math.min(z.x, w)), y = Math.max(0, Math.min(z.y, h)); return { z, r: { x, y, w: Math.max(0, Math.min(z.w, w - x)), h: Math.max(0, Math.min(z.h, h - y)) } }; });
    const holes = [...op, ...foot], l = P.lays[id], rect = { x: 0, y: 0, w, h: wall && l.top ? Math.min(h, l.top) : h };
    const s = { id, name: wall ? 'Стена ' + (i + 1) : 'Пол', wall, w, h, ops: op, foot, objs: objs.filter(x => x.t[id]), regions: [], rect, holes: [...holes, ...zones.map(z => z.r)] };
    if (tiles[l.tile]) s.regions.push(lay(rect, s.holes, tiles[l.tile], l, thr));
    zones.forEach((z, n) => { if (!tiles[z.z.lay.tile]) return; const hz = [...holes, ...zones.slice(n + 1).map(q => q.r)], reg = lay(z.r, hz, tiles[z.z.lay.tile], z.z.lay, thr); reg.zone = z.z.id; s.regions.push(reg); surfs.push({ id: 'z:' + z.z.id, view: true, name: z.z.name, wall, w: z.r.w, h: z.r.h, dx: z.r.x, dy: z.r.y, ops: [], foot: [], objs: [], regions: [reg], rect: z.r, holes: hz }); });
    surfs.push(s);
  }
  for (const x of objs) {
    const { o, b } = x, t = tiles[o.lay.tile]; x.faces = {}; if (!t) continue;
    const len = wallLen(D, o.wall), skip = { left: b.u < .5, right: b.u + o.w > len - .5, top: b.y1 > D.H - .5 };
    const list = (FACES[o.type] || ['front', 'left', 'right', 'top']).filter(f => !skip[f]), main = o.type === 'tray' ? 'top' : 'front';
    for (const f of list) {
      const w = f === 'front' || f === 'top' ? o.w : o.d, h = f === 'top' ? o.d : o.h, rect = { x: 0, y: 0, w, h };
      const l = f === main ? o.lay : best(rect, [], t, o.lay, thr, true), reg = lay(rect, [], t, l, thr);
      const s = { id: f === main ? 'o:' + o.id : 'f:' + o.id + ':' + f, face: f, side: f !== main, name: o.name + (f === main ? '' : ', ' + FNAME[f]), wall: f !== 'top', w, h, ops: [], foot: [], objs: [], regions: [reg], rect, holes: [] };
      surfs.push(s); x.faces[f] = s;
    }
  }
  const order = s => s.id === 'floor' ? 0 : s.id[0] === 'w' ? 1 : s.id[0] === 'o' ? 2 : 3;
  return { ok, D, surfs: surfs.sort((a, b) => order(a) - order(b)), objs, ops };
}

// Сколько плиток: целые плюс раскрой кусков с повторным использованием обрезков
function pack(tile, cuts) {
  const A = tile.w, B = tile.h, K = .3, free = []; let n = 0;
  cuts.sort((x, y) => y.a * y.b - x.a * x.b);
  for (const c of cuts) {
    let bi = -1, bs = Infinity;
    free.forEach((f, i) => { if (c.a <= f.a + .01 && c.b <= f.b + .01 && f.a * f.b < bs) { bs = f.a * f.b; bi = i; } });
    let f; if (bi < 0) { n++; f = { a: A, b: B }; } else f = free.splice(bi, 1)[0];
    const ra = f.a - c.a - K, rb = f.b - c.b - K;
    // два прямых реза, больший остаток сохраняем целым
    const v = Math.max(ra, 0) * f.b > Math.max(rb, 0) * f.a;
    if (ra > 1) free.push({ a: ra, b: v ? f.b : c.b }); if (rb > 1) free.push({ a: v ? c.a : f.a, b: rb });
  }
  return n;
}
function count(p, rooms) {
  const m = {}; for (const t of p.tiles) m[t.id] = { tile: t, full: 0, cuts: [], area: 0, tooMany: false };
  for (const r of rooms || p.rooms) for (const s of build(r, p).surfs) if (!s.view) for (const g of s.regions) {
    const c = m[g.tile.id]; c.full += g.full; c.area += g.area; c.tooMany ||= !!g.tooMany;
    for (const q of g.pieces) if (!q.full) c.cuts.push(g.lay.rot ? { a: Math.min(q.bh, g.tile.w), b: Math.min(q.bw, g.tile.h) } : { a: Math.min(q.bw, g.tile.w), b: Math.min(q.bh, g.tile.h) });
  }
  return Object.values(m).filter(c => c.area > 0 || c.tooMany).map(c => {
    const under = pack(c.tile, c.cuts), total = c.full + under, buy = Math.ceil(+(total * (100 + p.reserve) / 100).toFixed(6));
    return { tile: c.tile, full: c.full, cuts: c.cuts.length, under, total, buy, area: c.area / 1e4, tooMany: c.tooMany, boxes: c.tile.box > 0 ? Math.ceil(buy / c.tile.box) : 0 };
  });
}

/* ── Рисование ── */
const imgs = new Map(); let onImg = () => {};
const pic = t => { if (!t.img) return null; let i = imgs.get(t.img); if (!i) { i = new Image(); i.onload = () => onImg(); i.src = t.img; imgs.set(t.img, i); } return i.complete && i.naturalWidth ? i : null; };
const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); return `rgb(${[n >> 16, n >> 8 & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(v * f)))).join()})`; };
function paint(c, s, k, o = {}) {
  const dx = s.dx || 0, dy = s.dy || 0, X = x => (x - dx) * k, Y = (y, h) => s.wall ? (s.h - (y - dy) - h) * k : (y - dy) * k;
  const R = (r, col) => { c.fillStyle = col; c.fillRect(X(r.x), Y(r.y, r.h), r.w * k, r.h * k); };
  c.fillStyle = '#cdc8bd'; c.fillRect(0, 0, s.w * k, s.h * k);
  const seam = Math.max(1.5, (o.seam || 0) * k); // тонкий шов рисуем чуть толще, иначе его не видно; расчёт это не меняет
  for (const g of s.regions) {
    const t = g.tile, e = Math.max(0, seam / k - g.j) / 2; R(g.rect, t.grout);
    const thin = (p, f) => { const L = f.x - p.cx < .01 ? e : 0, Q = p.cx + g.tw - f.x - f.w < .01 ? e : 0, B = f.y - p.cy < .01 ? e : 0, U = p.cy + g.th - f.y - f.h < .01 ? e : 0; return f.w - L - Q > .1 && f.h - B - U > .1 ? { x: f.x + L, y: f.y + B, w: f.w - L - Q, h: f.h - B - U } : f; };
    if (g.tooMany) { R(g.rect, t.color); continue; }
    const im = pic(t);
    g.pieces.forEach((p0, i) => {
      const p = e ? { ...p0, fr: p0.fr.map(f => thin(p0, f)) } : p0;
      const col = shade(t.color, 1 + ((i * 7919) % 11 - 5) / 260);
      if (im) {
        c.save(); c.beginPath(); for (const f of p.fr) c.rect(X(f.x), Y(f.y, f.h), f.w * k, f.h * k); c.clip();
        c.translate(X(p.cx) + g.tw * k / 2, Y(p.cy, g.th) + g.th * k / 2); if (g.lay.rot) c.rotate(Math.PI / 2);
        c.drawImage(im, -t.w * k / 2, -t.h * k / 2, t.w * k, t.h * k); c.restore();
      } else for (const f of p.fr) R(f, col);
      if (p.nar) for (const f of p.fr) R(f, 'rgba(255,90,20,.62)');
    });
  }
  for (const h of s.foot) R(h, '#a9a498');
  for (const h of s.ops) { R(h, h.win ? '#cfe6ee' : '#a47c55'); c.strokeStyle = h.win ? '#fff' : '#6f5236'; c.lineWidth = Math.max(1.5, 3 * k); c.strokeRect(X(h.x) + c.lineWidth / 2, Y(h.y, h.h) + c.lineWidth / 2, h.w * k - c.lineWidth, h.h * k - c.lineWidth); if (!h.win) { c.fillStyle = '#e9d9b8'; c.beginPath(); c.arc(X(h.x + h.w * .88), Y(h.y + h.h * .48, 0), Math.max(2, 2.5 * k), 0, 7); c.fill(); } }
  if (o.text) for (const g of s.regions) for (const p of g.pieces) {
    if (p.full) continue;
    const cw = p.bw < g.tw - .05, ch = p.bh < g.th - .05; if (!cw && !ch) continue;
    const tx = cw && ch ? fmt(p.bw) + '×' + fmt(p.bh) : fmt(cw ? p.bw : p.bh), f = p.fr.reduce((a, b) => b.w * b.h > a.w * a.h ? b : a), w = f.w * k, h = f.h * k;
    c.font = '700 11px Manrope, sans-serif'; const m = c.measureText(tx).width + 4; let rot = false;
    if (m > w || h < 12) { if (m > h || w < 12) continue; rot = true; }
    c.save(); c.translate(X(f.x) + w / 2, Y(f.y, f.h) + h / 2); if (rot) c.rotate(-Math.PI / 2);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = p.nar ? '#fff' : 'rgba(255,255,255,.85)'; c.strokeText(tx, 0, 0); c.fillStyle = p.nar ? '#8f2600' : '#10201a'; c.fillText(tx, 0, 0); c.restore();
  }
}
// Развёртка с размерами. Возвращает масштаб и отступы для перетаскивания
function draw2d(cv, s, W, maxH, dpr, active) {
  const pad = 26, k = Math.min((W - pad * 2) / s.w, (maxH - pad * 2) / s.h), w = s.w * k, h = s.h * k, ox = (W - w) / 2, H = Math.ceil(h + pad * 2);
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px'; const c = cv.getContext('2d'); c.lineJoin = 'round';
  c.scale(dpr, dpr); c.fillStyle = '#f3f5f0'; c.fillRect(0, 0, W, H);
  c.save(); c.translate(ox, pad); c.beginPath(); c.rect(0, 0, w, h); c.clip(); paint(c, s, k, { text: true });
  const boxes = [];
  if (!s.view) for (const x of s.objs) {
    const r = x.t[s.id], y = s.wall ? s.h - r.y - r.h : r.y, on = active === x.o.id;
    c.fillStyle = on ? 'rgba(255,106,36,.25)' : 'rgba(13,43,30,.16)'; c.fillRect(r.x * k, y * k, r.w * k, r.h * k);
    c.strokeStyle = on ? '#ff6a24' : '#0d2b1e'; c.lineWidth = 2; c.strokeRect(r.x * k + 1, y * k + 1, r.w * k - 2, r.h * k - 2);
    c.font = '700 12px Manrope, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.save(); c.beginPath(); c.rect(r.x * k, y * k, r.w * k, r.h * k); c.clip(); c.lineWidth = 4; c.strokeStyle = '#fff'; c.fillStyle = '#0d2b1e'; const ls = x.o.name.split(' '), fs = Math.max(8, Math.min(12, 12 * (r.w * k - 6) / Math.max(...ls.map(l => c.measureText(l).width)), (r.h * k - 4) / ls.length)); c.font = `700 ${fs}px Manrope, sans-serif`;
    if (r.h * k >= 11) ls.forEach((l, n) => { const q = [(r.x + r.w / 2) * k, (y + r.h / 2) * k + (n - (ls.length - 1) / 2) * fs * 1.1]; c.strokeText(l, ...q); c.fillText(l, ...q); }); c.restore();
    boxes.push({ id: x.o.id, x: r.x, y, w: r.w, h: r.h });
  }
  c.restore(); c.strokeStyle = '#0d2b1e'; c.lineWidth = 1.5; c.strokeRect(ox, pad, w, h);
  c.fillStyle = '#10201a'; c.font = '700 13px Manrope, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const side = (t, b, l, r) => { c.fillText(t, ox + w / 2, pad / 2); c.fillText(b, ox + w / 2, pad * 1.5 + h); for (const [x, q] of [[l, ox - 13], [r, ox + w + 13]]) { c.save(); c.translate(q, pad + h / 2); c.rotate(-Math.PI / 2); c.fillText(x, 0, 0); c.restore(); } };
  s.id === 'floor' ? side(`Стена 1, ${fmt(s.w)} см`, 'Стена 3', 'Стена 4', `Стена 2, ${fmt(s.h)} см`) : side(`${fmt(s.w)} см`, '', `${fmt(s.h)} см`, '');
  return { k, ox, oy: pad, boxes };
}

/* ── 3D ── */
let V = null;
function view3d(T3, onPick) {
  if (V) { V.onPick = onPick; return V; }
  const r = new T3.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); r.setClearColor('#e3e8dd');
  const scene = new T3.Scene(), cam = new T3.PerspectiveCamera(48, 1, 5, 8000), ctl = new T3.OrbitControls(cam, r.domElement);
  ctl.enableDamping = false; ctl.maxPolarAngle = 1.5; ctl.minDistance = 40;
  scene.add(new T3.AmbientLight('#ffffff', 2.1)); const sun = new T3.DirectionalLight('#ffffff', 1.5); sun.position.set(.45, 1, .7); scene.add(sun);
  let root = null, key = '', D0 = null, fresh = true; const el = r.domElement; el.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
  const render = () => {
    // Предметы у стен, которые повёрнуты к нам спиной, делаем прозрачными, чтобы не закрывали плитку
    if (root) for (const q of root.children) if (q.userData.wall) { const n = new T3.Vector3(0, 0, 1).applyAxisAngle(new T3.Vector3(0, 1, 0), q.rotation.y), back = cam.position.clone().sub(q.position).dot(n) < 0; if (q.userData.back !== back) { q.userData.back = back; q.traverse(m => { const a = m.material; if (!a || m.userData.wall) return; a.userData.op ??= a.opacity; a.opacity = back ? .22 : a.userData.op; a.transparent = a.opacity < 1; a.depthWrite = !back; a.needsUpdate = true; }); } }
    r.render(scene, cam);
  }; ctl.addEventListener('change', render);
  const lam = (col, op) => new T3.MeshLambertMaterial({ color: col, transparent: op != null, opacity: op ?? 1 });
  const tex = s => {
    const k = Math.min(4, 1500 / Math.max(s.w, s.h)), c = document.createElement('canvas'); c.width = Math.max(8, Math.round(s.w * k)); c.height = Math.max(8, Math.round(s.h * k));
    const x = c.getContext('2d'); paint(x, s, k, { seam: .8 });
    if (s.id[0] === 'w') { x.font = '800 ' + 13 * k + 'px Manrope, sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(13,43,30,.5)'; x.fillText(s.id[1] * 1 + 1, s.w * k / 2, 17 * k); }
    const t = new T3.CanvasTexture(c); t.colorSpace = T3.SRGBColorSpace; t.anisotropy = 8; return t;
  };
  const plane = (s, sel) => { const m = new T3.Mesh(new T3.PlaneGeometry(s.w, s.h), new T3.MeshLambertMaterial({ map: tex(s) })); m.userData.id = s.id; if (sel === s.id) { const e = new T3.LineSegments(new T3.EdgesGeometry(m.geometry), new T3.LineBasicMaterial({ color: '#ff6a24' })); e.position.z = .4; m.add(e); } return m; };
  function furniture(x) {
    const { o } = x, G = new T3.Group(), { w, d, h } = o, id = 'o:' + o.id;
    const B = (bw, bh, bd, px, py, pz, m) => { const q = new T3.Mesh(new T3.BoxGeometry(bw, bh, bd), typeof m === 'string' ? lam(m) : m); q.position.set(px + bw / 2, py + bh / 2, pz + bd / 2); q.userData.id = id; G.add(q); return q; };
    const C = (rx, hh, rz, px, py, pz, col, ax) => { const q = new T3.Mesh(new T3.CylinderGeometry(1, 1, 1, 40), lam(col)); q.scale.set(rx, hh, rz); if (ax) { q.rotation.x = Math.PI / 2; q.scale.set(rx, hh, rz); } q.position.set(px, py, pz); q.userData.id = id; G.add(q); };
    const col = o.color;
    if (o.type === 'bath') { const t = Math.min(6, w / 5, d / 5); B(w, h * .35, d, 0, 0, 0, col); for (const a of [[w, t, 0, 0], [w, t, 0, d - t]]) B(a[0], h * .65, a[1], a[2], h * .35, a[3], col); for (const p of [0, w - t]) B(t, h * .65, d - t * 2, p, h * .35, t, col); B(w - t * 2, .5, d - t * 2, t, h * .35, t, '#dbe6e8'); }
    else if (o.type === 'wc') { C(w / 2, h * .92, d * .42, w / 2, h * .46, d * .56, col); B(w * .8, h * .92, d * .4, w * .1, 0, 0, col); C(w * .47, 2, d * .4, w / 2, h - 1, d * .56, '#eef1ef'); }
    else if (o.type === 'sink') { B(w * .96, h - 14, d * .94, w * .02, 0, 0, col); B(w, 12, d, 0, h - 14, 0, '#ffffff'); C(w * .36, .6, d * .32, w / 2, h - 1.8, d * .55, '#cfdadc'); B(3, 16, 3, w / 2 - 1.5, h - 2, 3, '#8d979b'); B(3, 2.4, 14, w / 2 - 1.5, h + 11.6, 3, '#8d979b'); }
    else if (o.type === 'wash' || o.type === 'dry') { B(w, h, d, 0, 0, 0, col); C(Math.min(w, h) * .32, 1.6, Math.min(w, h) * .32, w / 2, h * .45, d + .4, '#5f6d73', 1); C(Math.min(w, h) * .25, 2.2, Math.min(w, h) * .25, w / 2, h * .45, d + .5, o.type === 'wash' ? '#a9c8d3' : '#39454a', 1); B(w * .9, h * .09, .6, w * .05, h * .86, d, '#c8d0d0'); }
    else if (o.type === 'glass') B(w, h, d, 0, 0, 0, lam(col, .38));
    else if (o.type === 'tray') { B(w, h, d, 0, 0, 0, col); if (!x.faces.top) B(w * .9, .4, d * .9, w * .05, h, d * .05, '#e6ebea'); C(4, .8, 4, w / 2, h + .5, d / 2, '#7d888c'); }
    else { B(w, h, d, 0, 0, 0, col); if (o.type === 'box' && h > 60) B(24, 16, 1, w / 2 - 12, Math.min(h - 20, 98), d, '#f7f8f6'); }
    return G;
  }
  function update(b, sel, k2) {
    if (root) { scene.remove(root); root.traverse(m => { m.geometry?.dispose(); if (m.material) { m.material.map?.dispose(); m.material.dispose(); } }); }
    root = new T3.Group(); const { L, W, H } = b.D, by = Object.fromEntries(b.surfs.map(s => [s.id, s]));
    const f = plane(by.floor, sel); f.rotation.x = -Math.PI / 2; f.position.set(L / 2, 0, W / 2); root.add(f);
    const wall = [[0, 0, 0], [L, 0, -Math.PI / 2], [L, W, Math.PI], [0, W, Math.PI / 2]].map(([x, z, a], i) => { const q = new T3.Group(); q.position.set(x, 0, z); q.rotation.y = a; q.userData.wall = true; const m = plane(by['w' + i], sel); m.userData.wall = true; m.children.forEach(e => e.userData.wall = true); m.position.set(m.geometry.parameters.width / 2, H / 2, 0); q.add(m); root.add(q); return q; });
    for (const x of b.objs) {
      const o = x.o, q = furniture(x); q.position.set(x.b.u, x.b.y0, x.b.t);
      for (const [n, s] of Object.entries(x.faces)) { const m = plane(s, sel); m.userData.id = 'o:' + o.id; const e = .15; if (n === 'front') m.position.set(o.w / 2, o.h / 2, o.d + e); if (n === 'top') { m.rotation.x = -Math.PI / 2; m.position.set(o.w / 2, o.h + e, o.d / 2); } if (n === 'left') { m.rotation.y = -Math.PI / 2; m.position.set(-e, o.h / 2, o.d / 2); } if (n === 'right') { m.rotation.y = Math.PI / 2; m.position.set(o.w + e, o.h / 2, o.d / 2); } q.add(m); }
      wall[o.wall].add(q);
    }
    scene.add(root);
    const nk = k2 + '|' + [L, W, H]; D0 = b.D; if (nk !== key) { key = nk; fresh = true; } render();
  }
  // Отодвигает камеру ровно настолько, чтобы комната поместилась целиком
  function reset(D) {
    const c = new T3.Vector3(D.L / 2, D.H * .44, D.W / 2), dir = new T3.Vector3(.52, .62, .8).normalize(); ctl.target.copy(c); let lo = 20, hi = 6000;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; cam.position.copy(c).addScaledVector(dir, m); cam.lookAt(c); cam.updateMatrixWorld(); let fit = true; for (const x of [0, D.L]) for (const y of [0, D.H]) for (const z of [0, D.W]) { if (x && z && y) continue; const v = new T3.Vector3(x, y, z).project(cam); if (Math.abs(v.x) > .95 || Math.abs(v.y) > .95 || v.z > 1) fit = false; } fit ? hi = m : lo = m; }
    ctl.update();
  }
  function size() { const p = el.parentNode; if (!p || !p.clientWidth) return; const a = p.clientWidth / p.clientHeight; if (Math.abs(a - cam.aspect) > .01) fresh = true; r.setSize(p.clientWidth, p.clientHeight, false); cam.aspect = a; cam.fov = 42; cam.updateProjectionMatrix(); if (fresh && D0) { fresh = false; reset(D0); } render(); }
  let dn = null; el.addEventListener('pointerdown', e => dn = [e.clientX, e.clientY]);
  el.addEventListener('pointerup', e => { if (!dn || Math.hypot(e.clientX - dn[0], e.clientY - dn[1]) > 6 || !root) return; const q = el.getBoundingClientRect(), rc = new T3.Raycaster(); rc.setFromCamera(new T3.Vector2((e.clientX - q.left) / q.width * 2 - 1, 1 - (e.clientY - q.top) / q.height * 2), cam); const hit = rc.intersectObject(root, true).find(h => h.object.userData.id); if (hit) V.onPick(hit.object.userData.id); });
  return V = { el, update, size, render, onPick, reset };
}
g.Plan = { TYPES, SURF, newLay, dims, aabb, wallLen, lay, best, fitAll, align, build, count, pack, paint, draw2d, view3d, fmt, r1, setOnImg: f => onImg = f };
})(typeof window === 'undefined' ? globalThis : window);
