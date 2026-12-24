import * as THREE from 'three';

export type V3 = readonly [number, number, number];
/** Linear RGB plus optional glow. */
export type Paint = readonly [number, number, number, number?];
export type Anim = readonly [number, number, number];

const tmp = new THREE.Color();
/** sRGB hex to linear RGB. */
export function rgb(hex: number, glow = 0): Paint {
    tmp.setHex(hex);
    return [tmp.r, tmp.g, tmp.b, glow];
}
export function mixPaint(a: Paint, b: Paint, t: number): Paint {
    const k = t < 0 ? 0 : t > 1 ? 1 : t;
    return [
        a[0] + (b[0] - a[0]) * k,
        a[1] + (b[1] - a[1]) * k,
        a[2] + (b[2] - a[2]) * k,
        (a[3] ?? 0) + ((b[3] ?? 0) - (a[3] ?? 0)) * k,
    ];
}

/** Smoothly interpolates rows of numbers; the first entry of each row is its position. */
export function curve(rows: ReadonlyArray<readonly number[]>): (u: number) => number[] {
    return (u) => {
        let i = 0;
        while (i < rows.length - 2 && rows[i + 1]![0]! <= u) i++;
        const p1 = rows[i]!;
        const p2 = rows[i + 1]!;
        const p0 = rows[Math.max(0, i - 1)]!;
        const p3 = rows[Math.min(rows.length - 1, i + 2)]!;
        const span = p2[0]! - p1[0]! || 1;
        const t = Math.min(1, Math.max(0, (u - p1[0]!) / span));
        const t2 = t * t;
        const t3 = t2 * t;
        const out: number[] = [];
        for (let c = 1; c < p1.length; c++) {
            // Hermite with finite-difference tangents, so uneven spacing stays smooth.
            const m1 = p2[0]! === p0[0]! ? 0 : ((p2[c]! - p0[c]!) / (p2[0]! - p0[0]!)) * span;
            const m2 = p3[0]! === p1[0]! ? 0 : ((p3[c]! - p1[c]!) / (p3[0]! - p1[0]!)) * span;
            out.push(
                (2 * t3 - 3 * t2 + 1) * p1[c]! +
                    (t3 - 2 * t2 + t) * m1 +
                    (-2 * t3 + 3 * t2) * p2[c]! +
                    (t3 - t2) * m2,
            );
        }
        return out;
    };
}

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];

export interface LoftOptions {
    /** [u, halfHeight, halfWidth, yOffset] from nose (0) to tail (1). */
    rows: ReadonlyArray<readonly [number, number, number, number]>;
    z0: number;
    z1: number;
    nu?: number;
    nv?: number;
    color: (u: number, up: number, side: number, p: V3) => Paint;
    anim?: (p: V3, u: number) => Anim;
    /** Multiplies the cross-section radius. */
    bump?: (u: number, angle: number) => number;
    /** 1 = ellipse, below 1 = boxier. */
    box?: number;
}

export interface FoilSection {
    p: V3;
    chord: number;
    thick: number;
}

/**
 * Accumulates parametric surfaces into one mesh with per-vertex colour and motion.
 * Convention: animals face +Z, up is +Y.
 */
export class Builder {
    private pos: number[] = [];
    private col: number[] = [];
    private ani: number[] = [];
    private idx: number[] = [];

    grid(
        nu: number,
        nv: number,
        f: (u: number, v: number) => V3,
        color: (u: number, v: number, p: V3) => Paint,
        anim: (p: V3, u: number, v: number) => Anim = () => [0, 0, 0],
        wrap = false,
    ): this {
        const base = this.pos.length / 3;
        const cols = wrap ? nv : nv + 1;
        for (let i = 0; i <= nu; i++)
            for (let j = 0; j < cols; j++) {
                const u = i / nu;
                const v = j / nv;
                const p = f(u, v);
                const c = color(u, v, p);
                const a = anim(p, u, v);
                this.pos.push(p[0], p[1], p[2]);
                this.col.push(c[0], c[1], c[2]);
                this.ani.push(a[0], a[1], a[2], c[3] ?? 0);
            }
        for (let i = 0; i < nu; i++)
            for (let j = 0; j < nv; j++) {
                const j1 = wrap ? (j + 1) % nv : j + 1;
                const a = base + i * cols + j;
                const b = base + (i + 1) * cols + j;
                const c = base + (i + 1) * cols + j1;
                const d = base + i * cols + j1;
                this.idx.push(a, b, c, a, c, d);
            }
        return this;
    }

