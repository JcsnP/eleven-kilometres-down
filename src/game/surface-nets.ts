import { Field, type Column } from './field';
import { smoothstep } from './noise';

export const CELL = 3;
export const CELLS = 16;
/** Edge length of a chunk in world units. */
export const CHUNK = CELL * CELLS;
/** Samples run from -1 to CELLS inclusive, so neighbours share identical border vertices. */
const S = CELLS + 2;

export interface ChunkGeometry {
    /** Positions are relative to the chunk's minimum corner. */
    positions: Float32Array;
    normals: Float32Array;
    colors: Float32Array;
    indices: Uint32Array;
}

const density = new Float32Array(S * S * S);
const vertexAt = new Int32Array(S * S * S);
const columns: Column[] = Array.from({ length: S * S }, () => ({ n: 0, shelf: 0, width: 1, floor: 0 }));
const at = (i: number, j: number, k: number) => i + S * (j + S * k);

type RGB = readonly [number, number, number];
interface Palette {
    depth: number;
    rock: RGB;
    ground: RGB;
}

/** Linear-space colours. */
const PALETTES: readonly Palette[] = [
    { depth: 0, rock: [0.32, 0.25, 0.17], ground: [0.86, 0.72, 0.44] },
    { depth: 170, rock: [0.24, 0.22, 0.19], ground: [0.62, 0.56, 0.4] },
    { depth: 300, rock: [0.13, 0.17, 0.21], ground: [0.33, 0.38, 0.38] },
    { depth: 560, rock: [0.09, 0.1, 0.14], ground: [0.24, 0.24, 0.26] },
    { depth: 700, rock: [0.1, 0.075, 0.07], ground: [0.26, 0.17, 0.11] },
    { depth: 1010, rock: [0.12, 0.1, 0.085], ground: [0.4, 0.32, 0.22] },
    { depth: 1420, rock: [0.1, 0.095, 0.13], ground: [0.4, 0.35, 0.29] },
    { depth: 2100, rock: [0.13, 0.12, 0.15], ground: [0.6, 0.5, 0.33] },
];

function paint(depth: number, up: number, out: Float32Array, o: number): void {
    let i = 1;
    while (i < PALETTES.length - 1 && PALETTES[i]!.depth < depth) i++;
    const a = PALETTES[i - 1]!;
    const b = PALETTES[i]!;
    const t = Math.min(1, Math.max(0, (depth - a.depth) / (b.depth - a.depth)));
    const g = smoothstep(0.5, 0.86, up);
    for (let c = 0; c < 3; c++) {
        const rock = a.rock[c]! + (b.rock[c]! - a.rock[c]!) * t;
        const ground = a.ground[c]! + (b.ground[c]! - a.ground[c]!) * t;
        out[o + c] = rock + (ground - rock) * g;
    }
}

/** Meshes one chunk of the field with naive surface nets. Returns null when it holds no surface. */
export function meshChunk(field: Field, cx: number, cy: number, cz: number): ChunkGeometry | null {
    const ox = cx * CHUNK;
    const oy = cy * CHUNK;
    const oz = cz * CHUNK;
    if (oy > 0) return null;

    for (let k = 0; k < S; k++)
        for (let i = 0; i < S; i++)
            field.column(ox + (i - 1) * CELL, oz + (k - 1) * CELL, columns[i + S * k]!);

    let hasRock = false;
    let hasWater = false;
    for (let k = 0; k < S; k++) {
        const z = oz + (k - 1) * CELL;
        for (let j = 0; j < S; j++) {
            const y = oy + (j - 1) * CELL;
            for (let i = 0; i < S; i++) {
                let d = -60;
                if (y <= -4) {
                    d = field.base(columns[i + S * k]!, y);
                    if (d <= Field.DETAIL_MAX && d >= -Field.DETAIL_MAX * 2)
                        d += field.detail(ox + (i - 1) * CELL, y, z);
                }
                density[at(i, j, k)] = d;
                if (d > 0) hasRock = true;
                else hasWater = true;
            }
        }
    }
    if (!hasRock || !hasWater) return null;

    const pos: number[] = [];
    vertexAt.fill(-1);
    for (let k = 0; k < S - 1; k++)
        for (let j = 0; j < S - 1; j++)
            for (let i = 0; i < S - 1; i++) {
                let mask = 0;
                for (let c = 0; c < 8; c++)
                    if (density[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]! > 0) mask |= 1 << c;
                if (mask === 0 || mask === 255) continue;
                let px = 0;
                let py = 0;
                let pz = 0;
                let n = 0;
                for (let c = 0; c < 8; c++)
                    for (let axis = 1; axis <= 4; axis <<= 1) {
                        if (c & axis) continue;
                        const e = c | axis;
                        if (((mask >> c) & 1) === ((mask >> e) & 1)) continue;
                        const da = density[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!;
                        const db = density[at(i + (e & 1), j + ((e >> 1) & 1), k + (e >> 2))]!;
                        const t = da / (da - db);
                        px += (c & 1) + (axis === 1 ? t : 0);
                        py += ((c >> 1) & 1) + (axis === 2 ? t : 0);
                        pz += (c >> 2) + (axis === 4 ? t : 0);
                        n++;
                    }
                vertexAt[at(i, j, k)] = pos.length / 3;
                pos.push((i - 1 + px / n) * CELL, (j - 1 + py / n) * CELL, (k - 1 + pz / n) * CELL);
            }

    const idx: number[] = [];
    const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
        if (flip) idx.push(a, c, b, a, d, c);
        else idx.push(a, b, c, a, c, d);
    };
    // Each chunk owns the grid edges whose lower corner lies inside it.
    for (let k = 1; k < S - 1; k++)
        for (let j = 1; j < S - 1; j++)
            for (let i = 1; i < S - 1; i++) {
                const solid = density[at(i, j, k)]! > 0;
                if (solid !== density[at(i + 1, j, k)]! > 0)
                    quad(
                        vertexAt[at(i, j - 1, k - 1)]!,
                        vertexAt[at(i, j, k - 1)]!,
                        vertexAt[at(i, j, k)]!,
                        vertexAt[at(i, j - 1, k)]!,
                        !solid,
                    );
                if (solid !== density[at(i, j + 1, k)]! > 0)
                    quad(
                        vertexAt[at(i - 1, j, k - 1)]!,
                        vertexAt[at(i - 1, j, k)]!,
                        vertexAt[at(i, j, k)]!,
                        vertexAt[at(i, j, k - 1)]!,
                        !solid,
                    );
                if (solid !== density[at(i, j, k + 1)]! > 0)
                    quad(
                        vertexAt[at(i - 1, j - 1, k)]!,
                        vertexAt[at(i, j - 1, k)]!,
                        vertexAt[at(i, j, k)]!,
                        vertexAt[at(i - 1, j, k)]!,
                        !solid,
                    );
            }
    if (idx.length === 0) return null;

    const positions = new Float32Array(pos);
    const normals = new Float32Array(pos.length);
    const colors = new Float32Array(pos.length);
    const nrm = { x: 0, y: 0, z: 0 };
    for (let v = 0; v < positions.length; v += 3) {
        const y = oy + positions[v + 1]!;
        // Normals come from the field itself, so they match across chunk borders.
        field.normal(ox + positions[v]!, y, oz + positions[v + 2]!, nrm);
        normals[v] = nrm.x;
        normals[v + 1] = nrm.y;
        normals[v + 2] = nrm.z;
        paint(-y, nrm.y, colors, v);
    }
    return { positions, normals, colors, indices: new Uint32Array(idx) };
}
