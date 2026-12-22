// Realistic people: Microsoft Rocketbox characters (MIT licence), in public/assets/people.
// The game still moves its simple invisible skeleton exactly as before. Every frame those movements
// are copied onto the realistic skeleton, so running, wobbling and cartwheels look the same as always.
import * as T from 'three';
import { KTX, ktx } from './ktx.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export const YOU = 'Male_Adult_06';
export const RUNNERS = ['Male_Adult_01', 'Female_Adult_01', 'Male_Adult_02', 'Female_Adult_04', 'Male_Adult_04', 'Female_Adult_05', 'Male_Adult_05', 'Female_Adult_03', 'Male_Adult_07', 'Male_Adult_08'];
export const SPECTATORS = ['Male_Adult_03', 'Female_Adult_02', 'Male_Adult_07', 'Female_Adult_06', 'Male_Adult_04', 'Female_Adult_03'];
export const MEDIC = 'Medical_Male_01';
// Who you can be, with a first name to show in the chooser
export const CHOICES = [['Male_Adult_06', 'Rob'], ['Female_Adult_01', 'Jess'], ['Male_Adult_01', 'Dan'], ['Female_Adult_04', 'Mia'], ['Male_Adult_02', 'Sam'], ['Female_Adult_05', 'Ellie'], ['Male_Adult_04', 'Tom'], ['Female_Adult_03', 'Kate'], ['Male_Adult_05', 'Owen'], ['Female_Adult_02', 'Lucy'], ['Male_Adult_07', 'Jack'], ['Female_Adult_06', 'Nina'], ['Male_Adult_08', 'Ben'], ['Male_Adult_03', 'Luke']];
const ALL = [...new Set([YOU, ...RUNNERS, ...SPECTATORS, MEDIC])];

