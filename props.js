// Scanned props from Sketchfab (credits in assets/models/CREDITS.txt). Each one is loaded once,
// stood upright on the ground, centred, its long side turned along x, and sized in metres.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SIZE = { // file → how big it really is: w = length of its long side, or hgt = its height
  hay_bale: { w: 1.75, sink: 0.04 },
  hay_bales: { w: 2.2, sink: 0.03 },
  gray_big_rock: { w: 2.4, sink: 0.25 },
  stump_in_the_meadow_3: { w: 1.2, sink: 0.08 },
  boubin_stump: { w: 1.4, sink: 0.08 },
  small_wood_stack: { w: 2.0, sink: 0.05 },
  wood_chopping_trunk_base: { hgt: 0.55, sink: 0.02 },
};
const P = {};

export async function loadProps() {
  const loader = new GLTFLoader();
  const only = new URLSearchParams(location.search).get('props'); // test switch: ?props=none or ?props=hay_bale,gray_big_rock
  await Promise.all(Object.entries(SIZE).filter(([n]) => only == null || only.split(',').includes(n)).map(async ([name, s]) => {
    const gltf = await loader.loadAsync(`assets/props/${name}.glb`);
    gltf.scene.updateMatrixWorld(true);
    const parts = [], box = new T.Box3();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      // scans can carry broken surface directions; one bad value turns the whole glow pass white, so clean them
      geo.deleteAttribute('tangent');
      const nrm = geo.attributes.normal;
      if (nrm) for (let i = 0; i < nrm.count; i++) { const x = nrm.getX(i), y = nrm.getY(i), z = nrm.getZ(i), l = Math.hypot(x, y, z); if (!(l > 1e-6)) nrm.setXYZ(i, 0, 1, 0); else nrm.setXYZ(i, x / l, y / l, z / l); }
      else geo.computeVertexNormals();
      geo.computeBoundingBox(); box.union(geo.boundingBox);
      const m = o.material; m.envMapIntensity = 0.9; if (m.map) m.map.anisotropy = 8;
      if (m.transparent) { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true; } // straw fuzz: cut out, not see-through
      if (!m.alphaTest) { m.side = T.FrontSide; m.shadowSide = T.FrontSide; }
      parts.push({ geo, mat: m });
    });
    const size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3());
    const turn = size.z > size.x ? Math.PI / 2 : 0, k = s.w ? s.w / Math.max(size.x, size.z) : s.hgt / size.y;
    for (const p of parts) { p.geo.translate(-mid.x, -box.min.y, -mid.z).rotateY(turn).scale(k, k, k).translate(0, -s.sink, 0); p.geo.computeBoundingSphere(); }
    P[name] = parts;
  }));
}

export const prop = (name) => P[name] ?? [];
