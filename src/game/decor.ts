import * as THREE from 'three';
import { Builder, mixPaint, type Paint, type V3 } from './builder';
import { lerp, mulberry32, type Rng } from './noise';
import { livingMaterial, type LivingMaterial } from './shading';
import type { ChunkGeometry } from './surface-nets';

type Slope = 'floor' | 'wall' | 'any';

interface DecorType {
    id: string;
    /** World-unit depth range. */
    from: number;
    to: number;
    slope: Slope;
    /** Expected count per 1,000 square units of suitable ground. */
    density: number;
    scale: readonly [number, number];
    tints: readonly number[];
    /** Grows along the surface normal instead of straight up. */
    alongNormal?: boolean;
    /** Only grows inside patches, leaving clearings between them. */
    patchy?: boolean;
    capacity: number;
    speed?: number;
    wave?: number;
    glow?: number;
    flicker?: number;
    roughness?: number;
    build: () => THREE.BufferGeometry;
}

const TAU = Math.PI * 2;
const white: Paint = [1, 1, 1];

function branching(
    b: Builder,
    rng: Rng,
    start: V3,
    dir: V3,
    len: number,
    r: number,
    depth: number,
    o: { flat?: boolean; spread: number; sway: number; paint: (t: number) => Paint },
    level = 0,
    total = depth,
): void {
    const end: V3 = [start[0] + dir[0] * len, start[1] + dir[1] * len, start[2] + dir[2] * len];
    b.tube(
        (t) => [
            lerp(start[0], end[0], t),
            lerp(start[1], end[1], t) + Math.sin(t * Math.PI) * len * 0.04,
            lerp(start[2], end[2], t),
        ],
        (t) => r * lerp(1, 0.72, t),
        (t) => o.paint((level + t) / (total + 1)),
        (p) => [o.sway * p[1] * p[1], 0, 0],
        3,
        5,
    );
    if (depth === 0) return;
    const n = depth > 1 ? 3 : 2;
    for (let i = 0; i < n; i++) {
        const a = o.flat ? (i / (n - 1) - 0.5) * 2 * o.spread : rng() * TAU;
        const s = o.spread * (0.7 + rng() * 0.6);
        let d: V3 = o.flat
            ? [dir[0] * Math.cos(a) + dir[1] * Math.sin(a), dir[1] * Math.cos(a) - dir[0] * Math.sin(a), (rng() - 0.5) * 0.15]
            : [dir[0] + Math.cos(a) * s, dir[1] * 0.9 + 0.25, dir[2] + Math.sin(a) * s];
        const l = Math.hypot(...d);
        d = [d[0] / l, d[1] / l, d[2] / l];
        branching(b, rng, end, d, len * (0.68 + rng() * 0.2), r * 0.7, depth - 1, o, level + 1, total);
    }
}

