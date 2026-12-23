import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blobTexture } from './textures.ts';

/** Vane colours for the playing marbles: the coloured "cat's eye" inside clear glass. */
export const VANE_COLORS = ['#2f7bff', '#ff4a3d', '#21c46b', '#ffcc00', '#a24bff', '#00c2d1', '#ff7a1a', '#e83e8c'];

export interface BallView {
  root: THREE.Group;
  /** Soft contact shadow on the ground (not parented: it must not roll). */
  shadow: THREE.Mesh;
  radius: number;
  /** Fades and shrinks a won marble away; 1 = fully visible. */
  fade: number;
}

const sphere = new THREE.SphereGeometry(1, 32, 20);
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
let shadowTex: THREE.Texture | null = null;

function contactShadow() {
  shadowTex ??= blobTexture();
  const m = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({ map: shadowTex, color: '#2a1608', transparent: true, opacity: 0.5, depthWrite: false }),
  );
  m.renderOrder = 2;
  m.visible = false;
  return m;
}
const vane = new THREE.SphereGeometry(1, 20, 12);

const inners = new Map<number, THREE.BufferGeometry>();

/** Three thin crossed vanes and a small core (the "cat's eye"), merged. */
function innerGeometry(radius: number) {
  let geo = inners.get(radius);
  if (geo) return geo;
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const v = vane.clone();
    v.scale(radius * 0.82, radius * 0.82, radius * 0.16);
    v.rotateY((k * Math.PI) / 3);
    parts.push(v);
  }
  // A small solid core keeps the vanes readable from straight above.
  parts.push(vane.clone().scale(radius * 0.22, radius * 0.22, radius * 0.22));
  geo = mergeGeometries(parts, false)!;
  inners.set(radius, geo);
  return geo;
}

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
  // Vanes and core share one geometry per size: one draw call, not four.
  root.add(new THREE.Mesh(innerGeometry(radius), vaneMat));

  const outer = new THREE.Mesh(sphere, glass(shell, shellOpacity));
  outer.scale.setScalar(radius);
  outer.renderOrder = 3;
  outer.castShadow = true;
  root.add(outer);
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && o !== outer) o.castShadow = false;
  });
  return { root, shadow: contactShadow(), radius, fade: 1 };
}

/** A player's shooter: bigger, tinted in the player's colour, with white vanes. */
export function buildShooter(radius: number, color: string): BallView {
  return buildBall(radius, '#ffffff', color, 0.78);
}
