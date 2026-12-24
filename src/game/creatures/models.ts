import type { BufferGeometry } from 'three';
import { Builder, curve, mixPaint, rgb, type Anim, type Paint, type V3 } from '../builder';
import { lerp, mulberry32, smoothstep } from '../noise';

const TAU = Math.PI * 2;
const none: Anim = [0, 0, 0];

/** Cheap mottling for skin. */
const mottle = (p: V3, f: number) =>
    0.5 +
    0.25 * Math.sin(p[0] * f + Math.sin(p[2] * f * 1.3) * 2) +
    0.25 * Math.sin(p[2] * f * 1.7 + Math.sin(p[1] * f * 1.1 + p[0] * f) * 2);

/** Dark above, light below: how nearly everything in open water hides. */
const counter = (top: Paint, belly: Paint, line = 0, soft = 0.5) => (_: number, up: number) =>
    mixPaint(belly, top, smoothstep(line - soft, line + soft, up));

// ---------------------------------------------------------------- fish

type TailKind = 'fork' | 'lunate' | 'round' | 'point';

interface MedianFin {
    /** Along the body, 0 = nose, 1 = tail root. */
    from: number;
    to: number;
    h: number;
    sweep?: number;
    below?: boolean;
    /** Height along the fin, defaults to a soft arch. */
    shape?: (t: number) => number;
    color: Paint;
    edge?: Paint;
}

interface FishSpec {
    rows: ReadonlyArray<readonly [number, number, number, number]>;
    color: (u: number, up: number, side: number, p: V3) => Paint;
    box?: number;
    /** Fraction of the length taken by the body, the rest is tail fin. */
    body?: number;
    tail: { kind: TailKind; h: number; l: number; color: Paint; edge?: Paint; skew?: number };
    fins?: readonly MedianFin[];
    pecs?: { u: number; up: number; len: number; chord: number; droop: number; back: number; color: Paint; edge?: Paint };
    eye: { u: number; up: number; r: number; iris: Paint; white?: Paint; look?: V3 };
    sway?: number;
    /** Glowing dots: [u, up angle in radians from horizontal, radius]. */
    lights?: { at: ReadonlyArray<readonly [number, number, number]>; color: Paint };
    extra?: (b: Builder, at: (u: number, angle: number) => V3, anim: (p: V3) => Anim) => void;
    nu?: number;
    nv?: number;
}

/** Every fish is one unit long, nose at +0.5, tail tip at about -0.5. */
function fish(s: FishSpec): BufferGeometry {
    const b = new Builder();
    const bodyLen = s.body ?? 0.82;
    const z0 = 0.5;
    const z1 = 0.5 - bodyLen;
    const row = curve(s.rows);
    const box = s.box ?? 1;
    const shape = (x: number) => Math.sign(x) * Math.abs(x) ** box;
    const at = (u: number, a: number): V3 => {
        const [h, w, y] = row(u) as [number, number, number];
        return [w * shape(Math.cos(a)), y + h * shape(Math.sin(a)), lerp(z0, z1, u)];
    };
    const sway = s.sway ?? 0.055;
    const anim = (p: V3): Anim => {
        const t = 0.5 - p[2];
        return [sway * (0.12 + t * t * 1.15), 0, 0];
    };
    b.loft({ rows: s.rows, z0, z1, color: s.color, anim, box, nu: s.nu ?? 34, nv: s.nv ?? 20 });

    // Tail fin
    const root = row(1) as [number, number, number];
    const t = s.tail;
    b.grid(
        8, 18,
        (u, v) => {
            const k = (v - 0.5) * 2;
            const ak = Math.abs(k);
            const reach =
                t.kind === 'fork' ? 0.42 + 0.58 * ak ** 1.3
                : t.kind === 'lunate' ? 0.24 + 0.76 * ak ** 1.6
                : t.kind === 'round' ? 1 - 0.4 * k * k
                : 1 - 0.88 * ak;
            const top = k > 0 ? 1 + (t.skew ?? 0) : 1 - (t.skew ?? 0) * 0.5;
            const spread = lerp(root[0] * 0.9, t.h * top, u ** 0.8);
            return [0, root[2] + k * spread, z1 + 0.012 - u * t.l * reach * top];
        },
        (u, v) => {
            const ray = 0.86 + 0.14 * Math.sin(v * 60);
            const c = mixPaint(t.color, t.edge ?? t.color, u * u);
            return [c[0] * ray, c[1] * ray, c[2] * ray, c[3] ?? 0];
        },
        anim,
    );

    for (const f of s.fins ?? []) {
        const sign = f.below ? -1 : 1;
        const h = f.shape ?? ((x: number) => Math.sin(Math.PI * Math.min(1, x * 0.9 + 0.1)) ** 0.7);
        b.grid(
            16, 5,
            (u, v) => {
                const p = at(lerp(f.from, f.to, u), (sign * Math.PI) / 2);
                const k = h(u) * f.h * v;
                return [0, p[1] - sign * 0.008 + sign * k, p[2] - k * (f.sweep ?? 0.5)];
            },
            (u, v) => {
                const ray = 0.84 + 0.16 * Math.sin(u * 70);
                const c = mixPaint(f.color, f.edge ?? f.color, v);
                return [c[0] * ray, c[1] * ray, c[2] * ray, c[3] ?? 0];
            },
            anim,
        );
    }

    if (s.pecs) {
        const q = s.pecs;
        for (const side of [-1, 1]) {
            const p = at(q.u, side > 0 ? q.up : Math.PI - q.up);
            b.grid(
                7, 7,
                (u, v) => {
                    const w = (v - 0.5) * q.chord * (0.35 + Math.sin(Math.PI * Math.min(1, u * 0.62 + 0.12)));
                    return [
                        p[0] * 0.92 + side * u * q.len * Math.cos(q.droop),
                        p[1] - u * q.len * Math.sin(q.droop) + w * 0.35,
                        p[2] - u * q.len * q.back + w,
                    ];
                },
                (u, v) => {
                    const ray = 0.85 + 0.15 * Math.sin(v * 40);
                    const c = mixPaint(q.color, q.edge ?? q.color, u);
                    return [c[0] * ray, c[1] * ray, c[2] * ray, c[3] ?? 0];
                },
                (pt, u) => [anim(pt)[0], u * q.len * 0.25, 0],
            );
        }
    }

    for (const side of [-1, 1]) {
        const a = side > 0 ? s.eye.up : Math.PI - s.eye.up;
        const p = at(s.eye.u, a);
        const look = s.eye.look ?? [1, 0.05, 0.22];
        b.eye([p[0] - side * s.eye.r * 0.45, p[1], p[2]], s.eye.r, [look[0] * side, look[1], look[2]], s.eye.iris, s.eye.white);
    }

    if (s.lights)
        for (const [u, up, r] of s.lights.at)
            for (const side of [-1, 1]) {
                const p = at(u, side > 0 ? up : Math.PI - up);
                b.ellipsoid(p, [r, r, r], s.lights.color, anim, 5, 7);
            }
    s.extra?.(b, at, anim);
    return b.build();
}

export const blueTang = () =>
    fish({
        rows: [[0, 0.012, 0.01, -0.02], [0.08, 0.09, 0.034, -0.012], [0.25, 0.215, 0.06, 0], [0.5, 0.25, 0.062, 0], [0.75, 0.16, 0.04, 0], [0.92, 0.055, 0.018, 0], [1, 0.05, 0.012, 0]],
        color: (u, up) => {
            const y = up * Math.sin(Math.min(1, u * 1.4) * Math.PI * 0.6);
            const band = smoothstep(0.1, 0.22, u) * smoothstep(0.98, 0.9, u);
            const ring = Math.hypot((u - 0.48) / 0.24, (y - 0.02) / 0.52);
            const black = band * smoothstep(-0.12, 0.1, y - 0.1 + (u - 0.5) * 0.2) * smoothstep(0.7, 0.95, ring);
            return mixPaint(rgb(0x1257ff), rgb(0x05060d), black);
        },
        tail: { kind: 'fork', h: 0.17, l: 0.19, color: rgb(0xffcf1f), edge: rgb(0xffe25a) },
        fins: [
            { from: 0.2, to: 0.95, h: 0.085, color: rgb(0x0d3fd0), edge: rgb(0x05060d), shape: (t) => 0.45 + 0.55 * Math.sin(t * 2.2) },
            { from: 0.42, to: 0.95, h: 0.075, below: true, color: rgb(0x0d3fd0), edge: rgb(0x05060d), shape: (t) => 0.4 + 0.6 * Math.sin(t * 2.4) },
        ],
        pecs: { u: 0.3, up: -0.1, len: 0.17, chord: 0.12, droop: 0.5, back: 0.8, color: rgb(0x1257ff), edge: rgb(0xffcf1f) },
        eye: { u: 0.14, up: 0.55, r: 0.022, iris: rgb(0x20180a) },
        nu: 60, nv: 44,
    });

export const anthias = () =>
    fish({
        rows: [[0, 0.015, 0.012, 0], [0.1, 0.085, 0.045, 0], [0.3, 0.14, 0.064, 0], [0.6, 0.115, 0.05, 0], [0.9, 0.05, 0.02, 0], [1, 0.045, 0.012, 0]],
        color: (u, up) => {
            const stripe = Math.exp(-(((up - 0.35 + u * 1.7) / 0.13) ** 2)) * smoothstep(0.4, 0.05, u);
            return mixPaint(mixPaint(rgb(0xffa36b), rgb(0xff5a1f), up * 0.5 + 0.6), rgb(0xb64dff), stripe);
        },
        tail: { kind: 'lunate', h: 0.15, l: 0.27, color: rgb(0xff7a35), edge: rgb(0xc86bff) },
        fins: [
            { from: 0.26, to: 0.9, h: 0.1, color: rgb(0xff6a2a), edge: rgb(0xd06bff), shape: (t) => 0.55 + 0.9 * Math.exp(-((t * 9 - 0.8) ** 2)) + 0.25 * t },
            { from: 0.62, to: 0.9, h: 0.09, below: true, color: rgb(0xff8a45), edge: rgb(0xd06bff) },
        ],
        pecs: { u: 0.3, up: -0.3, len: 0.17, chord: 0.09, droop: 0.6, back: 0.9, color: rgb(0xffb27a) },
        eye: { u: 0.1, up: 0.42, r: 0.024, iris: rgb(0x8a4dff) },
    });

