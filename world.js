// The hill and everything on it.
import * as T from 'three';
import { baseHeight, LENGTH, rng, WALL_A, WALL_B } from './sim.js';
import { tex } from './paint.js';
import { mat } from './material.js';
import { photo } from './photo.js';
import { firGeometry, oakGeometry, tuftGeometry, treeMaterials } from './trees.js';
import { crowdModels, makeStretcher } from './people.js';
import { prop } from './props.js';

export const FOG = 0xaeb6ba; // the haze at the horizon of the sky photo

// A box whose picture is sized in metres, so stone and wood keep their real scale however big the box is
const boxes = new Map();
function box(sx, sy, sz, tile) {
  const key = [sx, sy, sz, tile].join();
  if (boxes.has(key)) return boxes.get(key);
  const g = new T.BoxGeometry(sx, sy, sz), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    uv.setXY(i, (ax > 0.5 ? z : x) / tile, (ay > 0.5 ? z : y) / tile);
  }
  boxes.set(key, g);
  return g;
}
const lazy = {};
const M = (n) => (lazy[n] ??= {
  ground: () => mat({ ...photo('leafy_grass', 3.2), dirt: photo('brown_mud_02', 1), vertexColors: true, normalScale: new T.Vector2(1.4, 1.4) }),
  wall: () => mat({ ...photo('stacked_stone_wall', 1.2), side: T.DoubleSide, normalScale: new T.Vector2(1.6, 1.6) }),
  wood: () => mat({ ...photo('weathered_planks', 1), side: T.DoubleSide }), beam: () => mat({ ...photo('weathered_planks', 1) }),
  rock: () => mat({ ...photo('rock_boulder_dry', 1.5), normalScale: new T.Vector2(1.5, 1.5) }),
  hay: () => mat({ ...photo('thatch_roof_angled', 1.2), color: 0xffe2a8 }), hayEnd: () => mat({ ...photo('thatch_roof_angled', 0.6), color: 0xf0d090 }),
  mud: () => mat({ ...photo('brown_mud', 1), alphaMap: tex('puddleMask'), alphaTest: 0.5, roughness: 0.25, polygonOffset: true, polygonOffsetFactor: -2 }),
  house: () => mat({ ...photo('plastered_stone_wall', 1) }), slate: () => mat({ ...photo('roof_slates_02', 2.5), side: T.DoubleSide }), stone: () => mat({ ...photo('castle_wall_slates', 1) }),
  glass: () => mat({ color: 0x10141a, roughness: 0.08, envMapIntensity: 1.5 }), door: () => mat({ ...photo('weathered_planks', 0.6), color: 0x8a5a44 }),
  rind: () => { const m = mat({ map: tex('rindReal'), normalMap: tex('rindBump'), roughness: 0.62, normalScale: new T.Vector2(1.2, 1.2) }); m.map.repeat.set(2, 1); m.normalMap.repeat.set(2, 1); return m; },
  wallBanner: () => mat({ map: tex('wallBanner'), side: T.DoubleSide }), firstAid: () => mat({ map: tex('firstAid'), side: T.DoubleSide }),
  banner: () => mat({ map: tex('banner'), side: T.DoubleSide }), rust: () => mat({ color: 0x8a2a1c, side: T.DoubleSide }), cream: () => mat({ color: 0xb8ac94, roughness: 0.7 }), dark: () => mat({ color: 0x24222a, roughness: 0.7 }), violet: () => mat({ color: 0x4a5078, side: T.DoubleSide }),
}[n]());

