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
const score = r => { let mn = 30; for (const p of r.pieces) mn = Math.min(mn, p.bw, p.bh); return r.narrow * 1000 + (r.pieces.length - r.full) * 3 - mn; };
// Пол подбирается вместе со стенами: швы общие, поэтому смотрим на подрезки сразу везде
function fitFloor(room, p) {
  const P = room.plan, l = P.lays.floor, T = id => p.tiles.find(t => t.id === id), t = T(l.tile); if (!t) return;
  const b = build(room, p), S = Object.fromEntries(b.surfs.map(s => [s.id, s])), D = b.D, z = sizeOf(t, l), boxes = b.objs.filter(x => x.o.type === 'box' && T(x.o.lay.tile)), cur = { ...l, ox: 0, oy: 0 };
  if (z.tw * z.th * 9000 < D.L * D.W) return;
  const cost = (c, k) => {
    let v = score(lay(S.floor.rect, S.floor.holes, t, c, p.minCut)); if (!P.sync) return v;
    const E = lays(room, p, D, c); for (const i of k === 'ox' ? [0, 2] : [1, 3]) { const id = 'w' + i, w = E.l[id], q = T(w.tile); if (!q) continue; v += score(lay(S[id].rect, S[id].holes, q, w, p.minCut));
      for (const x of boxes) if (x.o.wall === i) { const m = x.b.u + x.o.w / 2; if (!seams(q, w, 'x', wallLen(D, i), .5).some(u => Math.abs(u - m) < .3)) v += 400; } }
    return v;
  };
  for (let pass = 0; pass < 2; pass++) for (const [k, size, tt] of [['ox', D.L, z.tw], ['oy', D.W, z.th]]) {
    const P1 = tt + z.j, c = [0, (size - tt) / 2, (size + z.j) / 2, size - tt]; for (let i = 1, st = Math.max(1, P1 / 40); i * st < P1; i++) c.push(i * st);
    for (const x of boxes) { const m = x.b.u + x.o.w / 2, i = x.o.wall; if ((i % 2 === 0) === (k === 'ox')) c.push((i === 0 || i === 1 ? m : size - m) + z.j / 2); }
    let bc = Infinity, bv = 0; for (const v0 of c) { const v = Math.round(mod(v0, P1) * 100) / 100, q = cost({ ...cur, [k]: v }, k); if (q < bc - 1e-6) { bc = q; bv = v; } } cur[k] = bv;
  }
  l.ox = cur.ox; l.oy = cur.oy;
}
// Общая высота рядов для всех стен с той же плиткой
function fitRows(room, p, id) {
  const P = room.plan, l = P.lays[id], t = p.tiles.find(x => x.id === l.tile); if (!t) return;
  const ids = SURF.filter(k => P.lays[k].tile === l.tile && P.lays[k].rot === l.rot), z = sizeOf(t, l), H = dims(room).H, c = [0, H - z.th, (H - z.th) / 2, (H + z.j) / 2]; for (let v = 1, st = Math.max(1, z.py / 40); v * st < z.py; v++) c.push(v * st);
  let bc = Infinity, bv = l.oy; for (const v0 of c) { const v = Math.round(mod(v0, z.py) * 100) / 100; ids.forEach(k => P.lays[k].oy = v); const q = build(room, p).surfs.filter(s => ids.includes(s.id)).reduce((a, s) => a + score(s.regions[0]), 0); if (q < bc - 1e-6) { bc = q; bv = v; } }
  ids.forEach(k => P.lays[k].oy = bv);
}
function fitSurf(room, p, id) {
  const P = room.plan; if (id === 'floor') return fitFloor(room, p); if (id[0] === 'w' && P.sync) return fitRows(room, p, id);
  const s = build(room, p).surfs.find(x => x.id === id); if (!s) return; const l = id[0] === 'w' ? P.lays[id] : P[id[0] === 'z' ? 'zones' : 'objects'].find(o => o.id === id.slice(2)).lay, t = p.tiles.find(x => x.id === l.tile); if (!t) return;
  const n = best(s.rect, s.holes, t, l, p.minCut); if (!s.fixX) l.ox = n.ox; if (!s.fixY) l.oy = n.oy;
}
function fitAll(room, p) {
  const P = room.plan, done = []; fitFloor(room, p);
  for (const k of SURF) { const l = P.lays[k], key = P.sync ? l.tile + l.rot : k; if (!done.includes(key)) { done.push(key); fitSurf(room, p, k); } }
  for (const o of P.objects) if (o.lay.tile) fitSurf(room, p, 'o:' + o.id); for (const z of P.zones) fitSurf(room, p, 'z:' + z.id);
}
function align(rect, tile, l, how) {
  const tw = l.rot ? tile.h : tile.w, th = l.rot ? tile.w : tile.h, j = tile.j / 10;
  const f = (s, t) => how === 'tile' ? r1(mod((s - t) / 2, t + j)) : how === 'joint' ? r1(mod((s + j) / 2, t + j)) : 0;
  return { ox: f(rect.w, tw), oy: f(rect.h, th) };
}

