import * as THREE from 'three';
import { Decor, type DecorHandle } from './decor';
import type { Field } from './field';
import { hash3 } from './noise';
import { terrainMaterial } from './shading';
import { CHUNK, meshChunk } from './surface-nets';

const RADIUS_H = 4;
const RADIUS_V = 3;

interface Chunk {
    cx: number;
    cy: number;
    cz: number;
    mesh: THREE.Mesh | null;
    decor: DecorHandle | null;
}

/** Chunk offsets around the submarine, nearest first. */
const OFFSETS: Array<readonly [number, number, number]> = [];
for (let x = -RADIUS_H; x <= RADIUS_H; x++)
    for (let y = -RADIUS_V; y <= RADIUS_V; y++)
        for (let z = -RADIUS_H; z <= RADIUS_H; z++)
            if ((x * x + z * z) / (RADIUS_H + 0.4) ** 2 + (y * y) / (RADIUS_V + 0.4) ** 2 <= 1)
                OFFSETS.push([x, y, z]);
OFFSETS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

/** Builds the world just ahead of the submarine and throws it away behind. */
export class Terrain {
    readonly group = new THREE.Group();
    readonly decor = new Decor();
    private readonly chunks = new Map<string, Chunk>();
    private readonly material = terrainMaterial();

    constructor(private readonly field: Field) {
        this.group.add(this.decor.group);
    }

    get loadedChunks(): number {
        return this.chunks.size;
    }

    /** `budgetMs` caps how long this may work before giving the frame back. */
    update(pos: THREE.Vector3, dt: number, budgetMs: number): void {
        const cx = Math.floor(pos.x / CHUNK);
        const cy = Math.floor(pos.y / CHUNK);
        const cz = Math.floor(pos.z / CHUNK);

        for (const [k, c] of this.chunks) {
            const dx = Math.abs(c.cx - cx);
            const dy = Math.abs(c.cy - cy);
            const dz = Math.abs(c.cz - cz);
            if (dx > RADIUS_H + 1 || dy > RADIUS_V + 1 || dz > RADIUS_H + 1) {
                this.dispose(c);
                this.chunks.delete(k);
            }
        }

        const start = performance.now();
        for (const [ox, oy, oz] of OFFSETS) {
            const x = cx + ox;
            const y = cy + oy;
            const z = cz + oz;
            const k = key(x, y, z);
            if (this.chunks.has(k)) continue;
            this.chunks.set(k, this.create(x, y, z));
            if (performance.now() - start > budgetMs) break;
        }
        this.decor.update(dt);
    }

    /** Vents close enough to be worth drawing smoke for, nearest first. */
    nearestVents(pos: THREE.Vector3, max: number): THREE.Vector3[] {
        const all: THREE.Vector3[] = [];
        for (const c of this.chunks.values()) if (c.decor) all.push(...c.decor.vents);
        return all
            .filter((v) => v.distanceToSquared(pos) < 110 * 110)
            .sort((a, b) => a.distanceToSquared(pos) - b.distanceToSquared(pos))
            .slice(0, max);
    }

    clear(): void {
        for (const c of this.chunks.values()) this.dispose(c);
        this.chunks.clear();
    }

    private create(cx: number, cy: number, cz: number): Chunk {
        const chunk: Chunk = { cx, cy, cz, mesh: null, decor: null };
        const geo = meshChunk(this.field, cx, cy, cz);
        if (!geo) return chunk;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(geo.positions, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(geo.normals, 3));
        g.setAttribute('color', new THREE.BufferAttribute(geo.colors, 3));
        g.setIndex(new THREE.BufferAttribute(geo.indices, 1));
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, this.material);
        mesh.position.set(cx * CHUNK, cy * CHUNK, cz * CHUNK);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        this.group.add(mesh);
        chunk.mesh = mesh;
        chunk.decor = this.decor.scatter(
            geo,
            cx * CHUNK,
            cy * CHUNK,
            cz * CHUNK,
            hash3(cx, cy, cz, this.field.seed),
        );
        return chunk;
    }

    private dispose(c: Chunk): void {
        if (c.mesh) {
            this.group.remove(c.mesh);
            c.mesh.geometry.dispose();
        }
        if (c.decor) this.decor.remove(c.decor);
    }
}
