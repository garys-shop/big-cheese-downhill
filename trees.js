// Trees and long grass made from photographed twigs, leaves and grass (Poly Haven, CC0).
// Real tree models are millions of triangles; these are a few thousand, so hundreds can line the hill.
import * as T from 'three';
import { photo, single } from './photo.js';
import { rng } from './sim.js';

// Where each twig and grass clump sits in its photo (pixels in a 1024 picture: left, top, right, bottom)
const TWIGS = [[187, 40, 440, 320], [667, 40, 960, 373], [307, 400, 653, 800], [640, 453, 973, 853]];
const TUFTS = [[205, 765, 500, 905], [600, 775, 830, 882], [30, 890, 200, 1002], [255, 910, 505, 1010], [590, 900, 800, 1010]];
const LEAVES = [[13, 13, 147, 520], [173, 21, 347, 400], [368, 32, 493, 427], [528, 48, 667, 373], [707, 21, 840, 421], [13, 640, 187, 1013], [219, 592, 360, 1013], [427, 619, 573, 1013]];
const uvOf = ([l, t, r, b]) => [l / 1024, 1 - b / 1024, r / 1024, 1 - t / 1024];

class Builder {
  P = []; UV = []; N = []; I = [];
  quad(a, b, c, d, [u0, v0, u1, v1], n) { // a b along the bottom, c d along the top
    const k = this.P.length / 3;
    for (const [p, u, v] of [[a, u0, v0], [b, u1, v0], [c, u1, v1], [d, u0, v1]]) { this.P.push(p.x, p.y, p.z); this.UV.push(u, v); this.N.push(n.x, n.y, n.z); }
    this.I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tube(p0, p1, r0, r1, seg = 6, vScale = 1) { // a tapering branch with bark wrapped round it
    const dir = p1.clone().sub(p0), len = dir.length(); dir.normalize();
    const side = Math.abs(dir.y) < 0.95 ? new T.Vector3(0, 1, 0) : new T.Vector3(1, 0, 0), x = side.cross(dir).normalize(), y = dir.clone().cross(x);
    const k = this.P.length / 3;
    for (let j = 0; j <= 1; j++) for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, n = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a)), r = j ? r1 : r0, c = j ? p1 : p0;
      this.P.push(c.x + n.x * r, c.y + n.y * r, c.z + n.z * r); this.UV.push(i / seg, (j * len) / vScale); this.N.push(n.x, n.y, n.z);
    }
    for (let i = 0; i < seg; i++) { const a = k + i, b = k + seg + 1 + i; this.I.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  done() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.UV, 2));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.N, 3)); g.setIndex(this.I);
    return g;
  }
}
const V = (x, y, z) => new T.Vector3(x, y, z);

// A fir: a straight trunk and rings of drooping branches, each branch a few photographed twigs
export function firGeometry(seed, H = 11) {
  const r = rng(seed), bark = new Builder(), leaf = new Builder();
  bark.tube(V(0, -0.5, 0), V(0, H, 0), 0.26, 0.03, 8, 2.5);
  for (let y = 1.6; y < H - 0.2; y += 0.42 + r() * 0.2) {
    const up = (y - 1.6) / (H - 1.6), L = (1 - up) * 2.7 + 0.35, n = 5 + ((r() * 3) | 0), turn = r() * 6;
    for (let b = 0; b < n; b++) {
      const a = turn + (b / n) * Math.PI * 2 + (r() - 0.5) * 0.5, out = V(Math.cos(a), 0, Math.sin(a)), across = V(-out.z, 0, out.x);
      const droop = 0.25 + r() * 0.35, base = V(0, y, 0), w = 0.55 + L * 0.28;
      for (let s = 0; s < L; s += 0.75) { // twigs one after another along the branch, in a cross so they have depth
        const len = Math.min(1, L - s) * 1.05 + 0.25, p0 = base.clone().addScaledVector(out, s).add(V(0, -s * droop, 0)), dir = out.clone().add(V(0, -droop - 0.1, 0)).normalize(), p1 = p0.clone().addScaledVector(dir, len);
        const n1 = V(0, 1, 0).addScaledVector(out, 0.5).normalize(), uv = uvOf(TWIGS[(r() * 4) | 0]);
        for (const [ax, nn] of [[across, n1], [dir.clone().cross(across).normalize(), out]]) {
          const h = ax.clone().multiplyScalar(w / 2);
          leaf.quad(p0.clone().sub(h), p0.clone().add(h), p1.clone().add(h), p1.clone().sub(h), uv, nn);
        }
      }
    }
  }
  // the very top
  const uv = uvOf(TWIGS[0]);
  for (const a of [0, Math.PI / 2]) { const h = V(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4); leaf.quad(V(0, H - 1.2, 0).sub(h), V(0, H - 1.2, 0).add(h), V(0, H + 0.3, 0).add(h), V(0, H + 0.3, 0).sub(h), uv, V(0, 1, 0)); }
  return { bark: bark.done(), leaf: leaf.done() };
}