/* Стыковка швов. Линия шва = середина промежутка между плитками. */
const sizeOf = (t, l) => { const tw = l.rot ? t.h : t.w, th = l.rot ? t.w : t.h, j = t.j / 10; return { tw, th, j, px: tw + j, py: th + j }; };
const shiftAt = (l, z, v) => { const n = l.pat === 'half' ? 2 : l.pat === 'third' ? 3 : 1; return mod(Math.floor((v - l.oy) / z.py), n) / n * z.px; };
// Швы раскладки l вдоль оси ('x' на высоте at или 'y'), в пределах size
function seams(t, l, axis, size, at) {
  const z = sizeOf(t, l), p = axis === 'x' ? z.px : z.py, a = axis === 'x' ? l.ox + shiftAt(l, z, at) : l.oy, out = [];
  if (!(p > 1)) return out; for (let v = mod(a - z.j / 2, p); v < size - .5; v += p) if (v > .5) out.push(v); return out;
}
// Где швы пола подходят к стене i (в координатах этой стены)
function floorSeams(t, l, D, i) {
  if (i === 0) return seams(t, l, 'x', D.L, .5);
  if (i === 2) return seams(t, l, 'x', D.L, D.W - .5).map(v => D.L - v);
  const s = seams(t, l, 'y', D.W); return i === 1 ? s : s.map(v => D.W - v);
}
// Сдвиг стены, при котором больше всего швов продолжают швы пола
function follow(target, t, l, len) {
  const z = sizeOf(t, l), sh = shiftAt(l, z, .5); let b = { ox: l.ox, ok: 0, all: 0, dev: 0 };
  if (!target.length || !(z.px > 1)) return b; b.ok = -1;
  for (const v of target) {
    const ox = mod(v + z.j / 2 - sh, z.px), own = seams(t, { ...l, ox }, 'x', len, .5), few = target.length <= own.length ? target : own, many = few === own ? target : own;
    let ok = 0, dev = 0; for (const a of few) { const d = many.length ? Math.min(...many.map(q => Math.abs(q - a))) : 99; if (d <= .25) { ok++; dev += d; } }
    if (ok > b.ok || ok === b.ok && dev < b.dev - 1e-6) b = { ox, ok, all: few.length, dev };
  }
  if (b.ok < 0) b.ok = 0; return b;
}
// Фактические раскладки пола и стен с учётом стыковки швов
function lays(room, p, D, over) {
  const P = room.plan, T = id => p.tiles.find(t => t.id === id), out = { floor: over || P.lays.floor }, ft = T(out.floor.tile), m = {};
  SURF.forEach((id, i) => {
    let l = P.lays[id]; const t = T(l.tile);
    if (P.sync && t) {
      const first = SURF.map(k => P.lays[k]).find(k => k.tile === l.tile && k.rot === l.rot); l = { ...l, oy: first.oy };
      if (ft) { const f = follow(floorSeams(ft, out.floor, D, i), t, l, wallLen(D, i)); if (f.all) { l.ox = f.ox; m[id] = f; } }
    }
    out[id] = l;
  });
  return { l: out, m };
}

/* Душевой поддон: слив и уклон */
function drainOf(o) {
  const q = o.drain || {}, w = Math.min(q.w || 10, o.w), h = Math.min(q.h || 10, o.d);
  const c = (v, a, b) => Math.max(0, Math.min(v ?? (a - b) / 2, a - b)); return { x: c(q.x, o.w, w), y: c(q.y, o.d, h), w, h };
}
function fallOf(o) {
  const q = drainOf(o), gaps = { back: q.y, front: o.d - q.y - q.h, left: q.x, right: o.w - q.x - q.w }, env = o.fall !== 'one';
  const keys = o.drain?.kind === 'line' ? (q.w >= q.h ? ['back', 'front'] : ['left', 'right']) : Object.keys(gaps);
  const near = keys.reduce((a, b) => gaps[b] < gaps[a] ? b : a), opp = { back: 'front', front: 'back', left: 'right', right: 'left' }[near];
  const run = env ? Math.max(...Object.values(gaps)) : gaps[opp], drop = run * (o.slope ?? 2) / 100;
  // доля спуска от 0 (край) до 1 (слив)
  const f = (v, g) => g > .01 ? Math.max(0, v) / g : 1;
  const side = { back: (x, y) => f(y, gaps.back), front: (x, y) => f(o.d - y, gaps.front), left: x => f(x, gaps.left), right: x => f(o.w - x, gaps.right) };
  const at = env ? (x, y) => Math.min(1, ...Object.values(side).map(g => g(x, y))) : (x, y) => Math.min(1, side[opp](x, y));
  return { q, env, near, opp, gaps, drop, at, far: !env && gaps[near] > 10, lines: env ? [[0, 0, q.x, q.y], [o.w, 0, q.x + q.w, q.y], [0, o.d, q.x, q.y + q.h], [o.w, o.d, q.x + q.w, q.y + q.h]].filter(a => Math.hypot(a[2] - a[0], a[3] - a[1]) > 1) : [] };
}
const crosses = (a, x0, y0, x1, y1) => { let t0 = 0, t1 = 1; const dx = a[2] - a[0], dy = a[3] - a[1]; for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) { if (Math.abs(p) < 1e-9) { if (q < 0) return false; } else { const v = q / p; if (p < 0) t0 = Math.max(t0, v); else t1 = Math.min(t1, v); } } return t1 - t0 > .004; };

