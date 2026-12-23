import * as THREE from 'three';
import { GROUND, HOLE, RING, mulberry32, type SurfaceId, type Variant } from '@goli/sim';
import { mergeStatic } from './merge.ts';
import { blobTexture, canopyTexture, chalkTexture, dirtTexture, groundMaps, mudMaps } from './textures.ts';

/**
 * The playground: a dusty patch edged by a low mud bank, with a chalk circle
 * (ring variant) or a pit and a throwing circle (hole variant). Purely visual;
 * physics lives in @goli/sim.
 */
export interface World {
  group: THREE.Group;
  /** Swap the markings for a variant. */
  setVariant(v: Variant): void;
  /** Swap the ground and bank for a surface. */
  setSurface(s: SurfaceId): void;
  /** Pulsing ring on the ground under the active shooter. */
  turnRing: THREE.Mesh;
  sun: THREE.DirectionalLight;
  /** Per-frame ambience (the canopy's shade sways). `t` in seconds. */
  update(t: number): void;
}

/** One ground material for the whole floor; its maps change with the surface. */
const groundMat = new THREE.MeshStandardMaterial({ roughness: 0.97, metalness: 0 });
const groundCache = new Map<SurfaceId, ReturnType<typeof groundMaps>>();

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
  const mesh = new THREE.Mesh(geo.rotateX(-Math.PI / 2), groundMat);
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

/**
 * The low mud bank round the square patch: one lumpy tube following a
 * rounded square, squashed flat and roughened with noise so it reads as
 * packed earth rather than a pipe.
 */
function earthBank(look: { color: string; roughness: number; lumps: number; height: number; sand?: boolean }) {
  const mud = look.sand ? groundMaps('sand') : mudMaps();
  mud.map.repeat.set(24, 1);
  mud.normal.repeat.set(24, 1);
  const mat = new THREE.MeshStandardMaterial({
    map: mud.map,
    normalMap: mud.normal,
    normalScale: new THREE.Vector2(1.2 * look.lumps, 1.2 * look.lumps),
    roughness: look.roughness,
    color: look.color,
  });
  const r = GROUND.bankHeight * 1.25;
  const inner = GROUND.half + r * 0.75;
  const corner = 8;
  const pts: THREE.Vector3[] = [];
  // Rounded-square loop.
  for (let side = 0; side < 4; side++) {
    const a = (side * Math.PI) / 2;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const along = (t: number) => {
      const x = inner;
      const z = -inner + corner + t * (2 * inner - 2 * corner);
      return new THREE.Vector3(x * c - z * sn, 0, x * sn + z * c);
    };
    for (let k = 0; k < 8; k++) pts.push(along(k / 8));
    // Corner arc.
    const cx = (inner - corner) * c - (inner - corner) * sn;
    const cz = (inner - corner) * sn + (inner - corner) * c;
    for (let k = 0; k < 4; k++) {
      const t = a + (k / 4) * (Math.PI / 2);
      pts.push(new THREE.Vector3(cx + Math.cos(t) * corner, 0, cz + Math.sin(t) * corner));
    }
  }
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.2);
  const geo = new THREE.TubeGeometry(curve, 320, r, 12, true);
  const pos = geo.attributes.position!;
  const rand = mulberry32(5);
  const bumps = Array.from({ length: 64 }, () => rand());
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const n = Math.sin(a * 37) * 0.25 + Math.sin(a * 11 + 1.3) * 0.35 + bumps[Math.floor(((a / (Math.PI * 2) + 0.5) * 64)) % 64]! * 0.4;
    y = y * 0.62 * look.height * (1 + n * 0.35 * look.lumps);
    // Sink the bottom half into the ground.
    pos.setY(i, y < 0 ? y * 0.15 : y);
    // Spread the base a little outward and roughen.
    const d = Math.hypot(x, z) || 1;
    const push = (y < 0.5 ? 0.6 : 0) + (rand() - 0.5) * 0.35 * look.lumps;
    pos.setX(i, x + (x / d) * push);
    pos.setZ(i, z + (z / d) * push);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Positions round the patch edge: for each side, points along it and the side's rotation. */