const TYPES: readonly DecorType[] = [
    // Sunlight: reef
    {
        id: 'staghorn', from: 16, to: 95, slope: 'floor', density: 22, scale: [0.8, 2], capacity: 900, patchy: true,
        tints: [0xff7a5c, 0xffb054, 0xc58cff, 0x7fd6c4, 0xff8fb0],
        build: () => {
            const b = new Builder();
            const rng = mulberry32(11);
            for (let i = 0; i < 4; i++) {
                const a = (i / 4) * TAU + rng();
                branching(b, rng, [0, -0.15, 0], [Math.cos(a) * 0.55, 0.8, Math.sin(a) * 0.55], 0.55, 0.1, 2, {
                    spread: 0.65, sway: 0, paint: (t) => mixPaint([0.55, 0.5, 0.45], [1.25, 1.25, 1.25], t * t),
                });
            }
            return b.build();
        },
    },
    {
        id: 'brain-coral', from: 18, to: 110, slope: 'any', density: 7, scale: [0.6, 2.4], patchy: true, capacity: 500, alongNormal: true,
        tints: [0xc9b34a, 0x9fbf5c, 0xd98f5a, 0xb987b8],
        build: () =>
            new Builder()
                .grid(
                    26, 40,
                    (u, v) => {
                        const t = u * Math.PI * 0.62;
                        const a = v * TAU;
                        const w = Math.sin(a * 7 + Math.sin(t * 9) * 2.4) * Math.sin(t * 13 + Math.cos(a * 3) * 2);
                        const r = 1 + w * 0.045;
                        return [Math.sin(t) * Math.cos(a) * r, Math.cos(t) * r * 0.78 - 0.12, Math.sin(t) * Math.sin(a) * r];
                    },
                    (u, v) => {
                        const t = u * Math.PI * 0.62;
                        const a = v * TAU;
                        const w = Math.sin(a * 7 + Math.sin(t * 9) * 2.4) * Math.sin(t * 13 + Math.cos(a * 3) * 2);
                        return mixPaint([0.4, 0.4, 0.36], [1.15, 1.15, 1.1], w * 0.6 + 0.5);
                    },
                    undefined, true,
                )
                .build(),
    },
    {
        id: 'table-coral', from: 18, to: 80, slope: 'floor', density: 5, scale: [1, 2.6], capacity: 350, patchy: true,
        tints: [0x9a7bd1, 0x5fb7a9, 0xd9a066],
        build: () =>
            new Builder()
                .lathe(
                    [[0.22, -0.2], [0.14, 0.2], [0.2, 0.55], [0.9, 0.82], [1.32, 0.95], [1.3, 1.01], [0.7, 0.93], [0, 0.9]],
                    (u) => mixPaint([0.4, 0.38, 0.36], [1.2, 1.2, 1.2], (u - 0.35) * 2),
                    undefined,
                    { nu: 24, nv: 34, ripple: (u, a) => 1 + (u > 0.4 ? 0.09 * Math.sin(a * 5) + 0.05 * Math.sin(a * 13) : 0) },
                )
                .build(),
    },
    {
        id: 'tube-sponge', from: 20, to: 190, slope: 'any', density: 8, scale: [0.7, 1.8], patchy: true, capacity: 500,
        tints: [0xffc43d, 0xff6d8a, 0x7a6bff, 0xff9147],
        build: () => {
            const b = new Builder();
            const rng = mulberry32(5);
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * TAU;
                const h = 0.7 + rng() * 1.1;
                const r = 0.15 + rng() * 0.08;
                b.lathe(
                    [[r * 0.7, -0.2], [r, h * 0.4], [r * 1.18, h * 0.92], [r * 1.1, h], [r * 0.72, h * 0.95], [r * 0.6, h * 0.45]],
                    (u) => (u > 0.72 ? [0.12, 0.09, 0.08] : mixPaint([0.5, 0.5, 0.5], [1.1, 1.1, 1.1], u * 1.4)),
                    (p) => [0.012 * p[1], 0, 0],
                    { nu: 14, nv: 14, at: [Math.cos(a) * 0.27, 0, Math.sin(a) * 0.27], ripple: (_, t) => 1 + 0.05 * Math.sin(t * 6) },
                );
            }
            return b.build();
        },
    },
    {
        id: 'sea-fan', from: 24, to: 330, slope: 'any', density: 9, scale: [0.9, 2.6], patchy: true, capacity: 500, speed: 0.9, wave: 0.8,
        tints: [0xd8437a, 0x9a3fc4, 0xff8a3c, 0xe8c14a],
        build: () => {
            const b = new Builder();
            branching(b, mulberry32(3), [0, -0.2, 0], [0, 1, 0], 0.5, 0.055, 4, {
                flat: true, spread: 0.55, sway: 0.02, paint: (t) => mixPaint([0.5, 0.45, 0.45], [1.2, 1.2, 1.2], t),
            });
            return b.build();
        },
    },
    {
        id: 'kelp', from: 18, to: 62, slope: 'floor', density: 13, scale: [0.8, 1.5], capacity: 600, patchy: true, speed: 0.9, wave: 0.55,
        tints: [0x8a9a2f, 0x6f8f35, 0xa38a2a],
        build: () => {
            const b = new Builder();
            const H = 13;
            const sway = (p: V3) => [0.0085 * p[1] * p[1] * 0.9, 0, 0] as const;
            for (let s = 0; s < 3; s++) {
                const ox = Math.cos(s * 2.1) * 0.35;
                const oz = Math.sin(s * 2.1) * 0.35;
                const h = H * (0.72 + s * 0.14);
                b.tube((t) => [ox, t * h - 0.3, oz], () => 0.045, [0.7, 0.7, 0.5], sway, 12, 5);
                for (let i = 0; i < 17; i++) {
                    const y = 0.8 + (i / 17) * (h - 0.9);
                    const a = i * 2.4 + s;
                    const L = 1.5 * (1 - (i / 17) * 0.35);
                    b.grid(
                        6, 2,
                        (u, v) => {
                            const w = Math.sin(Math.PI * Math.min(1, u * 0.93 + 0.07)) * 0.17 * (v - 0.5) * 2;
                            const out = u * L;
                            return [
                                ox + Math.cos(a) * out - Math.sin(a) * w,
                                y + u * 0.55 - u * u * 0.95 + Math.sin(u * 9 + v * 3) * 0.05,
                                oz + Math.sin(a) * out + Math.cos(a) * w,
                            ];
                        },
                        (u) => mixPaint([0.75, 0.8, 0.45], [1.5, 1.45, 0.7], u),
                        sway,
                    );
                }
            }
            return b.build();
        },
    },
    {
        id: 'seagrass', from: 16, to: 90, slope: 'floor', density: 48, scale: [0.6, 1.4], capacity: 1500, patchy: true, speed: 1.4, wave: 1.2,
        tints: [0x4f9a4a, 0x7bb04a, 0x3d8a66],
        build: () => {
            const b = new Builder();
            const rng = mulberry32(8);
            for (let i = 0; i < 13; i++) {
                const a = rng() * TAU;
                const r = Math.sqrt(rng()) * 0.7;
                const h = 0.8 + rng() * 0.9;
                const lean = rng() * 0.35;
                b.grid(
                    5, 1,
                    (u, v) => [
                        Math.cos(a) * (r + u * u * lean) + (v - 0.5) * 0.075 * (1 - u * u),
                        u * h - 0.1,
                        Math.sin(a) * (r + u * u * lean),
                    ],
                    (u) => mixPaint([0.4, 0.45, 0.35], [1.3, 1.35, 1], u),
                    (p) => [0.09 * p[1] * p[1], 0, 0],
                );
            }
            return b.build();
        },
    },
    {
        id: 'anemone', from: 18, to: 160, slope: 'any', density: 8, scale: [0.5, 1.2], patchy: true, capacity: 450, alongNormal: true, speed: 1.2, wave: 2,
        tints: [0xff86c1, 0xb7f06a, 0xffd2a1, 0x9ad8ff],
        build: () => {
            const b = new Builder();
            b.lathe([[0.42, -0.15], [0.36, 0.2], [0.44, 0.36], [0, 0.4]], () => [0.55, 0.4, 0.4], undefined, { nu: 8, nv: 18 });
            for (let i = 0; i < 40; i++) {
                const a = i * 2.39996;
                const r = Math.sqrt(i / 40) * 0.4;
                b.tube(
                    (t) => [Math.cos(a) * (r + t * r * 1.3), 0.33 + t * (0.75 - r * 0.6), Math.sin(a) * (r + t * r * 1.3)],
                    (t) => 0.045 * (1 - t * 0.45) + (t > 0.85 ? 0.018 : 0),
                    (t) => (t > 0.8 ? [1.5, 1.3, 1.5, 0.12] : [0.95, 0.95, 0.9]),
                    (_, t) => [0.1 * t * t, 0, 0],
                    5, 5,
                );
            }
            return b.build();
        },
    },
    // Twilight
    {
        id: 'sea-whip', from: 170, to: 640, slope: 'any', density: 12, scale: [1, 2.8], patchy: true, capacity: 500, speed: 0.8, wave: 1.1, glow: 1.4, flicker: 0.6,
        tints: [0x59c7ff, 0x7dffcf, 0xc08bff],
        build: () => {
            const b = new Builder();
            for (let s = 0; s < 4; s++) {
                const a = s * 1.7;
                const h = 1.5 + s * 0.32;
                b.tube(
                    (t) => {
                        const c = t * t * 5;
                        const r = 0.3 * t;
                        return [Math.cos(a) * 0.1 + Math.cos(c + a) * r, t * h - 0.15, Math.sin(a) * 0.1 + Math.sin(c + a) * r];
                    },
                    (t) => 0.035 * (1 - t * 0.6) * (1 + 0.35 * Math.sin(t * 90)),
                    (t) => (t > 0.45 ? [0.9, 0.9, 0.9, (t - 0.45) * 1.6] : [0.35, 0.32, 0.36]),
                    (p) => [0.03 * p[1] * p[1], 0, 0],
                    34, 6,
                );
            }
            return b.build();
        },
    },
    {
        id: 'glass-sponge', from: 210, to: 1150, slope: 'floor', density: 13, scale: [0.8, 2.4], capacity: 500, patchy: true,
        tints: [0xf2efe2, 0xd9ecef, 0xf5e2c8],
        build: () => {
            const b = new Builder();
            for (let i = 0; i < 3; i++) {
                const h = 1.5 - i * 0.4;
                const at: V3 = i === 0 ? [0, 0, 0] : [Math.cos(i * 2.6) * 0.55, 0, Math.sin(i * 2.6) * 0.55];
                b.lathe(
                    [[0.08, -0.25], [0.1, 0.1], [0.3 * h, h * 0.45], [0.36 * h, h * 0.8], [0.44 * h, h], [0.34 * h, h * 0.96], [0.24 * h, h * 0.5]],
                    (u, v) => {
                        const weave = Math.sin(v * TAU * 14) * Math.sin(u * 60);
                        return u > 0.78 ? [0.2, 0.2, 0.2] : mixPaint([0.5, 0.5, 0.5], [1.05, 1.05, 1.05], 0.55 + weave * 0.45);
                    },
                    undefined,
                    { nu: 30, nv: 36, at, ripple: (u, a) => 1 + 0.045 * Math.sin(a * 14) * Math.sin(u * 60) },
                );
            }
            return b.build();
        },
    },
    // Midnight: hydrothermal vents
    {
        id: 'chimney', from: 560, to: 1010, slope: 'floor', density: 5.5, scale: [1.1, 3], capacity: 260, patchy: true, glow: 2.4, flicker: 0.35, roughness: 0.95,
        tints: [0xffffff],
        build: () => {
            const b = new Builder();
            const rng = mulberry32(21);
            for (let i = 0; i < 4; i++) {
                const h = i === 0 ? 4.4 : 1.4 + rng() * 1.8;
                const r = i === 0 ? 0.85 : 0.4 + rng() * 0.2;
                const a = i * 2.2;
                const at: V3 = i === 0 ? [0, -0.4, 0] : [Math.cos(a) * 0.95, -0.4, Math.sin(a) * 0.95];
                b.lathe(
                    [[r * 1.5, 0], [r, h * 0.2], [r * 0.75, h * 0.5], [r * 0.62, h * 0.8], [r * 0.5, h], [r * 0.32, h * 0.98], [r * 0.2, h * 0.9]],
                    (u, v) => {
                        const crack = Math.sin(v * TAU * 3 + Math.sin(u * 17) * 1.9 + i);
                        if (u > 0.84) return [1, 0.28, 0.05, 1.5];
                        if (crack > 0.972 && u > 0.1) return [1, 0.2, 0.03, 0.9];
                        return mixPaint([0.05, 0.04, 0.04], [0.2, 0.15, 0.11], 0.5 + 0.5 * Math.sin(u * 40 + v * 30));
                    },
                    undefined,
                    { nu: 34, nv: 40, at, ripple: (u, t) => 1 + 0.16 * Math.sin(t * 3 + u * 15) + 0.1 * Math.sin(t * 8 - u * 25) + 0.05 * Math.sin(t * 17 + u * 60) },
                );
            }
            return b.build();
        },
    },
    {
        id: 'tube-worms', from: 556, to: 1020, slope: 'floor', density: 24, scale: [0.7, 1.7], capacity: 650, patchy: true, speed: 1.1, wave: 1,
        tints: [0xffffff],
        build: () => {
            const b = new Builder();
            const rng = mulberry32(4);
            for (let i = 0; i < 14; i++) {
                const a = rng() * TAU;
                const r = Math.sqrt(rng()) * 0.65;
                const h = 0.9 + rng() * 1.5;
                const lx = Math.cos(a) * 0.35;
                const lz = Math.sin(a) * 0.35;
                const top = (t: number): V3 => [Math.cos(a) * r + lx * t * t, t * h - 0.2, Math.sin(a) * r + lz * t * t];
                const sway = (p: V3) => [0.02 * p[1] * p[1], 0, 0] as const;
                b.tube(top, () => 0.062, (t) => mixPaint([0.5, 0.46, 0.38], [0.95, 0.92, 0.85], t), sway, 8, 7);
                const e = top(1);
                b.ellipsoid([e[0] + lx * 0.1, e[1] + 0.14, e[2] + lz * 0.1], [0.07, 0.2, 0.07], (n) => (n[1] > 0.2 ? [0.95, 0.05, 0.03, 0.12] : [0.6, 0.02, 0.02]), sway, 6, 8);
            }
            return b.build();
        },
    },
    {
        id: 'glow-polyps', from: 420, to: 1700, slope: 'wall', density: 15, scale: [0.6, 1.8], patchy: true, capacity: 900, alongNormal: true, speed: 0.7, wave: 1.4, glow: 1.8, flicker: 0.85,
        tints: [0x35e0ff, 0x5dff9e, 0x4f7bff, 0xff5fc8],
        build: () => {
            const b = new Builder();
            const rng = mulberry32(14);
            for (let i = 0; i < 11; i++) {
                const a = rng() * TAU;
                const r = Math.sqrt(rng()) * 0.75;
                const h = 0.25 + rng() * 0.7;
                const x = Math.cos(a) * r;
                const z = Math.sin(a) * r;
                const sway = (p: V3) => [0.05 * p[1], 0, 0] as const;
                b.tube((t) => [x, t * h - 0.1, z], (t) => 0.024 * (1 - t * 0.4), [0.12, 0.12, 0.14], sway, 4, 5);
                b.ellipsoid([x, h - 0.06, z], [0.06, 0.075, 0.06], [1, 1, 1, 1], sway, 6, 8);
            }
            return b.build();
        },
    },
    // Abyss
    {
        id: 'sea-lily', from: 940, to: 1560, slope: 'floor', density: 13, scale: [0.9, 2.1], capacity: 450, speed: 0.7, wave: 0.9, patchy: true,
        tints: [0xf0c55a, 0xf2a0a0, 0xf4eacb],
        build: () => {
            const b = new Builder();
            const sway = (p: V3) => [0.013 * p[1] * p[1], 0, 0] as const;
            b.tube((t) => [0, t * 2.2 - 0.2, 0], (t) => 0.034 * (1 + 0.25 * Math.sin(t * 110)), [0.8, 0.75, 0.65], sway, 40, 6);
            for (let i = 0; i < 12; i++) {
                const a = (i / 12) * TAU;
                const arm = (t: number): V3 => {
                    const r = 0.06 + Math.sin(t * 1.9) * 0.72;
                    return [Math.cos(a) * r, 2 + t * 0.85 - t * t * 0.5, Math.sin(a) * r];
                };
                b.tube(arm, (t) => 0.024 * (1 - t * 0.7), white, sway, 9, 5);
                for (let k = 2; k < 13; k++)
                    for (const s of [-1, 1]) {
                        const p = arm(k / 13);
                        const L = 0.2 * (1 - k / 17);
                        b.grid(1, 1, (u, v) => [p[0] - Math.sin(a) * s * u * L + Math.cos(a) * (v - 0.5) * 0.035, p[1] + u * 0.07, p[2] + Math.cos(a) * s * u * L + Math.sin(a) * (v - 0.5) * 0.035], () => [1.1, 1.05, 1], sway);
                    }
            }
            return b.build();
        },
    },
    {
        id: 'nodules', from: 960, to: 1450, slope: 'floor', density: 38, scale: [0.4, 1.1], capacity: 1000, roughness: 0.6,
        tints: [0x4a4038, 0x39322f, 0x5a4a3c],
        build: () => {
            const b = new Builder();
            const rng = mulberry32(31);
            for (let i = 0; i < 7; i++) {
                const a = rng() * TAU;
                const r = Math.sqrt(rng()) * 1.4;
                const s = 0.14 + rng() * 0.22;
                b.ellipsoid([Math.cos(a) * r, s * 0.35, Math.sin(a) * r], [s, s * 0.72, s * 1.1], (n) => mixPaint([0.6, 0.6, 0.6], [1.2, 1.2, 1.2], n[1]), undefined, 8, 10);
            }
            return b.build();
        },
    },
    {
        id: 'whale-fall', from: 985, to: 1420, slope: 'floor', density: 0.9, scale: [1, 1.5], capacity: 40,
        tints: [0xf0e6cf],
        build: () => {
            const b = new Builder();
            const bone = (t: number): Paint => mixPaint([1, 0.97, 0.88], [0.62, 0.56, 0.46], t);
            for (let i = 0; i < 17; i++) {
                const z = 4 - i * 0.62;
                b.ellipsoid([0, 0.34, z], [0.2, 0.2, 0.24], bone(0.2), undefined, 8, 10);
                b.tube((t) => [0, 0.4 + t * 0.42 * (1 - i / 24), z - t * 0.12], (t) => 0.07 * (1 - t * 0.5), bone, undefined, 3, 5);
                if (i < 10)
                    for (const s of [-1, 1]) {
                        const size = Math.sin(((i + 1.6) / 12) * Math.PI);
                        b.tube(
                            (t) => [s * Math.sin(t * 2.35) * 1.45 * size, 0.4 + (1 - Math.cos(t * 2.35)) * 0.92 * size, z - t * 0.35],
                            (t) => 0.085 * (1 - t * 0.55), bone, undefined, 12, 6,
                        );
                    }
            }
            b.loft({ rows: [[0, 0.02, 0.05, 0.12], [0.35, 0.12, 0.28, 0.2], [0.75, 0.42, 0.72, 0.38], [0.92, 0.46, 0.66, 0.42], [1, 0.05, 0.1, 0.42]], z0: 8.2, z1: 4.5, color: (_, up) => mixPaint([0.55, 0.5, 0.42], [1, 0.97, 0.88], up * 0.5 + 0.6) });
            for (const s of [-1, 1])
                b.tube((t) => [s * (0.95 - Math.pow(t, 2) * 0.7), 0.1, 4.8 + t * 3.1], (t) => 0.13 * (1 - t * 0.5), bone, undefined, 12, 6);
            return b.build();
        },
    },
    // Hadal
    {
        id: 'xenophyophore', from: 1380, to: 2100, slope: 'floor', density: 22, scale: [0.5, 1.5], capacity: 900,
        tints: [0xd9b98a, 0xe8d6b4, 0xb89a78],
        build: () => {
            const b = new Builder();
            for (let i = 0; i < 9; i++) {
                const a = (i / 9) * Math.PI;
                b.grid(
                    8, 16,
                    (u, v) => {
                        const t = (v - 0.5) * 2.7;
                        const r = u * (0.62 + 0.08 * Math.sin(v * 30 + i));
                        const x = Math.sin(t) * r;
                        const w = Math.sin(v * 19 + i * 2) * 0.07 * u;
                        return [Math.cos(a) * x - Math.sin(a) * w, Math.cos(t) * r * 0.95 - 0.08, Math.sin(a) * x + Math.cos(a) * w];
                    },
                    (u) => mixPaint([0.3, 0.26, 0.22], [1.15, 1.1, 1], u),
                );
            }
            return b.build();
        },
    },
    {
        id: 'serpentine-spire', from: 1330, to: 2100, slope: 'any', density: 4.5, scale: [0.9, 3], capacity: 360, glow: 0.4, roughness: 0.45, patchy: true,
        tints: [0xcfe8e4, 0xe9f2df, 0xb9d4e6],
        build: () => {
            const b = new Builder();
            const rng = mulberry32(77);
            for (let i = 0; i < 8; i++) {
                const a = rng() * TAU;
                const lean = i === 0 ? 0.05 : 0.2 + rng() * 0.4;
                const h = i === 0 ? 3.1 : 0.9 + rng() * 1.4;
                const r = 0.17 + rng() * 0.16;
                b.tube(
                    (t) => [Math.cos(a) * (0.35 * (i ? 1 : 0) + t * lean * h), t * h - 0.3, Math.sin(a) * (0.35 * (i ? 1 : 0) + t * lean * h)],
                    (t) => r * (1 - t) ** 0.7 * (1 + 0.16 * Math.sin(t * 30 + i)) + 0.012,
                    (t) => [0.2 + t * 0.32, 0.22 + t * 0.32, 0.23 + t * 0.34, t * 0.25],
                    undefined, 26, 10,
                );
            }
            return b.build();
        },
    },
    {
        id: 'pale-anemone', from: 1300, to: 2100, slope: 'any', density: 7, scale: [0.6, 1.4], patchy: true, capacity: 520, alongNormal: true, speed: 0.6, wave: 1.4,
        tints: [0xf6d8df, 0xf4efe8],
        build: () => {
            const b = new Builder();
            b.lathe([[0.2, -0.15], [0.14, 0.4], [0.2, 0.85], [0.3, 1], [0, 0.98]], (u) => mixPaint([0.6, 0.5, 0.5], [1, 0.95, 0.95], u), (p) => [0.03 * p[1], 0, 0], { nu: 12, nv: 18 });
            for (let i = 0; i < 18; i++) {
                const a = (i / 18) * TAU;
                b.tube((t) => [Math.cos(a) * (0.26 + t * 0.62), 0.98 + Math.sin(t * 2.6) * 0.28 - t * 0.12, Math.sin(a) * (0.26 + t * 0.62)], (t) => 0.026 * (1 - t * 0.75), white, (_, t) => [0.03 + 0.06 * t, 0.05 * t, 0], 9, 5);
            }
            return b.build();
        },
    },
    // Everywhere
    {
        id: 'boulder', from: 16, to: 2100, slope: 'floor', density: 8, scale: [0.4, 2.2], capacity: 700, roughness: 0.95,
        tints: [0x6f675c, 0x57524f, 0x7d7263],
        build: () =>
            new Builder()
                .grid(
                    14, 18,
                    (u, v) => {
                        const t = u * Math.PI;
                        const a = v * TAU;
                        const d: V3 = [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)];
                        const r = 0.9 + 0.14 * Math.sin(d[0] * 4.1 + 1) * Math.cos(d[2] * 3.7) + 0.1 * Math.sin(d[1] * 6 + d[0] * 5);
                        return [d[0] * r * 1.1, d[1] * r * 0.72 + 0.1, d[2] * r];
                    },
                    (u) => mixPaint([0.75, 0.73, 0.7], [0.4, 0.4, 0.4], u),
                    undefined, true,
                )
                .build(),
    },
];