    /** Body with elliptical cross-sections running along Z. */
    loft(o: LoftOptions): this {
        const at = curve(o.rows);
        const box = o.box ?? 1;
        const shape = (x: number) => Math.sign(x) * Math.abs(x) ** box;
        const nu = o.nu ?? 36;
        // Extra rings close both ends with a rounded cap.
        const CAP = 5;
        const rings = nu + CAP * 2;
        const along = (u: number) => {
            const i = Math.round(u * rings);
            const t = Math.min(1, Math.max(0, (i - CAP) / nu));
            const end = i < CAP ? i / CAP : i > nu + CAP ? (rings - i) / CAP : 1;
            // Bunch rings towards both ends so noses stay round.
            return { s: t - Math.sin(t * Math.PI * 2) * 0.09, end, side: i < CAP ? 1 : -1 };
        };
        const forward = Math.sign(o.z0 - o.z1);
        return this.grid(
            rings,
            o.nv ?? 20,
            (u, v) => {
                const { s, end, side } = along(u);
                const [h, w, y] = at(s) as [number, number, number];
                const a = v * Math.PI * 2;
                const b = (o.bump ? o.bump(s, a) : 1) * Math.sin((end * Math.PI) / 2);
                const bulge = Math.cos((end * Math.PI) / 2) * Math.min(Math.max(0, h), Math.max(0, w)) * 0.55;
                return [
                    Math.max(0, w) * b * shape(Math.cos(a)),
                    y + Math.max(0, h) * b * shape(Math.sin(a)),
                    o.z0 + (o.z1 - o.z0) * s + forward * side * bulge,
                ];
            },
            (u, v, p) => o.color(along(u).s, Math.sin(v * Math.PI * 2), Math.cos(v * Math.PI * 2), p),
            (p, u) => (o.anim ? o.anim(p, along(u).s) : [0, 0, 0]),
            true,
        );
    }

