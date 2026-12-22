// Textures painted pixel by pixel in code: fabric, faces, grass, stone, sky.
import * as T from 'three';

const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// Smooth noise that repeats every px, py cells, so textures have no seams
function vn(x, y, px, py, s) {
  const X = Math.floor(x), Y = Math.floor(y), a = x - X, b = y - Y, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  const x0 = ((X % px) + px) % px, x1 = (x0 + 1) % px, y0 = ((Y % py) + py) % py, y1 = (y0 + 1) % py;
  const p = hash(x0, y0, s), q = hash(x1, y0, s), r = hash(x0, y1, s), t = hash(x1, y1, s);
  return p + (q - p) * u + (r - p) * v + (p - q - r + t) * u * v;
}
export function fbm(u, v, fx, fy, s, oct = 4) {
  let a = 0.5, sum = 0, n = 0;
  for (let i = 0; i < oct; i++) { sum += a * vn(u * fx, v * fy, fx, fy, s + i * 17); n += a; a *= 0.5; fx *= 2; fy *= 2; }
  return sum / n;
}
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const rgb = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const blob = (u, v, cu, cv, ru, rv) => Math.exp(-(((u - cu) / ru) ** 2 + ((v - cv) / rv) ** 2));

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function paint(c, [x0, y0, w, h], fn) {
  const g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const p = fn((x + 0.5) / w, (y + 0.5) / h);
    d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = p[3] ?? 255;
  }
  g.putImageData(im, x0, y0);
}
export function toTex(c, { repeat = true, soft = true } = {}) {
  const t = new T.CanvasTexture(c);
  t.magFilter = soft ? T.LinearFilter : T.NearestFilter;
  t.minFilter = soft ? T.LinearMipmapLinearFilter : T.NearestMipmapLinearFilter;
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping;
  return t;
}
const square = (n, fn, o) => { const c = canvas(n, n); paint(c, [0, 0, n, n], fn); return toTex(c, o); };

// ---------- Clothes
// Creases: thin bright ridges with dark valleys, like old photo-sourced game textures
function folds(u, v, s, fx = 4, fy = 5) {
  const w = fbm(u, v, 3, 3, s + 5, 2) - 0.5, a = fbm(u + w * 0.25, v + w * 0.35, fx, fy, s, 3);
  const ridge = 1 - Math.abs(2 * a - 1) * 2.4;
  return 0.5 + 0.5 * fbm(u, v, 5, 4, s + 40, 3) + 0.17 * Math.max(0, ridge) - 0.3 * ss(0.52, 0.72, a);
}
const CLOTH = {
  leather: (u, v, o) => { const f = folds(u, v, o.s); return mix(mul(o.a, 0.3 + f * 0.85), [255, 190, 140], ss(1.0, 1.3, f) * 0.35); },
  denim: (u, v, o) => mul(mix(o.a, [178, 186, 200], ss(0.7, 1.15, folds(u, v, o.s, 3, 6)) * 0.4), 0.5 + 0.55 * folds(u, v, o.s, 3, 6) + (hash((u * 97) | 0, (v * 211) | 0, 3) - 0.5) * 0.14),
  cotton: (u, v, o) => mul(o.a, 0.42 + 0.68 * folds(u, v, o.s, 3, 5)),
  knit: (u, v, o) => {
    const row = v * 15 + Math.abs(((u * 26) % 1) - 0.5) * 0.45, k = Math.floor(row) % 6, c = [o.a, o.b, o.a, o.c, o.b, o.c][k];
    const zig = k === 3 && ((u * 26 + Math.floor(row)) % 2) < 1 ? o.a : c;
    return mul(zig, (0.45 + 0.5 * folds(u, v, o.s, 3, 4)) * (0.82 + 0.3 * Math.abs(Math.sin(v * 15 * Math.PI))) + ((((u * 52) | 0) & 1) ? 0.04 : -0.04));
  },
  plaid: (u, v, o) => { const x = (u * 9) % 1, y = (v * 9) % 1; let c = mix(o.a, o.b, (x < 0.45 ? 0.45 : 0) + (y < 0.45 ? 0.45 : 0)); if (x > 0.7 && x < 0.78 || y > 0.7 && y < 0.78) c = mix(c, o.c, 0.55); return mul(c, 0.4 + 0.65 * folds(u, v, o.s)); },
  camo: (u, v, o) => { const n = fbm(u, v, 5, 5, o.s, 3), m = fbm(u, v, 6, 6, o.s + 9, 3); return mul(n > 0.56 ? o.b : m > 0.55 ? o.c : o.a, 0.45 + 0.6 * folds(u, v, o.s)); },
};
const cloth = (o, u, v) => CLOTH[o.type](u, v, o);