// Собирает все поверхности помещения
function build(room, p) {
  const D = dims(room), P = room.plan, tiles = Object.fromEntries(p.tiles.map(t => [t.id, t])), thr = p.minCut;
  const ok = D.L >= 30 && D.W >= 30 && D.H >= 30; if (!ok) return { ok, D, surfs: [], objs: [] };
  const objs = P.objects.map(o => { const b = aabb(o, D); return { o, b, t: touch(b, D) }; });
  const ops = [];
  room.openings.forEach((o, i) => { const w = r1((o.w || 0) * 100), h = r1((o.h || 0) * 100), len = wallLen(D, o.wall); if (!w || !h) return; for (let k = 0; k < Math.min(20, o.n || 0); k++) { const x = Math.max(0, Math.min((o.x ?? (len - w) / 2) + k * (w + 10), len - w)); ops.push({ i, wall: o.wall, x, y: Math.min(o.y || 0, Math.max(0, D.H - h)), w, h, win: (o.y || 0) > 0 }); } });
  const surfs = [], LS = lays(room, p, D);
  for (const id of ['floor', ...SURF]) {
    const wall = id !== 'floor', i = wall ? +id[1] : -1, w = wall ? wallLen(D, i) : D.L, h = wall ? D.H : D.W;
    const op = ops.filter(o => o.wall === i), foot = objs.filter(x => x.o.cut && x.t[id]).map(x => x.t[id]);
    const zones = P.zones.filter(z => z.surf === id).map(z => { const x = Math.max(0, Math.min(z.x, w)), y = Math.max(0, Math.min(z.y, h)); return { z, r: { x, y, w: Math.max(0, Math.min(z.w, w - x)), h: Math.max(0, Math.min(z.h, h - y)) } }; });
    const holes = [...op, ...foot], l = LS.l[id], rect = { x: 0, y: 0, w, h: wall && l.top ? Math.min(h, l.top) : h };
    const s = { id, name: wall ? 'Стена ' + (i + 1) : 'Пол', wall, w, h, ops: op, foot, objs: objs.filter(x => x.t[id]), regions: [], rect, holes: [...holes, ...zones.map(z => z.r)], match: LS.m[id], fixX: !!LS.m[id], sharedY: wall && P.sync };
    if (tiles[l.tile]) s.regions.push(lay(rect, s.holes, tiles[l.tile], l, thr));
    zones.forEach((z, n) => { if (!tiles[z.z.lay.tile]) return; const hz = [...holes, ...zones.slice(n + 1).map(q => q.r)], reg = lay(z.r, hz, tiles[z.z.lay.tile], z.z.lay, thr); reg.zone = z.z.id; s.regions.push(reg); surfs.push({ id: 'z:' + z.z.id, view: true, name: z.z.name, wall, w: z.r.w, h: z.r.h, dx: z.r.x, dy: z.r.y, ops: [], foot: [], objs: [], regions: [reg], rect: z.r, holes: hz }); });
    surfs.push(s);
  }
  for (const x of objs) {
    const { o, b } = x, t = tiles[o.lay.tile]; x.faces = {}; if (!t) continue;
    const len = wallLen(D, o.wall), skip = { left: b.u < .5, right: b.u + o.w > len - .5, top: b.y1 > D.H - .5 };
    const list = (FACES[o.type] || ['front', 'left', 'right', 'top']).filter(f => !skip[f]), main = o.type === 'tray' ? 'top' : 'front';
    const L = objLay(o, b, t, LS.l['w' + o.wall], P.sync), mr = { x: 0, y: 0, w: o.w, h: main === 'top' ? o.d : o.h }, fall = o.type === 'tray' ? fallOf(o) : null;
    const mh = fall ? [fall.q] : [], M = lay(mr, mh, t, L.l, thr); if (fall) for (const q of M.pieces) if (fall.lines.some(a => crosses(a, q.bx + .3, q.by + .3, q.bx + q.bw - .3, q.by + q.bh - .3))) { q.diag = true; if (q.full) { q.full = false; M.full--; } }
    for (const f of list) {
      const w = f === 'front' || f === 'top' ? o.w : o.d, h = f === 'top' ? o.d : o.h, rect = { x: 0, y: 0, w, h }, z = sizeOf(t, L.l);
      // Швы главной грани переходят на соседние
      let l = L.l; if (f !== main) { if (main === 'top') l = f === 'front' ? { ...L.l, oy: 0 } : { ...L.l, pat: 'grid', rot: !L.l.rot, oy: 0, ox: f === 'left' ? L.l.oy : w - L.l.oy - z.th }; else if (f === 'top') l = { ...L.l, pat: 'grid', oy: best(rect, [], t, { ...L.l, pat: 'grid' }, thr, true).oy }; else l = { ...L.l, ox: best(rect, [], t, L.l, thr, true).ox }; }
      const reg = f === main ? M : lay(rect, [], t, l, thr);
      const s = { id: f === main ? 'o:' + o.id : 'f:' + o.id + ':' + f, face: f, side: f !== main, name: o.name + (f === main ? '' : ', ' + FNAME[f]), wall: f !== 'top', w, h, ops: [], foot: [], objs: [], regions: [reg], rect, holes: f === main ? mh : [], fixX: L.fixX, fixY: L.fixY, center: L.center, fall: f === main ? fall : null };
      surfs.push(s); x.faces[f] = s;
    }
  }
  const order = s => s.id === 'floor' ? 0 : s.id[0] === 'w' ? 1 : s.id[0] === 'o' ? 2 : 3;
  return { ok, D, surfs: surfs.sort((a, b) => order(a) - order(b)), objs, ops };
}