function aroundEdge(step: number, inset: number, cb: (x: number, z: number, rotY: number, k: number) => void) {
  const L = GROUND.half + inset;
  let k = 0;
  for (let side = 0; side < 4; side++) {
    const rotY = (side * Math.PI) / 2;
    const c = Math.cos(rotY);
    const sn = Math.sin(rotY);
    for (let t = -L; t < L; t += step) {
      const lx = t + step / 2;
      const lz = L;
      cb(lx * c + lz * sn, -lx * sn + lz * c, rotY, k++);
    }
  }
}

/** Stone kerb: a row of dressed blocks, each a little different. */
function stoneKerb() {
  const g = new THREE.Group();
  const maps = groundMaps('stone');
  const rand = mulberry32(41);
  const mats = [0.85, 1, 0.92].map((tone) => new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normal, roughness: 0.85, color: new THREE.Color(tone, tone * 0.97, tone * 0.93) }));
  aroundEdge(9, 2.6, (x, z, rotY, k) => {
    const h = GROUND.bankHeight + 1 + rand() * 0.8;
    const block = new THREE.Mesh(new THREE.BoxGeometry(8.6, h, 5.2), mats[k % 3]!);
    block.position.set(x, h / 2 - 0.3, z);
    block.rotation.set((rand() - 0.5) * 0.04, rotY + (rand() - 0.5) * 0.05, (rand() - 0.5) * 0.04);
    block.castShadow = block.receiveShadow = true;
    g.add(block);
  });
  return mergeStatic(g);
}

/** Timber frame: four planed beams on edge, with corner posts. */
function woodFrame() {
  const g = new THREE.Group();
  const maps = groundMaps('wood');
  const mat = new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normal, roughness: 0.6, color: '#c89466' });
  const postMat = new THREE.MeshStandardMaterial({ map: maps.map, roughness: 0.7, color: '#8a5a34' });
  const L = GROUND.half + 2;
  for (let side = 0; side < 4; side++) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(L * 2 + 4, GROUND.bankHeight + 1.5, 4), mat);
    const a = (side * Math.PI) / 2;
    beam.position.set(Math.sin(a) * L, (GROUND.bankHeight + 1.5) / 2, Math.cos(a) * L);
    beam.rotation.y = a;
    beam.castShadow = beam.receiveShadow = true;
    g.add(beam);
    const post = new THREE.Mesh(new THREE.BoxGeometry(6, GROUND.bankHeight + 3, 6), postMat);
    post.position.set((side < 2 ? 1 : -1) * L, (GROUND.bankHeight + 3) / 2, (side % 2 ? 1 : -1) * L);
    post.castShadow = true;
    g.add(post);
  }
  return mergeStatic(g);
}

/** The bank to show for each surface (built on first use). */
function bankFor(id: SurfaceId): THREE.Object3D {
  switch (id) {
    case 'sand':
      return earthBank({ color: '#ffffff', roughness: 1, lumps: 0.35, height: 0.8, sand: true });
    case 'mud':
      return earthBank({ color: '#9c6a45', roughness: 0.6, lumps: 1.3, height: 1.05 });
    case 'stone':
      return stoneKerb();
    case 'wood':
      return woodFrame();
    default:
      return earthBank({ color: '#e0ad7c', roughness: 1, lumps: 1, height: 1 });
  }
}

