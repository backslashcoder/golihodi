/** 32-bit FNV-1a over exact float bit patterns. */
export class Fnv1a {
  private h = 0x811c9dc5;
  private readonly f32 = new Float32Array(1);
  private readonly u32 = new Uint32Array(this.f32.buffer);

  int(n: number) {
    for (let s = 0; s < 32; s += 8) {
      this.h ^= (n >>> s) & 0xff;
      this.h = Math.imul(this.h, 0x01000193);
    }
  }

  floats(values: number[]) {
    for (const v of values) {
      this.f32[0] = v;
      this.int(this.u32[0]!);
    }
  }

  hex(): string {
    return (this.h >>> 0).toString(16).padStart(8, '0');
  }
}