/** One draw call per decoration type; chunks borrow and return slots. */
class Pool {
    readonly mesh: THREE.InstancedMesh;
    readonly material: LivingMaterial;
    private readonly free: number[] = [];
    private top = 0;

    constructor(readonly type: DecorType) {
        this.material = livingMaterial({
            speed: type.speed ?? 0,
            wave: type.wave ?? 1,
            glow: type.glow ?? 1,
            flicker: type.flicker ?? 0,
            roughness: type.roughness ?? 0.75,
        });
        this.mesh = new THREE.InstancedMesh(type.build(), this.material, type.capacity);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
        this.mesh.name = type.id;
    }

    take(matrix: THREE.Matrix4, color: THREE.Color): number {
        const slot = this.free.pop() ?? (this.top < this.type.capacity ? this.top++ : -1);
        if (slot < 0) return -1;
        this.mesh.setMatrixAt(slot, matrix);
        this.mesh.setColorAt(slot, color);
        this.touch();
        return slot;
    }

    release(slot: number): void {
        this.mesh.setMatrixAt(slot, HIDDEN);
        this.free.push(slot);
        this.touch();
    }

    private touch(): void {
        this.mesh.count = this.top;
        this.mesh.instanceMatrix.needsUpdate = true;
        this.mesh.instanceColor!.needsUpdate = true;
    }
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

export interface DecorHandle {
    slots: Array<[Pool, number]>;
    /** Tops of the black smokers in this chunk. */
    vents: THREE.Vector3[];
}

export class Decor {
    readonly group = new THREE.Group();
    private readonly pools: Pool[];

