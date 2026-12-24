import { describe, expect, it } from 'vitest';
import { FLOOR_DEPTH, MAX_METRES, metresToWorld, worldToMetres, zoneIndexAt, ZONES } from '../src/game/depth';
import { Field } from '../src/game/field';
import { CHUNK, meshChunk } from '../src/game/surface-nets';
import { COMPARISONS, comparisonAt, HISTORY } from '../src/game/trivia';

describe('depth mapping', () => {
    it('is monotonic, reversible and capped at Challenger Deep', () => {
        let last = -1;
        for (let w = 0; w <= 2100; w += 7) {
            const m = worldToMetres(w);
            expect(m).toBeGreaterThanOrEqual(last);
            if (w < FLOOR_DEPTH - 5) expect(metresToWorld(m)).toBeCloseTo(w, 6);
            last = m;
        }
        expect(worldToMetres(9999)).toBe(MAX_METRES);
        expect(worldToMetres(-3)).toBe(0);
    });

    it('covers every depth with exactly one zone', () => {
        ZONES.forEach((z, i) => {
            expect(zoneIndexAt(z.top)).toBe(i);
            if (i) expect(z.top).toBe(ZONES[i - 1]!.bottom);
        });
        expect(zoneIndexAt(MAX_METRES)).toBe(4);
    });
});

describe('trivia', () => {
    it('is sorted, unique and within reach', () => {
        for (const depths of [HISTORY.map((e) => e.metres), COMPARISONS.map(([m]) => m)]) {
            expect(depths).toEqual([...new Set(depths)].sort((a, b) => a - b));
            expect(depths[0]).toBeGreaterThan(0);
            expect(depths.at(-1)).toBeLessThan(MAX_METRES);
        }
        expect(new Set(HISTORY.map((e) => e.id)).size).toBe(HISTORY.length);
    });

    it('compares with the largest thing already out-dived', () => {
        expect(comparisonAt(20)).toBeNull();
        expect(comparisonAt(827.9)?.[1]).toContain('Shanghai Tower');
        expect(comparisonAt(828)?.[1]).toContain('Burj Khalifa');
        expect(comparisonAt(MAX_METRES)?.[0]).toBe(10700);
    });
});

describe('world field', () => {
    const seeds = [1, 42, 1234, 99999, 0xabcdef];

    it('is deterministic for a seed', () => {
        const sample = (seed: number) => {
            const f = new Field(seed);
            return [0, 1, 2, 3, 4].map((i) => f.density(i * 31, -300, i * 47));
        };
        expect(sample(7)).toEqual(sample(7));
        expect(sample(7)).not.toEqual(sample(8));
    });

    it('starts every dive in open water', () => {
        for (const s of seeds) {
            const f = new Field(s);
            for (let y = 0; y > -60; y -= 2) expect(f.density(0, y, 0)).toBeLessThan(-4);
        }
    });

    it('can always be followed to the trench floor by drifting towards open water', () => {
        for (const s of seeds) {
            const f = new Field(s);
            const dir = { x: 0, z: 0 };
            let x = 0;
            let z = 0;
            let y = 0;
            for (let i = 0; i < 60000 && y > -FLOOR_DEPTH + 15; i++) {
                if (f.density(x, y - 8, z) < -2) y -= 0.5;
                else {
                    f.towardsOpenWater(x, z, dir);
                    x += dir.x * 0.5;
                    z += dir.z * 0.5;
                }
            }
            expect(y, `seed ${s}`).toBeLessThanOrEqual(-FLOOR_DEPTH + 15);
        }
    });

    it('has ground at the bottom', () => {
        const f = new Field(3);
        expect(f.density(0, -FLOOR_DEPTH - 12, 0)).toBeGreaterThan(0);
        expect(f.density(5000, -FLOOR_DEPTH - 12, -7000)).toBeGreaterThan(0);
    });
});