export const RECT = { torso: [0, 0, 256, 224], sleeve: [256, 0, 128, 224], legs: [384, 0, 128, 288], head: [0, 224, 256, 192], hair: [256, 288, 128, 128], hand: [384, 288, 64, 64], shoe: [384, 352, 128, 64] };
const SKIN = { pale: rgb(0xc99a7c), tan: rgb(0xb07a55), brown: rgb(0x7a4d34), dark: rgb(0x53331f) };

// u: 0.5 = front. v: 0 = top.
export function outfit(o) {
  const c = canvas(512, 416), top = { s: o.s, ...o.top }, pants = { s: o.s + 60, ...o.legs }, skin = SKIN[o.skin], hair = rgb(o.hair);
  paint(c, RECT.torso, (u, v) => {
    let p = cloth(top, u, v);
    const side = Math.abs(Math.abs(u - 0.5) - 0.25), front = Math.abs(u - 0.5);
    let k = 1.12 - 0.42 * v - 0.4 * ss(0.09, 0, side) * ss(0.1, 0.4, v); // light from above, dark under the arms
    if (v > 0.9) { p = mul(o.rib ? rgb(o.rib) : top.a, 0.42 + 0.3 * Math.abs(Math.sin(u * 190))); k = 0.85; }
    if (v > 0.875 && v < 0.9) k *= 0.45;
    if (v < 0.085) { p = mul(o.collar ? rgb(o.collar) : top.a, 0.5 + 0.5 * fbm(u, v, 24, 8, 3, 2)); k = 0.95; }
    if (v > 0.085 && v < 0.11) k *= 0.5;
    if (o.zip) {
      if (front < 0.008) return v < 0.9 ? [150, 142, 128] : p;
      if (front < 0.022) k *= 0.55;
      if (Math.abs(v - 0.27 - 0.03 * Math.cos(u * 12.6)) < 0.006 && front > 0.25) k *= 0.5; // back yoke seam
      if (Math.abs(front - 0.13) < 0.045 && Math.abs(v - 0.66 - (front - 0.13)) < 0.012) k *= 0.35; // pockets
    }
    return mul(p, k);
  });
  paint(c, RECT.sleeve, (u, v) => {
    let k = 1.12 - 0.35 * v - 0.3 * ss(0.12, 0, Math.abs(u - 0.25)) - 0.22 * ss(0.09, 0, Math.abs(v - 0.5 - 0.05 * Math.sin(u * 25)));
    if (v > 0.93) return mul(o.rib ? rgb(o.rib) : top.a, 0.5);
    if (v > 0.9) k *= 0.5;
    if (o.stripes && Math.abs(((u * 24) % 2) - 1) < 0.45 && u > 0.6 && u < 0.86) return mul([215, 208, 192], k * 0.85);
    return mul(cloth(top, u, v), k);
  });
  paint(c, RECT.legs, (u, v) => {
    let k = 1.05 - 0.25 * v - 0.5 * ss(0.2, 0.0, v);
    k += 0.28 * blob(u, v, 0.5, 0.52, 0.16, 0.07) - 0.28 * ss(0.05, 0, Math.abs(v - 0.6 - 0.04 * Math.sin(u * 19))); // worn knee, crease behind it
    if (Math.abs(u - 0.75) < 0.012) k *= 0.68;
    if (v > 0.96) k *= 0.6;
    const mudK = ss(0.78, 1, v + (fbm(u, v, 6, 6, 4, 3) - 0.5) * 0.5) * 0.7; // muddy hems
    return mix(mul(cloth(pants, u, v), k), [58, 44, 30], mudK);
  });
  paint(c, RECT.head, (u, v) => {
    const f = Math.abs(u - 0.5), n = fbm(u, v, 24, 24, o.s, 3);
    let k = 0.86 + 0.24 * n;
    k += 0.2 * blob(u, v, 0.5, 0.24, 0.11, 0.09) + 0.18 * blob(f, v, 0.105, 0.49, 0.045, 0.05) + 0.16 * blob(u, v, 0.5, 0.45, 0.014, 0.09) + 0.1 * blob(u, v, 0.5, 0.68, 0.04, 0.035);
    k -= 0.48 * blob(f, v, 0.068, 0.385, 0.045, 0.042); // eye sockets
    k -= 0.4 * blob(f, v, 0.034, 0.525, 0.014, 0.014) + 0.25 * blob(u, v, 0.5, 0.63, 0.05, 0.014) + 0.3 * blob(f, v, 0.16, 0.6, 0.035, 0.09);
    k -= 0.45 * ss(0.7, 0.85, v) + 0.2 * ss(0.17, 0.27, f);
    let p = mul(skin, clamp(k, 0.15, 1.35));
    p = mix(p, [120, 52, 44], 0.55 * blob(u, v, 0.5, 0.585, 0.045, 0.017)); // lips
    if (Math.abs(v - 0.585) < 0.006 && f < 0.045) p = mul(p, 0.4);
    if (f > 0.035 && f < 0.105 && Math.abs(v - 0.335 - (f - 0.07) * 0.25) < 0.012) p = mix(p, mul(hair, 0.45), 0.85); // brows
    if (Math.hypot((f - 0.07) / 0.037, (v - 0.392) / 0.02) < 1) p = Math.hypot((f - 0.066) / 0.016, (v - 0.394) / 0.016) < 1 ? (Math.hypot(f - 0.06, (v - 0.386) * 1.3) < 0.006 ? [240, 236, 228] : [22, 16, 14]) : [214, 204, 190]; // big cartoon eyes
    if (o.beard) {
      const m = Math.max(ss(0.56, 0.64, v + f * 0.35) * ss(0.27, 0.2, f), blob(u, v, 0.5, 0.55, 0.05, 0.014)) * ss(0.85, 0.74, v);
      if (!(Math.abs(v - 0.587) < 0.017 && f < 0.04)) p = mix(p, mul(mix(hair, [70, 50, 40], 0.5), 0.35 + 0.5 * hash((u * 256) | 0, (v * 192) | 0, 4)), m * o.beard);
    }
    if (o.glasses) {
      const lens = Math.hypot((f - 0.072) / 0.05, (v - 0.395) / 0.05) ** 2 < 1 || (f > 0.03 && f < 0.12 && Math.abs(v - 0.38) < 0.028);
      if (lens) p = mix([14, 13, 18], [120, 128, 160], 0.8 * ss(0.03, 0, Math.abs(v - 0.37 + (u - 0.5) * 0.3 + 0.012)));
      else if (Math.abs(v - 0.37) < 0.011 && f < 0.27) p = [20, 18, 20];
    }
    const hairline = Math.max(ss(0.2, 0.17, v), ss(0.255, 0.275, f) * ss(0.62, 0.58, v)); // under the hair
    return mix(p, mul(hair, 0.35 + 0.5 * n), hairline);
  });
  paint(c, RECT.hair, (u, v) => {
    if (o.hat) return mul(rgb(o.hat), (0.45 + 0.4 * Math.abs(Math.sin(u * 28 * Math.PI)) + 0.2 * fbm(u, v, 6, 6, 2, 3)) * (v > 0.68 ? 1.15 : v > 0.64 ? 0.5 : 1.15 - v * 0.4));
    const st = fbm(u, v, 34, 3, o.s, 3);
    return mul(mix(hair, [255, 236, 200], ss(0.55, 0.8, st) * 0.3), 0.25 + 1.15 * st - 0.35 * ss(0.6, 1, v));
  });
  paint(c, RECT.hand, (u, v) => mul(skin, 0.68 + 0.3 * fbm(u, v, 6, 6, 8, 3) - (v > 0.55 && Math.abs(((u * 8) % 1) - 0.5) > 0.4 ? 0.28 : 0)));
  paint(c, RECT.shoe, (u, v) => {
    const g = 0.65 + 0.4 * fbm(u, v, 8, 6, 12, 3);
    if (v > 0.72) return mul([198, 190, 172], g * (v > 0.94 ? 0.4 : 0.95));
    const st = Math.abs((((u * 11 + v * 2) % 2) + 2) % 2 - 1) < 0.35 && u > 0.35 && u < 0.7;
    return mix(mul(rgb(st ? 0x24222a : o.shoes ?? 0xd6cfbe), g), [70, 54, 36], 0.4 * ss(0.4, 0.75, fbm(u, v, 5, 5, 31, 3)));
  });
  return toTex(c, { repeat: false, soft: true });
}

