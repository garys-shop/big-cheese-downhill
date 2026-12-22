// GPU-compressed textures (.ktx2): they stay compressed in graphics memory, about 5x smaller than a photo once it's on the GPU.
// ktx(url) hands back a texture straight away and fills it in when the file has arrived, so it works wherever a normal texture would.
import * as T from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
export const KTX = !/[?&]ktx=0\b/.test(location.search); // ?ktx=0 = use the plain photos instead (for comparing)
let kl = null; const queue = [];
export function initKTX(renderer) {
  kl = new KTX2Loader().setTranscoderPath('addons/libs/basis/').detectSupport(renderer);
  queue.splice(0).forEach((go) => go());
}
export function ktx(url) {
  const t = new T.CompressedTexture(); t.flipY = false; t.generateMipmaps = false;
  const go = () => kl.load(url, (k) => {
    t.image = k.image; t.mipmaps = k.mipmaps; t.format = k.format; t.type = k.type; t.minFilter = k.minFilter; t.magFilter = k.magFilter;
    if (t.colorSpace === T.NoColorSpace) t.colorSpace = k.colorSpace;
    t.needsUpdate = true;
  }, undefined, (e) => console.warn('ktx2 failed', url, e));
  if (kl) go(); else queue.push(go);
  return t;
}
