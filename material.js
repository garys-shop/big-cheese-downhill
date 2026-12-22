// Realistic surfaces: light bounces off them the way it does off real grass, stone and cloth.
import * as T from 'three';

export function mat({ dirt, card, ...opts } = {}) {
  const m = new T.MeshStandardMaterial({ roughness: 0.92, metalness: 0, ...opts });
  if (!dirt && !card) return m;
  m.onBeforeCompile = (s) => {
    let v = s.vertexShader, f = s.fragmentShader;
    if (dirt) { // the ground: grass worn through to wet mud where people run
      s.uniforms.uDirt = { value: dirt.map }; s.uniforms.uDirtR = { value: dirt.roughnessMap };
      v = 'attribute float worn; varying float vWorn; varying vec3 vWorld;\n' + v.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorn = worn; vWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
      f = 'uniform sampler2D uDirt, uDirtR; varying float vWorn; varying vec3 vWorld;\n' + f
        .replace('#include <map_fragment>', `
          // Two sizes of the same grass mixed, so the repeat doesn't show
          vec4 g1 = texture2D(map, vMapUv), g2 = texture2D(map, vMapUv * 0.27 + vec2(0.31, 0.17));
          float patchy = texture2D(map, vWorld.xz * 0.004).g;
          vec4 tx = mix(g1, g2, 0.4) * (0.82 + 0.5 * patchy);
          tx.rgb = mix(tx.rgb, tx.rgb * vec3(0.9, 1.08, 0.72), 0.5); // a touch greener: an English hill in spring
          vec4 dd = texture2D(uDirt, vMapUv * 0.6);
          float dirtK = smoothstep(0.5, 0.7, vWorn + (g1.g - 0.3) * -0.7) * 0.85;
          diffuseColor *= mix(tx, dd * vec4(1.35, 1.25, 1.1, 1.0), dirtK);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, texture2D(uDirtR, vMapUv * 0.6).g * 0.7, dirtK);`);
    }
    if (card) f = f.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;'); // leaves lit the same on both sides
    s.vertexShader = v; s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `real${dirt ? 1 : 0}${card ? 1 : 0}`;
  return m;
}