describe('chunk meshing', () => {
    const f = new Field(42);
    /** A chunk column that contains canyon wall. */
    const wall = (() => {
        for (let r = 1; r < 12; r++)
            for (const [x, z] of [[r, 0], [-r, 0], [0, r], [0, -r]] as const)
                if (meshChunk(f, x, -3, z)) return { x, z };
        throw new Error('no wall near the origin');
    })();

    it('joins neighbouring chunks without gaps', () => {
        // Collect the open boundary edges of a block of chunks: any that are not on the
        // block's outer faces would be a visible crack.
        const count = new Map<string, { n: number; p: number[] }>();
        const R = 3;
        const base = { x: wall.x - 1, y: -1, z: wall.z - 1 };
        let triangles = 0;
        for (let x = 0; x < R; x++)
            for (let y = 0; y < R; y++)
                for (let z = 0; z < R; z++) {
                    const c = [base.x + x, base.y - y, base.z + z] as const;
                    const g = meshChunk(f, ...c);
                    if (!g) continue;
                    triangles += g.indices.length / 3;
                    const v = (i: number) =>
                        [0, 1, 2].map((k) => Math.round((g.positions[i * 3 + k]! + c[k]! * CHUNK) * 50) / 50);
                    for (let i = 0; i < g.indices.length; i += 3)
                        for (let e = 0; e < 3; e++) {
                            const a = v(g.indices[i + e]!);
                            const b = v(g.indices[i + ((e + 1) % 3)]!);
                            const k = [a.join(), b.join()].sort().join('|');
                            const r = count.get(k) ?? { n: 0, p: a };
                            r.n++;
                            count.set(k, r);
                        }
                }
        expect(triangles).toBeGreaterThan(500);
        const min = [base.x * CHUNK, (base.y - R + 1) * CHUNK, base.z * CHUNK];
        const cracks = [...count.values()].filter(
            ({ n, p }) => n === 1 && p.every((c, k) => c > min[k]! + 4 && c < min[k]! + R * CHUNK - 4),
        );
        expect(cracks).toHaveLength(0);
    });

    it('gives normals that face the water', () => {
        for (let y = -1; y > -12; y--) {
            const g = meshChunk(f, wall.x, y, wall.z);
            if (!g) continue;
            for (let i = 0; i < g.positions.length; i += 30) {
                const p = [0, 1, 2].map((k) => g.positions[i + k]! + [wall.x, y, wall.z][k]! * CHUNK + g.normals[i + k]! * 2.5);
                const q = [0, 1, 2].map((k) => g.positions[i + k]! + [wall.x, y, wall.z][k]! * CHUNK - g.normals[i + k]! * 2.5);
                expect(f.density(p[0]!, p[1]!, p[2]!)).toBeLessThan(f.density(q[0]!, q[1]!, q[2]!));
            }
        }
    });

    it('winds triangles to match their normals', () => {
        const g = [-1, -2, -3, -4, -5, -6].map((y) => meshChunk(f, wall.x, y, wall.z)).find((m) => m)!;
        let agree = 0;
        const n = g.indices.length / 3;
        for (let t = 0; t < n; t++) {
            const [a, b, c] = [0, 1, 2].map((k) => g.indices[t * 3 + k]! * 3) as [number, number, number];
            const e = (i: number, j: number) => [0, 1, 2].map((k) => g.positions[j + k]! - g.positions[i + k]!);
            const [ux, uy, uz] = e(a, b) as [number, number, number];
            const [vx, vy, vz] = e(a, c) as [number, number, number];
            const face = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
            if (face[0]! * g.normals[a]! + face[1]! * g.normals[a + 1]! + face[2]! * g.normals[a + 2]! > 0) agree++;
        }
        expect(agree / n).toBeGreaterThan(0.95);
    });

    it('is fast enough to stream', () => {
        const t = performance.now();
        let n = 0;
        for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = -4; y < 0; y++, n++) meshChunk(f, x, y, z);
        expect((performance.now() - t) / n).toBeLessThan(12);
    });
});
