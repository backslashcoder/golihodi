import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Collapse every mesh under `root` into one mesh per material, with transforms
 * baked in. Static scenery only: hundreds of grass blades and stones become a
 * handful of draw calls.
 */
export function mergeStatic(root: THREE.Object3D): THREE.Group {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const byMat = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    let geo = (o.geometry as THREE.BufferGeometry).index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position!.count * 2), 2));
    }
    geo.applyMatrix4(m);
    // A mirrored transform turns triangles inside out: swap two corners back.
    if (m.determinant() < 0) geo = flipWinding(geo);
    const entry = byMat.get(o.material) ?? { geos: [], cast: false, receive: false };
    entry.geos.push(geo);
    entry.cast ||= o.castShadow;
    entry.receive ||= o.receiveShadow;
    byMat.set(o.material, entry);
  });
  const out = new THREE.Group();
  for (const [mat, e] of byMat) {
    const merged = mergeGeometries(e.geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = e.cast;
    mesh.receiveShadow = e.receive;
    out.add(mesh);
  }
  return out;
}

function flipWinding(geo: THREE.BufferGeometry) {
  for (const name of ['position', 'normal', 'uv']) {
    const a = geo.attributes[name] as THREE.BufferAttribute | undefined;
    if (!a) continue;
    const n = a.itemSize;
    const arr = a.array as Float32Array;
    for (let t = 0; t < a.count; t += 3) {
      for (let k = 0; k < n; k++) {
        const i1 = (t + 1) * n + k;
        const i2 = (t + 2) * n + k;
        const tmp = arr[i1]!;
        arr[i1] = arr[i2]!;
        arr[i2] = tmp;
      }
    }
  }
  return geo;
}