const sharkFin = (b: Builder, root: V3, tip: V3, c0: number, c1: number, thick: number, paint: (s: number, up: number) => Paint, thickAxis: V3, anim: (p: V3, s: number) => Anim) =>
    b.foil(
        (s) => ({
            p: [lerp(root[0], tip[0], s), lerp(root[1], tip[1], s), lerp(root[2], tip[2], s ** 1.25)],
            chord: lerp(c0, c1, s ** 0.8) * (s > 0.92 ? 1 - (s - 0.92) * 8 : 1),
            thick: thick * (1 - s * 0.85),
        }),
        [0, 0, 1], thickAxis, (s, up) => paint(s, up), anim, 14, 12,
    );

export const hammerhead = () => {
    const top = rgb(0x5f6b68);
    const belly = rgb(0xe9e6dc);
    const skin = counter(top, belly, -0.12, 0.28);
    const sway = (p: V3): Anim => [0.05 * (0.1 + (0.5 - p[2]) ** 2 * 1.15), 0, 0];
    const b = new Builder();
    b.loft({
        rows: [[0, 0.012, 0.03, 0.004], [0.06, 0.03, 0.05, 0.004], [0.16, 0.058, 0.055, 0], [0.35, 0.088, 0.072, 0], [0.55, 0.07, 0.055, 0.004], [0.8, 0.03, 0.025, 0.012], [1, 0.012, 0.01, 0.022]],
        z0: 0.47, z1: -0.36, nu: 44, nv: 24,
        color: (u, up, side, p) => {
            const gill = u > 0.2 && u < 0.29 && Math.abs(up) < 0.45 && Math.sin((u - 0.2) * 350) > 0.72 && Math.abs(side) > 0.5;
            const c = skin(u, up);
            const m = 0.92 + 0.1 * mottle(p, 60);
            return gill ? [0.05, 0.05, 0.05] : [c[0] * m, c[1] * m, c[2] * m];
        },
        anim: sway,
    });
    // The hammer: a wing with eyes at its tips.
    b.foil(
        (s) => {
            const x = (s - 0.5) * 2;
            const lobes = 0.007 * Math.cos(x * 9);
            return { p: [x * 0.135, 0.006, 0.475 - x * x * 0.035 + lobes], chord: 0.072 * (1 - 0.3 * x * x) * (Math.abs(x) > 0.94 ? 0.75 : 1), thick: 0.017 };
        },
        [0, 0, 1], [0, 1, 0], (_, up) => skin(0, up), sway, 30, 14,
    );
    for (const s of [-1, 1]) {
        b.eye([s * 0.134, 0.006, 0.452], 0.0125, [s, 0, 0.25], rgb(0xb8a24a), rgb(0x39403e));
        sharkFin(b, [s * 0.05, -0.03, 0.17], [s * 0.21, -0.085, 0.06], 0.12, 0.03, 0.014, (_, up) => skin(0, up), [0, 1, 0], (p, k) => [sway(p)[0], 0.012 * k, 0]);
        sharkFin(b, [s * 0.025, -0.045, -0.12], [s * 0.075, -0.07, -0.17], 0.055, 0.015, 0.008, (_, up) => skin(0, up), [0, 1, 0], sway);
    }
    const plain = () => top;
    sharkFin(b, [0, 0.07, 0.13], [0, 0.245, 0.03], 0.13, 0.03, 0.013, plain, [1, 0, 0], sway);
    sharkFin(b, [0, 0.035, -0.2], [0, 0.075, -0.25], 0.05, 0.012, 0.006, plain, [1, 0, 0], sway);
    sharkFin(b, [0, -0.015, -0.2], [0, -0.06, -0.25], 0.05, 0.012, 0.006, plain, [1, 0, 0], sway);
    sharkFin(b, [0, 0.02, -0.355], [0, 0.2, -0.53], 0.075, 0.018, 0.009, plain, [1, 0, 0], sway);
    sharkFin(b, [0, 0.018, -0.35], [0, -0.075, -0.41], 0.06, 0.015, 0.008, plain, [1, 0, 0], sway);
    return b.build();
};

export const swordfish = () =>
    fish({
        rows: [[0, 0.002, 0.003, 0], [0.18, 0.005, 0.011, 0], [0.31, 0.013, 0.021, 0], [0.37, 0.05, 0.04, -0.005], [0.48, 0.082, 0.056, 0], [0.65, 0.07, 0.048, 0], [0.87, 0.026, 0.022, 0], [1, 0.013, 0.016, 0]],
        body: 0.9, nu: 48, sway: 0.045,
        color: (u, up) => mixPaint(rgb(0xc9d3da), mixPaint(rgb(0x1a2a46), rgb(0x3a2a35), u * 0.4), smoothstep(-0.25, 0.4, up)),
        tail: { kind: 'lunate', h: 0.17, l: 0.15, color: rgb(0x18233a) },
        fins: [
            { from: 0.45, to: 0.58, h: 0.16, sweep: 0.75, color: rgb(0x16213a), shape: (t) => Math.max(0, 1 - t * 1.05) ** 0.8 * smoothstep(-0.02, 0.12, t) },
            { from: 0.7, to: 0.8, h: 0.06, sweep: 0.8, below: true, color: rgb(0x2a3850), shape: (t) => (1 - t) * smoothstep(-0.02, 0.15, t) },
        ],
        pecs: { u: 0.46, up: -0.7, len: 0.16, chord: 0.055, droop: 0.8, back: 0.7, color: rgb(0x26344e) },
        eye: { u: 0.385, up: 0.12, r: 0.021, iris: rgb(0x3d74b8) },
    });

export const lanternfish = () =>
    fish({
        rows: [[0, 0.03, 0.022, 0], [0.08, 0.085, 0.05, 0], [0.28, 0.115, 0.06, 0], [0.6, 0.075, 0.038, 0], [0.9, 0.035, 0.016, 0], [1, 0.034, 0.01, 0]],
        color: (_, up, __, p) => mixPaint(rgb(0x7f97a8), rgb(0x1d2b3c), smoothstep(-0.3, 0.55, up) * (0.8 + 0.2 * mottle(p, 90))),
        tail: { kind: 'fork', h: 0.12, l: 0.18, color: rgb(0x4a5f70) },
        fins: [
            { from: 0.42, to: 0.66, h: 0.09, sweep: 0.7, color: rgb(0x4a5f70) },
            { from: 0.62, to: 0.84, h: 0.075, sweep: 0.7, below: true, color: rgb(0x4a5f70) },
        ],
        pecs: { u: 0.3, up: -0.4, len: 0.13, chord: 0.05, droop: 0.5, back: 0.9, color: rgb(0x5d7486) },
        eye: { u: 0.09, up: 0.3, r: 0.038, iris: rgb(0x8fd8d0) },
        lights: {
            at: [...Array.from({ length: 9 }, (_, i) => [0.22 + i * 0.075, -1.15, 0.0085] as const), ...Array.from({ length: 5 }, (_, i) => [0.26 + i * 0.12, -0.35 - (i % 2) * 0.3, 0.0075] as const), [0.05, -0.2, 0.014]],
            color: rgb(0x7fe6ff, 4),
        },
    });

export const hatchetfish = () =>
    fish({
        rows: [[0, 0.05, 0.02, 0.03], [0.1, 0.17, 0.04, 0.015], [0.3, 0.285, 0.052, -0.035], [0.52, 0.27, 0.042, -0.04], [0.66, 0.12, 0.028, 0.045], [0.85, 0.055, 0.016, 0.075], [1, 0.045, 0.01, 0.075]],
        color: (u, up) => {
            const c = mixPaint(rgb(0xdfe9ee), rgb(0x2b3a46), smoothstep(0.55, 0.95, up));
            const s = 0.82 + 0.18 * Math.sin(u * 75);
            return [c[0] * s, c[1] * s, c[2] * s];
        },
        tail: { kind: 'fork', h: 0.14, l: 0.19, color: rgb(0x8da3ad) },
        fins: [
            { from: 0.36, to: 0.55, h: 0.12, sweep: 0.6, color: rgb(0x9fb4bd) },
            { from: 0.66, to: 0.88, h: 0.07, sweep: 0.6, below: true, color: rgb(0x9fb4bd) },
        ],
        pecs: { u: 0.34, up: -0.25, len: 0.18, chord: 0.05, droop: 0.2, back: 0.9, color: rgb(0xb5c7ce) },
        eye: { u: 0.1, up: 0.75, r: 0.052, iris: rgb(0xb8f0d0), look: [0.7, 0.75, 0.15] },
        lights: { at: Array.from({ length: 11 }, (_, i) => [0.14 + i * 0.066, -1.35, 0.013] as const), color: rgb(0x6fc8ff, 4) },
        sway: 0.035,
    });

const teeth = (b: Builder, n: number, place: (i: number) => { p: V3; tip: V3; r: number }, anim: (p: V3) => Anim) => {
    for (let i = 0; i < n; i++) {
        const { p, tip, r } = place(i);
        b.tube((t) => [lerp(p[0], tip[0], t), lerp(p[1], tip[1], t), lerp(p[2], tip[2], t) + Math.sin(t * 2) * r], (t) => r * (1 - t * 0.9), [0.85, 0.9, 0.86, 0.12], anim, 4, 6);
    }
};