// ---------- World
const once = {};
export function tex(name) { return (once[name] ??= MAKE[name]()); }
const MAKE = {
  grass: () => square(256, (u, v) => {
    const big = fbm(u, v, 4, 4, 1, 4), blade = fbm(u, v, 56, 40, 2, 2), dry = fbm(u, v, 7, 7, 3, 4);
    const p = mix([74, 90, 42], [150, 138, 78], ss(0.42, 0.7, dry));
    return mul(p, 0.4 + 0.5 * big + 0.65 * blade * blade * 1.5);
  }),
  dirt: () => square(256, (u, v) => {
    const a = fbm(u, v, 5, 5, 11, 5), b = fbm(u, v, 40, 14, 12, 2), peb = vn(u * 40, v * 40, 40, 40, 13);
    return mul(mix([84, 62, 42], [122, 96, 66], a), 0.45 + 0.6 * b + (peb > 0.86 ? 0.35 : 0) - 0.25 * ss(0.5, 0.65, a));
  }),
  wall: () => square(256, (u, v) => { // dry-stone wall: rows of flat, uneven stones
    const row = v * 11 + (vn(u * 8, v * 11, 8, 11, 4) - 0.5) * 0.5, R = Math.floor(row), wd = 7 + (hash(((R % 11) + 11) % 11, 1, 5) * 4 | 0), q = u * wd + hash(R, 2, 5), Q = Math.floor(q) % wd;
    const ex = Math.min(q % 1, 1 - (q % 1)) / wd * 11, ey = Math.min(row - R, 1 - row + R), gap = ss(0.02, 0.16, Math.min(ex * 1.4, ey));
    const p = mix([126, 112, 88], [160, 148, 122], hash(Q, R, 6)), moss = ss(0.55, 0.75, fbm(u, v, 6, 6, 9, 4));
    return mul(mix(p, [84, 92, 50], moss * 0.6), (0.16 + 0.84 * gap) * (0.55 + 0.6 * fbm(u, v, 30, 30, 7, 3)) * (0.8 + 0.3 * (1 - row + R)));
  }),
  rock: () => square(128, (u, v) => { const n = fbm(u, v, 5, 5, 21, 5), cr = Math.abs(fbm(u, v, 4, 4, 22, 3) - 0.5); return mul(mix([112, 108, 104], [96, 104, 66], ss(0.5, 0.68, fbm(u, v, 4, 4, 23, 3))), 0.35 + 1.05 * n - (cr < 0.018 ? 0.4 : 0)); }),
  wood: () => square(128, (u, v) => { const pl = v * 6, P = Math.floor(pl), e = pl - P, g = fbm(u, v, 4, 60, 31 + P, 3); return mul(mix([128, 100, 68], [104, 94, 82], hash(P, 1, 8)), (0.4 + 0.95 * g) * (e < 0.06 || e > 0.95 ? 0.3 : 1) * (Math.hypot(u - 0.06, e - 0.5) < 0.05 ? 0.3 : 1)); }),
  hay: () => square(128, (u, v) => { const a = fbm(u, v, 8, 48, 41, 3), b = fbm(u, v, 48, 10, 42, 2); return mul([186, 150, 82], 0.2 + 0.7 * a + 0.6 * b); }),
  hayEnd: () => square(128, (u, v) => { const x = u - 0.5, y = v - 0.5, r = Math.hypot(x, y); return mul([180, 142, 76], 0.35 + 0.35 * Math.sin(r * 120 + Math.atan2(y, x)) ** 2 + 0.6 * fbm(u, v, 30, 30, 43, 2) - r * 0.35); }),
  slate: () => square(128, (u, v) => { const r = v * 14, R = Math.floor(r), q = u * 10 + (R & 1) / 2, Q = Math.floor(q) % 10; return mul([82, 80, 92], (0.5 + 0.55 * hash(Q, R, 51)) * (r - R > 0.85 || q % 1 < 0.07 ? 0.45 : 1) * (0.75 + 0.5 * fbm(u, v, 8, 8, 52, 3))); }),
  house: () => square(256, (u, v) => {
    const row = v * 22, R = Math.floor(row), q = u * 12 + (R & 1) / 2, Q = Math.floor(q) % 12, gap = Math.min(row - R, (q % 1) * 1.6);
    let p = mul(mix([158, 138, 102], [136, 124, 104], hash(Q, R, 61)), (gap < 0.13 ? 0.5 : 0.8 + 0.25 * hash(Q, R, 62)) * (0.6 + 0.6 * fbm(u, v, 5, 5, 63, 4)));
    for (const [cx, cy] of [[0.24, 0.3], [0.76, 0.3], [0.24, 0.72], [0.76, 0.72]]) {
      const x = Math.abs(u - cx), y = Math.abs(v - cy);
      if (x < 0.1 && y < 0.11) p = [176, 168, 150];
      if (x < 0.085 && y < 0.095) p = x < 0.006 || Math.abs(y - 0.03) < 0.005 ? [176, 168, 150] : cy < 0.5 === cx < 0.5 ? mix([255, 190, 96], [210, 120, 50], v * 2 % 1) : mix([30, 32, 46], [96, 100, 130], ss(0.1, -0.05, u - cx + v - cy));
    }
    if (Math.abs(u - 0.5) < 0.075 && v > 0.6) p = mul([74, 40, 32], 0.6 + 0.6 * fbm(u, v, 40, 4, 64, 2));
    return p;
  }),
  rind: () => square(128, (u, v) => { const n = fbm(u, v, 8, 5, 71, 4); return Math.abs(v - 0.5) < 0.09 ? mul([146, 30, 26], 0.75 + 0.4 * n) : mul(mix([206, 132, 46], [232, 176, 84], n), 0.6 + 0.6 * n); }),
  face: () => square(128, (u, v) => { const r = Math.hypot(u - 0.5, v - 0.5), n = fbm(u, v, 9, 9, 72, 4); return mul([228, 158, 62], (0.62 + 0.55 * n) * (r > 0.44 ? 0.72 : 1) * (Math.abs(r - 0.33) < 0.012 ? 0.7 : 1)); }),
  puddle: () => square(128, (u, v) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2 + (fbm(u, v, 6, 6, 81, 3) - 0.5) * 0.7, wet = ss(0.62, 0.4, r + (fbm(u, v, 5, 5, 82, 3) - 0.5) * 0.6);
    return [...mix(mul([74, 53, 34], 0.5 + 0.8 * fbm(u, v, 14, 14, 83, 3)), [112, 112, 138], wet * 0.75), r < 0.86 ? 255 : 0];
  }, { repeat: false }),
  // Double Gloucester: an orange-brown rind pressed with cloth, mottled where it has aged
  rindReal: () => cheese(false), rindBump: () => cheese(true),
  paste: () => square(512, (u, v) => { // the cut inside: smooth, pale orange, a few tiny holes and cracks
    const n = fbm(u, v, 6, 6, 101, 5), hole = vn(u * 70, v * 70, 70, 70, 102) > 0.93 ? 0.8 : 1, crack = Math.abs(fbm(u, v, 3, 3, 103, 4) - 0.5) < 0.006 ? 0.82 : 1;
    return mul(mix([226, 152, 62], [240, 176, 84], n), (0.9 + 0.15 * n) * hole * crack);
  }),
  soft: () => square(128, (u, v) => { const r = Math.hypot(u - 0.5, v - 0.5) * 2, k = Math.max(0, 1 - r) ** 1.8 * 255; return [255, 255, 255, k]; }, { repeat: false }),
  puddleMask: () => square(256, (u, v) => { // where a puddle is wet: a ragged blob
    const r = Math.hypot(u - 0.5, v - 0.5) * 2 + (fbm(u, v, 6, 6, 81, 4) - 0.5) * 0.7, k = ss(0.95, 0.75, r) * 255;
    return [k, k, k];
  }, { repeat: false }),
  tuft: () => { // long grass
    const c = canvas(64, 64), g = c.getContext('2d'); g.lineCap = 'round';
    for (let i = 0; i < 46; i++) { const h = hash(i, 1, 9), x = 8 + 48 * hash(i, 2, 9), q = 0.5 + 0.6 * hash(i, 3, 9); g.strokeStyle = `rgb(${120 * q | 0},${118 * q | 0},${58 * q | 0})`; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, 64); g.quadraticCurveTo(x, 40, x + (h - 0.5) * 40, 58 - 54 * hash(i, 4, 9)); g.stroke(); }
    return toTex(c, { repeat: false });
  },
  bare: () => tree(5), bare2: () => tree(18),
  pine: () => {
    const c = canvas(128, 256), g = c.getContext('2d');
    g.fillStyle = '#2a2320'; g.fillRect(61, 30, 6, 226);
    for (let i = 0; i < 1500; i++) { const t = Math.sqrt(hash(i, 1, 7)), y = 8 + t * 212, w = (6 + t * 52) * (0.72 + 0.28 * Math.sin(y * 0.36)), x = 64 + (hash(i, 2, 7) * 2 - 1) * w, q = 0.45 + 0.6 * hash(i, 3, 7) + (x < 64 ? -0.12 : 0.14); g.strokeStyle = `rgb(${46 * q | 0},${60 * q | 0},${44 * q | 0})`; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (x - 64) * 0.18, y + 11); g.stroke(); }
    return toTex(c, { repeat: false });
  },
  banner: () => {
    const c = canvas(512, 64), g = c.getContext('2d');
    paint(c, [0, 0, 512, 64], (u, v) => mul([140, 34, 26], 0.5 + 0.7 * folds(u * 4 % 1, v, 5, 4, 2)));
    g.fillStyle = '#efe6d2'; g.textBaseline = 'middle';
    g.font = '800 44px "Helvetica Neue",Arial,sans-serif'; const a = g.measureText('big cheese ').width;
    g.font = '300 44px "Iowan Old Style",Georgia,serif'; const b = g.measureText('downhill').width, x = (512 - a - b) / 2;
    g.fillText('downhill', x + a, 34); g.font = '800 44px "Helvetica Neue",Arial,sans-serif'; g.fillText('big cheese', x, 34);
    return toTex(c, { repeat: false, soft: true });
  },
  wallBanner: () => {
    const c = canvas(512, 64), g = c.getContext('2d');
    paint(c, [0, 0, 512, 64], (u, v) => mul([38, 40, 70], 0.55 + 0.7 * folds(u * 4 % 1, v, 5, 4, 2)));
    g.fillStyle = '#efe6d2'; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.font = '800 44px "Helvetica Neue",Arial,sans-serif'; g.fillText('THE WALL', 256, 34);
    return toTex(c, { repeat: false, soft: true });
  },
  sky: () => { // golden hour: deep blue overhead, peach at the horizon, lit cloud undersides, a sun glow down the hill
    const c = canvas(1024, 512);
    paint(c, [0, 0, 1024, 512], (u, v) => {
      const e = clamp(1 - v * 2), sq = 1 / (0.25 + e), w = fbm(u, v, 5, 5, 91, 3) - 0.5;
      const n = fbm(u + w * 0.05, v * sq * 0.9 + w * 0.12, 15, 9, 92, 6), m = fbm(u, v * sq, 9, 7, 95, 4);
      const sun = blob(u, v, 0.7, 0.47, 0.07, 0.06), glow = blob(u, v, 0.7, 0.5, 0.22, 0.16);
      let p = mix([246, 176, 120], [62, 64, 122], ss(0.02, 0.85, e));
      p = mix(p, [255, 214, 150], glow * 0.7);
      p = mix(p, mix([255, 196, 150], [236, 150, 160], e), ss(0.5, 0.72, n) * 0.85);
      p = mix(p, [104, 78, 114], ss(0.52, 0.76, m) * 0.6);
      p = mix(p, [255, 244, 210], ss(0.4, 0.9, sun));
      return mix([222, 166, 128], p, ss(0.0, 0.2, e)); // fades into the haze at the horizon
    });
    return toTex(c, { soft: true });
  },
  firstAid: () => {
    const c = canvas(128, 128), g = c.getContext('2d');
    paint(c, [0, 0, 128, 128], (u, v) => mul([226, 222, 210], 0.7 + 0.3 * folds(u, v, 7, 3, 2)));
    g.fillStyle = '#2f7a3e'; g.fillRect(52, 34, 24, 60); g.fillRect(34, 52, 60, 24);
    return toTex(c, { repeat: false });
  },
};
function cheese(bump) {
  const c = canvas(1024, 512), d = c.getContext('2d').createImageData(1024, 512), D = d.data, H = new Float32Array(1024 * 512);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 1024; x++) { // height: cloth weave + lumps
    const u = x / 1024, v = y / 512, weave = Math.sin(x * 0.9) * Math.sin(y * 0.9 + Math.sin(x * 0.45) * 0.6) * 0.5 + 0.5;
    H[y * 1024 + x] = weave * 0.35 + fbm(u, v, 12, 6, 111, 4) * 0.9 + fbm(u, v, 48, 24, 112, 2) * 0.3;
  }
  for (let y = 0; y < 512; y++) for (let x = 0; x < 1024; x++) {
    const i = (y * 1024 + x) * 4, u = x / 1024, v = y / 512, h = H[y * 1024 + x];
    if (bump) { // turn the height into a bump picture
      const dx = H[y * 1024 + ((x + 1) % 1024)] - H[y * 1024 + ((x + 1023) % 1024)], dy = H[((y + 1) % 512) * 1024 + x] - H[((y + 511) % 512) * 1024 + x];
      const nx = -dx * 3, ny = -dy * 3, l = Math.hypot(nx, ny, 1);
      D[i] = (nx / l * 0.5 + 0.5) * 255; D[i + 1] = (-ny / l * 0.5 + 0.5) * 255; D[i + 2] = (1 / l * 0.5 + 0.5) * 255; D[i + 3] = 255; continue;
    }
    const age = fbm(u, v, 5, 3, 113, 5), spot = ss(0.62, 0.75, fbm(u, v, 20, 10, 114, 3));
    let p = mix([196, 104, 36], [168, 84, 34], age);
    p = mix(p, [120, 70, 38], spot * 0.5); p = mul(p, 0.78 + h * 0.3);
    D[i] = p[0]; D[i + 1] = p[1]; D[i + 2] = p[2]; D[i + 3] = 255;
  }
  c.getContext('2d').putImageData(d, 0, 0);
  const t = toTex(c); if (bump) t.colorSpace = T.NoColorSpace;
  return t;
}
function tree(seed) {
  const c = canvas(256, 256), g = c.getContext('2d'); let i = 0; g.lineCap = 'round';
  const r = () => hash(i++, seed, 77);
  (function branch(x, y, a, len, w) {
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len, k = 26 + 26 * r();
    g.strokeStyle = `rgb(${k + 10 | 0},${k + 3 | 0},${k | 0})`; g.lineWidth = Math.max(1.3, w); g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
    if (len < 11) return;
    const n = r() < 0.35 ? 3 : 2;
    for (let j = 0; j < n; j++) branch(x2, y2, a + (j - (n - 1) / 2) * (0.55 + r() * 0.4) + (r() - 0.5) * 0.35, len * (0.7 + r() * 0.15), w * 0.66);
  })(128, 256, -Math.PI / 2, 56, 13);
  return toTex(c, { repeat: false });
}
