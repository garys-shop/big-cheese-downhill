// Low-poly people: one skin-and-clothes mesh per person, bent by a skeleton.
import * as T from 'three';
import { outfit, RECT, tex } from './paint.js';
import { mat } from './material.js';
import { baseHeight, fallRate, RUN, AIR, TUMBLE } from './sim.js';
import { makeReal, bake, YOU, RUNNERS, SPECTATORS, MEDIC } from './realpeople.js';

// name: [parent, x, y, z] at rest. Facing -z, +x = right.
const BONES = {
  hips: [null, 0, 0.95, 0], spine: ['hips', 0, 1.1, 0], chest: ['spine', 0, 1.28, 0], head: ['chest', 0, 1.52, 0.01],
  armL: ['chest', -0.2, 1.44, 0], foreL: ['armL', -0.26, 1.17, 0.01], handL: ['foreL', -0.29, 0.92, 0],
  armR: ['chest', 0.2, 1.44, 0], foreR: ['armR', 0.26, 1.17, 0.01], handR: ['foreR', 0.29, 0.92, 0],
  legL: ['hips', -0.1, 0.9, 0], shinL: ['legL', -0.11, 0.5, 0], footL: ['shinL', -0.115, 0.09, 0.02],
  legR: ['hips', 0.1, 0.9, 0], shinR: ['legR', 0.11, 0.5, 0], footR: ['shinR', 0.115, 0.09, 0.02],
};
const NAMES = Object.keys(BONES), ID = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const at = (rows, y) => { // rows sorted top to bottom: [y, ...values]
  let i = 0; while (i < rows.length - 2 && y < rows[i + 1][0]) i++;
  const a = rows[i], b = rows[i + 1], t = Math.max(0, Math.min(1, (a[0] - y) / (a[0] - b[0])));
  return a.map((v, k) => v + (b[k] - v) * t);
};
const blend = (a, b, t) => (t <= 0 ? [[a, 1]] : t >= 1 ? [[b, 1]] : [[a, 1 - t], [b, t]]);