export const viperfish = () =>
    fish({
        rows: [[0, 0.02, 0.018, 0.02], [0.05, 0.048, 0.03, 0.015], [0.16, 0.062, 0.036, 0], [0.4, 0.052, 0.032, 0], [0.75, 0.034, 0.02, 0], [1, 0.014, 0.007, 0]],
        body: 0.9, sway: 0.1, nu: 44,
        color: (u, up) => {
            const hex = 0.5 + 0.5 * Math.sin(u * 95) * Math.sin(up * 9);
            return mixPaint(mixPaint(rgb(0x0a1119), rgb(0x2f6a78), hex * 0.6), rgb(0x05080c), smoothstep(0.2, 0.9, up));
        },
        tail: { kind: 'fork', h: 0.055, l: 0.1, color: rgb(0x1a2b35) },
        fins: [
            { from: 0.2, to: 0.27, h: 0.05, sweep: 0.8, color: rgb(0x2a4450) },
            { from: 0.86, to: 0.96, h: 0.04, sweep: 0.8, below: true, color: rgb(0x2a4450) },
        ],
        pecs: { u: 0.2, up: -0.7, len: 0.08, chord: 0.025, droop: 0.9, back: 0.9, color: rgb(0x2a4450) },
        eye: { u: 0.075, up: 0.55, r: 0.015, iris: rgb(0x9ff5e0, 0.6) },
        lights: { at: Array.from({ length: 26 }, (_, i) => [0.12 + i * 0.033, -1.15, 0.0042] as const), color: rgb(0x66b8ff, 5) },
        extra: (b, _, anim) => {
            // Hinged lower jaw and fangs too long to fit inside the mouth.
            b.loft({ rows: [[0, 0.006, 0.012, 0.012], [0.35, 0.011, 0.02, -0.006], [1, 0.02, 0.026, 0.006]], z0: 0.525, z1: 0.42, nu: 12, nv: 12, color: () => rgb(0x0c141b), anim });
            teeth(b, 5, (i) => ({ p: [((i % 2) * 2 - 1) * (0.012 + i * 0.001), 0.002, 0.518 - i * 0.012], tip: [((i % 2) * 2 - 1) * 0.013, 0.062 - i * 0.008, 0.512 - i * 0.012], r: 0.0026 }), anim);
            teeth(b, 6, (i) => ({ p: [((i % 2) * 2 - 1) * (0.014 + i * 0.0015), 0.008, 0.49 - i * 0.01], tip: [((i % 2) * 2 - 1) * 0.015, -0.038 + i * 0.004, 0.496 - i * 0.01], r: 0.0024 }), anim);
            b.tube((t) => [0, 0.06 + Math.sin(t * 2.3) * 0.13, 0.33 + t * 0.24], () => 0.0022, rgb(0x2a4450), anim, 14, 5);
            b.ellipsoid([0, 0.158, 0.57], [0.008, 0.008, 0.011], rgb(0x9fe8ff, 6), anim, 7, 8);
        },
    });

export const anglerfish = () => {
    const b = new Builder();
    const skin = (p: V3, dark = 0): Paint => mixPaint(rgb(0x2b1a16), rgb(0x0c0807), mottle(p, 26) * 0.7 + dark);
    const anim = (p: V3): Anim => [0.05 * Math.max(0, 0.2 - p[2]) ** 1.5, 0, 0];
    const lump = (u: number, a: number) => 1 + 0.025 * Math.sin(a * 9 + u * 30) + 0.02 * Math.sin(a * 17 - u * 44);
    // Upper body, cut away in front to leave the mouth open.
    b.loft({
        rows: [[0, 0.04, 0.12, 0.13], [0.06, 0.1, 0.18, 0.12], [0.2, 0.19, 0.235, 0.06], [0.42, 0.262, 0.25, 0], [0.68, 0.19, 0.17, 0], [0.9, 0.075, 0.06, 0.01], [1, 0.05, 0.022, 0.015]],
        z0: 0.42, z1: -0.33, nu: 40, nv: 30, bump: lump, anim, color: (_, __, ___, p) => skin(p),
    });
    // Lower jaw
    b.loft({
        rows: [[0, 0.025, 0.09, 0.005], [0.12, 0.05, 0.19, -0.04], [0.45, 0.1, 0.225, -0.11], [1, 0.12, 0.17, -0.09]],
        z0: 0.5, z1: 0.02, nu: 24, nv: 26, bump: lump, anim, color: (_, up, __, p) => (up > 0.45 ? rgb(0x4a1512) : skin(p)),
    });
    // Mouth lining
    b.ellipsoid([0, 0.02, 0.25], [0.185, 0.1, 0.13], rgb(0x1c0504), anim, 12, 16);
    const arc = (i: number, n: number, w: number) => {
        const a = lerp(-1.25, 1.25, i / (n - 1));
        return { x: Math.sin(a) * w, z: Math.cos(a) };
    };
    teeth(b, 15, (i) => {
        const q = arc(i, 15, 0.18);
        const L = 0.1 + 0.05 * Math.sin(i * 2.3);
        return { p: [q.x, -0.02, 0.27 + q.z * 0.2], tip: [q.x * 0.9, -0.02 + L, 0.255 + q.z * 0.19], r: 0.0075 };
    }, anim);
    teeth(b, 13, (i) => {
        const q = arc(i, 13, 0.165);
        const L = 0.085 + 0.045 * Math.cos(i * 2.9);
        return { p: [q.x, 0.115, 0.22 + q.z * 0.19], tip: [q.x * 0.92, 0.115 - L, 0.235 + q.z * 0.19], r: 0.0068 };
    }, anim);
    for (const s of [-1, 1]) {
        b.eye([s * 0.15, 0.2, 0.27], 0.026, [s, 0.35, 0.6], rgb(0x6d8f8a), rgb(0x2a2a28));
        b.grid(6, 8, (u, v) => [s * (0.2 + u * 0.13), -0.02 + (v - 0.5) * 0.16 * (0.4 + u), -0.02 - u * 0.11], (u, v) => mixPaint(rgb(0x2b1a16), rgb(0x57382f), u * (0.6 + 0.4 * Math.sin(v * 40))), (_, u) => [0, 0.03 * u, 0]);
    }
    b.grid(8, 16, (u, v) => { const k = (v - 0.5) * 2; return [0, 0.015 + k * lerp(0.045, 0.16, u), -0.32 - u * 0.2 * (1 - 0.35 * k * k)]; }, (u, v) => mixPaint(rgb(0x1c110f), rgb(0x5c3b31), u * (0.55 + 0.45 * Math.sin(v * 55))), anim);
    b.grid(10, 4, (u, v) => [0, 0.17 - u * 0.09 + v * 0.1 * Math.sin(u * 2.6 + 0.3), -0.14 - u * 0.14 - v * 0.05], (u, v) => mixPaint(rgb(0x1c110f), rgb(0x57382f), v * (0.6 + 0.4 * Math.sin(u * 40))), anim);
    b.grid(8, 4, (u, v) => [0, -0.17 + u * 0.09 - v * 0.09 * Math.sin(u * 2.6 + 0.3), -0.15 - u * 0.12 - v * 0.05], (u, v) => mixPaint(rgb(0x1c110f), rgb(0x57382f), v * (0.6 + 0.4 * Math.sin(u * 40))), anim);
    // The lure
    const rod = (t: number): V3 => [0, 0.25 + Math.sin(t * 2.2) * 0.2, 0.2 + t * 0.4];
    const bob = (_: V3, t = 1): Anim => [0.02 * t, 0.02 * t, 0];
    b.tube(rod, (t) => 0.011 * (1 - t * 0.55), rgb(0x3b2620), bob, 20, 7);
    const e = rod(1);
    b.ellipsoid(e, [0.034, 0.04, 0.034], rgb(0x8dffe0, 5), (p) => bob(p), 12, 14);
    for (let i = 0; i < 5; i++)
        b.tube((t) => [Math.cos(i * 1.26) * t * 0.045, e[1] + 0.02 + t * 0.06, e[2] + Math.sin(i * 1.26) * t * 0.045], (t) => 0.004 * (1 - t * 0.6), rgb(0x6fe8d0, 1.6), (p) => bob(p), 5, 5);
    return b.build();
};

export const gulperEel = () => {
    const b = new Builder();
    const anim = (p: V3): Anim => {
        const t = Math.max(0, 0.3 - p[2]);
        return [0.11 * t ** 1.3, 0.03 * t, 0];
    };
    const skin = (_: number, up: number): Paint => mixPaint(rgb(0x1c1822), rgb(0x07060a), up * 0.5 + 0.5);
    b.loft({ rows: [[0, 0.007, 0.012, 0.012], [0.05, 0.018, 0.026, 0.008], [0.2, 0.03, 0.03, 0], [0.4, 0.024, 0.02, 0], [0.75, 0.009, 0.007, 0], [1, 0.003, 0.002, 0]], z0: 0.5, z1: -0.85, nu: 60, nv: 14, color: skin, anim });
    // Loose, hinged pouch of a mouth
    b.grid(
        22, 24,
        (u, v) => {
            const a = Math.PI + v * Math.PI;
            const open = Math.sin(Math.min(1, u * 0.8 + 0.2) * Math.PI) ** 0.6;
            return [Math.cos(a) * 0.075 * open, 0.008 + Math.sin(a) * (0.115 * open), 0.5 - u * 0.36];
        },
        (u, v) => mixPaint(rgb(0x2b2233), rgb(0x0b090f), 0.5 + 0.5 * Math.sin(v * 34 + u * 6)),
        anim,
    );
    b.tube((t) => [Math.cos(t * Math.PI) * 0.03 * 1.7, 0.008, 0.33 + Math.sin(t * Math.PI) * 0.19], () => 0.005, rgb(0x3a3044), anim, 20, 6);
    for (const s of [-1, 1]) b.eye([s * 0.016, 0.022, 0.475], 0.006, [s, 0.4, 0.4], rgb(0x9fc8d8, 0.3));
    b.grid(40, 2, (u, v) => [0, 0.026 * (1 - u * 0.8) + v * 0.014, 0.2 - u * 1.0], () => rgb(0x3a3044), anim);
    b.tube((t) => [0, 0, -0.84 - t * 0.09], (t) => 0.006 * (1 - t * 0.5), rgb(0xff6fae, 5), anim, 8, 6);
    b.tube((t) => [Math.sin(t * 14) * 0.004, Math.cos(t * 14) * 0.004, -0.92 - t * 0.05], (t) => 0.003 * (1 - t), rgb(0xff6fae, 3), anim, 8, 5);
    return b.build();
};

