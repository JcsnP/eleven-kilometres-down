import * as THREE from 'three';
import { metresToWorld } from '../depth';
import type { Field } from '../field';
import { clamp, ease, smoothstep } from '../noise';
import { livingMaterial, type LivingMaterial } from '../shading';
import { SPECIES, type Species } from './species';

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

const geometries = new Map<string, THREE.BufferGeometry>();
/** Geometry is built the first time a species is met, then shared. */
export function geometryFor(s: Species): THREE.BufferGeometry {
    let g = geometries.get(s.id);
    if (!g) geometries.set(s.id, (g = s.build()));
    return g;
}

export function materialFor(s: Species): LivingMaterial {
    return livingMaterial({
        speed: s.beat,
        wave: s.wave,
        phase: Math.random() * 20,
        glow: s.glow ?? 1,
        flicker: s.flicker ?? 0,
        roughness: s.roughness ?? 0.5,
        metalness: s.metalness ?? 0,
        jelly: s.jelly ?? false,
        opacity: s.opacity ?? 1,
    });
}

interface Member {
    home: THREE.Vector3;
    phase: number;
    scale: number;
    /** Last floor height, for species that walk. */
    ground: number;
}

/** One animal, or one shoal, wandering through the field. */
export class Encounter {
    readonly mesh: THREE.InstancedMesh;
    readonly pos = new THREE.Vector3();
    readonly dir = new THREE.Vector3(0, 0, 1);
    readonly radius: number;
    private readonly material: LivingMaterial;
    private readonly members: Member[] = [];
    private readonly aim = new THREE.Vector3(0, 0, 1);
    private readonly quat = new THREE.Quaternion();
    private turnIn = 0;
    private scare = 0;
    private age = 0;
    /** Seconds the player has had it in view. */
    watched = 0;
    callIn = rand(2, 8);