function build(o, detail) {
  const P = [], UV = [], SI = [], SW = [], I = [], NG = [];
  let group = 0;
  function grid(nu, nv, rect, fn) {
    const base = P.length / 3, start = I.length, [rx, ry, rw, rh] = rect; group++;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const q = fn(i / nu, j / nv), [u, v] = q.uv ?? [i / nu, j / nv];
      P.push(...q.p); NG.push(group);
      UV.push((rx + 1 + u * (rw - 2)) / 512, 1 - (ry + 1 + v * (rh - 2)) / 416);
      const w = q.w; SI.push(ID[w[0][0]], w[1] ? ID[w[1][0]] : 0, 0, 0); SW.push(w[0][1], w[1] ? w[1][1] : 0, 0, 0);
    }
    const n = P.length / 3 - base, c = [0, 0, 0];
    for (let k = 0; k < n * 3; k++) c[k % 3] += P[base * 3 + k] / n;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + nu + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
    // Make sure the surface faces outwards
    let vol = 0; const g = (k, d) => P[k * 3 + d] - c[d];
    for (let k = start; k < I.length; k += 3) { const [a, b, d] = [I[k], I[k + 1], I[k + 2]]; vol += g(a, 0) * (g(b, 1) * g(d, 2) - g(b, 2) * g(d, 1)) - g(a, 1) * (g(b, 0) * g(d, 2) - g(b, 2) * g(d, 0)) + g(a, 2) * (g(b, 0) * g(d, 1) - g(b, 1) * g(d, 0)); }
    if (vol < 0) for (let k = start; k < I.length; k += 3) [I[k + 1], I[k + 2]] = [I[k + 2], I[k + 1]];
  }
  // Rings from top to bottom: [y, centreX, centreZ, halfWidth, front, back]
  function loft(rows, sides, rect, w, sq = 1) {
    const y0 = rows[0][0], y1 = rows.at(-1)[0];
    grid(sides, rows.length - 1, rect, (u, v) => {
      const [y, cx, cz, rx, f, b] = rows[Math.round(v * (rows.length - 1))], a = (u - 0.5) * 2 * Math.PI, s = Math.sin(a), c = Math.cos(a), pw = (n) => Math.sign(n) * Math.abs(n) ** sq;
      return { p: [cx + pw(s) * rx, y, cz - pw(c) * (c > 0 ? f : b)], uv: [u, (y0 - y) / (y0 - y1)], w: w(y) };
    });
  }
  const S = detail ? 12 : 8, L = detail ? 9 : 6, pick = (rows, keep) => (detail ? rows : rows.filter((_, i) => keep.includes(i)));
  const spine = (y) => (y > 1.3 ? [['chest', 1]] : y > 1.12 ? blend('spine', 'chest', (y - 1.12) / 0.18) : blend('hips', 'spine', (y - 0.96) / 0.16));

  // Jacket or jumper: loose, wider than the body, gathered at the waist
  const b = o.bulk ?? 1;
  loft(pick([[1.575, 0, 0.012, 0.074, 0.07, 0.076], [1.52, 0, 0.012, 0.09, 0.08, 0.092], [1.485, 0, 0.012, 0.15, 0.095, 0.115], [1.43, 0, 0.01, 0.218 * b, 0.13, 0.142], [1.34, 0, 0.008, 0.232 * b, 0.158, 0.155],
    [1.22, 0, 0, 0.222 * b, 0.158 * b, 0.146], [1.09, 0, 0, 0.226 * b, 0.165 * b, 0.158], [0.99, 0, 0, 0.226 * b, 0.168 * b, 0.168], [0.945, 0, 0, 0.196, 0.135, 0.146], [0.89, 0, 0, 0.19, 0.13, 0.145]], [0, 2, 3, 5, 7, 9]), S, RECT.torso, spine, 0.86);
  // Seat of the trousers
  loft([[0.97, 0, 0, 0.17, 0.115, 0.125], [0.88, 0, 0, 0.192, 0.128, 0.15], [0.8, 0, 0, 0.13, 0.1, 0.12]], S, RECT.legs, () => [['hips', 1]], 0.9);
  for (const [k, m] of [['L', -1], ['R', 1]]) {
    const arm = (y) => (y > 1.4 ? blend('arm' + k, 'chest', (y - 1.42) / 0.08) : blend('fore' + k, 'arm' + k, (y - 1.12) / 0.1));
    loft(pick([[1.505, m * 0.15, 0.01, 0.03, 0.05, 0.05], [1.485, m * 0.19, 0.01, 0.062, 0.076, 0.078], [1.42, m * 0.22, 0.01, 0.078 * b, 0.086, 0.088], [1.32, m * 0.238, 0.01, 0.075 * b, 0.08, 0.082], [1.21, m * 0.256, 0.012, 0.066, 0.068, 0.076], [1.165, m * 0.262, 0.012, 0.063, 0.066, 0.076],
      [1.1, m * 0.27, 0.008, 0.068, 0.07, 0.07], [0.99, m * 0.282, 0, 0.066, 0.066, 0.066], [0.955, m * 0.286, 0, 0.046, 0.046, 0.046], [0.92, m * 0.289, 0, 0.042, 0.043, 0.043]], [0, 2, 4, 6, 9]), L, RECT.sleeve, arm);
    // Fist with thumb
    loft([[0.935, m * 0.289, 0, 0.024, 0.03, 0.028], [0.885, m * 0.29, -0.004, 0.027, 0.048, 0.04], [0.835, m * 0.285, -0.004, 0.032, 0.05, 0.04], [0.805, m * 0.278, 0, 0.022, 0.034, 0.026], [0.8, m * 0.278, 0, 0, 0, 0]], detail ? 7 : 5, RECT.hand, () => [['hand' + k, 1]]);
    if (detail) loft([[0.895, m * 0.272, -0.034, 0.012, 0.014, 0.014], [0.855, m * 0.262, -0.052, 0.013, 0.014, 0.014], [0.825, m * 0.264, -0.054, 0, 0, 0]], 4, RECT.hand, () => [['hand' + k, 1]]);
    const leg = (y) => (y > 0.82 ? blend('leg' + k, 'hips', (y - 0.82) / 0.2) : blend('shin' + k, 'leg' + k, (y - 0.44) / 0.12)), z = o.baggy ?? 1;
    loft(pick([[0.93, m * 0.088, 0, 0.09, 0.112, 0.13], [0.8, m * 0.1, 0, 0.1 * z, 0.116, 0.125], [0.66, m * 0.105, -0.004, 0.092 * z, 0.102, 0.104], [0.55, m * 0.11, -0.008, 0.08 * z, 0.09, 0.086], [0.49, m * 0.11, -0.006, 0.077 * z, 0.09, 0.08], [0.42, m * 0.112, 0.002, 0.08 * z, 0.08, 0.09],
      [0.3, m * 0.114, 0.012, 0.082 * z, 0.076, 0.092], [0.17, m * 0.116, 0.014, 0.084 * z, 0.084, 0.092], [0.09, m * 0.117, 0.01, 0.09 * z, 0.1, 0.096]], [0, 1, 3, 5, 8]), L, RECT.legs, leg);
    // Trainers
    const R = [[0.1, 0, 0.05], [0.095, 0.034, 0.1], [0.03, 0.043, 0.125], [-0.05, 0.047, 0.105], [-0.13, 0.054, 0.075], [-0.185, 0.045, 0.055], [-0.205, 0, 0.03]];
    grid(detail ? 8 : 5, R.length - 1, RECT.shoe, (u, v) => {
      const [zz, hw, h] = R[Math.round(v * (R.length - 1))], a = (u - 0.5) * 2 * Math.PI, sx = Math.sin(a), cy = Math.cos(a), y = h / 2 + Math.sign(cy) * Math.abs(cy) ** 0.6 * h / 2;
      return { p: [m * 0.117 + Math.sign(sx) * Math.abs(sx) ** 0.6 * hw, y, zz], uv: [v, Math.min(1, Math.max(0, 1 - y / 0.115))], w: [['foot' + k, 1]] };
    });
  }

  // Head
  const hs = 1.1, H = [[1.83, 0, 0, 0], [1.824, 0.036, 0.036, 0.05], [1.795, 0.064, 0.072, 0.085], [1.755, 0.078, 0.094, 0.102], [1.722, 0.081, 0.103, 0.104], [1.698, 0.079, 0.094, 0.103], [1.665, 0.077, 0.1, 0.095], [1.633, 0.071, 0.104, 0.08], [1.612, 0.066, 0.102, 0.068], [1.588, 0.052, 0.092, 0.058], [1.572, 0.05, 0.06, 0.058], [1.48, 0.056, 0.052, 0.064]];
  const headP = (x, y, z) => [x * hs, 1.53 + (y - 1.53) * hs, 0.01 + z * hs], hw = () => [['head', 1]], hv = (y) => (1.83 - y) / 0.35;
  const HR = detail ? H : H.filter((_, i) => [0, 2, 4, 6, 9, 10, 11].includes(i));
  grid(detail ? 14 : 8, HR.length - 1, RECT.head, (u, v) => {
    const [y, rx, f, bk] = HR[Math.round(v * (HR.length - 1))], a = (u - 0.5) * 2 * Math.PI, c = Math.cos(a);
    return { p: headP(Math.sin(a) * rx, y, -c * (c > 0 ? f : bk)), uv: [u, hv(y)], w: hw() };
  });
  if (detail) {
    // Nose (tapered ridge) and ears
    const N = [[1.7, 0.006, -0.094], [1.672, 0.012, -0.112], [1.65, 0.019, -0.128], [1.642, 0.016, -0.1]];
    grid(4, 3, RECT.head, (u, v) => { const [y, w, z] = N[Math.round(v * 3)], x = u * 2 - 1; return { p: headP(x * w, y, z + Math.abs(x) ** 1.5 * (-0.094 - z)), uv: [0.5 + x * 0.03, hv(y)], w: hw() }; });
    for (const m of [-1, 1]) loft([[1.71, 0, 0, 0, 0, 0], [1.7, m, 0.004, 0.012, 0.012, 0.022], [1.665, m, 0.004, 0.012, 0.012, 0.018], [1.645, m, 0, 0, 0, 0]].map(([y, k, z, w, f, bk]) => { const q = headP(m * 0.083, y, z + 0.004); return [q[1], q[0], q[2], w, f, bk]; }), 5, RECT.hand, hw);
  }
  // Hair or beanie: a shell whose lower edge rises at the forehead
  const hu = detail ? 16 : 8, hn = detail ? 5 : 3;
  grid(hu, hn, RECT.hair, (u, v) => {
    const a = (u - 0.5) * 2 * Math.PI, c = Math.cos(a), long = o.long ?? 0;
    const edge = o.hat ? 1.722 - 0.012 * c : c > 0.35 ? 1.762 : c > -0.1 ? 1.69 - long : 1.622 - long * 1.2;
    const topY = o.hat ? 1.868 : 1.852, A = v * Math.PI / 2, y = edge + (topY - edge) * Math.cos(A);
    const [, rx, f, bk] = at(H, Math.max(1.67, Math.min(1.755, y))), spiky = o.hat ? 0 : (Math.round(u * hu) % 2) * 0.013 * Math.sin(v * Math.PI);
    const th = (o.hat ? 0.016 + (v > 0.7 ? 0.006 : 0) : 0.013) + spiky, k = Math.sin(A) ** 0.7;
    return { p: headP(Math.sin(a) * (rx + th) * k, y + spiky, -c * ((c > 0 ? f : bk) + th) * k), w: hw() };
  });

  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(UV, 2));
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(SI, 4)); geo.setAttribute('skinWeight', new T.Float32BufferAttribute(SW, 4));
  geo.setIndex(I); geo.userData.group = NG;
  smooth(geo);
  return geo;
}
// Smooth normals that also match across texture seams
function smooth(geo) {
  geo.computeVertexNormals();
  const p = geo.attributes.position, n = geo.attributes.normal, m = new Map(), v = new T.Vector3(), key = (i) => geo.userData.group[i] + ':' + [p.getX(i), p.getY(i), p.getZ(i)].map((x) => Math.round(x * 5000)).join();
  for (let i = 0; i < p.count; i++) { const k = key(i); (m.get(k) ?? m.set(k, new T.Vector3()).get(k)).add(v.fromBufferAttribute(n, i)); }
  for (let i = 0; i < p.count; i++) { v.copy(m.get(key(i))).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
}

// Shape and clothes are shared by everyone wearing the same outfit
const cache = new Map();
const shared = (o, k, fn) => { let c = cache.get(o); if (!c) cache.set(o, (c = {})); return (c[k] ??= fn()); };
export function makePerson(o, detail = true, tint = 0xffffff, who = RUNNERS[o.s % RUNNERS.length]) {
  const near = detail && shared(o, 'near', () => build(o, true)), far = shared(o, 'far', () => build(o, false)), geo = near || far, bones = NAMES.map((n) => { const b = new T.Bone(); b.name = n; return b; }), B = Object.fromEntries(bones.map((b) => [b.name, b]));
  for (const n of NAMES) { const [par, x, y, z] = BONES[n], q = par ? BONES[par] : [0, 0, 0, 0]; B[n].position.set(x - q[1], y - q[2], z - q[3]); if (par) B[par].add(B[n]); }
  const mesh = new T.SkinnedMesh(geo, shared(o, tint, () => mat({ map: shared(o, 'tex', () => outfit(o)), color: tint })));
  mesh.add(B.hips); mesh.updateMatrixWorld(true); mesh.bind(new T.Skeleton(bones));
  // Cartoon proportions: big head, big hands and feet
  B.head.scale.setScalar(1.34); B.handL.scale.setScalar(1.3); B.handR.scale.setScalar(1.3); B.footL.scale.setScalar(1.15); B.footR.scale.setScalar(1.15);
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  // The simple person is now only a skeleton to move; what you see is a realistic person following it
  const real = makeReal(who); mesh.add(real.group); mesh.material.visible = false;
  return { mesh, B, near, far, real };
}

export const LOOKS = {
  rust: { s: 3, top: { type: 'leather', a: [132, 48, 30] }, zip: true, rib: 0x3a1c14, collar: 0xb8ab94, legs: { type: 'denim', a: [74, 88, 118] }, skin: 'pale', hair: 0xb89a62, glasses: true, bulk: 1.08, beard: 0.35 },
  knit: { s: 8, top: { type: 'knit', a: [122, 34, 26], b: [38, 34, 40], c: [176, 152, 112] }, rib: 0x2a2228, legs: { type: 'cotton', a: [146, 130, 98] }, skin: 'tan', hair: 0x2c1f18, hat: 0x2c3038, beard: 1, baggy: 1.1, shoes: 0x5a5a66 },
};
const CROWD = [
  { s: 21, top: { type: 'leather', a: [62, 58, 56] }, zip: true, legs: { type: 'denim', a: [60, 72, 100] }, skin: 'pale', hair: 0x30221a, glasses: true },
  { s: 22, top: { type: 'plaid', a: [140, 38, 28], b: [28, 24, 28], c: [190, 170, 130] }, legs: { type: 'denim', a: [96, 106, 128] }, skin: 'tan', hair: 0x20160f, hat: 0x7a2a1e, beard: 0.8 },
  { s: 23, top: { type: 'camo', a: [74, 76, 50], b: [40, 38, 30], c: [112, 98, 66] }, zip: true, legs: { type: 'cotton', a: [70, 66, 62] }, skin: 'brown', hair: 0x14100e },
  { s: 24, top: { type: 'leather', a: [136, 88, 50] }, zip: true, collar: 0xcfc4ac, legs: { type: 'cotton', a: [120, 112, 98] }, skin: 'pale', hair: 0xc9a86a, long: 0.09, glasses: true },
  { s: 25, top: { type: 'cotton', a: [52, 60, 118] }, zip: true, stripes: true, rib: 0x1c1f38, legs: { type: 'cotton', a: [44, 44, 54] }, skin: 'dark', hair: 0x0e0b0a, hat: 0x20222c },
  { s: 26, top: { type: 'cotton', a: [172, 162, 142] }, collar: 0x8a2a20, legs: { type: 'denim', a: [50, 58, 82] }, skin: 'pale', hair: 0x7a3a1c, beard: 0.5 },
];
// Bots and strangers: every outfit in a few shades. Nobody else wears your rust jacket.
const PACK = [LOOKS.knit, ...CROWD,
  { s: 31, top: { type: 'knit', a: [52, 70, 62], b: [170, 150, 112], c: [34, 32, 38] }, rib: 0x22282a, legs: { type: 'denim', a: [70, 80, 104] }, skin: 'brown', hair: 0x16110e, hat: 0x8a7a50 },
  { s: 32, top: { type: 'plaid', a: [60, 74, 104], b: [30, 32, 44], c: [180, 170, 150] }, legs: { type: 'cotton', a: [104, 88, 64] }, skin: 'pale', hair: 0xa8703c, beard: 1, baggy: 1.1 }];
const TINTS = [0xffffff, 0xc8c4d0, 0xd8bfa0, 0xb0b8a8];
export const makeOther = (i) => makeRunner(PACK[i % PACK.length], TINTS[Math.floor(i / PACK.length) % TINTS.length], RUNNERS[i % RUNNERS.length]);
export const makeYou = (who = YOU) => makeRunner(LOOKS.rust, 0xffffff, who);
const set = (b, x = 0, y = 0, z = 0) => b.rotation.set(x, y, z);
// First-aiders in high-vis carrying a faller off on a stretcher
const MEDIC_LOOK = { s: 41, top: { type: 'cotton', a: [206, 210, 70] }, zip: true, stripes: true, rib: 0x2a3a2c, collar: 0x2a3a2c, legs: { type: 'cotton', a: [38, 48, 42] }, skin: 'pale', hair: 0x3a2a1e, shoes: 0x24222a };
export function makeStretcher() {
  const g = new T.Group(), carry = (B) => { set(B.armL, 0.45, 0, 0.12); set(B.foreL, 0.35); set(B.armR, 0.45, 0, -0.12); set(B.foreR, 0.35); set(B.spine, 0.06); };
  for (const [z, ry] of [[-1.25, 0], [1.25, 0]]) { const { mesh, B, real } = makePerson(z < 0 ? MEDIC_LOOK : { ...MEDIC_LOOK, s: 42, skin: 'tan', hair: 0x14100e }, false, 0xffffff, MEDIC); carry(B); set(B.legL, z < 0 ? 0.3 : -0.25); set(B.shinL, -0.3); set(B.legR, z < 0 ? -0.2 : 0.3); set(B.shinR, -0.4); mesh.position.set(0, 0, z); mesh.rotation.y = ry; mesh.scale.setScalar(0.92); real.drive(B); g.add(mesh); }
  const m = mat({ color: 0x3a5a3e }), bed = new T.Mesh(new T.BoxGeometry(0.62, 0.05, 1.9), m); bed.position.y = 0.86; g.add(bed);
  for (const x of [-0.34, 0.34]) { const pole = new T.Mesh(new T.BoxGeometry(0.05, 0.05, 2.9), mat({ color: 0x8a7a60 })); pole.position.set(x, 0.86, 0); g.add(pole); }
  const hurt = makePerson(PACK[3], false); set(hurt.B.armL, 0.2, 0, -0.5); set(hurt.B.armR, -0.3, 0, 2.2); set(hurt.B.legL, 0.15); set(hurt.B.head, -0.3, 0.6); hurt.real.drive(hurt.B); hurt.mesh.scale.setScalar(0.9);
  hurt.mesh.rotation.x = -Math.PI / 2; hurt.mesh.position.set(0, 1.02, 0.95); g.add(hurt.mesh);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}
const POSES = [
  (B) => { set(B.armL, 0, 0, -2.75); set(B.foreL, 0.3); set(B.armR, 0.1, 0, 2.6); set(B.foreR, 0.5); set(B.head, 0.12); }, // both arms up
  (B) => { set(B.armR, 2.7, 0, 0.3); set(B.foreR, 0.4); set(B.armL, 0.2, 0, -0.15); set(B.foreL, 1.5); set(B.spine, 0, 0.2); }, // fist in the air
  (B) => { set(B.armL, 0.3, 0, 0.12); set(B.foreL, 0.5, 0, 0.4); set(B.armR, 0.3, 0, -0.12); set(B.foreR, 0.5, 0, -0.4); }, // hands in pockets
  (B) => { set(B.armL, 1.2, 0, -0.5); set(B.foreL, 1.7, 0, 0.6); set(B.armR, 1.2, 0, 0.5); set(B.foreR, 1.7, 0, -0.6); set(B.spine, -0.15); }, // shouting through hands
  (B) => { set(B.armL, 0.9, 0, 0.1); set(B.foreL, 1.3, 0, 1); set(B.armR, 0.9, 0, -0.1); set(B.foreR, 1.3, 0, -1); set(B.hips, 0, 0.15); }, // arms folded
  (B) => { set(B.armL, 0, 0, -2.4); set(B.foreL, 0.6, 0, 0.3); set(B.armR, 0, 0, 1.45); set(B.foreR, 0.2); }, // arm round a mate
];
// Frozen poses, cheap enough to draw by the hundred
let baked;
export function crowdModels() {
  return (baked ??= CROWD.map((o, i) => {
    const { mesh, B, real } = makePerson(o, false, 0xffffff, SPECTATORS[i]);
    POSES[i](B); mesh.updateMatrixWorld(true); real.drive(B);
    const [part] = bake(real, mesh, 0.9);
    return { geo: part.geo, mat: part.mat };
    const g = mesh.geometry, p = g.attributes.position, v = new T.Vector3(); mesh.skeleton.update();
    const out = new T.BufferGeometry(), q = p.clone();
    for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k); mesh.applyBoneTransform(k, v); q.setXYZ(k, v.x, v.y, v.z); }
    out.setAttribute('position', q); out.setAttribute('uv', g.attributes.uv); out.setIndex(g.index); out.userData.group = g.userData.group;
    smooth(out);
    return { geo: out, mat: mesh.material };
  }));
}