const SCALE = 0.95 / 89.5; // their hips (89.5 cm) line up with the simple skeleton's (0.95)
// simple skeleton bone → realistic skeleton bone
const OLD = { hips: 'Bip01_Pelvis', spine: 'Bip01_Spine', chest: 'Bip01_Spine2', head: 'Bip01_Head' };
for (const [s, S] of [['L', 'L'], ['R', 'R']]) Object.assign(OLD, { ['arm' + s]: `Bip01_${S}_UpperArm`, ['fore' + s]: `Bip01_${S}_Forearm`, ['hand' + s]: `Bip01_${S}_Hand`, ['leg' + s]: `Bip01_${S}_Thigh`, ['shin' + s]: `Bip01_${S}_Calf`, ['foot' + s]: `Bip01_${S}_Foot` });
const NEW = Object.fromEntries(Object.entries(OLD).map(([a, b]) => [b, a]));
const OLD_ORDER = ['hips', 'spine', 'chest', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'];
const OLD_PARENT = { hips: null, spine: 'hips', chest: 'spine', head: 'chest', armL: 'chest', foreL: 'armL', handL: 'foreL', armR: 'chest', foreR: 'armR', handR: 'foreR', legL: 'hips', shinL: 'legL', footL: 'shinL', legR: 'hips', shinR: 'legR', footR: 'shinR' };
// They are modelled with arms held out; the simple skeleton stands with arms down. Turn limbs to match first.
const AIM = [];
for (const m of [1, -1]) {
  const S = m > 0 ? 'R' : 'L';
  AIM.push([`Bip01_${S}_UpperArm`, `Bip01_${S}_Forearm`, [0.06 * m, -0.27, 0.01]], [`Bip01_${S}_Forearm`, `Bip01_${S}_Hand`, [0.03 * m, -0.25, -0.01]], [`Bip01_${S}_Hand`, `Bip01_${S}_Finger2`, [0.02 * m, -0.25, 0]],
    [`Bip01_${S}_Thigh`, `Bip01_${S}_Calf`, [0.01 * m, -0.4, 0]], [`Bip01_${S}_Calf`, `Bip01_${S}_Foot`, [0.005 * m, -0.41, 0.02]]);
}

const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
export const manager = new T.LoadingManager();
manager.setURLModifier((u) => (/specular/i.test(u) ? BLANK : KTX ? u.replace(/\.tga$/i, '.ktx2') : u.replace(/(opacity_color)\.tga$/i, '$1.png').replace(/\.tga$/i, '.jpg')));
if (KTX) { // their pictures come in compressed for the graphics card
  const plain = new T.TextureLoader();
  manager.addHandler(/\.tga$/i, { path: '', setPath(p) { this.path = p ?? ''; return this; }, load(f) { const u = manager.resolveURL(this.path + f); return u.startsWith('data:') ? plain.load(u) : ktx(u); } });
}
const loader = new FBXLoader(manager), templates = {};

function material(m) {
  const hair = /opacity/i.test(m.name), skin = /head/i.test(m.name);
  if (m.map) { m.map.colorSpace = T.SRGBColorSpace; m.map.anisotropy = 8; }
  return new T.MeshStandardMaterial({
    name: m.name, map: m.map, normalMap: m.normalMap, normalScale: new T.Vector2(1, -1), // their bump pictures are drawn the other way up
    roughness: skin ? 0.55 : 0.82, metalness: 0, alphaTest: hair ? 0.45 : 0, side: hair ? T.DoubleSide : T.FrontSide,
  });
}
async function load(name) {
  const o = await loader.loadAsync(`assets/people/${name}/${name}.fbx`), drop = [];
  o.traverse((c) => {
    if (c.isLight) drop.push(c);
    if (c.isMesh) { c.material = Array.isArray(c.material) ? c.material.map(material) : material(c.material); c.castShadow = c.receiveShadow = true; c.frustumCulled = false; }
  });
  drop.forEach((c) => c.removeFromParent());
  o.animations = [];
  const inner = new T.Group(); inner.rotation.y = Math.PI; inner.scale.setScalar(SCALE); inner.add(o); inner.updateMatrixWorld(true);
  const a = new T.Vector3(), b = new T.Vector3(), q = new T.Quaternion(), qw = new T.Quaternion(), qp = new T.Quaternion();
  for (const [bn, cn, dir] of AIM) {
    const bone = o.getObjectByName(bn), child = o.getObjectByName(cn);
    if (!bone || !child) continue;
    inner.updateMatrixWorld(true);
    const cur = child.getWorldPosition(b).sub(bone.getWorldPosition(a)).normalize();
    q.setFromUnitVectors(cur, a.set(...dir).normalize());
    bone.getWorldQuaternion(qw); bone.parent.getWorldQuaternion(qp);
    bone.quaternion.copy(qp.invert().multiply(q.multiply(qw)));
  }
  inner.updateMatrixWorld(true);
  const bones = []; o.traverse((c) => c.isBone && bones.push(c));
  templates[name] = { o, restM: bones.map((x) => x.getWorldQuaternion(new T.Quaternion())), restL: bones.map((x) => x.quaternion.clone()) };
  inner.remove(o);
}
export const loadPeople = () => Promise.all([...ALL.map(load), loadMoves()]);

// Recorded movement (Microsoft Rocketbox motion capture, MIT), made for exactly these skeletons
const MOVES = {}, MOVE_FILES = { run: 'run_fast_01', tired: 'run_injured', cheer: { m: 'cheer_01', f: 'cheer_02' }, idle: { m: 'idle_breathe_02', f: 'idle_breathe_02' } };
async function loadMoves() {
  const jobs = [];
  for (const sex of ['m', 'f']) for (const [k, v] of Object.entries(MOVE_FILES)) {
    const file = sex + '_' + (typeof v === 'string' ? v : v[sex]);
    jobs.push(new FBXLoader().loadAsync(`assets/anim/${file}.fbx`).then((o) => {
      const clip = o.animations[0], tracks = {};
      for (const tr of clip.tracks) { const [bone, prop] = tr.name.split('.'); if (prop === 'quaternion') tracks[bone] = tr; }
      (MOVES[sex] ??= {})[k] = { dur: clip.duration, tracks };
    }).catch(() => {}));
  }
  await Promise.all(jobs);
}

const q1 = new T.Quaternion(), q2 = new T.Quaternion();
// Mud that builds up: legs and shoes first, then blotches higher up. Only for your own runner (it needs its own materials).
export function muddy(real) {
  const u = { value: 0 }; // these models stand along z: 0 at the feet, about 183 at the head
  for (const m of real.meshes) {
    const list = Array.isArray(m.material) ? m.material : [m.material];
    const out = list.map((src) => {
      const mat = src.clone();
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uMud = u;
        sh.vertexShader = 'varying vec3 vMudP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMudP = position;');
        sh.fragmentShader = 'uniform float uMud; varying vec3 vMudP;\nfloat mh(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }\nfloat mn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);\n return mix(mix(mix(mh(i), mh(i + vec3(1,0,0)), f.x), mix(mh(i + vec3(0,1,0)), mh(i + vec3(1,1,0)), f.x), f.y), mix(mix(mh(i + vec3(0,0,1)), mh(i + vec3(1,0,1)), f.x), mix(mh(i + vec3(0,1,1)), mh(i + vec3(1,1,1)), f.x), f.y), f.z); }\n' +
          sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          { float low = 1.0 - smoothstep(5.0, 115.0, vMudP.z), n = mn(vMudP * 0.07) * 0.6 + mn(vMudP * 0.21) * 0.4;
            float m = smoothstep(1.0 - uMud * 0.8, 1.15 - uMud * 0.8, n * 0.55 + low * 0.75);
            m *= 1.0 - smoothstep(140.0, 152.0, vMudP.z); // never the face
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.15, 0.10) * (0.8 + n * 0.4), m * 0.8); }`);
      };
      mat.customProgramCacheKey = () => 'mud';
      return mat;
    });
    m.material = Array.isArray(m.material) ? out : out[0];
  }
  return u;
}

export function makeReal(name) {
  const t = templates[name] ?? templates[YOU], o = clone(t.o), inner = new T.Group();
  inner.rotation.y = Math.PI; inner.scale.setScalar(SCALE); inner.add(o); inner.updateMatrixWorld(true);
  const bones = []; o.traverse((c) => c.isBone && bones.push(c));
  bones.forEach((x, i) => x.quaternion.copy(t.restL[i]));
  const map = bones.map((x) => NEW[x.name]), parent = bones.map((x) => bones.indexOf(x.parent));
  // only bones on the way to a moving bone need working out; the rest (fingers, face) just follow
  const need = bones.map(() => false);
  bones.forEach((x, i) => { if (map[i]) for (let k = i; k >= 0 && !need[k]; k = parent[k]) need[k] = true; });
  const topQ = bones.map((x, i) => (parent[i] < 0 ? x.parent.getWorldQuaternion(new T.Quaternion()) : null));
  const meshes = []; o.traverse((c) => c.isMesh && meshes.push(c));
  for (const m of meshes) { // a generous bubble round the whole body, so people out of view are skipped but never wrongly
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    m.boundingSphere = m.geometry.boundingSphere.clone(); m.boundingSphere.radius *= 1.8; m.frustumCulled = true;
  }
  const oq = {}, mq = bones.map(() => new T.Quaternion());
  // for each recorded move: which bone follows which recorded track (the pelvis stays with the game, so lean and heading still work)
  const set = MOVES[/^Female/.test(name) ? 'f' : 'm'] ?? {}, play = {}, mv = new T.Quaternion();
  for (const [k, c] of Object.entries(set)) play[k] = { dur: c.dur, list: bones.map((x, i) => [i, c.tracks[x.name]]).filter(([i, tr]) => tr && !/^Bip01(_Pelvis)?$/.test(bones[i].name)).map(([i, tr]) => [bones[i], tr.createInterpolant()]) };
  return {
    // lay a recorded move over the pose, at time `t` (seconds, wraps) and strength `w` (0 to 1)
    move(k, t, w) {
      const p = play[k]; if (!p || w <= 0.01) return;
      const tt = ((t % p.dur) + p.dur) % p.dur;
      for (const [b, ip] of p.list) { const v = ip.evaluate(tt); mv.set(v[0], v[1], v[2], v[3]); b.quaternion.slerp(mv, w); }
    },
    dur(k) { return play[k]?.dur ?? 0; },
    group: inner, meshes,
    cast(on) { for (const m of meshes) m.castShadow = on; },
    drive(B) { // copy the simple skeleton's pose onto this one
      for (const n of OLD_ORDER) { const p = OLD_PARENT[n]; oq[n] = (oq[n] ?? new T.Quaternion()).copy(p ? oq[p] : q2.identity()).multiply(B[n].quaternion); }
      for (let i = 0; i < bones.length; i++) {
        if (!need[i]) continue;
        const pq = parent[i] < 0 ? topQ[i] : mq[parent[i]];
        if (map[i]) mq[i].copy(oq[map[i]]).multiply(t.restM[i]); else mq[i].copy(pq).multiply(t.restL[i]);
        bones[i].quaternion.copy(q1.copy(pq).invert().multiply(mq[i]));
      }
    },
  };
}

// Freeze a posed person into a plain shape (for the crowd, drawn by the hundred). Returns shape + materials, in `space`'s coordinates.
export function bake(real, space, shrink = 1) {
  space.updateMatrixWorld(true);
  const toSpace = new T.Matrix4().copy(space.matrixWorld).invert(), out = [];
  for (const m of real.meshes) {
    m.skeleton.update();
    const g = m.geometry.clone(), p = g.attributes.position, n = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const rel = new T.Matrix4().multiplyMatrices(toSpace, m.matrixWorld), skin = new T.Matrix4(), part = new T.Matrix4(), v = new T.Vector3(), nn = new T.Vector3(), nm = new T.Matrix3();
    const bm = m.skeleton.boneMatrices;
    for (let k = 0; k < p.count; k++) {
      skin.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let j = 0; j < 4; j++) { const w = sw.getComponent(k, j); if (!w) continue; part.fromArray(bm, si.getComponent(k, j) * 16); for (let e = 0; e < 16; e++) skin.elements[e] += part.elements[e] * w; }
      skin.premultiply(m.bindMatrixInverse).multiply(m.bindMatrix).premultiply(rel);
      v.fromBufferAttribute(p, k).applyMatrix4(skin).multiplyScalar(shrink); p.setXYZ(k, v.x, v.y, v.z);
      if (n) { nn.fromBufferAttribute(n, k).applyMatrix3(nm.getNormalMatrix(skin)).normalize(); n.setXYZ(k, nn.x, nn.y, nn.z); }
    }
    g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight');
    g.computeBoundingSphere();
    out.push({ geo: g, mat: m.material });
  }
  return out;
}