// A broadleaf tree: forking branches with clumps of leaves on the ends
export function oakGeometry(seed, H = 10) {
  const r = rng(seed), bark = new Builder(), leaf = new Builder(), tips = [];
  (function branch(p0, dir, len, rad, depth) {
    const p1 = p0.clone().addScaledVector(dir, len);
    bark.tube(p0, p1, rad, rad * 0.68, depth < 2 ? 7 : 5, 2);
    if (depth >= 4 || len < 0.8) { tips.push(p1); return; }
    if (depth >= 2) tips.push(p1.clone().lerp(p0, 0.4));
    const n = depth === 0 ? 3 + ((r() * 2) | 0) : 2 + (r() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, spread = depth === 0 ? 0.75 : 0.55, d = dir.clone().add(V(Math.cos(a) * spread, 0.15 + r() * 0.2, Math.sin(a) * spread)).normalize();
      branch(p1, d, len * (0.62 + r() * 0.15), rad * 0.62, depth + 1);
    }
  })(V(0, -0.5, 0), V((r() - 0.5) * 0.15, 1, (r() - 0.5) * 0.15).normalize(), H * 0.42, 0.34, 0);
  // Leaf clumps: cards facing every way round each branch end, shaded darker inside the crown
  const mid = tips.reduce((a, p) => a.add(p), V(0, 0, 0)).multiplyScalar(1 / tips.length);
  for (const p of tips) for (let k = 0; k < 3; k++) {
    const c = p.clone().add(V((r() - 0.5) * 1.4, (r() - 0.3) * 1.1, (r() - 0.5) * 1.4)), s = 1.1 + r() * 0.8, a = r() * Math.PI, tilt = (r() - 0.5) * 0.9;
    const h = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(s), up = V(0, s, 0).addScaledVector(V(-Math.sin(a), 0, Math.cos(a)), tilt * s);
    const n = c.clone().sub(mid).add(V(0, 1.2, 0)).normalize(), q = (r() * 4) | 0, uv = [(q % 2) / 2, ((q / 2) | 0) / 2, (q % 2) / 2 + 0.5, ((q / 2) | 0) / 2 + 0.5];
    leaf.quad(c.clone().sub(h).sub(up), c.clone().add(h).sub(up), c.clone().add(h).add(up), c.clone().sub(h).add(up), uv, n);
  }
  return { bark: bark.done(), leaf: leaf.done() };
}

// A clump of long grass: two crossed cards cut from the grass photo
export function tuftGeometry(i) {
  const g = new Builder(), uv = uvOf(TUFTS[i % TUFTS.length]), [l, t, rr, b] = TUFTS[i % TUFTS.length], w = ((rr - l) / (b - t)) * 0.45;
  for (const a of [0, 1.05, 2.1]) { // three cards at 60°, leaning out a little, so no X shows from above
    const h = V(Math.cos(a) * w, 0, Math.sin(a) * w), lean = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.12 * (a ? 1 : -1));
    g.quad(V(0, 0, 0).sub(h), V(0, 0, 0).add(h), V(0, 0.45, 0).add(h).add(lean), V(0, 0.45, 0).sub(h).add(lean), uv, V(0, 1, 0));
  }
  return g.done();
}

// Leaf clumps are painted once at start-up from single photographed leaves: 4 clumps in one 1024 picture
function leafClumps() {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace;
  const a = new Image(), d = new Image(); let n = 0;
  const go = () => {
    if (++n < 2) return;
    const sheet = document.createElement('canvas'); sheet.width = sheet.height = 1024;
    const s = sheet.getContext('2d', { willReadFrequently: true }); s.drawImage(a, 0, 0);
    const al = s.getImageData(0, 0, 1024, 1024); s.drawImage(d, 0, 0); const px = s.getImageData(0, 0, 1024, 1024);
    for (let i = 0; i < px.data.length; i += 4) px.data[i + 3] = al.data[i];
    s.putImageData(px, 0, 0);
    const g = c.getContext('2d'), r = rng(5);
    for (let q = 0; q < 4; q++) {
      const cx = (q % 2) * 512 + 256, cy = 1024 - (((q / 2) | 0) * 512 + 256); // matches the card's picture corner (pictures start at the bottom)
      for (let i = 0; i < 260; i++) {
        const rad = Math.sqrt(r()) * 215, ang = r() * Math.PI * 2, x = cx + Math.cos(ang) * rad, y = cy + Math.sin(ang) * rad * 0.85, [l, t, rr, b] = LEAVES[(r() * 8) | 0], len = 38 + r() * 22;
        g.save(); g.translate(x, y); g.rotate(r() * Math.PI * 2);
        g.filter = `brightness(${(0.55 + 0.55 * r() - (y - cy) / 900).toFixed(2)}) saturate(${(0.8 + r() * 0.4).toFixed(2)})`;
        g.drawImage(sheet, l, t, rr - l, b - t, -len * 0.17, -len / 2, len * 0.34, len); g.restore();
      }
    }
    tex.needsUpdate = true;
  };
  a.onload = d.onload = go; a.src = 'assets/island_tree_01_leaves_alpha.jpg'; d.src = 'assets/island_tree_01_leaves_diff.jpg';
  return tex;
}

let mats;
export function treeMaterials(mat) {
  if (mats) return mats;
  const bark = photo('fir_tree_01_bark', 1, { arm: false });
  return (mats = {
    bark: mat({ ...bark, roughness: 0.95 }),
    fir: mat({ card: true, map: single('fir_tree_01_twig_diff'), alphaMap: single('fir_tree_01_twig_alpha', false), alphaTest: 0.45, side: T.DoubleSide, roughness: 0.85 }),
    oak: mat({ card: true, map: leafClumps(), alphaTest: 0.5, side: T.DoubleSide, roughness: 0.8 }),
    tuft: mat({ card: true, map: single('grass_medium_01_diff'), alphaMap: single('grass_medium_01_alpha', false), alphaTest: 0.4, side: T.DoubleSide, roughness: 0.9 }),
  });
}