export const tripodfish = () =>
    fish({
        rows: [[0, 0.02, 0.028, 0], [0.08, 0.04, 0.04, 0], [0.3, 0.056, 0.042, 0], [0.65, 0.042, 0.03, 0], [1, 0.018, 0.01, 0]],
        color: (u, up) => mixPaint(rgb(0xcfc6b4), rgb(0x4c4a4c), smoothstep(-0.5, 0.5, up + Math.sin(u * 26) * 0.18)),
        tail: { kind: 'fork', h: 0.085, l: 0.16, color: rgb(0x77716c) },
        fins: [
            { from: 0.42, to: 0.55, h: 0.1, sweep: 0.6, color: rgb(0x8d867e) },
            { from: 0.6, to: 0.72, h: 0.06, sweep: 0.6, below: true, color: rgb(0x8d867e) },
        ],
        eye: { u: 0.07, up: 0.7, r: 0.007, iris: rgb(0x222222) },
        sway: 0.012,
        extra: (b) => {
            // Three stilts and a pair of feelers held up into the current.
            for (const s of [-1, 1]) {
                b.tube((t) => [s * (0.03 + t * 0.16), -0.04 - t * 0.52, 0.14 - t * 0.03 + Math.sin(t * 3) * 0.02], (t) => 0.007 * (1 - t * 0.6), rgb(0xb8ae9e), undefined, 14, 6);
                b.tube((t) => [s * (0.035 + t * 0.12), 0.02 + t * 0.24, 0.26 + t * 0.09], (t) => 0.0045 * (1 - t * 0.6), rgb(0xcfc6b4), (_, t) => [0.03 * t, 0.02 * t, 0], 12, 5);
                for (let i = 0; i < 4; i++)
                    b.tube((t) => [s * (0.035 + t * 0.15), 0.02 + t * (0.14 - i * 0.03), 0.25 - i * 0.012 + t * 0.06], (t) => 0.003 * (1 - t * 0.6), rgb(0xcfc6b4), (_, t) => [0.03 * t, 0.02 * t, 0], 8, 4);
            }
            b.tube((t) => [0, -0.01 - t * 0.55, -0.33 - t * 0.17], (t) => 0.007 * (1 - t * 0.6), rgb(0xb8ae9e), undefined, 14, 6);
        },
    });

export const cuskEel = () =>
    fish({
        rows: [[0, 0.018, 0.022, 0], [0.06, 0.045, 0.036, 0], [0.18, 0.062, 0.042, -0.004], [0.4, 0.05, 0.03, 0], [0.75, 0.024, 0.013, 0], [1, 0.006, 0.004, 0]],
        body: 0.95, sway: 0.11, nu: 46,
        color: (u, up, _, p) => mixPaint(rgb(0xe6d3c4), rgb(0xa98f86), smoothstep(-0.4, 0.8, up) * (0.6 + 0.4 * mottle(p, 40)) + (u < 0.12 ? 0.1 : 0)),
        tail: { kind: 'point', h: 0.012, l: 0.05, color: rgb(0xb79d92) },
        fins: [
            { from: 0.22, to: 1, h: 0.035, sweep: 0.3, color: rgb(0xc9b0a4), edge: rgb(0xe9dcd2), shape: (t) => smoothstep(-0.02, 0.08, t) * (1 - t * 0.5) },
            { from: 0.42, to: 1, h: 0.03, sweep: 0.3, below: true, color: rgb(0xc9b0a4), edge: rgb(0xe9dcd2), shape: (t) => smoothstep(-0.02, 0.08, t) * (1 - t * 0.5) },
        ],
        pecs: { u: 0.2, up: -0.1, len: 0.09, chord: 0.045, droop: 0.4, back: 0.8, color: rgb(0xd9c4b8) },
        eye: { u: 0.06, up: 0.55, r: 0.0065, iris: rgb(0x333333), white: rgb(0x555555) },
    });

export const snailfish = () =>
    fish({
        rows: [[0, 0.05, 0.06, -0.01], [0.06, 0.095, 0.105, -0.008], [0.2, 0.128, 0.125, 0], [0.4, 0.105, 0.088, 0.004], [0.65, 0.055, 0.036, 0.008], [1, 0.016, 0.008, 0.01]],
        body: 0.93, sway: 0.1, nu: 44, nv: 26,
        color: (u, up, _, p) => {
            // Skin so thin the organs show through.
            const liver = Math.exp(-(((u - 0.27) / 0.09) ** 2)) * smoothstep(0.3, -0.7, up);
            const c = mixPaint(rgb(0xf6cfd0), rgb(0xfdeeee), 0.5 + 0.5 * up + 0.15 * mottle(p, 30));
            return mixPaint([c[0], c[1], c[2], 0.05], rgb(0xb8433f), liver * 0.75);
        },
        tail: { kind: 'round', h: 0.03, l: 0.07, color: rgb(0xf8dcdc) },
        fins: [
            { from: 0.24, to: 1, h: 0.07, sweep: 0.3, color: rgb(0xf4cccc), edge: rgb(0xfff2f2), shape: (t) => Math.sin(Math.min(1, t + 0.06) * 2.9) ** 0.6 * 0.9 + 0.08 },
            { from: 0.45, to: 1, h: 0.06, sweep: 0.3, below: true, color: rgb(0xf4cccc), edge: rgb(0xfff2f2), shape: (t) => Math.sin(Math.min(1, t + 0.06) * 2.9) ** 0.6 * 0.9 + 0.08 },
        ],
        pecs: { u: 0.2, up: -0.35, len: 0.17, chord: 0.17, droop: 0.45, back: 0.55, color: rgb(0xf4c8c8), edge: rgb(0xfff4f4) },
        eye: { u: 0.07, up: 0.5, r: 0.0125, iris: rgb(0x1a1a22), white: rgb(0x33333a), look: [1, 0.2, 0.6] },
    });

// ---------------------------------------------------------------- mammals, rays, turtles

export const dolphin = () => {
    const top = rgb(0x4d5d6b);
    const mid = rgb(0x8b9aa5);
    const belly = rgb(0xe8e6e2);
    const skin = (up: number): Paint => (up > 0 ? mixPaint(mid, top, smoothstep(0, 0.55, up)) : mixPaint(belly, mid, smoothstep(-0.65, 0, up)));
    const anim = (p: V3): Anim => {
        const t = 0.5 - p[2];
        return [0, 0.075 * (0.05 + t * t), 0];
    };
    const b = new Builder();
    b.loft({
        rows: [[0, 0.01, 0.013, -0.018], [0.05, 0.02, 0.022, -0.016], [0.11, 0.027, 0.03, -0.012], [0.145, 0.057, 0.05, 0.004], [0.23, 0.083, 0.073, 0.004], [0.42, 0.105, 0.095, 0], [0.65, 0.075, 0.062, 0.004], [0.88, 0.03, 0.021, 0.008], [1, 0.012, 0.012, 0.01]],
        z0: 0.5, z1: -0.4, nu: 52, nv: 28, anim,
        color: (u, up, side) => {
            if (u < 0.135 && Math.abs(up + 0.12) < 0.09 && Math.abs(side) > 0.4) return rgb(0x26313a);
            return skin(up + (u < 0.16 ? 0.1 : 0));
        },
    });
    for (const s of [-1, 1]) {
        b.eye([s * 0.06, 0.0, 0.31], 0.0095, [s, 0, 0.2], rgb(0x2a1c10), rgb(0x59656e));
        sharkFin(b, [s * 0.065, -0.05, 0.2], [s * 0.19, -0.125, 0.09], 0.1, 0.025, 0.016, (_, up) => skin(up + 0.3), [0, 1, 0], (p, k) => [0, anim(p)[1] + k * 0.012, 0]);
        sharkFin(b, [0, 0.01, -0.395], [s * 0.145, 0.01, -0.475], 0.1, 0.022, 0.01, () => top, [0, 1, 0], anim);
    }
    sharkFin(b, [0, 0.09, 0.055], [0, 0.205, -0.045], 0.13, 0.025, 0.014, () => top, [1, 0, 0], anim);
    return b.build();
};