    constructor(
        readonly species: Species,
        at: THREE.Vector3,
        private readonly field: Field,
    ) {
        this.material = materialFor(species);
        const most = species.count ?? 1;
        const n = Math.max(1, Math.round(most * rand(0.65, 1)));
        this.mesh = new THREE.InstancedMesh(geometryFor(species), this.material, n);
        this.mesh.frustumCulled = false;
        if (species.jelly) this.mesh.renderOrder = 3;
        this.pos.copy(at);
        const a = rand(0, Math.PI * 2);
        this.dir.set(Math.sin(a), 0, Math.cos(a));
        this.aim.copy(this.dir);
        const spread = n === 1 ? 0 : species.size * (species.behaviour === 'floor' ? 1.5 : 1.05) * Math.cbrt(n) * (species.behaviour === 'drift' ? 1.9 : 1.15);
        this.radius = spread + species.size * 0.5;
        for (let i = 0; i < n; i++) {
            const home = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1));
            if (home.length() > 1) home.normalize().multiplyScalar(Math.random());
            home.multiplyScalar(spread);
            home.y *= species.behaviour === 'drift' ? 0.9 : 0.55;
            this.members.push({ home, phase: rand(0, 100), scale: species.size * rand(0.8, 1.15), ground: at.y });
        }
        this.quat.setFromUnitVectors(FORWARD, this.dir);
    }

    dispose(): void {
        this.material.dispose();
        this.mesh.dispose();
    }

    update(dt: number, t: number, sub: THREE.Vector3): void {
        const s = this.species;
        this.age += dt;
        const beat = s.beat * (1 + this.scare * 0.9);
        this.material.living.uSpeedPhase.value += beat * dt;

        if (s.behaviour === 'floor') this.walk(dt);
        else this.swim(dt, t, sub);
        this.place(t);
    }

    private swim(dt: number, t: number, sub: THREE.Vector3): void {
        const s = this.species;
        this.turnIn -= dt;
        if (this.turnIn <= 0) {
            this.turnIn = rand(3, 9);
            const gap = this.pos.distanceTo(sub);
            if (Math.random() < 0.6 && gap > this.radius + 14) {
                // Curious: pass close by rather than straight through.
                const miss = this.radius * 0.6 + rand(5, 13);
                const side = Math.random() < 0.5 ? -1 : 1;
                tmpA.subVectors(sub, this.pos);
                const flat = Math.hypot(tmpA.x, tmpA.z) || 1;
                this.aim.set(tmpA.x + (tmpA.z / flat) * miss * side, tmpA.y - 2, tmpA.z - (tmpA.x / flat) * miss * side).normalize();
            } else {
                const a = Math.atan2(this.aim.x, this.aim.z) + rand(-1.1, 1.1);
                this.aim.set(Math.sin(a), rand(-0.16, 0.16), Math.cos(a)).normalize();
            }
        }

        // Stay within the depths this species really lives at.
        const top = -metresToWorld(s.depth[0]) - s.size * 0.4;
        const bottom = -metresToWorld(s.depth[1]);
        if (this.pos.y > Math.min(top, -2 - s.size * 0.3)) this.aim.y = -0.35;
        else if (this.pos.y < bottom) this.aim.y = 0.3;

        // Steer away from rock before reaching it.
        const reach = this.radius + s.size * 0.5 + s.speed * 1.4;
        const ax = this.pos.x + this.dir.x * reach;
        const ay = this.pos.y + this.dir.y * reach;
        const az = this.pos.z + this.dir.z * reach;
        const d = this.field.density(ax, ay, az);
        if (d > -s.size * 0.7 - 2) {
            const n = tmpA;
            this.field.normal(ax, ay, az, n, d);
            this.aim.addScaledVector(n, dt * 5).normalize();
        }

        // Small things bolt from the submarine, big things ignore it.
        const gap = this.pos.distanceTo(sub);
        const near = s.size < 6 ? smoothstep(this.radius + 11, this.radius + 4, gap) : smoothstep(s.size * 0.6 + 7, s.size * 0.5 + 3, gap);
        if (near > 0) this.aim.addScaledVector(tmpA.subVectors(this.pos, sub).setY((this.pos.y - sub.y) * 0.4).normalize(), near * dt * 5).normalize();
        this.scare += (near - this.scare) * ease(near > this.scare ? 5 : 0.7, dt);

        const agility = clamp(5 / (s.size + 2), 0.16, 1.6) * (1 + this.scare * 2);
        this.dir.lerp(this.aim, ease(agility, dt)).normalize();
        if (s.behaviour !== 'drift') this.dir.y = clamp(this.dir.y, -0.5, 0.5);
        const pulse = s.behaviour === 'drift' ? 0.6 + 0.6 * Math.max(0, Math.sin(this.material.living.uSpeedPhase.value)) : 1;
        this.pos.addScaledVector(this.dir, s.speed * pulse * (1 + this.scare * 1.3) * dt);
        if (s.behaviour === 'drift') this.pos.y += Math.sin(t * 0.35 + this.members[0]!.phase) * 0.22 * dt;

        const inside = this.field.density(this.pos.x, this.pos.y, this.pos.z) + s.size * 0.32;
        if (inside > 0) {
            this.field.normal(this.pos.x, this.pos.y, this.pos.z, tmpA);
            this.pos.addScaledVector(tmpA, Math.min(inside, 4 * dt + 0.02));
        }

        if (s.behaviour === 'drift') {
            // Hang upright, leaning a little into the direction of travel.
            tmpQ.setFromAxisAngle(UP, Math.atan2(this.dir.x, this.dir.z));
            tmpQ2.setFromAxisAngle(tmpA.set(1, 0, 0), 0.16 + Math.sin(t * 0.4) * 0.09);
            this.quat.slerp(tmpQ.multiply(tmpQ2), ease(0.8, dt));
        } else {
            tmpM.lookAt(this.dir, tmpA.set(0, 0, 0), UP);
            tmpQ.setFromRotationMatrix(tmpM);
            // Bank into the turn
            const turn = this.dir.x * this.aim.z - this.dir.z * this.aim.x;
            tmpQ2.setFromAxisAngle(FORWARD, clamp(turn * 0.5, -0.5, 0.5));
            this.quat.slerp(tmpQ.multiply(tmpQ2), ease(3, dt));
        }
    }

    private walk(dt: number): void {
        this.pos.addScaledVector(this.dir, this.species.speed * dt);
    }

    private place(t: number): void {
        const s = this.species;
        const grow = smoothstep(0, 1.2, this.age);
        const loose = 1 + this.scare * 0.9;
        for (let i = 0; i < this.members.length; i++) {
            const m = this.members[i]!;
            const sway = s.behaviour === 'floor' ? 0 : Math.min(1.2, s.size * 0.35);
            tmpA.copy(m.home).multiplyScalar(loose);
            tmpA.x += Math.sin(t * 0.7 + m.phase) * sway;
            tmpA.y += Math.sin(t * 0.53 + m.phase * 1.7) * sway * 0.6;
            tmpA.z += Math.cos(t * 0.61 + m.phase * 2.3) * sway;
            if (s.behaviour === 'floor') {
                tmpA.add(this.pos);
                // Re-measure the ground now and then rather than every frame.
                if ((this.age * 60 + i * 7) % 30 < 1.5 || this.age < 0.1) {
                    const g = this.field.groundBelow(tmpA.x, this.pos.y + 9, tmpA.z, 26);
                    m.ground = g ?? -99999;
                }
                tmpA.y = m.ground + m.scale * (s.id === 'tripod-fish' ? 0.55 : 0.27);
                tmpQ.setFromAxisAngle(UP, Math.atan2(this.dir.x, this.dir.z) + Math.sin(m.phase) * 0.35);
            } else {
                tmpA.applyQuaternion(this.quat).add(this.pos);
                tmpQ2.setFromAxisAngle(UP, Math.sin(t * 0.8 + m.phase) * (s.size > 8 ? 0.03 : 0.16) + (s.behaviour === 'drift' ? m.phase : 0));
                tmpQ.copy(this.quat).multiply(tmpQ2);
            }
            tmpM.compose(tmpA, tmpQ, tmpS.setScalar(m.scale * grow));
            this.mesh.setMatrixAt(i, tmpM);
        }
        this.mesh.instanceMatrix.needsUpdate = true;
    }
}