    ellipsoid(
        c: V3,
        r: V3,
        color: Paint | ((n: V3) => Paint),
        anim?: (p: V3) => Anim,
        nu = 12,
        nv = 14,
    ): this {
        const paint = typeof color === 'function' ? color : () => color;
        const dir = (u: number, v: number): V3 => {
            const t = u * Math.PI;
            const a = v * Math.PI * 2;
            return [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)];
        };
        return this.grid(
            nu,
            nv,
            (u, v) => {
                const d = dir(u, v);
                return [c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]];
            },
            (u, v) => paint(dir(u, v)),
            (p) => (anim ? anim(p) : [0, 0, 0]),
            true,
        );
    }

    /** Round tube through a path. */
    tube(
        path: (t: number) => V3,
        radius: (t: number) => number,
        color: Paint | ((t: number) => Paint),
        anim?: (p: V3, t: number) => Anim,
        nu = 14,
        nv = 7,
    ): this {
        const paint = typeof color === 'function' ? color : () => color;
        const t = new THREE.Vector3();
        const n = new THREE.Vector3();
        const b = new THREE.Vector3();
        const ref = new THREE.Vector3();
        return this.grid(
            nu,
            nv,
            (u, v) => {
                const p = path(u);
                const q0 = path(Math.max(0, u - 0.01));
                const q1 = path(Math.min(1, u + 0.01));
                t.set(q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]).normalize();
                ref.set(0.31, 0.12, 0.94);
                if (Math.abs(t.dot(ref)) > 0.92) ref.set(0.9, 0.4, 0.1);
                n.crossVectors(t, ref).normalize();
                b.crossVectors(t, n);
                const a = v * Math.PI * 2;
                const r = u >= 0.999 ? radius(1) * 0.2 : radius(u);
                const c = Math.cos(a) * r;
                const s = Math.sin(a) * r;
                return [p[0] + n.x * c + b.x * s, p[1] + n.y * c + b.y * s, p[2] + n.z * c + b.z * s];
            },
            (u) => paint(u),
            (p, u) => (anim ? anim(p, u) : [0, 0, 0]),
            true,
        );
    }

    /** Aerofoil lofted along a span: flippers, wings, flukes. */
    foil(
        section: (s: number) => FoilSection,
        chordAxis: V3,
        thickAxis: V3,
        color: (s: number, up: number, along: number, p: V3) => Paint,
        anim?: (p: V3, s: number) => Anim,
        nu = 14,
        nv = 14,
    ): this {
        return this.grid(
            nu,
            nv,
            (u, v) => {
                const s = section(u);
                const a = v * Math.PI * 2;
                const c = Math.cos(a);
                // Blunt leading edge, sharp trailing edge.
                const y = Math.sin(a) * s.thick * (0.62 + 0.38 * c);
                return add(add(s.p, mul(chordAxis, (c * s.chord) / 2)), mul(thickAxis, y));
            },
            (u, v, p) => color(u, Math.sin(v * Math.PI * 2), Math.cos(v * Math.PI * 2), p),
            (p, u) => (anim ? anim(p, u) : [0, 0, 0]),
            true,
        );
    }

    /** Surface of revolution around Y. Rows are [radius, y]. */
    lathe(
        rows: ReadonlyArray<readonly [number, number]>,
        color: (u: number, v: number, p: V3) => Paint,
        anim?: (p: V3, u: number) => Anim,
        o: { nu?: number; nv?: number; at?: V3; ripple?: (u: number, a: number) => number } = {},
    ): this {
        const c = curve(rows.map((r, i) => [i / (rows.length - 1), r[0], r[1]]));
        const at = o.at ?? [0, 0, 0];
        return this.grid(
            o.nu ?? 20,
            o.nv ?? 28,
            (u, v) => {
                const [r, y] = c(u) as [number, number];
                const a = v * Math.PI * 2;
                const k = Math.max(0, r) * (o.ripple ? o.ripple(u, a) : 1);
                return [at[0] + Math.cos(a) * k, at[1] + y, at[2] + Math.sin(a) * k];
            },
            color,
            (p, u) => (anim ? anim(p, u) : [0, 0, 0]),
            true,
        );
    }

    /** Glossy eye with iris and pupil, looking along `look`. */
    eye(c: V3, r: number, look: V3, iris: Paint, white: Paint = [0.6, 0.6, 0.55], pupil = 0.8): this {
        const f = new THREE.Vector3(...look).normalize();
        const x = new THREE.Vector3(0, 1, 0).cross(f).normalize();
        const y = new THREE.Vector3().crossVectors(f, x);
        // Rings are concentric with the pupil, doubled at each edge so colours stay crisp.
        const p0 = Math.acos(pupil);
        const p1 = Math.acos(Math.max(-0.9, pupil - 0.38));
        const e = 0.012;
        const rings = [0, p0 * 0.5, p0 - e, p0 + e, (p0 + p1) / 2, p1 - e, p1 + e, p1 + 0.35, p1 + 0.75, 2.4, Math.PI];
        const black: Paint = [0.004, 0.004, 0.006];
        return this.grid(
            rings.length - 1,
            22,
            (u, v) => {
                const t = rings[Math.round(u * (rings.length - 1))]!;
                const a = v * Math.PI * 2;
                const k = Math.sin(t) * r;
                const d = Math.cos(t) * r;
                const cx = Math.cos(a) * k;
                const cy = Math.sin(a) * k;
                return [c[0] + f.x * d + x.x * cx + y.x * cy, c[1] + f.y * d + x.y * cx + y.y * cy, c[2] + f.z * d + x.z * cx + y.z * cy];
            },
            (u) => {
                const i = Math.round(u * (rings.length - 1));
                return i < 3 ? black : i < 6 ? iris : white;
            },
            undefined,
            true,
        );
    }

    /** Applies the same motion rule to every vertex added so far. */
    animateAll(f: (p: V3) => Anim): this {
        for (let i = 0; i < this.pos.length / 3; i++) {
            const a = f([this.pos[i * 3]!, this.pos[i * 3 + 1]!, this.pos[i * 3 + 2]!]);
            this.ani[i * 4] = a[0];
            this.ani[i * 4 + 1] = a[1];
            this.ani[i * 4 + 2] = a[2];
        }
        return this;
    }

    build(): THREE.BufferGeometry {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        g.setAttribute('anim', new THREE.Float32BufferAttribute(this.ani, 4));
        g.setIndex(this.idx);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        return g;
    }
}
