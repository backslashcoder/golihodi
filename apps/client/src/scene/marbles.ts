import * as THREE from 'three';

/** Vane colours for the playing marbles: the coloured "cat's eye" inside clear glass. */
export const VANE_COLORS = ['#2f7bff', '#ff4a3d', '#21c46b', '#ffcc00', '#a24bff', '#00c2d1', '#ff7a1a', '#e83e8c'];

export interface BallView {
  root: THREE.Group;
  radius: number;
  /** Fades and shrinks a won marble away; 1 = fully visible. */
  fade: number;
}

const sphere = new THREE.SphereGeometry(1, 32, 20);
const vane = new THREE.SphereGeometry(1, 20, 12);

function glass(tint: string, opacity: number) {
  return new THREE.MeshPhysicalMaterial({
    color: tint,
    transparent: true,
    opacity,
    roughness: 0.04,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    depthWrite: false,
    envMapIntensity: 8,
  });
}

/**
 * A glass marble: a clear (or tinted) shell around three thin coloured vanes,
 * so its rolling is easy to see.
 */
export function buildBall(radius: number, vaneColor: string, shell = '#dff0ff', shellOpacity = 0.42): BallView {
  const root = new THREE.Group();
  const vaneMat = new THREE.MeshStandardMaterial({ color: vaneColor, roughness: 0.35, metalness: 0.1, emissive: vaneColor, emissiveIntensity: 0.25 });
  for (let k = 0; k < 3; k++) {
    const v = new THREE.Mesh(vane, vaneMat);
    v.scale.set(radius * 0.82, radius * 0.82, radius * 0.16);
    v.rotation.y = (k * Math.PI) / 3;
    root.add(v);
  }
  // A small solid core keeps the vanes readable from straight above.
  const core = new THREE.Mesh(vane, vaneMat);
  core.scale.setScalar(radius * 0.22);
  root.add(core);

  const outer = new THREE.Mesh(sphere, glass(shell, shellOpacity));
  outer.scale.setScalar(radius);
  outer.renderOrder = 3;
  outer.castShadow = true;
  root.add(outer);
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && o !== outer) o.castShadow = false;
  });
  return { root, radius, fade: 1 };
}

/** A player's shooter: bigger, tinted in the player's colour, with white vanes. */
export function buildShooter(radius: number, color: string): BallView {
  return buildBall(radius, '#ffffff', color, 0.78);
}
