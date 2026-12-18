import * as THREE from 'three';
import { GROUND, HOLE, RING, mulberry32, type Variant } from '@goli/sim';
import { blobTexture, chalkTexture, dirtTexture, mudTexture } from './textures.ts';

/**
 * The playground: a dusty patch edged by a low mud bank, with a chalk circle
 * (ring variant) or a pit and a throwing circle (hole variant). Purely visual;
 * physics lives in @goli/sim.
 */
export interface World {
  group: THREE.Group;
  /** Swap the markings for a variant. */
  setVariant(v: Variant): void;
  /** Pulsing ring on the ground under the active shooter. */
  turnRing: THREE.Mesh;
  sun: THREE.DirectionalLight;
}

const dirt = dirtTexture();

function chalkRing(radius: number, width = 1.1) {
  const tex = chalkTexture();
  tex.repeat.set(Math.max(1, Math.round(radius / 6)), 1);
  const geo = new THREE.RingGeometry(radius - width / 2, radius + width / 2, 160, 1);
  // Map U round the circle and V across the stroke so the chalk grain follows the line.
  const pos = geo.attributes.position!;
  const uv = geo.attributes.uv!;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const a = Math.atan2(y, x);
    const r = Math.hypot(x, y);
    uv.setXY(i, (a / (Math.PI * 2) + 0.5), (r - (radius - width / 2)) / width);
  }
  const mesh = new THREE.Mesh(
    geo.rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: '#fffaf0' }),
  );
  mesh.position.y = 0.03;
  mesh.renderOrder = 1;
  return mesh;
}

/** Ground plane with an optional round hole cut out of it. */
function groundMesh(hole: number | null) {
  const size = 220;
  let geo: THREE.BufferGeometry;
  if (hole === null) {
    geo = new THREE.PlaneGeometry(size, size, 1, 1);
  } else {
    const shape = new THREE.Shape();
    shape.moveTo(-size / 2, -size / 2);
    shape.lineTo(size / 2, -size / 2);
    shape.lineTo(size / 2, size / 2);
    shape.lineTo(-size / 2, size / 2);
    shape.closePath();
    const h = new THREE.Path();
    h.absarc(0, 0, hole, 0, Math.PI * 2, true);
    shape.holes.push(h);
    geo = new THREE.ShapeGeometry(shape, 48);
    // ShapeGeometry UVs are in world units; scale them to match the plane.
    const uv = geo.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / size + 0.5, uv.getY(i) / size + 0.5);
  }
  const mesh = new THREE.Mesh(geo.rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: dirt, roughness: 0.97, metalness: 0 }));
  mesh.receiveShadow = true;
  return mesh;
}

function pitMesh() {
  const g = new THREE.Group();
  const tex = dirtTexture();
  tex.repeat.set(1, 0.3);
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(HOLE.pitRadius, HOLE.pitRadius * 0.92, HOLE.pitDepth, 40, 1, true),
    new THREE.MeshStandardMaterial({ map: tex, color: '#6b4a2e', roughness: 1, side: THREE.BackSide }),
  );
  wall.position.y = -HOLE.pitDepth / 2;
  wall.receiveShadow = true;
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(HOLE.pitRadius * 0.92, 40).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#3a2716', roughness: 1 }),
  );
  floor.position.y = -HOLE.pitDepth + 0.01;
  floor.receiveShadow = true;
  // A darker rim of disturbed earth.
  const rim = new THREE.Mesh(
    new THREE.RingGeometry(HOLE.pitRadius, HOLE.pitRadius + 1.6, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: blobTexture(), color: '#4a2f18', transparent: true, opacity: 0.35, depthWrite: false }),
  );
  rim.position.y = 0.02;
  g.add(wall, floor, rim);
  return g;
}

/** The low mud bank round the square patch: four rounded ridges with corner lumps. */
function bank() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ map: mudTexture(), roughness: 1, color: '#c08a5c' });
  const inner = GROUND.half;
  const r = GROUND.bankHeight * 1.1;
  const len = inner * 2 + r * 2;
  for (let k = 0; k < 4; k++) {
    const ridge = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14, 1), mat);
    ridge.scale.set(1.5, 1, 1); // flattened
    ridge.rotation.z = Math.PI / 2;
    const holder = new THREE.Group();
    holder.add(ridge);
    holder.rotation.y = (k * Math.PI) / 2;
    ridge.position.set(0, r * 0.1, inner + r * 0.9);
    ridge.castShadow = true;
    ridge.receiveShadow = true;
    g.add(holder);
  }
  return g;
}