/** A rubber chappal (flip-flop), left by someone playing barefoot. */
function chappal(color: string) {
  const g = new THREE.Group();
  const sole = new THREE.Shape();
  // Foot-shaped outline, toe at +y.
  sole.moveTo(0, -11);
  sole.bezierCurveTo(4.2, -11, 4.5, -6, 3.8, -1);
  sole.bezierCurveTo(3.4, 3, 5, 6, 4.6, 9);
  sole.bezierCurveTo(4.2, 12.5, -3.8, 12.5, -4.4, 9);
  sole.bezierCurveTo(-4.8, 6, -3.4, 3, -3.6, -1);
  sole.bezierCurveTo(-4.2, -6, -4, -11, 0, -11);
  const geo = new THREE.ExtrudeGeometry(sole, { depth: 1.1, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.3, bevelSegments: 2 });
  geo.rotateX(-Math.PI / 2);
  const base = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#f1ece2', roughness: 0.8 }));
  const top = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.75 }));
  top.scale.set(0.97, 0.35, 0.97);
  top.position.y = 1.3;
  const strapMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  for (const side of [-1, 1]) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 1.6, -7.2),
      new THREE.Vector3(side * 3.4, 3.6, -2),
      new THREE.Vector3(side * 3.9, 1.6, 0.5),
    );
    const strap = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.45, 6), strapMat);
    strap.castShadow = true;
    g.add(strap);
  }
  base.castShadow = top.castShadow = true;
  base.receiveShadow = true;
  g.add(base, top);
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
  // Twigs.
  const twigMat = new THREE.MeshStandardMaterial({ color: '#6b4a2c', roughness: 1 });
  for (let k = 0; k < 18; k++) {
    const p = outside();
    const len = 4 + rand() * 9;
    const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, len, 5), twigMat);
    twig.rotation.set(Math.PI / 2, 0, rand() * Math.PI);
    twig.position.set(p.x, 0.2, p.z);
    twig.castShadow = true;
    g.add(twig);
  }
  // A pair of chappals by the bank, one flipped.
  const c1 = chappal('#2b7bd6');
  c1.position.set(GROUND.half + 16, 0, 20);
  c1.rotation.y = 0.5;
  const c2 = chappal('#2b7bd6');
  c2.position.set(GROUND.half + 24, 0, 6);
  c2.rotation.y = -0.4;
  c2.scale.x = -1;
  g.add(c1, c2);
  // A low whitewashed wall at the back, and the tree's trunk.
  const wallMat = new THREE.MeshStandardMaterial({ color: '#efe3cf', roughness: 0.95 });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(260, 30, 8), wallMat);
  wall.position.set(0, 15, -GROUND.half - 38);
  wall.receiveShadow = true;
  const coping = new THREE.Mesh(new THREE.BoxGeometry(262, 3, 11), new THREE.MeshStandardMaterial({ color: '#b5543a', roughness: 0.9 }));
  coping.position.set(0, 31.5, -GROUND.half - 38);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(7, 10, 90, 14), new THREE.MeshStandardMaterial({ color: '#5a4030', roughness: 1 }));
  trunk.position.set(-GROUND.half - 30, 45, -GROUND.half - 22);
  trunk.castShadow = true;
  g.add(wall, coping, trunk);
  return mergeStatic(g);
}

/**
 * An invisible tree canopy overhead: it never draws, but casts dappled shade
 * across part of the patch, and sways a little.
 */
function canopy() {
  const mat = new THREE.MeshBasicMaterial({ alphaMap: canopyTexture(), map: canopyTexture(), alphaTest: 0.5, colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), mat);
  // Crown sits off to one side: its shade covers a far corner of the patch.
  mesh.position.set(-66, 58, -32);
  mesh.castShadow = true;
  return mesh;
}

export function buildWorld(): World {
  const group = new THREE.Group();

  const hemi = new THREE.HemisphereLight('#ffeccc', '#6b4626', 0.85);
  const sun = new THREE.DirectionalLight('#ffd9a0', 2.5);
  sun.position.set(-40, 90, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -75;
  sc.right = sc.top = 75;
  sc.near = 10;
  sc.far = 220;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  // Hot sun but bright surroundings: shadows are deep, not black.
  sun.shadow.intensity = 0.8;
  group.add(hemi, sun, sun.target);

  const plainGround = groundMesh(null);
  const holeGround = groundMesh(HOLE.pitRadius);
  const pit = pitMesh();
  const ring = chalkRing(RING.radius);
  const throwCircle = chalkRing(HOLE.throwRadius, 1.0);
  const shade = canopy();
  group.add(plainGround, holeGround, pit, ring, throwCircle, props(), shade);
  const banks = new Map<SurfaceId, THREE.Object3D>();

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
  const base = shade.position.clone();
  const update = (t: number) => {
    // Leaves sway in a light breeze.
    shade.position.x = base.x + Math.sin(t * 0.6) * 0.8 + Math.sin(t * 1.7) * 0.25;
    shade.position.z = base.z + Math.cos(t * 0.45) * 0.6;
  };
  const setSurface = (id: SurfaceId) => {
    let maps = groundCache.get(id);
    if (!maps) groundCache.set(id, (maps = groundMaps(id)));
    groundMat.map = maps.map;
    groundMat.normalMap = maps.normal;
    groundMat.normalScale.setScalar(maps.normalScale);
    groundMat.roughness = maps.roughness;
    groundMat.needsUpdate = true;
    if (!banks.has(id)) {
      const b = bankFor(id);
      banks.set(id, b);
      group.add(b);
    }
    for (const [k, b] of banks) b.visible = k === id;
  };
  setSurface('dust');
  return { group, setVariant, setSurface, turnRing, sun, update };
}
