// Photo-scanned textures from Poly Haven (CC0, free for any use), in public/assets.
import * as T from 'three';
import { KTX, ktx } from './ktx.js';

const loader = new T.TextureLoader(), cache = {};
let aniso = 8;
export const setAniso = (n) => { aniso = n; };

function load(file, srgb, repeat) {
  const key = file + repeat;
  if (cache[key]) return cache[key];
  const t = KTX ? ktx('assets/' + file + '.ktx2') : loader.load('assets/' + file + '.jpg');
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  return (cache[key] = t);
}

// Colour, bumps, and how shiny it is. The "arm" file packs ambient occlusion, roughness and metalness into one picture.
export function photo(id, repeat = 1, { arm = true } = {}) {
  const o = { map: load(id + '_diff', true, repeat), normalMap: load(id + '_nor_gl', false, repeat) };
  if (arm) { const a = load(id + '_arm', false, repeat); o.roughnessMap = a; o.aoMap = a; o.metalness = 0; }
  return o;
}
export const single = (file, srgb = true) => load(file, srgb, 1);