/** Scatter of non-physical props outside the bank: stones, leaves, grass, a brick. */
function props() {
  const g = new THREE.Group();
  const rand = mulberry32(99);
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9b8e7e', roughness: 0.9 });
  const grassMat = new THREE.MeshStandardMaterial({ color: '#6f8f3a', roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({ color: '#c9902f', roughness: 1, side: THREE.DoubleSide });
  const brickMat = new THREE.MeshStandardMaterial({ color: '#a4482d', roughness: 0.95 });
  const outside = () => {
    for (;;) {
      const x = (rand() - 0.5) * 200;
      const z = (rand() - 0.5) * 200;
      if (Math.max(Math.abs(x), Math.abs(z)) > GROUND.half + 7) return { x, z };
    }
  };
  for (let k = 0; k < 40; k++) {
    const p = outside();
    const s = 0.8 + rand() * 2.5;
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), stoneMat);
    stone.scale.set(1, 0.5 + rand() * 0.3, 0.8 + rand() * 0.4);
    stone.position.set(p.x, s * 0.25, p.z);
    stone.rotation.set(rand(), rand() * 6, rand());
    stone.castShadow = true;
    g.add(stone);
  }
  for (let k = 0; k < 70; k++) {
    const p = outside();
    const tuft = new THREE.Group();
    for (let b = 0; b < 5; b++) {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.35, 3 + rand() * 4, 4), grassMat);
      blade.position.set((rand() - 0.5) * 2, 1.5, (rand() - 0.5) * 2);
      blade.rotation.set((rand() - 0.5) * 0.6, 0, (rand() - 0.5) * 0.6);
      tuft.add(blade);
    }
    tuft.position.set(p.x, 0, p.z);
    g.add(tuft);
  }
  for (let k = 0; k < 30; k++) {
    const p = outside();
    const leaf = new THREE.Mesh(new THREE.CircleGeometry(1.4, 6), leafMat);
    leaf.scale.set(1, 0.5, 1);
    leaf.rotation.set(-Math.PI / 2 + (rand() - 0.5) * 0.3, 0, rand() * 6);
    leaf.position.set(p.x, 0.05, p.z);
    g.add(leaf);
  }
  for (let k = 0; k < 3; k++) {
    const p = outside();
    const brick = new THREE.Mesh(new THREE.BoxGeometry(11, 3.5, 5.5), brickMat);
    brick.position.set(p.x, 1.75, p.z);
    brick.rotation.y = rand() * 6;
    brick.castShadow = true;
    g.add(brick);
  }
  return g;
}

export function buildWorld(): World {
  const group = new THREE.Group();

  const hemi = new THREE.HemisphereLight('#fff1d6', '#7a5634', 0.9);
  const sun = new THREE.DirectionalLight('#ffe2b0', 2.0);
  sun.position.set(-40, 90, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -60;
  sc.right = sc.top = 60;
  sc.near = 10;
  sc.far = 220;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  group.add(hemi, sun, sun.target);

  const plainGround = groundMesh(null);
  const holeGround = groundMesh(HOLE.pitRadius);
  const pit = pitMesh();
  const ring = chalkRing(RING.radius);
  const throwCircle = chalkRing(HOLE.throwRadius, 1.0);
  group.add(plainGround, holeGround, pit, ring, throwCircle, bank(), props());

  const turnRing = new THREE.Mesh(
    new THREE.RingGeometry(2.3, 2.9, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false }),
  );
  turnRing.position.y = 0.05;
  turnRing.renderOrder = 2;
  group.add(turnRing);

  const setVariant = (v: Variant) => {
    const hole = v === 'hole';
    plainGround.visible = ring.visible = !hole;
    holeGround.visible = pit.visible = throwCircle.visible = hole;
  };
  setVariant('ring');
  return { group, setVariant, turnRing, sun };
}
