export type Rng = () => number;

export function mulberry32(seed: number): Rng {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function hash3(x: number, y: number, z: number, seed: number): number {
    let h = seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Perlin noise. It is exactly zero at every lattice point, which the canyon field relies on. */
export class Noise {
    private readonly perm = new Uint8Array(512);
    private readonly gx = new Float64Array(256);
    private readonly gy = new Float64Array(256);

    constructor(seed: number) {
        const rng = mulberry32(seed);
        for (let i = 0; i < 256; i++) {
            this.perm[i] = i;
            const a = rng() * Math.PI * 2;
            this.gx[i] = Math.cos(a);
            this.gy[i] = Math.sin(a);
        }
        for (let i = 255; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            const t = this.perm[i]!;
            this.perm[i] = this.perm[j]!;
            this.perm[j] = t;
        }
        for (let i = 0; i < 256; i++) this.perm[i + 256] = this.perm[i]!;
    }

    n2(x: number, y: number): number {
        const { perm, gx, gy } = this;
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const xf = x - xi;
        const yf = y - yi;
        const X = xi & 255;
        const Y = yi & 255;
        const a = perm[perm[X]! + Y]!;
        const b = perm[perm[X + 1]! + Y]!;
        const c = perm[perm[X]! + Y + 1]!;
        const d = perm[perm[X + 1]! + Y + 1]!;
        const u = fade(xf);
        const v = fade(yf);
        const p = gx[a]! * xf + gy[a]! * yf;
        const q = gx[b]! * (xf - 1) + gy[b]! * yf;
        const r = gx[c]! * xf + gy[c]! * (yf - 1);
        const s = gx[d]! * (xf - 1) + gy[d]! * (yf - 1);
        return p + u * (q - p) + v * (r + u * (s - r) - (p + u * (q - p)));
    }

    n3(x: number, y: number, z: number): number {
        const p = this.perm;
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const zi = Math.floor(z);
        const xf = x - xi;
        const yf = y - yi;
        const zf = z - zi;
        const X = xi & 255;
        const Y = yi & 255;
        const Z = zi & 255;
        const u = fade(xf);
        const v = fade(yf);
        const w = fade(zf);
        const A = p[X]! + Y;
        const AA = p[A]! + Z;
        const AB = p[A + 1]! + Z;
        const B = p[X + 1]! + Y;
        const BA = p[B]! + Z;
        const BB = p[B + 1]! + Z;
        const x1 = lerp(grad(p[AA]!, xf, yf, zf), grad(p[BA]!, xf - 1, yf, zf), u);
        const x2 = lerp(grad(p[AB]!, xf, yf - 1, zf), grad(p[BB]!, xf - 1, yf - 1, zf), u);
        const x3 = lerp(grad(p[AA + 1]!, xf, yf, zf - 1), grad(p[BA + 1]!, xf - 1, yf, zf - 1), u);
        const x4 = lerp(
            grad(p[AB + 1]!, xf, yf - 1, zf - 1),
            grad(p[BB + 1]!, xf - 1, yf - 1, zf - 1),
            u,
        );
        return lerp(lerp(x1, x2, v), lerp(x3, x4, v), w);
    }
}

function grad(hash: number, x: number, y: number, z: number): number {
    const h = hash & 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const smoothstep = (a: number, b: number, x: number) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};
/** Frame-rate independent approach factor. */
export const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