export const humpback = () => {
    const b = new Builder();
    const top = rgb(0x26323a);
    const belly = rgb(0xcfd3cf);
    const anim = (p: V3): Anim => {
        const t = 0.5 - p[2];
        return [0, 0.055 * (0.02 + t * t), 0];
    };
    b.loft({
        rows: [[0, 0.014, 0.024, 0], [0.04, 0.036, 0.05, -0.004], [0.14, 0.068, 0.074, -0.014], [0.3, 0.1, 0.094, -0.016], [0.45, 0.096, 0.088, -0.006], [0.65, 0.064, 0.055, 0.008], [0.85, 0.032, 0.022, 0.014], [1, 0.012, 0.011, 0.016]],
        z0: 0.5, z1: -0.42, nu: 90, nv: 72, anim,
        // Throat pleats
        bump: (u, a) => 1 + (Math.sin(a) < -0.12 && u < 0.52 ? 0.022 * Math.sin(a * 34) * smoothstep(0.52, 0.42, u) * smoothstep(0, 0.06, u) : 0),
        color: (u, up, side, p) => {
            const a = Math.atan2(up, side);
            const pleat = up < -0.12 && u < 0.5 ? 0.72 + 0.28 * Math.sin(a * 34) : 1;
            const c = mixPaint(belly, top, smoothstep(-0.75, -0.1, up + (mottle(p, 34) - 0.5) * 0.7 + u * 0.35));
            const scar = 0.05 * smoothstep(0.86, 1, mottle(p, 70));
            return [c[0] * pleat + scar, c[1] * pleat + scar, c[2] * pleat + scar];
        },
    });
    // Tubercles on the head
    const rng = mulberry32(6);
    for (let i = 0; i < 34; i++) {
        const u = 0.02 + rng() * 0.13;
        const s = i % 2 ? 1 : -1;
        const w = lerp(0.03, 0.066, u / 0.15);
        const a = rng() * 1.2 + 0.1;
        b.ellipsoid([s * Math.cos(a) * w, Math.sin(a) * w * 0.85 - 0.006, 0.5 - u * 0.92], [0.0048, 0.0042, 0.0048], rgb(0x35434c), undefined, 6, 7);
    }
    for (const s of [-1, 1]) {
        b.eye([s * 0.077, -0.016, 0.345], 0.0062, [s, 0, 0.1], rgb(0x1b120c), rgb(0x3b474e));
        // Huge knobbled flippers
        b.foil(
            (k) => ({
                p: [s * (0.075 + k * 0.265), -0.045 - k * 0.105, 0.245 - k ** 1.4 * 0.13 + 0.004 * Math.sin(k * 46)],
                chord: lerp(0.078, 0.028, k) * (k > 0.93 ? 1 - (k - 0.93) * 9 : 1) + 0.005 * Math.sin(k * 46),
                thick: 0.011 * (1 - k * 0.7),
            }),
            [0, 0, 1], [0, 1, 0],
            (k, up, _, p) => mixPaint(rgb(0xdfe2de), top, smoothstep(-0.3, 0.6, up - k * 0.5 + (mottle(p, 60) - 0.5))),
            (_, k) => [0, 0.035 * k * k, 0], 34, 14,
        );
        b.foil((k) => ({ p: [s * k * 0.17, 0.016 + 0.01 * Math.sin(k * 3), -0.415 - k ** 1.5 * 0.055], chord: lerp(0.085, 0.018, k), thick: 0.0085 * (1 - k * 0.8) }), [0, 0, 1], [0, 1, 0], (_, up, __, p) => mixPaint(rgb(0xdfe2de), top, smoothstep(-0.4, 0.3, up + (mottle(p, 60) - 0.5) * 0.8)), anim, 20, 12);
    }
    b.foil((k) => ({ p: [0, 0.052 + k * 0.032, -0.1 - k * 0.035], chord: lerp(0.09, 0.018, k), thick: 0.01 * (1 - k * 0.8) }), [0, 0, 1], [1, 0, 0], () => top, anim, 10, 10);
    return b.build();
};

export const spermWhale = () => {
    const b = new Builder();
    const skin = rgb(0x4a4744);
    const anim = (p: V3): Anim => {
        const t = 0.5 - p[2];
        return [0, 0.055 * (0.02 + t * t), 0];
    };
    b.loft({
        rows: [[0, 0.045, 0.034, 0.012], [0.015, 0.075, 0.056, 0.012], [0.08, 0.09, 0.07, 0.01], [0.28, 0.098, 0.082, 0.004], [0.46, 0.098, 0.088, -0.004], [0.66, 0.066, 0.056, 0], [0.86, 0.031, 0.022, 0.006], [1, 0.013, 0.011, 0.01]],
        z0: 0.5, z1: -0.42, nu: 96, nv: 44, box: 0.82, anim,
        // Prune-like wrinkles behind the head
        bump: (u, a) => 1 + smoothstep(0.24, 0.42, u) * smoothstep(1, 0.75, u) * (0.013 * Math.sin(a * 5 + u * 70) + 0.008 * Math.sin(a * 11 - u * 120)),
        color: (_, up, __, p) => {
            const m = 0.72 + 0.4 * mottle(p, 46);
            const scar = 0.05 * smoothstep(0.88, 1, mottle(p, 62)) * smoothstep(0.05, 0.2, p[2]);
            const c = mixPaint(rgb(0x6b6661), skin, smoothstep(-0.8, 0.2, up));
            return [c[0] * m + scar, c[1] * m + scar, c[2] * m + scar];
        },
    });
    // Narrow lower jaw
    b.loft({ rows: [[0, 0.008, 0.009, 0], [0.3, 0.012, 0.013, 0], [1, 0.022, 0.04, 0.008]], z0: 0.455, z1: 0.2, nu: 20, nv: 14, color: (_, up) => (up > 0.3 ? rgb(0xe6dcd2) : skin), anim: () => none });
    b.animateAll(anim);
    for (const s of [-1, 1]) b.tube((t) => [s * (0.009 + t * 0.012), -0.088, 0.445 - t * 0.17], (t) => 0.0042 * (1 + 0.4 * Math.sin(t * 95)), rgb(0xf2e8d8), anim, 40, 5);
    // Drop the jaw below the head
    for (const s of [-1, 1]) {
        b.eye([s * 0.078, -0.045, 0.235], 0.0055, [s, -0.1, 0.1], rgb(0x1b120c), rgb(0x33302e));
        sharkFin(b, [s * 0.07, -0.055, 0.16], [s * 0.145, -0.1, 0.1], 0.08, 0.045, 0.012, () => skin, [0, 1, 0], (_, k) => [0, 0.012 * k, 0]);
        b.foil((k) => ({ p: [s * k * 0.155, 0.01, -0.415 - k ** 1.4 * 0.04], chord: lerp(0.095, 0.022, k), thick: 0.009 * (1 - k * 0.8) }), [0, 0, 1], [0, 1, 0], () => skin, anim, 18, 12);
    }
    for (let i = 0; i < 5; i++) b.ellipsoid([0, 0.062 - i * 0.0075, -0.1 - i * 0.05], [0.009, 0.014 - i * 0.002, 0.024], skin, anim, 8, 10);
    return b.build();
};

export const manta = () => {
    const b = new Builder();
    const flap = (p: V3): Anim => [0, 0.34 * Math.abs(p[0]) ** 1.7, 0];
    const top = rgb(0x1b2128);
    b.foil(
        (s) => {
            const x = (s - 0.5) * 2;
            const ax = Math.abs(x);
            const lead = 0.27 - 0.36 * ax ** 1.75 + 0.05 * Math.sin(ax * Math.PI);
            const trail = -0.27 + 0.25 * ax ** 0.55 - 0.29 * ax ** 2.2;
            const chord = Math.max(0.012, lead - trail);
            return { p: [x * 0.62, 0.012 * (1 - ax), (lead + trail) / 2], chord, thick: 0.074 * (1 - ax) ** 1.25 + 0.004 };
        },
        [0, 0, 1], [0, 1, 0],
        (s, up, __, p) => {
            const x = Math.abs(s - 0.5) * 2;
            if (up > -0.05) {
                // Pale shoulder patches
                const patch = smoothstep(0.09, 0.02, Math.hypot(x * 0.62 - 0.17, (p[2] - 0.15) * 1.4));
                return mixPaint(top, rgb(0xb9c4c8), patch * 0.85);
            }
            const gill = x > 0.09 && x < 0.23 && p[2] > -0.02 && p[2] < 0.13 && Math.sin((p[2] + x * 0.12) * 215) > 0.55;
            const spot = mottle(p, 34) > 0.82 && p[2] < 0.02 && x < 0.4;
            if (gill || spot) return rgb(0x23292f);
            return mixPaint(rgb(0xf2f3f0), rgb(0x3a434b), smoothstep(0.55, 1, x));
        },
        flap, 64, 26,
    );
    for (const s of [-1, 1]) {
        // Cephalic fins funnel plankton into the mouth
        b.foil((k) => ({ p: [s * (0.095 - k * 0.022), 0.004 - k * 0.028, 0.235 + k * 0.13], chord: lerp(0.05, 0.022, k), thick: 0.007 }), [0, 1, 0], [1, 0, 0], () => rgb(0x20262d), undefined, 14, 10);
        b.eye([s * 0.128, 0.016, 0.238], 0.0098, [s, 0.1, 0.3], rgb(0x40515a), rgb(0x1b2128));
    }
    b.ellipsoid([0, -0.008, 0.252], [0.075, 0.016, 0.02], rgb(0x090c0f), undefined, 8, 14);
    b.tube((t) => [0, 0.01, -0.24 - t * 0.42], (t) => 0.0075 * (1 - t * 0.8), top, (_, t) => [0.03 * t, 0.025 * t, 0], 16, 6);
    b.foil((k) => ({ p: [0, 0.018 + k * 0.03, -0.24 - k * 0.022], chord: lerp(0.045, 0.012, k), thick: 0.005 }), [0, 0, 1], [1, 0, 0], () => top, undefined, 6, 8);
    return b.build();
};