// Раскладка предмета: у инсталляции шов всегда по центру, ряды продолжают ряды стены
function objLay(o, b, t, wl, sync) {
  const l = { ...o.lay }, z = sizeOf(t, l), out = { l, fixX: false, fixY: false, center: o.type === 'box' };
  if (o.type === 'tray') return out;
  const same = sync && wl && wl.tile === l.tile && wl.rot === l.rot;
  if (same) { l.oy = wl.oy - b.y0; out.fixY = true; }
  if (out.center) { l.pat = 'grid'; l.ox = mod((o.w + z.j) / 2, z.px); out.fixX = true; } else if (same) { l.ox = wl.ox - b.u; out.fixX = true; }
  return out;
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
  if (s.fall) {
    const F = s.fall, g = s.regions[0], q = F.q; c.lineCap = 'round';
    if (g) { c.strokeStyle = g.tile.grout; c.lineWidth = Math.max(seam, g.j * k) * 1.25; for (const a of F.lines) { c.beginPath(); c.moveTo(X(a[0]), Y(a[1], 0)); c.lineTo(X(a[2]), Y(a[3], 0)); c.stroke(); } }
    c.fillStyle = '#7f8a8e'; c.fillRect(X(q.x), Y(q.y, 0), q.w * k, q.h * k); c.strokeStyle = '#3f484b'; c.lineWidth = Math.max(1, .5 * k); c.strokeRect(X(q.x), Y(q.y, 0), q.w * k, q.h * k);
    const long = q.w >= q.h, n = Math.max(3, Math.round(Math.max(q.w, q.h) / 2.5)); c.strokeStyle = '#2f3739'; c.lineWidth = Math.max(1, .35 * k); for (let i = 1; i < n; i++) { c.beginPath(); if (long) { c.moveTo(X(q.x + q.w * i / n), Y(q.y + q.h * .2, 0)); c.lineTo(X(q.x + q.w * i / n), Y(q.y + q.h * .8, 0)); } else { c.moveTo(X(q.x + q.w * .2), Y(q.y + q.h * i / n, 0)); c.lineTo(X(q.x + q.w * .8), Y(q.y + q.h * i / n, 0)); } c.stroke(); }
    if (o.text) for (const e of F.env ? ['back', 'front', 'left', 'right'] : [F.opp]) { // стрелки: куда течёт вода
      const gp = F.gaps[e]; if (gp * k < 34) continue; const mx = q.x + q.w / 2, my = q.y + q.h / 2, v = { back: [mx, gp * .3, mx, gp * .8], front: [mx, s.h - gp * .3, mx, s.h - gp * .8], left: [gp * .3, my, gp * .8, my], right: [s.w - gp * .3, my, s.w - gp * .8, my] }[e], [x1, y1, x2, y2] = v.map(n => n * k), an = Math.atan2(y2 - y1, x2 - x1);
      for (const [col, lw] of [['#fff', 6], ['#17683f', 3]]) { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); for (const d of [2.5, -2.5]) { c.moveTo(x2, y2); c.lineTo(x2 + 9 * Math.cos(an + d), y2 + 9 * Math.sin(an + d)); } c.stroke(); }
    }
  }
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
function draw2d(cv, s, W, maxH, dpr, active, vw = { z: 1, x: 0, y: 0 }) {
  const pad = 26, k0 = Math.min((W - pad * 2) / s.w, (maxH - pad * 2) / s.h), H = Math.ceil(s.h * k0 + pad * 2), k = k0 * vw.z, w = s.w * k, h = s.h * k, hold = (v, size, box, base) => size <= box ? base : Math.max(box - size - pad, Math.min(pad, v));
  // при увеличении не даём схеме уехать за край
  const ox = hold((W - s.w * k0) / 2 + vw.x, w, W - pad * 2, (W - w) / 2), oy = hold(pad + vw.y, h, H - pad * 2, (H - h) / 2); vw.x = ox - (W - s.w * k0) / 2; vw.y = oy - pad;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px'; const c = cv.getContext('2d'); c.lineJoin = 'round';
  c.scale(dpr, dpr); c.fillStyle = '#f3f5f0'; c.fillRect(0, 0, W, H);
  c.save(); c.translate(ox, oy); c.beginPath(); c.rect(0, 0, w, h); c.clip(); paint(c, s, k, { text: true });
  const boxes = [];
  if (!s.view) for (const x of s.objs) {
    const r = x.t[s.id], y = s.wall ? s.h - r.y - r.h : r.y, on = active === x.o.id;
    c.fillStyle = on ? 'rgba(255,106,36,.25)' : 'rgba(13,43,30,.16)'; c.fillRect(r.x * k, y * k, r.w * k, r.h * k);
    c.strokeStyle = on ? '#ff6a24' : '#0d2b1e'; c.lineWidth = 2; c.strokeRect(r.x * k + 1, y * k + 1, r.w * k - 2, r.h * k - 2);
    c.font = '700 12px Manrope, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.save(); c.beginPath(); c.rect(r.x * k, y * k, r.w * k, r.h * k); c.clip(); c.lineWidth = 4; c.strokeStyle = '#fff'; c.fillStyle = '#0d2b1e'; const ls = x.o.name.split(' '), fs = Math.max(8, Math.min(12, 12 * (r.w * k - 6) / Math.max(...ls.map(l => c.measureText(l).width)), (r.h * k - 4) / ls.length)); c.font = `700 ${fs}px Manrope, sans-serif`;
    if (r.h * k >= 11) ls.forEach((l, n) => { const q = [(r.x + r.w / 2) * k, (y + r.h / 2) * k + (n - (ls.length - 1) / 2) * fs * 1.1]; c.strokeText(l, ...q); c.fillText(l, ...q); }); c.restore();
    boxes.push({ id: x.o.id, x: r.x, y, w: r.w, h: r.h });
  }
  if (s.fall) { const q = s.fall.q; boxes.push({ id: 'drain', ...q }); }
  c.restore(); c.strokeStyle = '#0d2b1e'; c.lineWidth = 1.5; c.strokeRect(ox, oy, w, h);
  c.fillStyle = '#10201a'; c.font = '700 13px Manrope, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const side = (t, b, l, r) => { c.fillText(t, ox + w / 2, oy - pad / 2); c.fillText(b, ox + w / 2, oy + pad / 2 + h); for (const [x, q] of [[l, ox - 13], [r, ox + w + 13]]) { c.save(); c.translate(q, oy + h / 2); c.rotate(-Math.PI / 2); c.fillText(x, 0, 0); c.restore(); } };
  s.id === 'floor' ? side(`Стена 1, ${fmt(s.w)} см`, 'Стена 3', 'Стена 4', `Стена 2, ${fmt(s.h)} см`) : s.fall ? side(`У стены, ${fmt(s.w)} см`, 'Со стороны входа', `${fmt(s.h)} см`, '') : side(`${fmt(s.w)} см`, '', `${fmt(s.h)} см`, '');
  return { k, ox, oy, boxes, W, H };
}

