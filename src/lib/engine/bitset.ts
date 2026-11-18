/** Fixed-size bitset over the country index space (fast set algebra for the generator). */
export class BitSet {
  readonly words: Uint32Array;
  constructor(readonly size: number, words?: Uint32Array) {
    this.words = words ?? new Uint32Array(Math.ceil(size / 32));
  }
  static from(size: number, indices: Iterable<number>): BitSet {
    const b = new BitSet(size);
    for (const i of indices) b.add(i);
    return b;
  }
  add(i: number) {
    this.words[i >>> 5] |= 1 << (i & 31);
  }
  has(i: number) {
    return (this.words[i >>> 5] & (1 << (i & 31))) !== 0;
  }
  and(o: BitSet): BitSet {
    const w = new Uint32Array(this.words.length);
    for (let i = 0; i < w.length; i++) w[i] = this.words[i] & o.words[i];
    return new BitSet(this.size, w);
  }
  andNot(o: BitSet): BitSet {
    const w = new Uint32Array(this.words.length);
    for (let i = 0; i < w.length; i++) w[i] = this.words[i] & ~o.words[i];
    return new BitSet(this.size, w);
  }
  intersects(o: BitSet): boolean {
    for (let i = 0; i < this.words.length; i++) if (this.words[i] & o.words[i]) return true;
    return false;
  }
  equals(o: BitSet): boolean {
    for (let i = 0; i < this.words.length; i++) if (this.words[i] !== o.words[i]) return false;
    return true;
  }
  count(): number {
    let c = 0;
    for (let v of this.words) {
      v = v - ((v >>> 1) & 0x55555555);
      v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
      c += (((v + (v >>> 4)) & 0xf0f0f0f) * 0x1010101) >>> 24;
    }
    return c;
  }
  indices(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.size; i++) if (this.has(i)) out.push(i);
    return out;
  }
  key(): string {
    return Array.from(this.words).join(',');
  }
}