export const turtle = () => {
    const b = new Builder();
    // Hexagonal scutes along the shell
    const scute = (x: number, z: number) => {
        const cells: Array<[number, number]> = [];
        for (let i = -2; i <= 2; i++) {
            cells.push([0, i * 0.142], [0.165, i * 0.142 + 0.071], [-0.165, i * 0.142 + 0.071]);
            cells.push([0.3, i * 0.1], [-0.3, i * 0.1]);
        }
        let d1 = 9;
        let d2 = 9;
        for (const [cx, cz] of cells) {
            const d = Math.hypot((x - cx) * 1.05, z - cz);
            if (d < d1) {
                d2 = d1;
                d1 = d;
            } else if (d < d2) d2 = d;
        }
        return { edge: smoothstep(0.004, 0.02, d2 - d1), d: d1 };
    };
    b.ellipsoid([0, 0, 0], [0.285, 0.12, 0.35], (n) => {
        if (n[1] < -0.05) return rgb(0xe8d9a0);
        const s = scute(n[0] * 0.285, n[2] * 0.35);
        const ray = 0.5 + 0.5 * Math.sin(Math.atan2(n[0], n[2]) * 22 + s.d * 60);
        return mixPaint(rgb(0xd9c98a), mixPaint(rgb(0x3f4a1e), rgb(0x86682c), ray * 0.75), s.edge);
    }, undefined, 72, 110);
    b.ellipsoid([0, -0.028, 0], [0.24, 0.085, 0.31], rgb(0xeadfae), undefined, 16, 26);
    const skin = (p: V3): Paint => {
        const m = Math.abs(Math.sin(p[0] * 85 + Math.sin(p[2] * 60) * 1.5) * Math.sin(p[2] * 85 + Math.sin(p[0] * 60)));
        return mixPaint(rgb(0xd8cf9a), rgb(0x4c5a35), smoothstep(0.08, 0.3, m));
    };
    b.loft({ rows: [[0, 0.018, 0.016, -0.012], [0.12, 0.045, 0.042, 0], [0.42, 0.063, 0.057, 0.004], [0.72, 0.05, 0.05, -0.005], [1, 0.055, 0.075, -0.02]], z0: 0.58, z1: 0.27, nu: 26, nv: 20, color: (_, up, __, p) => (up < -0.4 ? rgb(0xe6dcaa) : skin(p)) });
    for (const s of [-1, 1]) {
        b.eye([s * 0.046, 0.017, 0.49], 0.014, [s, 0.15, 0.3], rgb(0x2a2012), rgb(0x3e4a2c));
        b.foil(
            (k) => ({ p: [s * (0.17 + k * 0.42), -0.02 - k * 0.03, 0.225 + Math.sin(k * 2.2) * 0.1 - k * k * 0.27], chord: 0.135 * (1 - k * 0.62) + 0.02 * Math.sin(k * 3), thick: 0.02 * (1 - k * 0.75) }),
            [0, 0, 1], [0, 1, 0], (_, up, __, p) => (up < -0.2 ? rgb(0xe6dcaa) : skin(p)), (_, k) => [0, 0.2 * k ** 1.4, 0], 24, 14,
        );
        b.foil((k) => ({ p: [s * (0.13 + k * 0.16), -0.02, -0.27 - k * 0.11], chord: 0.095 * (1 - k * 0.35), thick: 0.016 * (1 - k * 0.6) }), [0, 0, 1], [0, 1, 0], (_, up, __, p) => (up < -0.2 ? rgb(0xe6dcaa) : skin(p)), (_, k) => [0.02 * k, 0.035 * k, 0], 14, 12);
    }
    b.tube((t) => [0, -0.02, -0.33 - t * 0.08], (t) => 0.02 * (1 - t), (t) => skin([0, 0, t]), undefined, 6, 8);
    return b.build();
};

// ---------------------------------------------------------------- jellies

export const moonJelly = () => {
    const b = new Builder();
    const pulse = (p: V3): Anim => [0, 0, 0.13 * smoothstep(0.35, -0.12, p[1])];
    b.lathe([[0, 0.24], [0.2, 0.215], [0.38, 0.12], [0.49, -0.02], [0.5, -0.08], [0.44, -0.05], [0.28, 0.06], [0, 0.11]], (u, v) => {
        const vein = Math.max(0, Math.sin(v * TAU * 16)) ** 6 * smoothstep(0.1, 0.4, u);
        return mixPaint(rgb(0xbfe0f5), rgb(0xffffff), vein * 0.7);
    }, pulse, { nu: 28, nv: 64, ripple: (u, a) => 1 + (u > 0.45 && u < 0.7 ? 0.03 * Math.sin(a * 16) : 0) });
    // Four horseshoe gonads
    for (let i = 0; i < 4; i++) {
        const c = (i / 4) * TAU;
        b.tube((t) => { const a = lerp(-2.3, 2.3, t); const r = 0.075; return [Math.cos(c) * 0.13 + Math.cos(a + c) * r, 0.15, Math.sin(c) * 0.13 + Math.sin(a + c) * r]; }, () => 0.02, rgb(0xff9ed6, 0.35), pulse, 18, 7);
        b.grid(18, 4, (u, v) => { const a = c + 0.78; const w = (v - 0.5) * 0.1 * (1 - u * 0.7); return [Math.cos(a) * (0.05 + u * 0.09) - Math.sin(a) * w, 0.09 - u * 0.6, Math.sin(a) * (0.05 + u * 0.09) + Math.cos(a) * w + Math.sin(u * 16) * 0.018 * u]; }, () => rgb(0xe6d6f5), (_, u) => [0.07 * u, 0, 0]);
    }
    for (let i = 0; i < 72; i++) {
        const a = (i / 72) * TAU;
        b.tube((t) => [Math.cos(a) * (0.49 - t * 0.03), -0.07 - t * 0.2, Math.sin(a) * (0.49 - t * 0.03)], () => 0.0022, rgb(0xdfeefc), (_, t) => [0.03 * t, 0, 0.12], 5, 3);
    }
    return b.build();
};

export const atolla = () => {
    const b = new Builder();
    const pulse = (p: V3): Anim => [0, 0, 0.1 * smoothstep(0.25, -0.1, p[1])];
    b.lathe([[0, 0.2], [0.17, 0.185], [0.27, 0.12], [0.3, 0.06], [0.4, 0.02], [0.5, -0.05], [0.44, -0.07], [0.25, 0], [0, 0.04]], (u, v) => {
        const groove = u > 0.42 && u < 0.72 ? 0.65 + 0.35 * Math.sin(v * TAU * 22) : 1;
        const c = mixPaint(rgb(0x8a0f1c), rgb(0xff2a35), smoothstep(0, 0.45, u));
        return [c[0] * groove, c[1] * groove, c[2] * groove, 0.12];
    }, pulse, { nu: 34, nv: 88, ripple: (u, a) => 1 + (u > 0.5 && u < 0.75 ? 0.05 * Math.sin(a * 22) : 0) });
    // Burglar-alarm ring of blue light
    for (let i = 0; i < 22; i++) {
        const a = (i / 22) * TAU;
        b.ellipsoid([Math.cos(a) * 0.345, 0.055, Math.sin(a) * 0.345], [0.016, 0.012, 0.016], rgb(0x3aa0ff, 6), pulse, 6, 8);
        const L = i === 0 ? 1.7 : 0.55 + 0.2 * Math.sin(i * 3);
        b.tube((t) => [Math.cos(a) * (0.42 + Math.sin(t * 2) * 0.09), -0.04 - t * L, Math.sin(a) * (0.42 + Math.sin(t * 2) * 0.09)], (t) => (i === 0 ? 0.011 : 0.0065) * (1 - t * 0.7), rgb(0xff4a4a, 0.25), (_, t) => [0.14 * t, 0, 0.05 * t], 16, 5);
    }
    return b.build();
};

export const siphonophore = () => {
    // A colony, not an animal: up to 40 m of clones on one stem.
    const b = new Builder();
    const spine = (t: number): V3 => [Math.sin(t * 9) * 0.02, Math.sin(t * 6.5) * 0.035, 0.5 - t];
    const anim = (p: V3): Anim => [0.055 * (0.6 - p[2]), 0.035 * (0.6 - p[2]), 0];
    b.tube(spine, (t) => 0.0032 * (1 - t * 0.5), rgb(0x9fdcff, 0.6), anim, 90, 6);
    for (let i = 0; i < 2; i++) b.ellipsoid([0, 0.012 * (i ? -1 : 1), 0.5 + i * 0.012], [0.015, 0.02, 0.026], rgb(0xbfeaff, 0.4), anim, 12, 14);
    for (let i = 0; i < 64; i++) {
        const t = 0.03 + (i / 64) * 0.95;
        const p = spine(t);
        const s = 0.011 * (1 - t * 0.45);
        const a = i * 2.4;
        const hue = i % 7 === 0 ? rgb(0xffa04a, 3.4) : rgb(0x54c4ff, 1.7);
        b.ellipsoid([p[0] + Math.cos(a) * 0.007, p[1] + Math.sin(a) * 0.007, p[2]], [s * 0.7, s, s * 0.7], hue, anim, 7, 8);
        if (i % 2 === 0)
            b.tube((k) => [p[0] + Math.sin(k * 4 + i) * 0.006, p[1] - k * (0.075 + 0.045 * Math.sin(i * 1.7)), p[2] - k * 0.02], (k) => 0.0012 * (1 - k * 0.6), rgb(0xff8f6a, 0.8), (q, k) => [anim(q)[0] + 0.02 * k, anim(q)[1], 0], 9, 4);
    }
    return b.build();
};