export function makeWorld(course) {
  const g = new T.Group(), r = rng(course.seed + 9), h = (x, d) => baseHeight(course, x, d), owned = [], inst = [];
  const own = (x) => { owned.push(x); return x; };
  const add = (geo, m, x, y, d, cast = true) => { const q = new T.Mesh(geo, M(m)); q.position.set(x, y, -d); q.castShadow = cast; q.receiveShadow = true; g.add(q); return q; };
  const TILE = { house: 3, stone: 2.5, beam: 1.5, door: 1.5 };
  const block = (m, sx, sy, sz, x, y, d) => add(box(sx, sy, sz, TILE[m] ?? 1), m, x, y, d);
  // Many copies of one thing. Cut into 80 m stretches of hill, so whatever is behind you, out of view
  // or too far off isn't drawn at all, and only the stretches near you cast shadows.
  const chunks = [];
  const instanced = (geo, m, list, shadow, range = Infinity, whole = false) => {
    const o = new T.Object3D(), by = new Map();
    for (const a of list) { const k = whole ? 0 : Math.floor(a.d / 80); if (!by.has(k)) by.set(k, []); by.get(k).push(a); }
    let first;
    for (const part of by.values()) {
      const q = new T.InstancedMesh(geo, m, part.length);
      part.forEach((a, i) => { o.position.set(a.x, a.y, -a.d); o.rotation.y = a.ry; o.scale.setScalar(a.k); o.updateMatrix(); q.setMatrixAt(i, o.matrix); });
      q.receiveShadow = true; q.castShadow = !!shadow;
      if (whole) q.frustumCulled = false; else { q.computeBoundingSphere(); chunks.push({ q, d0: Math.min(...part.map((a) => a.d)), d1: Math.max(...part.map((a) => a.d)), range, shadow: !!shadow }); }
      inst.push(q); g.add(q); first ??= q;
    }
    return first;
  };
  // a scanned prop (several parts), one at a time or many at once
  const place = (name, x, y, d, ry = 0, k = 1) => { for (const p of prop(name)) { const q = new T.Mesh(p.geo, p.mat); q.position.set(x, y, -d); q.rotation.y = ry; q.scale.setScalar(k); q.castShadow = q.receiveShadow = true; g.add(q); } };
  const scatter = (name, list, shadow = true) => { for (const p of prop(name)) instanced(p.geo, p.mat, list, shadow, 220); };
  const quads = (V, UV, m) => {
    const geo = own(new T.BufferGeometry());
    geo.setAttribute('position', new T.Float32BufferAttribute(V, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(UV, 2)); geo.computeVertexNormals();
    return add(geo, m, 0, 0, 0);
  };
  const pushQuad = (V, UV, a, b, c, d, u0, u1, v0, v1) => { V.push(...a, ...b, ...c, ...a, ...c, ...d); UV.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); };

  // Hill
  const pos = [], uv = [], col = [], worn = [], idx = [], X = 46, S = 2, cols = X + 1, rows = (LENGTH + 100) / S;
  for (let j = 0; j <= rows; j++) for (let i = 0; i < cols; i++) {
    const x = -X + i * S, d = -24 + j * S, ax = Math.abs(x);
    pos.push(x, h(x, d), -d); uv.push(x / 7, d / 7);
    worn.push(Math.max(0, 0.62 - Math.abs(x - 3 * Math.sin(d * 0.045 + course.p1)) * 0.07) + (r() - 0.5) * 0.34);
    const k = (0.82 + r() * 0.3) * (ax > 18 ? 0.8 : 1) * (Math.abs(ax - 12.4) < 1.2 ? 0.66 : 1); // baked shade under the walls
    col.push(k, k, k * 1.02);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols - 1; i++) { const a = j * cols + i, b = a + cols; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const hill = own(new T.BufferGeometry());
  hill.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); hill.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  hill.setAttribute('color', new T.Float32BufferAttribute(col, 3)); hill.setAttribute('worn', new T.Float32BufferAttribute(worn, 1));
  hill.setIndex(idx); hill.computeVertexNormals();
  add(hill, 'ground', 0, 0, 0, false);

  // Obstacles
  const mudGeo = own(new T.PlaneGeometry(2, 2, 4, 4)); mudGeo.rotateX(-Math.PI / 2);
  for (const i of course.items) {
    const y = h(i.x, i.d);
    if (i.type === 'ramp') {
      const V = [], UV = [], w = i.w, p = (dx, dd, up) => [i.x + dx, h(i.x + dx, i.d + dd) + up, -(i.d + dd)];
      for (let k = 0; k < 4; k++) { const a = (k / 4) * i.len, b = ((k + 1) / 4) * i.len, ha = (k / 4) * i.h, hb = ((k + 1) / 4) * i.h; pushQuad(V, UV, p(-w, a, ha + 0.04), p(w, a, ha + 0.04), p(w, b, hb), p(-w, b, hb), 0, 2, k / 4, (k + 1) / 4); }
      quads(V, UV, 'wood');
      for (const sx of [-w + 0.12, 0, w - 0.12]) { block('beam', 0.16, i.h + 0.5, 0.16, i.x + sx, h(i.x + sx, i.d + i.len) + i.h / 2 - 0.2, i.d + i.len - 0.12); }
      for (const sx of [-w, w]) {
        const fy = h(i.x + sx, i.d + 4); block('beam', 0.09, 3, 0.09, i.x + sx, fy + 1.5, i.d + 4);
        const F = [], FU = [], z = -(i.d + 4), a = [i.x + sx, fy + 2.95, z], b = [i.x + sx, fy + 2.2, z], c = [i.x + sx + 1.1, fy + 2.5, z + 0.15]; F.push(...a, ...b, ...c); FU.push(0, 1, 0, 0, 1, 0.5); quads(F, FU, 'rust');
      }
    } else if (i.type === 'mud') {
      const m = add(mudGeo, 'mud', i.x, 0, i.d, false), q = (m.geometry = own(mudGeo.clone())).attributes.position; m.scale.setScalar(1);
      for (let k = 0; k < q.count; k++) { const x = q.getX(k) * i.r * 1.15, z = q.getZ(k) * i.r * 1.15; q.setXYZ(k, x, h(i.x + x, i.d - z) + 0.09, z); }
      m.geometry.computeVertexNormals();
    } else if (i.type === 'rock') place('gray_big_rock', i.x, y, i.d, r() * 6, 0.9 + r() * 0.25);
    else place('hay_bale', i.x, y, i.d, (r() - 0.5) * 1.6);
  }

  // Dry-stone walls
  for (const sd of [-1, 1]) {
    const V = [], UV = [], a = sd * 12.05, b = sd * 12.75;
    for (let d = -20; d < LENGTH + 40; d += 3) {
      const e = d + 3, t0 = 0.95 + 0.12 * Math.sin(d * 1.7), t1 = 0.95 + 0.12 * Math.sin(e * 1.7), p = (x, dd, up) => [x, h(x, dd) + up, -dd], u0 = d / 3, u1 = e / 3;
      pushQuad(V, UV, p(a, d, -0.2), p(a, e, -0.2), p(a, e, t1), p(a, d, t0), u0, u1, 0, 0.42);
      pushQuad(V, UV, p(a, d, t0), p(a, e, t1), p(b, e, t1), p(b, d, t0), u0, u1, 0.42, 0.62);
      if (sd) pushQuad(V, UV, p(b, d, -0.2), p(b, e, -0.2), p(b, e, t1), p(b, d, t0), u0, u1, 0, 0.42);
    }
    quads(V, UV, 'wall');
  }

  // Trees: firs and broadleaf trees, a few shapes each, built from photographed twigs and leaves
  const TM = treeMaterials(mat), KINDS = [...[1, 2, 3].map((s) => ({ ...firGeometry(s * 7), leafM: TM.fir })), ...[1, 2, 3].map((s) => ({ ...oakGeometry(s * 11), leafM: TM.oak }))];
  const lists = KINDS.map(() => []);
  for (let d = -20; d < LENGTH + 70; d += 3.6) for (const sd of [-1, 1]) {
    const x = sd * (20 + r() * 24), dd = d + r() * 3, k = r(), n = k < 0.35 ? (r() * 3) | 0 : 3 + ((r() * 3) | 0);
    if (d > LENGTH + 24 && Math.abs(x) < 26) continue;
    lists[n].push({ x, y: h(x, dd) - 0.1, d: dd, ry: r() * 6.28, k: 0.75 + r() * 0.6 });
  }
  KINDS.forEach((t, i) => { own(t.bark); own(t.leaf); instanced(t.bark, TM.bark, lists[i], true); instanced(t.leaf, t.leafM, lists[i], true); });
  // Long grass: thick along the walls and the edges, sparse on the worn track
  const tufts = [[], [], [], [], []];
  for (let i = 0; i < 9000; i++) {
    const edge = r() < 0.7, x = edge ? (r() < 0.5 ? -1 : 1) * (10.4 + r() * 13) : (r() * 2 - 1) * 10.5, d = -15 + r() * (LENGTH + 50);
    if (!edge && Math.abs(x - 3 * Math.sin(d * 0.045 + course.p1)) < 6) continue;
    tufts[i % 5].push({ x, y: h(x, d) - 0.04, d, ry: r() * 6.28, k: edge ? 0.8 + r() * 0.9 : 0.4 + r() * 0.4 });
  }
  tufts.forEach((list, i) => instanced(own(tuftGeometry(i)), TM.tuft, list, false, 70));

  // Village at the bottom
  const gable = (w, len, hh) => { const q = own(new T.CylinderGeometry(w * 0.62, w * 0.62, len, 3, 1)); q.rotateX(Math.PI / 2); q.rotateZ(Math.PI); q.scale(1, hh / (w * 0.93), 1); return q; };
  const house = (x, d, w, hh, l = w) => {
    const y = h(x, d) - 0.6; block('house', w, hh, l, x, y + hh / 2, d);
    // windows and a door on the side that faces up the hill
    for (const [u, v] of [[-0.27, 0.68], [0.27, 0.68], [-0.27, 0.32]]) { block('door', 1.25, 1.35, 0.1, x + u * w, y + v * hh + 0.6, d - l / 2); block('glass', 1.05, 1.15, 0.12, x + u * w, y + v * hh + 0.6, d - l / 2); }
    block('door', 1.1, 2.1, 0.12, x + 0.22 * w, y + 1.65, d - l / 2);
    const rh = w * 0.55, m = add(gable(w, l + 0.6, rh), 'slate', x, y + hh + rh * 0.33, d); m.rotation.z = 0;
    block('stone', 0.9, 2.4, 0.9, x + w * 0.28, y + hh + rh * 0.75, d - l * 0.2);
  };
  house(-17, LENGTH + 38, 8, 6); house(-7.5, LENGTH + 44, 7, 5.4); house(17, LENGTH + 40, 9, 6.4); house(26, LENGTH + 32, 8, 6); house(-27, LENGTH + 30, 8, 6);
  const ty = h(6, LENGTH + 48); block('stone', 5, 17, 5, 6, ty + 8, LENGTH + 48);
  const spire = own(new T.ConeGeometry(3.7, 8, 4)); spire.rotateY(Math.PI / 4); add(spire, 'slate', 6, ty + 20.4, LENGTH + 48);

  // Finish gantry, chequered line, hay wall
  for (const x of [-10, 10]) { block('beam', 0.3, 8, 0.3, x, h(x, LENGTH) + 3.6, LENGTH); block('beam', 0.3, 8, 0.3, x, h(x, LENGTH + 1.4) + 3.6, LENGTH + 1.4); }
  const fy = h(0, LENGTH); block('beam', 20.6, 0.25, 0.25, 0, fy + 7.4, LENGTH); block('beam', 20.6, 0.25, 0.25, 0, fy + 4.9, LENGTH);
  { const V = [], UV = []; for (let i = 0; i < 8; i++) { const a = i / 8, b = (i + 1) / 8, p = (u, y) => [-9.8 + u * 19.6, fy + y + Math.sin(u * 25) * 0.08, -LENGTH + 0.25 + Math.sin(u * 19) * 0.16]; pushQuad(V, UV, p(a, 4.95), p(b, 4.95), p(b, 7.35), p(a, 7.35), a, b, 0, 1); } quads(V, UV, 'banner'); }
  for (let i = 0; i < 24; i++) for (let j = 0; j < 2; j++) block((i + j) % 2 ? 'dark' : 'cream', 1, 0.06, 0.6, -11.5 + i, h(-11.5 + i, LENGTH + j * 0.6) + 0.07, LENGTH + j * 0.6).castShadow = false;
  for (let i = 0; i < 12; i++) { const x = -11 + i * 2.05; place('hay_bale', x, h(x, LENGTH + 26), LENGTH + 26, (r() - 0.5) * 0.2); place('hay_bale', x + 0.4, h(x, LENGTH + 26) + 0.9, LENGTH + 26.3, (r() - 0.5) * 0.3); }
  // Scanned clutter: stumps and mossy rocks past the walls, log piles and chopping blocks round the village
  const edge = (n, near, far, from = -10, to = LENGTH + 20) => Array.from({ length: n }, () => { const x = (r() < 0.5 ? -1 : 1) * (near + r() * (far - near)), d = from + r() * (to - from); return { x, y: h(x, d), d, ry: r() * 6.28, k: 0.8 + r() * 0.45 }; });
  scatter('stump_in_the_meadow_3', edge(20, 13.6, 21), false); scatter('boubin_stump', edge(16, 14, 24), false);
  scatter('gray_big_rock', edge(14, 15, 28).map((a) => ({ ...a, k: a.k * 0.45 })), false); // boulders off in the grass
  const yard = [[-12.5, 37], [-3.5, 41], [12, 36], [21.5, 29], [-22, 27], [29, 36]];
  scatter('small_wood_stack', yard.map(([x, dd], i) => ({ x, y: h(x, LENGTH + dd), d: LENGTH + dd, ry: i * 1.9, k: 0.9 + (i % 3) * 0.1 })));
  scatter('wood_chopping_trunk_base', yard.map(([x, dd], i) => ({ x: x + 1.8, y: h(x + 1.8, LENGTH + dd - 1.5), d: LENGTH + dd - 1.5, ry: i * 2.3, k: 1 })));
  scatter('hay_bales', [[-14, 18], [15, 20], [-20, 34], [23, 44]].map(([x, dd], i) => ({ x, y: h(x, LENGTH + dd), d: LENGTH + dd, ry: i * 1.3, k: 1 })));

  // Banner over the top of The Wall
  { const d = WALL_A - 16, a = h(-12.4, d), b = h(12.4, d);
    for (const x of [-12.4, 12.4]) block('beam', 0.22, 8, 0.22, x, h(x, d) + 3.6, d);
    const V = [], UV = []; for (let i = 0; i < 8; i++) { const u0 = i / 8, u1 = (i + 1) / 8, p = (u, y) => [-12.2 + u * 24.4, a + (b - a) * u + y + Math.sin(u * 25) * 0.08, -d + Math.sin(u * 19) * 0.16]; pushQuad(V, UV, p(u0, 5.2), p(u1, 5.2), p(u1, 7.6), p(u0, 7.6), u0, u1, 0, 1); } quads(V, UV, 'wallBanner'); }

  // Bunting across the track
  for (const d of [70, 205, 300, 380]) {
    const V = { rust: [], cream2: [], violet: [] }, keys = ['rust', 'violet'], a = h(-12.4, d) + 6.6, b = h(12.4, d) + 6.6;
    for (const x of [-12.4, 12.4]) block('beam', 0.18, 7.4, 0.18, x, h(x, d) + 3.2, d);
    for (let i = 0; i < 26; i++) { const x = -12.2 + i * 0.94, f = (u) => a + (b - a) * u - Math.sin(u * Math.PI) * 1.3, u = i / 26; V[keys[i % 2]].push(x, f(u), -d, x + 0.42, f(u + 0.02) - 0.8, -d, x + 0.84, f(u + 0.036), -d); }
    for (const k of keys) quads(V[k], V[k].map(() => 0).slice(0, (V[k].length / 3) * 2), k);
  }

  // Crowd
  const people = [], models = crowdModels();
  for (let i = 0; i < 520; i++) { // packed at the finish and all along The Wall
    const near = i < 120, wall = i >= 330, d = near ? LENGTH - 26 + r() * 44 : wall ? WALL_A - 25 + r() * (WALL_B - WALL_A + 35) : -6 + r() * LENGTH, sd = i % 2 ? 1 : -1, x = sd * (13.35 + (r() < 0.65 ? r() * 0.5 : 0.9 + r() * 1.8));
    people.push({ x, d, y: h(x, d), p: r() * 6, s: 3 + r() * 4, j: r() < 0.55 ? 0.12 + r() * 0.2 : 0, ry: sd * (Math.PI / 2) + (r() - 0.5) * 0.9 - sd * 0.45, k: 1.02 + r() * 0.14, m: (r() * 6) | 0 });
  }
  const o = new T.Object3D(), groups = models.map((m, i) => { const list = people.filter((p) => p.m === i), q = instanced(m.geo, m.mat, list, true, Infinity, true), qf = instanced(m.geo, m.mat, list, false, Infinity, true); return { q, qf, list }; });

  // First aid at the bottom of The Wall: a tent, and stretcher crews carrying fallers away
  { const d = WALL_B + 14, x = -21, y = h(x, d);
    const tent = own(new T.ConeGeometry(3.4, 3.2, 4)); tent.rotateY(Math.PI / 4); add(tent, 'firstAid', x, y + 1.5, d);
    const flag = own(new T.PlaneGeometry(1.2, 1.2)); const f = add(flag, 'firstAid', x, y + 4.2, d); f.rotation.y = Math.PI / 2; block('beam', 0.08, 2.4, 0.08, x, y + 3, d + 0.6); }
  for (const [x, d, ry] of [[17.6, WALL_B + 4, 0.15], [-17.8, WALL_B + 22, Math.PI - 0.2], [18.2, LENGTH - 30, 0.1]]) { const s = makeStretcher(); s.position.set(x, h(x, d) - 0.05, -d); s.rotation.y = ry; g.add(s); }

  // Cheese
  // A real cheese wheel: rounded edges, rind all over
  const prof = [], R = 0.95, Hh = 0.35, E = 0.13;
  prof.push(new T.Vector2(0.001, -Hh));
  for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * (Math.PI / 2); prof.push(new T.Vector2(R - E + Math.cos(a) * E, -Hh + E + Math.sin(a) * E)); }
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * (Math.PI / 2); prof.push(new T.Vector2(R - E + Math.cos(a) * E, Hh - E + Math.sin(a) * E)); }
  prof.push(new T.Vector2(0.001, Hh));
  const wheel = own(new T.LatheGeometry(prof, 64));
  { // flat faces get a flat picture (no streaks to the middle); the rounded sides wrap round
    const p = wheel.attributes.position, uv = wheel.attributes.uv, n = wheel.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (Math.abs(n.getY(i)) > 0.7) uv.setXY(i, x * 0.5 + 0.5, z * 0.5 + 0.5);
      else uv.setXY(i, (Math.atan2(z, x) / (Math.PI * 2) + 0.5) * 3, y + 0.5);
    }
  }
  wheel.rotateZ(Math.PI / 2);
  const cheese = add(wheel, 'rind', 0, 0, 0);

  // The land around the hill, as far as you can see: valley sides rising either way, high ground behind
  // the start, flat fields past the village. Without it the sky photo's own ground showed through.
  {
    const P = [], UV = [], C = [], W = [], I = [], cols = 121, rows = 121, X0 = -700, X1 = 700, D0 = -500, D1 = LENGTH + 700;
    const far = (x, d) => {
      const cd = Math.max(-24, Math.min(LENGTH + 90, d)), ax = Math.abs(x), cx = Math.sign(x) * Math.min(ax, 44);
      let y = h(cx, cd) + Math.max(0, ax - 44) * 0.24 - Math.max(0, ax - 160) * 0.12; // valley sides, levelling off
      if (d < -24) y += (-24 - d) * 0.18 * (1 - Math.min(1, (-24 - d) / 260) * 0.5); // the ridge above the start
      y += Math.sin(x * 0.011 + course.p1) * Math.sin(d * 0.009 + course.p2) * 9 * Math.min(1, Math.max(0, ax - 50) / 120); // rolling country
      return y - (ax < 46 && d > -24 && d < LENGTH + 90 ? 0.6 : 0); // tucked under the hill where they overlap
    };
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1), v = j / (rows - 1), x = X0 + (X1 - X0) * (u < 0.5 ? 0.5 - 0.5 * (1 - 2 * u) ** 1.6 : 0.5 + 0.5 * (2 * u - 1) ** 1.6), d = D0 + (D1 - D0) * v;
      P.push(x, far(x, d), -d); UV.push(x / 7, d / 7); C.push(0.86, 0.86, 0.88); W.push(0);
    }
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) { const a = j * cols + i, b = a + cols; I.push(a, a + 1, b, a + 1, b + 1, b); }
    const land = own(new T.BufferGeometry());
    land.setAttribute('position', new T.Float32BufferAttribute(P, 3)); land.setAttribute('uv', new T.Float32BufferAttribute(UV, 2));
    land.setAttribute('color', new T.Float32BufferAttribute(C, 3)); land.setAttribute('worn', new T.Float32BufferAttribute(W, 1));
    land.setIndex(I); land.computeVertexNormals();
    add(land, 'ground', 0, 0, 0, false).receiveShadow = false;
    // Woods and hedgerows dotted over it
    const wood = KINDS.map(() => []);
    for (let i = 0; i < 260; i++) {
      const cx = (r() < 0.5 ? -1 : 1) * (50 + r() * 420), cd = -300 + r() * (LENGTH + 800), n = (r() * KINDS.length) | 0;
      for (let k = 0; k < 2; k++) { const x = cx + (r() - 0.5) * 18, d = cd + (r() - 0.5) * 18; wood[n].push({ x, y: far(x, d) - 0.2, d, ry: r() * 6.28, k: 0.9 + r() * 0.6 }); }
    }
    KINDS.forEach((t, i) => { instanced(t.bark, TM.bark, wood[i], false, Infinity, true); instanced(t.leaf, t.leafM, wood[i], false, Infinity, true); }); // far-off woods: always in view, one draw each
  }

  return {
    group: g, cheese,
    animate(t, d) {
      for (const c of chunks) { // stretches of hill: drawn when near enough, shadows only close by
        c.q.visible = c.d1 > d - 25 && c.d0 < d + c.range;
        c.q.castShadow = c.shadow && c.d1 > d - 15 && c.d0 < d + 45;
      }
      for (const { q, qf, list } of groups) {
        let n = 0, nf = 0; // only people near the camera are drawn, and only the closest cast shadows
        for (const p of list) {
          if (p.d < d - 10 || p.d > d + 130) continue;
          o.position.set(p.x, p.y + Math.abs(Math.sin(t * p.s + p.p)) * p.j, -p.d); o.rotation.set(0, p.ry + Math.sin(t * 1.3 + p.p) * 0.12, Math.sin(t * p.s * 0.5 + p.p) * 0.05); o.scale.setScalar(p.k); o.updateMatrix();
          if (p.d < d + 35) q.setMatrixAt(n++, o.matrix); else qf.setMatrixAt(nf++, o.matrix);
        }
        q.count = n; q.instanceMatrix.needsUpdate = true; qf.count = nf; qf.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() { owned.forEach((x) => x.dispose()); inst.forEach((x) => x.dispose()); },
  };
}
