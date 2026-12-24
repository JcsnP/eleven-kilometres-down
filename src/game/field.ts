import { FLOOR_DEPTH } from './depth';
import { clamp, lerp, Noise, smoothstep } from './noise';

/** Average spacing between canyon arms, in world units. */
const PERIOD = 380;

/**
 * How far from the canyon's centre line the rock starts, by depth (as a noise
 * threshold; multiply by PERIOD for rough units). Every sharp drop is a shelf:
 * the wall steps inward and leaves flat ground for things to live on.
 */
const PROFILE: ReadonlyArray<readonly [number, number]> = [
    [0, 3],
    [15, 2.2],
    [24, 0.4],
    [40, 0.178],
    [150, 0.17],
    [215, 0.167],
    [242, 0.145],
    [420, 0.14],
    [548, 0.138],
    [574, 0.122],
    [880, 0.12],
    [985, 0.12],
    [1006, 0.086],
    [1300, 0.085],
    [1385, 0.085],
    [1406, 0.068],
    [2400, 0.064],
];

export interface Column {
    /** Distance-like value from the canyon centre line (0 = middle of open water). */
    n: number;
    shelf: number;
    width: number;
    floor: number;
}

export interface Vec3Like {
    x: number;
    y: number;
    z: number;
}

/**
 * An endless solid/open field. Positive density is rock, negative is water, and
 * the magnitude is roughly the distance to the surface in world units.
 *
 * The zero-set of 2D Perlin noise gives a connected network of canyons in every
 * direction, and always passes through the origin, where the dive starts.
 */
export class Field {
    private readonly a: Noise;
    private readonly b: Noise;
    private readonly table: Float32Array;

    constructor(readonly seed: number) {
        this.a = new Noise(seed);
        this.b = new Noise(seed ^ 0x5bd1e995);
        this.table = new Float32Array(2402);
        for (let d = 0, k = 1; d < this.table.length; d++) {
            while (k < PROFILE.length - 1 && PROFILE[k]![0] < d) k++;
            const [d0, t0] = PROFILE[k - 1]!;
            const [d1, t1] = PROFILE[k]!;
            this.table[d] = lerp(t0, t1, clamp((d - d0) / (d1 - d0), 0, 1));
        }
    }

    column(x: number, z: number, out: Column): Column {
        const { a, b } = this;
        const wx = b.n2(x / 190, z / 190) * 46;
        const wz = b.n2(x / 190 + 64, z / 190 + 32) * 46;
        out.n = Math.abs(a.n2((x + wx) / PERIOD, (z + wz) / PERIOD));
        out.shelf = b.n2(x / 70 + 16, z / 70) * 11 + b.n2(x / 23, z / 23 + 8) * 4;
        out.width = 1.15 + b.n2(x / 310 + 128, z / 310) * 0.8;
        out.floor = -FLOOR_DEPTH + a.n2(x / 60, z / 60 + 64) * 5 + a.n2(x / 17, z / 17) * 1.1;
        return out;
    }

    /** Smooth part of the field, without the rough 3D detail. */
    base(c: Column, y: number): number {
        const d = clamp(-y - c.shelf, 0, 2400);
        const i = d | 0;
        const t = lerp(this.table[i]!, this.table[i + 1]!, d - i);
        const wall = (c.n - t * c.width) * PERIOD;
        const floor = c.floor - y;
        return clamp(wall > floor ? wall : floor, -60, 60);
    }

    /** Largest magnitude `detail` can return. */
    static readonly DETAIL_MAX = 15;

    detail(x: number, y: number, z: number): number {
        const deep = smoothstep(900, 1900, -y);
        const big = this.a.n3(x / 34, y / 27, z / 34) * lerp(8, 11, deep);
        const small = this.b.n3(x / 11, y / 13, z / 11) * lerp(1.8, 2.6, deep);
        // Keep the trench floor calm so there is somewhere to land.
        const calm = 1 - 0.9 * smoothstep(FLOOR_DEPTH - 26, FLOOR_DEPTH - 4, -y);
        return (big + small) * calm;
    }

    private readonly scratch: Column = { n: 0, shelf: 0, width: 1, floor: 0 };

    density(x: number, y: number, z: number): number {
        if (y > -4) return -60;
        const base = this.base(this.column(x, z, this.scratch), y);
        if (base > Field.DETAIL_MAX || base < -Field.DETAIL_MAX * 2) return base;
        return base + this.detail(x, y, z);
    }

    /** Unit vector pointing out of the rock, written to `out`. */
    normal(x: number, y: number, z: number, out: Vec3Like, d0 = this.density(x, y, z)): void {
        const h = 0.7;
        const nx = d0 - this.density(x + h, y, z);
        const ny = d0 - this.density(x, y + h, z);
        const nz = d0 - this.density(x, y, z + h);
        const l = Math.hypot(nx, ny, nz) || 1;
        out.x = nx / l;
        out.y = ny / l;
        out.z = nz / l;
    }

    /** Horizontal direction towards the middle of the nearest canyon. */
    towardsOpenWater(x: number, z: number, out: { x: number; z: number }): void {
        const h = 6;
        const c = this.scratch;
        const n = this.column(x, z, c).n;
        const dx = n - this.column(x + h, z, c).n;
        const dz = n - this.column(x, z + h, c).n;
        const l = Math.hypot(dx, dz) || 1;
        out.x = dx / l;
        out.z = dz / l;
    }

    /** First solid height below (x, y, z), or null if none within `reach`. */
    groundBelow(x: number, y: number, z: number, reach: number): number | null {
        if (this.density(x, y, z) > 0) return null;
        for (let d = 0; d < reach; ) {
            const v = this.density(x, y - d, z);
            if (v > 0) {
                let lo = Math.max(0, d - 3);
                let hi = d;
                for (let i = 0; i < 7; i++) {
                    const m = (lo + hi) / 2;
                    if (this.density(x, y - m, z) > 0) hi = m;
                    else lo = m;
                }
                return y - hi;
            }
            d += clamp(-v * 0.4, 1, 3);
        }
        return null;
    }
}