export const seaDragonCucumber = () => {
    // Enypniastes, the headless chicken monster
    const b = new Builder();
    const c = rgb(0xd9264a, 0.18);
    const anim = (p: V3): Anim => [0, 0, 0.05 * (p[1] + 0.5)];
    b.lathe([[0, -0.42], [0.13, -0.38], [0.21, -0.2], [0.25, 0.05], [0.21, 0.26], [0.1, 0.36], [0, 0.38]], (u, v) => mixPaint(c, rgb(0xff7a86, 0.25), 0.4 + 0.4 * Math.sin(v * TAU * 5) + u * 0.2), anim, { nu: 28, nv: 36 });
    b.tube((t) => [Math.sin(t * 15) * 0.09, -0.3 + t * 0.55, Math.cos(t * 11) * 0.08], () => 0.027, rgb(0x5a1526, 0.1), anim, 46, 8);
    // Webbed swimming veil
    b.grid(8, 40, (u, v) => { const a = v * TAU; const r = 0.17 + u * (0.27 + 0.05 * Math.sin(a * 12)); return [Math.cos(a) * r, 0.27 + u * 0.22 - u * u * 0.09, Math.sin(a) * r]; }, (u, v) => mixPaint(c, rgb(0xffa0a8, 0.3), u * (0.6 + 0.4 * Math.sin(v * TAU * 12))), (_, u) => [0, 0.09 * u, 0.24 * u], true);
    for (const s of [-1, 1]) b.grid(6, 10, (u, v) => [s * (0.14 + u * 0.16), -0.33 + (v - 0.5) * 0.18 * (1 + u) - u * 0.05, (v - 0.5) * 0.1], () => rgb(0xff6a7a, 0.2), (_, u) => [0.03 * u, 0.07 * u, 0]);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; b.tube((t) => [Math.cos(a) * t * 0.1, 0.37 + t * 0.06, Math.sin(a) * t * 0.1], (t) => 0.013 * (0.6 + t), rgb(0xffb0a8, 0.15), anim, 5, 6); }
    return b.build();
};

// ---------------------------------------------------------------- molluscs

export const nautilus = () => {
    const b = new Builder();
    const turns = 2.35 * Math.PI;
    const grow = 0.176;
    const centre = (t: number): V3 => {
        const a = t * turns;
        const r = 0.0285 * Math.exp(grow * a * 1.13);
        const phi = a - turns + 0.25;
        return [0, -Math.sin(phi) * r + 0.03, Math.cos(phi) * r - 0.02];
    };
    const rad = (t: number) => 0.0225 * Math.exp(grow * t * turns * 1.13);
    b.grid(
        110, 30,
        (u, v) => {
            const p = centre(u);
            const a = u * turns - turns + 0.25;
            const r = rad(u);
            const k = v * TAU;
            const out = Math.cos(k) * r * 1.05;
            return [Math.sin(k) * r * 0.86, p[1] - Math.sin(a) * out, p[2] + Math.cos(a) * out];
        },
        (u, v) => {
            const a = u * turns;
            const outer = Math.cos(v * TAU);
            // Tiger stripes fade out towards the opening.
            const s = Math.sin(a * 7.5 + Math.sin(v * TAU * 2) * 0.9 + outer * 1.4);
            const stripe = smoothstep(0.05, 0.35, s) * smoothstep(1, 0.7, u) * smoothstep(-0.75, 0.1, outer + 0.4);
            return mixPaint(rgb(0xf7efe0), rgb(0xa8431c), stripe);
        },
        undefined, true,
    );
    const e = centre(1);
    b.ellipsoid([0, e[1] + 0.02, e[2] + 0.03], [0.128, 0.14, 0.1], (n) => mixPaint(rgb(0xf0d3b4), rgb(0x9c4a24), smoothstep(0.1, 0.7, n[1] + 0.2 * Math.sin(n[0] * 9 + n[2] * 7))), undefined, 16, 20);
    for (const s of [-1, 1]) {
        b.ellipsoid([s * 0.108, e[1] - 0.005, e[2] + 0.045], [0.022, 0.047, 0.047], (n) => (Math.hypot(n[1], n[2]) < 0.22 ? [0.01, 0.01, 0.01] : rgb(0xe3bd96)), undefined, 14, 18);
    }
    for (let i = 0; i < 44; i++) {
        const a = i * 2.39996;
        const r = Math.sqrt(i / 44) * 0.085;
        const L = 0.12 + 0.07 * Math.sin(i * 1.7);
        b.tube((t) => [Math.cos(a) * (r + t * r * 0.8), e[1] - 0.03 + Math.sin(a) * (r + t * r * 0.8) - t * t * 0.05, e[2] + 0.1 + t * L], (t) => 0.0085 * (1 - t * 0.6), rgb(0xf0d3b4), (_, t) => [0.03 * t, 0.03 * t, 0], 8, 6);
    }
    return b.build();
};

function arms(b: Builder, n: number, o: { r: number; from: V3; len: (i: number) => number; thick: number; splay: number; color: (t: number, i: number) => Paint; sway: number; curl?: number }): void {
    for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n) * TAU;
        const L = o.len(i);
        b.tube(
            (t) => {
                const r = o.r + Math.sin(t * 2.4) * o.splay + Math.sin(t * 7 + i) * 0.012 * t;
                const c = (o.curl ?? 0) * t * t;
                return [o.from[0] + Math.cos(a) * r, o.from[1] + Math.sin(a) * r + c, o.from[2] - t * L];
            },
            (t) => o.thick * (1 - t) ** 0.75 + 0.0012,
            (t) => o.color(t, i),
            (_, t) => [o.sway * t * t, o.sway * 0.8 * t * t, 0],
            26, 9,
        );
    }
}

export const giantSquid = () => {
    // Swims mantle-first, so the tail fins lead.
    const b = new Builder();
    const red = (p: V3): Paint => mixPaint(rgb(0xb5492f), rgb(0xf0a184), mottle(p, 44));
    b.loft({ rows: [[0, 0.002, 0.002, 0], [0.12, 0.018, 0.018, 0], [0.45, 0.043, 0.043, 0], [0.9, 0.05, 0.05, 0], [1, 0.043, 0.043, 0]], z0: 0.5, z1: 0.1, nu: 36, nv: 24, color: (_, __, ___, p) => red(p), anim: (p) => [0, 0, 0.05 * smoothstep(0.5, 0.1, p[2])] });
    b.ellipsoid([0, 0, 0.075], [0.033, 0.034, 0.045], (n) => red([n[0] * 0.03, n[1] * 0.03, n[2] * 0.04]), undefined, 16, 20);
    for (const s of [-1, 1]) {
        b.foil((k) => ({ p: [s * (0.012 + k * 0.058), 0, 0.415 - k * 0.012], chord: 0.14 * (1 - k * k) + 0.006, thick: 0.005 * (1 - k * 0.7) }), [0, 0, 1], [0, 1, 0], (_, __, ___, p) => red(p), (_, k) => [0, 0.022 * k, 0], 14, 12);
        b.eye([s * 0.029, 0.004, 0.07], 0.0145, [s, 0, 0], rgb(0xd9d2b8), rgb(0xf2e6d0), 0.62);
        // Feeding tentacles with clubs
        b.tube((t) => [s * (0.012 + Math.sin(t * 3) * 0.035), -0.012 - Math.sin(t * 2) * 0.03, 0.04 - t * 0.66], (t) => (t > 0.86 ? 0.0095 * Math.sin((t - 0.86) * 22.4) + 0.002 : 0.0036), (t) => (t > 0.86 ? rgb(0xf6d3c0) : rgb(0xc96b4d)), (_, t) => [0.075 * t * t, 0.06 * t * t, 0], 44, 8);
    }
    arms(b, 8, { r: 0.02, from: [0, 0, 0.045], len: (i) => 0.3 + 0.04 * Math.sin(i * 2), thick: 0.0125, splay: 0.03, sway: 0.05, color: (t, i) => mixPaint(rgb(0xb5492f), rgb(0xf3b8a0), 0.3 + 0.3 * Math.sin(t * 90 + i)) });
    return b.build();
};

const webbed = (b: Builder, n: number, o: { r0: number; r1: number; y0: number; drop: number; inner: Paint; outer: Paint; flare: number }): void => {
    b.grid(
        16, n * 8,
        (u, v) => {
            const a = v * TAU;
            const scallop = 0.5 + 0.5 * Math.cos(a * n);
            const reach = u * (0.72 + 0.28 * scallop);
            const r = o.r0 + (o.r1 - o.r0) * Math.sin(reach * 1.7) + u * u * o.flare;
            return [Math.cos(a) * r, o.y0 - reach * o.drop, Math.sin(a) * r];
        },
        (u, v) => mixPaint(o.inner, o.outer, u * 0.7 + 0.3 * Math.max(0, Math.cos(v * TAU * n)) ** 4),
        (_, u) => [0.02 * u, 0, 0.2 * u], true,
    );
};