/* ── 3D ── */
let V = null;
function view3d(T3, onPick, onMove) {
  if (V) { if (onPick) { V.onPick = onPick; V.onMove = onMove; } return V; }
  const r = new T3.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); r.setClearColor('#e3e8dd');
  const scene = new T3.Scene(), cam = new T3.PerspectiveCamera(48, 1, 5, 8000);
  // Камера: th и ph углы, R расстояние, F расстояние, при котором комната видна целиком
  const C0 = { th: Math.atan2(.52, .8), ph: 1.0 }, eye = { ...C0, R: 600, F: 600, c: new T3.Vector3() };
  scene.add(new T3.AmbientLight('#ffffff', 2.1)); const sun = new T3.DirectionalLight('#ffffff', 1.5); sun.position.set(.45, 1, .7); scene.add(sun);
  let root = null, key = '', D0 = null, fresh = true, B0 = null, act = null, walls = [], groups = {}; const el = r.domElement; el.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
  const render = () => {
    // Предметы у стен, которые повёрнуты к нам спиной, делаем прозрачными, чтобы не закрывали плитку
    if (root) for (const q of root.children) if (q.userData.wall) { const n = new T3.Vector3(0, 0, 1).applyAxisAngle(new T3.Vector3(0, 1, 0), q.rotation.y), back = cam.position.clone().sub(q.position).dot(n) < 0; if (q.userData.back !== back) { q.userData.back = back; q.traverse(m => { const a = m.material; if (!a || m.userData.wall) return; a.userData.op ??= a.opacity; a.opacity = back ? m.userData.id === 'o:' + act ? .85 : .22 : a.userData.op; a.transparent = a.opacity < 1; a.depthWrite = !back; a.needsUpdate = true; }); } }
    r.render(scene, cam);
  };
  const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
  function look() {
    eye.ph = clampN(eye.ph, .18, 1.52); eye.R = clampN(eye.R, eye.F * .22, eye.F * 1.8);
    if (D0) { eye.c.x = clampN(eye.c.x, 0, D0.L); eye.c.y = clampN(eye.c.y, 0, D0.H); eye.c.z = clampN(eye.c.z, 0, D0.W); }
    const q = Math.sin(eye.ph) * eye.R; cam.position.set(eye.c.x + q * Math.sin(eye.th), eye.c.y + Math.cos(eye.ph) * eye.R, eye.c.z + q * Math.cos(eye.th)); cam.lookAt(eye.c); cam.updateMatrixWorld(); render();
  }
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
    else if (o.type === 'tray') { const D = x.faces.top ? Math.min(x.faces.top.fall.drop, Math.max(0, h - .5)) : 0; if (h - D > .3) B(w, h - D - .25, d, 0, 0, 0, col); if (!x.faces.top) B(w * .9, .4, d * .9, w * .05, h, d * .05, '#e6ebea'); if (!x.faces.top) { const q = drainOf(o); B(q.w, .8, q.h, q.x, h, q.y, '#7d888c'); } }
    else { B(w, h, d, 0, 0, 0, col); if (o.type === 'box' && h > 60) B(24, 16, 1, w / 2 - 12, Math.min(h - 20, 98), d, '#f7f8f6'); }
    return G;
  }
  function update(b, sel, k2, a2) {
    B0 = b; act = a2; groups = {};
    if (root) { scene.remove(root); root.traverse(m => { m.geometry?.dispose(); if (m.material) { m.material.map?.dispose(); m.material.dispose(); } }); }
    root = new T3.Group(); const { L, W, H } = b.D, by = Object.fromEntries(b.surfs.map(s => [s.id, s]));
    const f = plane(by.floor, sel); f.rotation.x = -Math.PI / 2; f.position.set(L / 2, 0, W / 2); root.add(f);
    const wall = [[0, 0, 0], [L, 0, -Math.PI / 2], [L, W, Math.PI], [0, W, Math.PI / 2]].map(([x, z, a], i) => { const q = new T3.Group(); q.position.set(x, 0, z); q.rotation.y = a; q.userData.wall = true; const m = plane(by['w' + i], sel); m.userData.wall = true; m.children.forEach(e => e.userData.wall = true); m.position.set(m.geometry.parameters.width / 2, H / 2, 0); q.add(m); root.add(q); return q; }); walls = wall;
    for (const x of b.objs) {
      const o = x.o, q = furniture(x); q.position.set(x.b.u, x.b.y0, x.b.t);
      for (const [n, s] of Object.entries(x.faces)) { const m = plane(s, sel); m.userData.id = 'o:' + o.id; const e = .15; if (n === 'front') m.position.set(o.w / 2, o.h / 2, o.d + e); if (n === 'top' && s.fall) { const D = Math.min(s.fall.drop, Math.max(0, o.h - .5)), ge = new T3.PlaneGeometry(o.w, o.d, 48, 48), a = ge.attributes.position; for (let i = 0; i < a.count; i++) a.setZ(i, -D * s.fall.at(a.getX(i) + o.w / 2, o.d / 2 - a.getY(i))); ge.computeVertexNormals(); m.geometry.dispose(); m.geometry = ge; } if (n === 'top') { m.rotation.x = -Math.PI / 2; m.position.set(o.w / 2, o.h + e, o.d / 2); } if (n === 'left') { m.rotation.y = -Math.PI / 2; m.position.set(-e, o.h / 2, o.d / 2); } if (n === 'right') { m.rotation.y = Math.PI / 2; m.position.set(o.w + e, o.h / 2, o.d / 2); } q.add(m); }
      if (act === o.id) { const e = new T3.LineSegments(new T3.EdgesGeometry(new T3.BoxGeometry(o.w + 1, o.h + 1, o.d + 1)), new T3.LineBasicMaterial({ color: '#ff6a24' })); e.position.set(o.w / 2, o.h / 2, o.d / 2); e.userData.wall = true; q.add(e); }
      groups[o.id] = q; wall[o.wall].add(q);
    }
    scene.add(root);
    const nk = k2 + '|' + [L, W, H]; D0 = b.D; if (nk !== key) { key = nk; fresh = true; } render();
  }
  // Расстояние, с которого комната помещается целиком под исходным углом
  function fitR(D) {
    const c = new T3.Vector3(D.L / 2, D.H * .44, D.W / 2), q = Math.sin(C0.ph), dir = new T3.Vector3(q * Math.sin(C0.th), Math.cos(C0.ph), q * Math.cos(C0.th)); let lo = 20, hi = 6000;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; cam.position.copy(c).addScaledVector(dir, m); cam.lookAt(c); cam.updateMatrixWorld(); let fit = true; for (const x of [0, D.L]) for (const y of [0, D.H]) for (const z of [0, D.W]) { if (x && z && y) continue; const v = new T3.Vector3(x, y, z).project(cam); if (Math.abs(v.x) > .95 || Math.abs(v.y) > .95 || v.z > 1) fit = false; } fit ? hi = m : lo = m; }
    return hi;
  }
  function reset() { if (!D0) return; Object.assign(eye, C0); eye.F = eye.R = fitR(D0); eye.c.set(D0.L / 2, D0.H * .44, D0.W / 2); look(); }
  function zoom(f) { eye.R *= f; look(); }
  function size() {
    const p = el.parentNode; if (!p || !p.clientWidth) return; const w = p.clientWidth, h = p.clientHeight;
    if (w !== size.w || h !== size.h) { size.w = w; size.h = h; r.setSize(w, h, false); cam.aspect = w / h; cam.fov = 42; cam.updateProjectionMatrix(); if (D0 && !fresh) { const f = fitR(D0); eye.R *= f / eye.F; eye.F = f; } } // размер окна сменился: ракурс сохраняем
    if (fresh && D0) { fresh = false; reset(); } else look();
  }
  /* Жесты. Один палец на предмете двигает его, мимо предмета крутит комнату, два пальца меняют масштаб и сдвигают вид */
  const rc = new T3.Raycaster(), aim = e => { const q = el.getBoundingClientRect(); rc.setFromCamera(new T3.Vector2((e.clientX - q.left) / q.width * 2 - 1, 1 - (e.clientY - q.top) / q.height * 2), cam); };
  const backOf = o => { while (o) { if (o.userData.back !== undefined && o.userData.wall) return o.userData.back; o = o.parent; } return false; };
  const pick = e => { aim(e); const h = rc.intersectObject(root, true).filter(h => h.object.userData.id), isO = x => x.object.userData.id[0] === 'o', mine = act && h.find(x => x.object.userData.id === 'o:' + act), solid = h.find(x => !isO(x) || !backOf(x.object.parent)), ghost = h.find(isO); if (mine && backOf(mine.object.parent)) return { h: mine }; if (solid && isO(solid)) return { h: solid }; return ghost ? { h: ghost, ghost: true } : { h: solid }; };
  const planeHit = (n, p) => { const d = rc.ray.direction.dot(n); if (Math.abs(d) < 1e-4) return null; const t = p.clone().sub(rc.ray.origin).dot(n) / d; return t > 0 ? rc.ray.origin.clone().addScaledVector(rc.ray.direction, t) : null; };
  const toWall = (v, i, D) => i === 0 ? [v.x, v.z] : i === 1 ? [v.z, D.L - v.x] : i === 2 ? [D.L - v.x, D.W - v.z] : [D.W - v.z, v.x];
  const snap = (v, mx) => { mx = Math.max(0, mx); v = clampN(v, 0, mx); return v < 4 ? 0 : v > mx - 4 ? r1(mx) : Math.round(v); };
  const place = o => { const b = aabb(o, B0.D), q = groups[o.id]; if (!q) return; walls[o.wall].add(q); q.position.set(b.u, b.y0, b.t); walls.forEach(w => w.userData.back = undefined); render(); };
  const pts = new Map(); let st = null; // st: что делает текущий жест
  const two = () => { const [a, b] = [...pts.values()]; return { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  function undo() { if (st?.kind === 'obj' && st.mv) { Object.assign(st.o, st.was); place(st.o); } }
  el.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); el.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('pointerdown', e => {
    if (e.isPrimary) pts.clear(); // новый жест: забываем пальцы, чей отрыв телефон не сообщил
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { el.setPointerCapture(e.pointerId); } catch { /* палец уже поднят */ }
    if (pts.size === 2) { undo(); st = { kind: 'zoom', p: two() }; return; } if (pts.size > 2 || !root) return;
    const q = pick(e), h = q.h; st = { kind: 'turn', x: e.clientX, y: e.clientY, mv: false, hit: h?.object.userData.id };
    if (e.button === 2 || !h || q.ghost || h.object.userData.id[0] !== 'o') return;
    const x = B0.objs.find(k => 'o:' + k.o.id === h.object.userData.id); if (!x) return; const b = x.b, o = x.o;
    Object.assign(st, { kind: 'obj', o, was: { wall: o.wall, off: o.off, dist: o.dist, elev: o.elev }, hang: o.elev > 25, py: h.point.y, dx: (b.x0 + b.x1) / 2 - h.point.x, dz: (b.z0 + b.z1) / 2 - h.point.z, dy: b.y0 - h.point.y, du: b.u - toWall(h.point, o.wall, B0.D)[0] });
  });
  el.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p || !st) return; const mx = e.clientX - p.x, my = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (st.kind === 'zoom') {
      if (pts.size < 2) return; const n = two(), o = st.p, u = eye.R * .0021 * (420 / Math.max(200, el.clientHeight)); eye.R *= o.d / n.d;
      const right = new T3.Vector3(1, 0, 0).applyQuaternion(cam.quaternion), up = new T3.Vector3(0, 1, 0).applyQuaternion(cam.quaternion); eye.c.addScaledVector(right, -(n.x - o.x) * u).addScaledVector(up, (n.y - o.y) * u); st.p = n; return look();
    }
    if (!st.mv && Math.hypot(e.clientX - st.x, e.clientY - st.y) < 7) return;
    if (st.kind === 'turn') { st.mv = true; eye.th -= mx * .0085; eye.ph -= my * .0085; return look(); }
    if (!st.mv) { st.mv = true; act = st.o.id; } aim(e); const D = B0.D, o = st.o;
    if (st.hang) { // висит на стене: ведём по той стене, на которую показывает палец
      let bw = -1, bp = null, bd = Infinity; walls.forEach((q, i) => { const n = new T3.Vector3(0, 0, 1).applyAxisAngle(new T3.Vector3(0, 1, 0), q.rotation.y); if (cam.position.clone().sub(q.position).dot(n) < 0 && i !== o.wall) return; const a = planeHit(n, q.position); if (!a) return; const [u] = toWall(a, i, D), len = wallLen(D, i), out = Math.max(0, -u, u - len) + Math.max(0, -a.y, a.y - D.H) + (i === o.wall ? 0 : 4); if (out < bd) { bd = out; bw = i; bp = a; } });
      if (bw < 0) return; if (bw !== o.wall) st.du = -o.w / 2; o.wall = bw; o.off = snap(toWall(bp, bw, D)[0] + st.du, wallLen(D, bw) - o.w); o.elev = snap(bp.y + st.dy, D.H - o.h);
    } else {
      const a = planeHit(new T3.Vector3(0, 1, 0), new T3.Vector3(0, st.py, 0)); if (!a) return; const c = { x: a.x + st.dx, z: a.z + st.dz }, gap = i => toWall(c, i, D)[1]; let w = o.wall; for (let i = 0; i < 4; i++) if (gap(i) < gap(w) - 12 && gap(i) < o.d / 2 + 12) w = i;
      const [u, v] = toWall(c, w, D); o.wall = w; o.off = snap(u - o.w / 2, wallLen(D, w) - o.w); o.dist = snap(v - o.d / 2, (w % 2 ? D.L : D.W) - o.d);
    }
    place(o);
  });
  const end = e => {
    if (!pts.delete(e.pointerId)) return; const s = st; if (s?.kind === 'zoom') { if (!pts.size) st = null; return; } st = null; if (!s) return;
    if (s.kind === 'obj' && s.mv) return V.onMove(s.o.id); if (!s.mv && e.type === 'pointerup' && s.hit) V.onPick(s.hit);
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clampN(e.deltaY, -60, 60) * .004)); }, { passive: false });
  return V = { el, update, size, render, onPick, onMove, reset, zoom, cam, get groups() { return groups; } };
}
g.Plan = { TYPES, SURF, newLay, dims, aabb, wallLen, lay, best, fitAll, fitSurf, drainOf, fallOf, seams, floorSeams, align, build, count, pack, paint, draw2d, view3d, fmt, r1, setOnImg: f => onImg = f };
})(typeof window === 'undefined' ? globalThis : window);