const tmpA = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();

/** Species that can be met at a real depth in metres. */
export function speciesAt(metres: number): Species[] {
    return SPECIES.filter((s) => metres >= s.depth[0] && metres <= s.depth[1]);
}

const TARGET = 9;

/** Keeps the water around the submarine populated for its current depth. */
export class OceanLife {
    readonly group = new THREE.Group();
    readonly encounters: Encounter[] = [];
    private spawnIn = 0;

    constructor(private readonly field: Field) {}

    update(dt: number, t: number, sub: THREE.Vector3, vel: THREE.Vector3, heading: number, metres: number, sight: number, known: ReadonlySet<string>): void {
        for (let i = this.encounters.length - 1; i >= 0; i--) {
            const e = this.encounters[i]!;
            e.update(dt, t, sub);
            const far = e.pos.distanceTo(sub) > sight * 1.7 + e.radius + 25;
            const above = Math.abs(e.pos.y - sub.y) > 85 + e.radius;
            if (far || above) this.remove(i);
        }
        this.spawnIn -= dt;
        if (this.spawnIn <= 0 && this.encounters.length < TARGET) {
            // Ground dwellers need flat ground, so allow a few tries.
            let ok = false;
            for (let i = 0; i < 5 && !ok; i++) ok = this.spawn(sub, vel, heading, metres, sight, known);
            this.spawnIn = ok ? 0.7 : 0.15;
        }
    }

    clear(): void {
        while (this.encounters.length) this.remove(this.encounters.length - 1);
    }

    private remove(i: number): void {
        const e = this.encounters[i]!;
        this.group.remove(e.mesh);
        e.dispose();
        this.encounters.splice(i, 1);
    }

    private spawn(sub: THREE.Vector3, vel: THREE.Vector3, heading: number, metres: number, sight: number, known: ReadonlySet<string>): boolean {
        const options = speciesAt(metres).filter((s) => {
            const here = this.encounters.filter((e) => e.species === s).length;
            return here < (s.size > 10 ? 1 : 2);
        });
        if (!options.length) return false;
        // Prefer animals the player has not logged yet.
        const weigh = (s: Species) => s.weight * (known.has(s.id) ? 1 : 2.2) * (this.encounters.some((e) => e.species === s) ? 0.3 : 1);
        let pick = Math.random() * options.reduce((a, s) => a + weigh(s), 0);
        const s = options.find((o) => (pick -= weigh(o)) <= 0) ?? options[0]!;

        // Mostly ahead, and where the submarine will be in a few seconds, so that a
        // diver sinking steadily meets animals instead of leaving them all behind.
        const a = heading + (Math.random() < 0.75 ? rand(-0.9, 0.9) : rand(-Math.PI, Math.PI));
        const onFloor = s.behaviour === 'floor';
        const lead = onFloor ? 0 : rand(5, 13) * smoothstep(1.5, 4, vel.length());
        const dist = sight * (onFloor ? rand(0.15, 0.85) : lead > 0 ? rand(0.2, 0.7) : rand(0.5, 0.95)) + s.size * 0.6;
        const at = new THREE.Vector3(
            sub.x + Math.sin(a) * dist + vel.x * lead,
            sub.y + vel.y * lead + (onFloor ? rand(-8, 6) : rand(-14, 10)),
            sub.z + Math.cos(a) * dist + vel.z * lead,
        );
        // Never pop up in plain view.
        if (!onFloor && at.distanceTo(sub) < sight * 0.5) return false;
        at.y = clamp(at.y, -metresToWorld(s.depth[1]), -metresToWorld(s.depth[0]) - s.size * 0.4 - 1);
        const need = s.behaviour === 'floor' ? 1 : Math.min(16, s.size * 0.75 + 2);
        if (this.field.density(at.x, at.y, at.z) > -need) return false;
        if (s.behaviour === 'floor') {
            const g = this.field.groundBelow(at.x, at.y, at.z, 80);
            if (g === null) return false;
            const n = tmpA;
            this.field.normal(at.x, g, at.z, n);
            if (n.y < 0.75) return false;
            at.y = g;
        }
        const e = new Encounter(s, at, this.field);
        this.encounters.push(e);
        this.group.add(e.mesh);
        return true;
    }
}