export function makeRunner(look, tint, who) {
  const { mesh, B, near, far, real } = makePerson(look, true, tint, who), root = new T.Group(), pivot = new T.Group(), all = Object.values(B);
  root.add(pivot); pivot.add(mesh); mesh.position.y = -0.95; pivot.rotation.order = 'YXZ';
  root.scale.setScalar(0.93); // realistic people are taller for their hips than the old cartoon ones
  const shadow = new T.Mesh(new T.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x0c0a08, alphaMap: tex('soft'), transparent: true, opacity: 0.55, depthWrite: false }));
  let ph = 0, air = 0, steps = 0, lastStep = 0, idleT = Math.random() * 10; const mo = { k: null, t: 0, w: 0, k2: null, w2: 0 };
  return {
    root, shadow, B, real,
    get steps() { return steps; }, // goes up by one each time a foot hits the ground
    detail(on, cast) { const g = on ? near : far; if (mesh.geometry !== g) mesh.geometry = g; real.cast(cast); },
    sync() { real.drive(B); if (mo.w2 > 0.01) real.move(mo.k2, mo.t, mo.w2); real.move(mo.k, mo.t, mo.w); }, // call after the pose is final, before drawing
    pose(s, course, dt, t, cheer) {
      root.position.set(s.x, s.y, -s.d);
      const g = baseHeight(course, s.x, s.d);
      shadow.position.set(s.x, g + 0.1, -s.d); shadow.rotation.x = Math.atan((baseHeight(course, s.x, s.d + 1) - baseHeight(course, s.x, s.d - 1)) / 2);
      shadow.visible = root.visible; shadow.material.opacity = 0.38 / (1 + Math.max(0, s.y - g - 0.9) * 0.8); // soft shade where the feet meet the grass; fades as you jump
      for (const b of all) b.rotation.set(0, 0, 0);
      pivot.rotation.set(0, 0, 0);
      // Recorded movement on top: running (tiring into a heavy-legged run), standing and breathing, cheering
      idleT += dt; mo.w = 0; mo.w2 = 0;
      if (s.mode === RUN) {
        const v = s.v || 0, run = Math.min(1, Math.max(0, (v - 2) / 3)), shaky = 1 - Math.min(1, Math.max(0, ((s.wobble || 0) - 0.45) * 2.5));
        if (run > 0) { const tired = s.stam != null ? Math.min(1, Math.max(0, (0.3 - s.stam) / 0.3)) : 0; mo.k = 'run'; mo.t = (ph / (2 * Math.PI)) * (real.dur('run') || 1); mo.w = 0.85 * run * shaky * (1 - tired); mo.k2 = 'tired'; mo.w2 = 0.85 * run * shaky * tired; if (mo.w2 > 0.01) mo.t = (ph / (2 * Math.PI)) * (real.dur('tired') || 1); }
        else if (cheer) { mo.k = 'cheer'; mo.t = idleT; mo.w = 0.9; }
        else { mo.k = 'idle'; mo.t = idleT; mo.w = 0.8 * (1 - run); }
      }
      const w = s.wobble || 0; let lift = 0.95;
      air = s.mode === AIR ? Math.min(1, air + dt * 7) : 0;
      if (s.mode === TUMBLE) {
        const q = (k, n) => Math.sin(s.flip * 1.3 + t * k + n);
        lift = 0.5; pivot.rotation.set(-s.flip, Math.sin(s.flip * 0.4) * 0.7, Math.sin(s.flip * 0.6) * 0.8);
        set(B.spine, -0.4 + q(3, 0) * 0.3, q(4, 1) * 0.4); set(B.chest, -0.3); set(B.head, q(8, 2) * 0.4);
        for (const [k, m] of [['L', -1], ['R', 1]]) { set(B['arm' + k], 1.2 + q(7, m) * 1.3, 0, m * (0.9 + q(6, m * 2) * 0.6)); set(B['fore' + k], 0.9 + q(9, m) * 0.7); set(B['leg' + k], 0.7 + q(6, m * 3) * 0.9, 0, m * 0.35); set(B['shin' + k], -1.1 + q(8, m) * 0.7); }
      } else if (s.mode === AIR) {
        const tr = Math.min(1, (Math.abs(s.flip) + Math.abs(s.spin)) * 1.4), a = air;
        pivot.rotation.set(-s.flip, -s.spin, 0);
        set(B.spine, (-0.15 - 0.55 * tr) * a); set(B.head, (0.1 - 0.3 * tr) * a);
        for (const [k, m] of [['L', -1], ['R', 1]]) {
          set(B['arm' + k], (1.3 * tr + (1 - tr) * 0.4 * m) * a, 0, m * (0.2 * tr + (1 - tr) * (1.9 + Math.sin(t * 17 + m) * 0.25)) * a); set(B['fore' + k], (0.4 + 1.2 * tr) * a);
          set(B['leg' + k], ((1 - tr) * (m > 0 ? 1.0 : -0.35) + tr * 1.9) * a, 0, m * 0.12); set(B['shin' + k], -((1 - tr) * (m > 0 ? 1.2 : 0.9) + tr * 2.1) * a);
        }
      } else if (s.v < 1.2) { // standing: ready, or celebrating
        const br = Math.sin(t * 2.2 + (look.s || 0)) * 0.03;
        if (cheer) {
          const j = Math.abs(Math.sin(t * 6)); lift += j * 0.3;
          for (const [k, m] of [['L', -1], ['R', 1]]) { set(B['arm' + k], 0.2, 0, m * (2.6 + Math.sin(t * 12) * 0.2)); set(B['fore' + k], 0.4); set(B['leg' + k], 0.25 * j, 0, m * 0.15); set(B['shin' + k], -0.6 * j); }
        } else {
          set(B.spine, -0.12 + br); set(B.chest, -0.08 + br); set(B.head, 0.12);
          for (const [k, m] of [['L', -1], ['R', 1]]) { set(B['arm' + k], 0.15 + br, 0, m * 0.18); set(B['fore' + k], 0.7); set(B['leg' + k], 0.22 + m * 0.12, 0, m * 0.13); set(B['shin' + k], -0.4 - m * 0.06); set(B['foot' + k], 0.18 - m * 0.06); }
          lift -= 0.035;
        }
      } else {
        ph += dt * (4.5 + s.v * 0.75);
        const st = Math.floor((ph - Math.PI / 2) / Math.PI); if (st !== lastStep) { lastStep = st; steps++; } // a foot lands
        const m = Math.min(1, s.v / 11), fl = Math.max(0, w - 0.35) * 1.5, low = [];
        [['L', -1, ph], ['R', 1, ph + Math.PI]].forEach(([k, sd, p]) => {
          const th = 0.28 + 0.88 * Math.sin(p) * m, kn = -(0.28 + 1.5 * Math.max(0, Math.cos(p + 0.25)) * m);
          set(B['leg' + k], th, 0, sd * 0.03); set(B['shin' + k], kn); set(B['foot' + k], -0.25 * Math.cos(p));
          low.push(0.4 * Math.cos(th) + 0.5 * Math.cos(th + kn));
          set(B['arm' + k], -0.1 - 0.95 * Math.sin(p) * m * (1 - fl * 0.5), 0, sd * (0.14 + fl * 1.5 + Math.sin(t * 12 + sd) * fl * 0.4)); set(B['fore' + k], 1.55 - fl * 0.9, 0, -sd * 0.25);
        });
        // The lowest foot stays on the ground; at speed both feet leave it between steps, and the body lifts then drops into the next one
        const flight = Math.max(0, Math.cos(2 * (ph - Math.PI / 2 + 0.5)));
        lift = 0.05 + Math.max(...low) + 0.06 * m * flight * flight - 0.015 * m;
        const tw = Math.sin(ph) * 0.2 * m;
        set(B.hips, -0.05, -tw * 0.6); set(B.spine, -0.12 * m + Math.sin(t * 9) * w * 0.12, tw); set(B.chest, -0.1 * m, tw * 0.8); set(B.head, 0.16 * m, -tw);
        const steep = fallRate(course, s.x, s.d), lean = Math.max(0, steep - 0.4) * 0.45; // leaning back down The Wall
        const drive = -0.16 * m * Math.max(0, 1 - steep * 1.5) - 0.06 * m * flight; // leaning into the run on the gentle bits
        // Losing it: the steps go ragged, the body pitches forward and sways, the arms go out
        const sg = Math.max(0, w - 0.45) / 0.55, rag = Math.sin(t * 5.3) + 0.6 * Math.sin(t * 8.9 + 1);
        pivot.rotation.set(lean + drive - sg * 0.32 + Math.sin(t * 11) * w * 0.1, -(s.vx || 0) * 0.045 + sg * 0.25 * Math.sin(t * 3.7), -(s.vx || 0) * 0.028 + Math.sin(t * 8) * w * 0.26 + sg * 0.22 * rag);
        if (sg > 0) { set(B.head, 0.16 * m - sg * 0.5, -tw); lift -= sg * 0.06; }
      }
      pivot.position.y = lift;
    },
  };
}