export const dumbo = () => {
    const b = new Builder();
    const skin = rgb(0xf0a07c);
    const pale = rgb(0xffd9c2);
    b.ellipsoid([0, 0.12, 0], [0.2, 0.235, 0.205], (n) => mixPaint(skin, pale, 0.5 - n[1] * 0.4 + 0.15 * Math.sin(n[0] * 11) * Math.sin(n[2] * 9)), undefined, 26, 32);
    webbed(b, 8, { r0: 0.17, r1: 0.42, y0: 0.0, drop: 0.36, inner: skin, outer: pale, flare: 0.07 });
    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        b.tube((t) => { const r = 0.16 + 0.27 * Math.sin(t * 1.7) + t * t * 0.09; return [Math.cos(a) * r, -0.01 - t * 0.375, Math.sin(a) * r]; }, (t) => 0.026 * (1 - t * 0.72), (t) => mixPaint(skin, pale, t), (_, t) => [0.02 * t, 0, 0.2 * t], 18, 9);
    }
    for (const s of [-1, 1]) {
        b.foil((k) => ({ p: [s * (0.16 + k * 0.25), 0.2 + k * 0.11, -0.01], chord: 0.16 * Math.sin(Math.min(1, k * 0.72 + 0.28) * Math.PI) ** 0.6 + 0.01, thick: 0.018 * (1 - k * 0.6) }), [0, 0.45, 0.9], [0, 0.9, -0.45], (k) => mixPaint(skin, pale, k), (_, k) => [0, 0.17 * k, 0], 18, 14);
        b.eye([s * 0.135, 0.07, 0.135], 0.036, [s * 0.75, 0, 0.7], rgb(0x35201a), rgb(0x9a5a44), 0.7);
    }
    b.tube((t) => [0, 0.0 - t * 0.02, 0.17 + t * 0.09], (t) => 0.034 * (1 - t * 0.35), skin, undefined, 6, 12);
    return b.build();
};

export const vampireSquid = () => {
    const b = new Builder();
    const dark = rgb(0x4a0d14);
    const red = rgb(0x9c1f26);
    b.ellipsoid([0, 0.17, 0], [0.18, 0.27, 0.18], (n) => mixPaint(red, dark, 0.5 + 0.4 * n[1] + 0.2 * Math.sin(n[0] * 13) * Math.sin(n[1] * 11)), undefined, 28, 32);
    webbed(b, 8, { r0: 0.15, r1: 0.36, y0: 0.02, drop: 0.5, inner: red, outer: rgb(0x1a0508), flare: 0.05 });
    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        const arm = (t: number): V3 => { const r = 0.14 + 0.23 * Math.sin(t * 1.7) + t * t * 0.09; return [Math.cos(a) * r, 0.01 - t * 0.6, Math.sin(a) * r]; };
        b.tube(arm, (t) => 0.023 * (1 - t * 0.8), (t) => mixPaint(red, dark, t), (_, t) => [0.03 * t, 0, 0.2 * t], 20, 8);
        b.ellipsoid(arm(1), [0.013, 0.013, 0.013], rgb(0x5fb8ff, 5), () => [0.03, 0, 0.2], 7, 8);
    }
    for (const s of [-1, 1]) {
        b.foil((k) => ({ p: [s * (0.12 + k * 0.2), 0.32 + k * 0.05, 0], chord: 0.12 * (1 - k * k) + 0.008, thick: 0.014 * (1 - k * 0.6) }), [0, 1, 0], [0, 0, 1], () => red, (_, k) => [0, 0.09 * k, 0], 14, 12);
        b.eye([s * 0.125, 0.06, 0.12], 0.043, [s * 0.75, 0, 0.7], rgb(0x4fa8ff, 1.6), rgb(0x7a1a22), 0.72);
    }
    return b.build();
};

// ---------------------------------------------------------------- crustaceans and cucumbers

export const amphipod = () => {
    const b = new Builder();
    const c = rgb(0xf2d9b4);
    const deep = rgb(0xd99a68);
    const row = curve([[0, 0.05, 0.045, -0.03], [0.1, 0.1, 0.075, 0.0], [0.35, 0.14, 0.09, 0.05], [0.65, 0.115, 0.075, 0.035], [0.88, 0.055, 0.04, -0.045], [1, 0.02, 0.02, -0.1]]);
    b.grid(
        72, 22,
        (u, v) => {
            const [h, w, y] = row(u) as [number, number, number];
            const a = v * TAU;
            const seg = (u * 12) % 1;
            const plate = 1 + 0.075 * seg - 0.03;
            return [Math.cos(a) * w * plate, y + Math.sin(a) * h * plate, 0.4 - u * 0.75];
        },
        (u, v) => mixPaint(c, deep, smoothstep(0.78, 1, (u * 12) % 1) * 0.8 + (Math.sin(v * TAU) < -0.5 ? 0.25 : 0)),
        (p) => [0, 0.05 * Math.max(0, -p[2]), 0], true,
    );
    b.ellipsoid([0, -0.028, 0.398], [0.044, 0.048, 0.034], c, undefined, 10, 14);
    for (const s of [-1, 1]) {
        b.eye([s * 0.045, 0.0, 0.365], 0.016, [s, 0.1, 0.5], rgb(0xc43a2a), rgb(0xe8806a), 0.95);
        for (let i = 0; i < 8; i++) {
            const z = 0.26 - i * 0.068;
            const back = i > 3 ? -1 : 1;
            b.tube((t) => { const k = t < 0.45 ? t / 0.45 : 1; const q = t < 0.45 ? 0 : (t - 0.45) / 0.55; return [s * (0.06 + k * 0.075 - q * 0.01), -0.05 - k * 0.07 - q * 0.13, z + back * (k * 0.05 - q * 0.04)]; }, (t) => 0.0105 * (1 - t * 0.72), (t) => mixPaint(c, deep, t), (_, t) => [0, 0.05 * t, 0], 14, 6);
        }
        for (let i = 0; i < 2; i++) b.tube((t) => [s * (0.03 + t * (0.1 + i * 0.08)), 0.015 + Math.sin(t * 2.4) * (0.09 - i * 0.06), 0.39 + t * (0.28 - i * 0.07)], (t) => 0.0068 * (1 - t * 0.85), deep, (_, t) => [0.03 * t, 0.04 * t, 0], 18, 5);
        for (let i = 0; i < 3; i++) b.tube((t) => [s * (0.015 + t * 0.03), -0.1 - t * 0.05, -0.3 - i * 0.025 - t * 0.12], (t) => 0.008 * (1 - t * 0.8), deep, (_, t) => [0, 0.07 * t, 0], 6, 5);
    }
    return b.build();
};

export const seaPig = () => {
    const b = new Builder();
    const pink = rgb(0xf3b3ad);
    const pale = rgb(0xffe4dc);
    const breathe = (p: V3): Anim => [0, 0, 0.018 * (p[1] + 0.3)];
    b.loft({ rows: [[0, 0.07, 0.09, -0.03], [0.1, 0.14, 0.16, -0.005], [0.45, 0.185, 0.2, 0.01], [0.85, 0.14, 0.155, 0], [1, 0.05, 0.06, -0.01]], z0: 0.42, z1: -0.42, nu: 34, nv: 28, bump: (u, a) => 1 + 0.018 * Math.sin(a * 7 + u * 21), anim: breathe, color: (_, up, __, p) => { const c = mixPaint(pale, pink, 0.5 + 0.45 * up + 0.2 * mottle(p, 16)); return [c[0], c[1], c[2], 0.04]; } });
    for (const s of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
            const z = 0.28 - i * 0.115;
            b.tube((t) => [s * (0.13 + Math.sin(t * 2.4) * 0.07), -0.08 - t * 0.21, z + Math.sin(i * 2) * 0.012 * t], (t) => 0.036 * (1 - t * 0.3) + (t > 0.85 ? 0.01 : 0), (t) => mixPaint(pink, pale, t), (_, t) => [0, 0.022 * t, 0], 10, 9);
        }
        b.tube((t) => [s * (0.07 + t * 0.07), 0.15 + Math.sin(t * 1.9) * 0.23, 0.2 + t * 0.17], (t) => 0.02 * (1 - t * 0.6), pale, (_, t) => [0.035 * t, 0.015 * t, 0], 14, 8);
        b.tube((t) => [s * (0.06 + t * 0.05), 0.15 + Math.sin(t * 1.9) * 0.17, -0.2 - t * 0.15], (t) => 0.018 * (1 - t * 0.6), pale, (_, t) => [0.035 * t, 0.015 * t, 0], 12, 8);
    }
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; b.tube((t) => [Math.cos(a) * (0.03 + t * 0.055), -0.07 + Math.sin(a) * (0.02 + t * 0.045), 0.41 + t * 0.05], (t) => 0.012 * (0.7 + t * 0.7), pale, (_, t) => [0.012 * t, 0.012 * t, 0], 5, 7); }
    return b.build();
};

export const hadalCucumber = () => {
    const b = new Builder();
    const c = rgb(0xe9e3f2, 0.12);
    const inner = rgb(0xb58ad0, 0.2);
    const anim = (p: V3): Anim => [0.03 * Math.max(0, -p[2]), 0.05 * Math.max(0, -p[2] + 0.1), 0];
    b.loft({ rows: [[0, 0.045, 0.06, 0], [0.1, 0.085, 0.1, 0], [0.5, 0.11, 0.125, 0], [0.85, 0.07, 0.085, 0], [1, 0.015, 0.02, 0]], z0: 0.45, z1: -0.45, nu: 30, nv: 24, anim, color: (u, up) => mixPaint(c, inner, 0.3 + 0.3 * Math.sin(u * 40) * (up < 0 ? 1 : 0.2)) });
    // Forward sail used for swimming
    b.grid(8, 16, (u, v) => { const k = (v - 0.5) * 2; return [k * 0.17 * (1 - u * 0.35), 0.07 + u * 0.3 * (1 - k * k * 0.5), 0.27 - u * 0.09]; }, (u, v) => mixPaint(c, inner, u * (0.5 + 0.5 * Math.sin(v * 40))), (p, u) => [anim(p)[0], 0.06 * u, 0]);
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) b.tube((t) => [s * (0.09 + t * 0.09), -0.05 - t * 0.09, -0.02 - i * 0.055], (t) => 0.014 * (1 - t * 0.6), c, (_, t) => [0, 0.05 * t, 0], 6, 6);
    b.tube((t) => [Math.sin(t * 20) * 0.03, -0.01, 0.35 - t * 0.7], () => 0.022, rgb(0x6a4a82, 0.08), anim, 40, 7);
    return b.build();
};
