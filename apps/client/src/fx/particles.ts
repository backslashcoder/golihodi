import * as THREE from 'three';

/**
 * Pooled sprite particles: one THREE.Points draw call per blend mode, simulated
 * on the CPU. Purely cosmetic: nothing here touches the deterministic sim.
 *
 * Sprites come from a 2x2 atlas: 0 soft dust puff, 1 mud clod, 2 star glint,
 * 3 chalk fleck.
 */
export type Sprite = 0 | 1 | 2 | 3;

export interface Emit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds. */
  life: number;
  /** Start and end size (cm). */
  size: number;
  grow: number;
  color: THREE.ColorRepresentation;
  alpha: number;
  sprite: Sprite;
  /** Gravity multiplier (1 = real gravity). */
  gravity: number;
  /** Air drag per second (velocity *= exp(-drag*dt)). */
  drag: number;
  /** Bounces off the ground (y = floor) instead of sinking. */
  bounce?: boolean;
  spin?: number;
}

const G = -981;

function atlas(): THREE.Texture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S * 2;
  const g = c.getContext('2d')!;
  // 0: soft puff made of overlapping blobs so it reads as dust, not a disc.
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    const r = 18 + (k % 3) * 6;
    const x = S / 2 + Math.cos(a) * r * 0.7;
    const y = S / 2 + Math.sin(a) * r * 0.7;
    const grad = g.createRadialGradient(x, y, 0, x, y, 34);
    grad.addColorStop(0, 'rgba(255,255,255,0.32)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
  }
  // 1: mud clod: an irregular lumpy blob with a lit top edge.
  g.save();
  g.translate(S + S / 2, S / 2);
  g.beginPath();
  for (let k = 0; k <= 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const r = 40 + Math.sin(k * 2.7) * 12 + Math.cos(k * 1.3) * 8;
    if (k === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = '#fff';
  g.fill();
  g.globalCompositeOperation = 'source-atop';
  const shade = g.createLinearGradient(0, -50, 0, 50);
  shade.addColorStop(0, 'rgba(255,255,255,1)');
  shade.addColorStop(1, 'rgba(120,120,120,1)');
  g.fillStyle = shade;
  g.fillRect(-64, -64, 128, 128);
  g.restore();
  // 2: four-point glint with a hot core.
  g.save();
  g.translate(S / 2, S + S / 2);
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 30);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = core;
  g.fillRect(-64, -64, 128, 128);
  for (const rot of [0, Math.PI / 2]) {
    g.rotate(rot);
    const ray = g.createLinearGradient(-60, 0, 60, 0);
    ray.addColorStop(0, 'rgba(255,255,255,0)');
    ray.addColorStop(0.5, 'rgba(255,255,255,1)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = ray;
    g.fillRect(-60, -3, 120, 6);
  }
  g.restore();
  // 3: chalk fleck: small hard-edged grainy speck cluster.
  for (let k = 0; k < 60; k++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() ** 0.7 * 40;
    g.fillStyle = `rgba(255,255,255,${0.5 + Math.random() * 0.5})`;
    g.fillRect(S + S / 2 + Math.cos(a) * r, S + S / 2 + Math.sin(a) * r, 2 + Math.random() * 5, 2 + Math.random() * 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const shared = { atlas: null as THREE.Texture | null };

const vertex = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSprite;
  attribute float aAngle;
  attribute vec3 aColor;
  uniform float uScale;
  varying float vAlpha;
  varying float vSprite;
  varying float vAngle;
  varying vec3 vColor;
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = aSize * uScale / -mvPosition.z;
    vAlpha = aAlpha;
    vSprite = aSprite;
    vAngle = aAngle;
    vColor = aColor;
    #include <fog_vertex>
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D uAtlas;
  varying float vAlpha;
  varying float vSprite;
  varying float vAngle;
  varying vec3 vColor;
  #include <fog_pars_fragment>
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float c = cos(vAngle), s = sin(vAngle);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) discard;
    float col = mod(vSprite, 2.0);
    float row = floor(vSprite / 2.0);
    vec2 uv = (vec2(col, 1.0 - row) + vec2(p.x, 1.0 - p.y)) * 0.5;
    vec4 tex = texture2D(uAtlas, uv);
    float a = tex.a * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * tex.rgb, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export class Particles {
  readonly points: THREE.Points;
  private readonly max: number;
  private n = 0;
  // Per-particle simulation state (structure of arrays).
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly age: Float32Array;
  private readonly size0: Float32Array;
  private readonly size1: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly grav: Float32Array;
  private readonly drag: Float32Array;
  private readonly bounce: Uint8Array;
  private readonly spin: Float32Array;
  // GPU attributes.
  private readonly aSize: THREE.BufferAttribute;
  private readonly aAlpha: THREE.BufferAttribute;
  private readonly aSprite: THREE.BufferAttribute;
  private readonly aAngle: THREE.BufferAttribute;
  private readonly aColor: THREE.BufferAttribute;
  private readonly aPos: THREE.BufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private readonly tmp = new THREE.Color();
  /** Ground height particles land on. */
  floor = 0;

  constructor(max: number, additive: boolean) {
    this.max = max;
    shared.atlas ??= atlas();
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.age = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.size1 = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.bounce = new Uint8Array(max);
    this.spin = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    const attr = (size: number) => new THREE.BufferAttribute(new Float32Array(max * size), size).setUsage(THREE.DynamicDrawUsage);
    this.aPos = attr(3);
    this.aSize = attr(1);
    this.aAlpha = attr(1);
    this.aSprite = attr(1);
    this.aAngle = attr(1);
    this.aColor = attr(3);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aAlpha', this.aAlpha);
    geo.setAttribute('aSprite', this.aSprite);
    geo.setAttribute('aAngle', this.aAngle);
    geo.setAttribute('aColor', this.aColor);
    geo.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uAtlas: { value: shared.atlas }, uScale: { value: 800 }, ...THREE.UniformsLib.fog },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 9 : 8;
  }

  /** Pixel scale for sizes in cm: call on resize with the camera. */
  setScale(camera: THREE.PerspectiveCamera, heightPx: number) {
    this.material.uniforms.uScale!.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  }

  emit(e: Emit) {
    // Full pool: recycle the oldest-looking slot (the first one).
    const i = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
    this.pos[i * 3] = e.x;
    this.pos[i * 3 + 1] = e.y;
    this.pos[i * 3 + 2] = e.z;
    this.vel[i * 3] = e.vx;
    this.vel[i * 3 + 1] = e.vy;
    this.vel[i * 3 + 2] = e.vz;
    this.life[i] = e.life;
    this.age[i] = 0;
    this.size0[i] = e.size;
    this.size1[i] = e.grow;
    this.alpha0[i] = e.alpha;
    this.grav[i] = e.gravity;
    this.drag[i] = e.drag;
    this.bounce[i] = e.bounce ? 1 : 0;
    this.spin[i] = e.spin ?? 0;
    this.tmp.set(e.color);
    this.aColor.setXYZ(i, this.tmp.r, this.tmp.g, this.tmp.b);
    this.aSprite.setX(i, e.sprite);
    this.aAngle.setX(i, Math.random() * Math.PI * 2);
  }

  update(dt: number) {
    let i = 0;
    while (i < this.n) {
      this.age[i]! += dt;
      if (this.age[i]! >= this.life[i]!) {
        this.kill(i);
        continue;
      }
      const k = Math.exp(-this.drag[i]! * dt);
      const vi = i * 3;
      this.vel[vi]! *= k;
      this.vel[vi + 2]! *= k;
      this.vel[vi + 1] = this.vel[vi + 1]! * k + G * this.grav[i]! * dt;
      this.pos[vi]! += this.vel[vi]! * dt;
      this.pos[vi + 1]! += this.vel[vi + 1]! * dt;
      this.pos[vi + 2]! += this.vel[vi + 2]! * dt;
      if (this.pos[vi + 1]! < this.floor + 0.1) {
        this.pos[vi + 1] = this.floor + 0.1;
        if (this.bounce[i]) {
          this.vel[vi + 1] = -this.vel[vi + 1]! * 0.3;
          this.vel[vi]! *= 0.5;
          this.vel[vi + 2]! *= 0.5;
          this.spin[i]! *= 0.5;
        } else this.vel[vi + 1] = 0;
      }
      const t = this.age[i]! / this.life[i]!;
      this.aPos.setXYZ(i, this.pos[vi]!, this.pos[vi + 1]!, this.pos[vi + 2]!);
      this.aSize.setX(i, this.size0[i]! + (this.size1[i]! - this.size0[i]!) * Math.sqrt(t));
      // Quick fade-in, long fade-out.
      this.aAlpha.setX(i, this.alpha0[i]! * Math.min(1, t * 12) * (1 - t) ** 1.4);
      this.aAngle.setX(i, this.aAngle.getX(i) + this.spin[i]! * dt);
      i++;
    }
    const geo = this.points.geometry;
    geo.setDrawRange(0, this.n);
    for (const a of [this.aPos, this.aSize, this.aAlpha, this.aSprite, this.aAngle, this.aColor]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** Swap-remove particle i with the last live one. */
  private kill(i: number) {
    const last = --this.n;
    if (i === last) return;
    const copy3 = (arr: Float32Array) => {
      arr[i * 3] = arr[last * 3]!;
      arr[i * 3 + 1] = arr[last * 3 + 1]!;
      arr[i * 3 + 2] = arr[last * 3 + 2]!;
    };
    copy3(this.pos);
    copy3(this.vel);
    for (const arr of [this.life, this.age, this.size0, this.size1, this.alpha0, this.grav, this.drag, this.spin]) arr[i] = arr[last]!;
    this.bounce[i] = this.bounce[last]!;
    this.aColor.setXYZ(i, this.aColor.getX(last), this.aColor.getY(last), this.aColor.getZ(last));
    this.aSprite.setX(i, this.aSprite.getX(last));
    this.aAngle.setX(i, this.aAngle.getX(last));
  }

  clear() {
    this.n = 0;
    this.points.geometry.setDrawRange(0, 0);
  }
}