    constructor() {
        this.pools = TYPES.map((t) => new Pool(t));
        for (const p of this.pools) this.group.add(p.mesh);
    }

    update(dt: number): void {
        for (const p of this.pools) p.material.living.uSpeedPhase.value += (p.type.speed ?? 0.8) * dt;
    }

    scatter(geo: ChunkGeometry, ox: number, oy: number, oz: number, seed: number): DecorHandle {
        const handle: DecorHandle = { slots: [], vents: [] };
        const rng = mulberry32(seed);
        const { positions: p, normals: n, indices } = geo;
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const spin = new THREE.Quaternion();
        const at = new THREE.Vector3();
        const nrm = new THREE.Vector3();
        const scale = new THREE.Vector3();
        const color = new THREE.Color();
        for (let i = 0; i < indices.length; i += 3) {
            const a = indices[i]! * 3;
            const b = indices[i + 1]! * 3;
            const c = indices[i + 2]! * 3;
            const depth = -(oy + p[a + 1]!);
            nrm.set(n[a]! + n[b]! + n[c]!, n[a + 1]! + n[b + 1]! + n[c + 1]!, n[a + 2]! + n[b + 2]! + n[c + 2]!).normalize();
            const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!;
            const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!;
            const area = 0.5 * Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
            const wx = ox + p[a]!;
            const wz = oz + p[a + 2]!;
            for (let k = 0; k < this.pools.length; k++) {
                const pool = this.pools[k]!;
                const t = pool.type;
                if (depth < t.from || depth > t.to) continue;
                if (t.slope === 'floor' ? nrm.y < 0.72 : t.slope === 'wall' ? Math.abs(nrm.y) > 0.6 : nrm.y < 0.3) continue;
                let chance = (t.density * area) / 1000;
                if (t.patchy) {
                    const patch = Math.sin(wx * 0.071 + k * 1.9) + Math.sin(wz * 0.083 + k * 2.7) + Math.sin((wx + wz) * 0.037 + k);
                    chance *= patch > 0.6 ? 3.6 : patch > 0 ? 0.6 : 0;
                }
                if (rng() >= chance) continue;
                let r1 = rng();
                let r2 = rng();
                if (r1 + r2 > 1) {
                    r1 = 1 - r1;
                    r2 = 1 - r2;
                }
                at.set(wx + e1x * r1 + e2x * r2, oy + p[a + 1]! + e1y * r1 + e2y * r2, wz + e1z * r1 + e2z * r2);
                spin.setFromAxisAngle(UP, rng() * TAU);
                if (t.alongNormal) q.setFromUnitVectors(UP, nrm);
                else q.setFromUnitVectors(UP, scale.copy(nrm).lerp(UP, 0.75).normalize());
                q.multiply(spin);
                const s = lerp(t.scale[0], t.scale[1], rng() ** 1.6);
                scale.set(s * (0.9 + rng() * 0.2), s * (0.85 + rng() * 0.3), s * (0.9 + rng() * 0.2));
                m.compose(at, q, scale);
                color.setHex(t.tints[Math.floor(rng() * t.tints.length)]!).multiplyScalar(1.05 + rng() * 0.45);
                const slot = pool.take(m, color);
                if (slot < 0) continue;
                handle.slots.push([pool, slot]);
                if (t.id === 'chimney') handle.vents.push(new THREE.Vector3(0, 4.1, 0).applyMatrix4(m));
            }
        }
        return handle;
    }

    remove(handle: DecorHandle): void {
        for (const [pool, slot] of handle.slots) pool.release(slot);
    }
}
