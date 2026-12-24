import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { Sound } from './audio';
import { OceanLife } from './creatures/ocean-life';
import { FLOOR_DEPTH, MAX_METRES, metresToWorld, sunlightAt, worldToMetres, zoneIndexAt, ZONES } from './depth';
import { Field } from './field';
import { Input, type Action } from './input';
import { clamp, ease, lerp, smoothstep } from './noise';
import { Bubbles, MarineSnow, VentSmoke } from './particles';
import { patchFog, shared } from './shading';
import { hud } from './state.svelte';
import { EYE, Submarine } from './submarine';
import { Terrain } from './terrain';
import { HISTORY } from './trivia';
import { Backdrop, HORIZON, SeaSurface, SunShafts, waveHeight } from './water';

/** How the water looks at each depth (world units). */
interface Mood {
    depth: number;
    water: THREE.Color;
    density: number;
    ambient: number;
    sun: number;
    rim: THREE.Color;
    snow: number;
    sparkle: number;
    /** Roughly how far you can see, used to place animals. */
    sight: number;
}
const mood = (depth: number, water: number, density: number, ambient: number, sun: number, rim: number, snow: number, sparkle: number, sight: number): Mood => ({
    depth, water: new THREE.Color(water), density, ambient, sun, rim: new THREE.Color(rim), snow, sparkle, sight,
});
const MOODS: readonly Mood[] = [
    mood(0, 0x2ba9b8, 0.0078, 2.1, 3.3, 0x0a2c30, 0.3, 0, 105),
    mood(50, 0x168bae, 0.0084, 1.75, 2.5, 0x08262f, 0.35, 0, 100),
    mood(150, 0x0c6296, 0.0095, 1.2, 1.2, 0x071f33, 0.45, 0, 92),
    mood(260, 0x083f74, 0.0105, 0.8, 0.45, 0x06203c, 0.6, 0.15, 82),
    mood(420, 0x072b52, 0.011, 0.5, 0.1, 0x061c36, 0.75, 0.6, 72),
    mood(580, 0x061f3c, 0.011, 0.34, 0, 0x06192b, 0.85, 1, 64),
    mood(800, 0x08192c, 0.011, 0.38, 0, 0x051522, 0.9, 1, 60),
    mood(1050, 0x0a1b2a, 0.0108, 0.4, 0, 0x05121c, 1, 0.7, 60),
    mood(1450, 0x0d1c29, 0.0105, 0.4, 0, 0x060f17, 0.9, 0.35, 60),
    mood(2000, 0x12212c, 0.01, 0.42, 0, 0x070e14, 0.75, 0.2, 62),
];

const NO_RIM = new THREE.Color(0, 0, 0);
const CAM_MIN = 8;
const CAM_MAX = 26;

const GRADE = {
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uUnder: { value: 0 }, uVignette: { value: 0.3 }, uSplash: { value: 0 } },
    vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime, uUnder, uVignette, uSplash;
        varying vec2 vUv;
        void main() {
            vec2 c = vUv - 0.5;
            float r2 = dot(c, c);
            vec2 uv = vUv + (uUnder * 0.0011 + uSplash * 0.018) * vec2(sin(vUv.y * 21.0 + uTime * 1.3), cos(vUv.x * 18.0 + uTime * 1.1));
            vec2 ab = c * r2 * 0.003 * uUnder;
            vec3 col = vec3(texture2D(tDiffuse, uv + ab).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - ab).b);
            col *= 1.0 - uVignette * smoothstep(0.12, 0.62, r2 * 1.35);
            gl_FragColor = vec4(col, 1.0);
        }`,
};

export class Game {
    readonly input: Input;
    readonly sound = new Sound();
    private readonly renderer: THREE.WebGLRenderer;
    private readonly composer: EffectComposer;
    private readonly bloom: UnrealBloomPass;
    private readonly grade: ShaderPass;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(58, 1, 0.08, 2000);
    private readonly fog = new THREE.FogExp2(0xffffff, 0.001);
    private readonly sunLight = new THREE.DirectionalLight('#fff1d6', 3);
    private readonly skyLight = new THREE.HemisphereLight('#cfeeff', '#1d5560', 1);
    private readonly backdrop = new Backdrop();
    private readonly sea = new SeaSurface();
    private readonly shafts = new SunShafts();
    private readonly snow = new MarineSnow();
    private readonly bubbles = new Bubbles();
    private readonly smoke = new VentSmoke();
    private readonly sub: Submarine;
    private readonly field: Field;
    private readonly terrain: Terrain;
    private readonly life: OceanLife;

    private readonly pos = new THREE.Vector3(0, 0, 0);
    private readonly vel = new THREE.Vector3();
    private heading = 0;
    private readonly tilt = { pitch: 0, roll: 0 };
    private camYaw = 0;
    private camPitch = 0.2;
    private camDist = 13;
    private shownDist = 13;
    private shake = 0;
    private time = 0;
    private last = 0;
    private frame = 0;
    private above = true;
    private splash = 0;
    private lightsTouched = false;
    private lampLevel = 0;
    private ping = 0;
    private bumpIn = 0;
    private stuck = 0;
    private readonly known = new Set<string>();
    /** History already shown on this dive. */
    private readonly passed = new Set<string>();
    private readonly timers = { tag: 0, banner: 0, history: 0, hint: 0, blips: 0, screen: 0, vents: 0 };
    private readonly depthTrace: number[] = [0, 0];
    private pixelRatio = 1;
    private readonly perf = { t: 0, n: 0 };
    private readonly off = new AbortController();
    private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

    constructor(private readonly canvas: HTMLCanvasElement, seed: number) {
        patchFog();
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
        this.renderer.toneMapping = THREE.NeutralToneMapping;
        this.renderer.toneMappingExposure = 0.92;
        this.field = new Field(seed);
        this.terrain = new Terrain(this.field);
        this.life = new OceanLife(this.field);
        this.sub = new Submarine(this.renderer);

        this.scene.fog = this.fog;
        this.scene.add(
            this.backdrop.mesh, this.sea.mesh, this.shafts.mesh, this.snow.points, this.bubbles.points,
            this.smoke.points, this.terrain.group, this.life.group, this.sub.group, this.sunLight,
            this.sunLight.target, this.skyLight, this.camera,
        );
        this.makeReflections();

        const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
        this.composer = new EffectComposer(this.renderer, target);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.55, 0.95);
        this.composer.addPass(this.bloom);
        this.grade = new ShaderPass(GRADE);
        this.composer.addPass(this.grade);
        this.composer.addPass(new OutputPass());

        this.input = new Input(canvas, (a) => this.act(a), (l) => (hud.locked = l));
        this.faceNearestReef();

        const o = { signal: this.off.signal };
        this.pixelRatio = Math.min(devicePixelRatio, 1.75);
        addEventListener('resize', () => this.resize(), o);
        document.addEventListener('visibilitychange', () => {
            this.last = 0;
            this.sound.suspend(document.hidden);
        }, o);
        this.resize();

        // Fill the first view before showing anything.
        this.terrain.update(this.pos, 0, 250);
        hud.ready = true;
        this.renderer.setAnimationLoop((ms) => this.tick(ms));
    }

    dispose(): void {
        this.renderer.setAnimationLoop(null);
        this.off.abort();
        this.input.dispose();
        this.terrain.clear();
        this.life.clear();
        this.renderer.dispose();
    }

    // ------------------------------------------------------------ player actions

    begin(): void {
        hud.phase = 'playing';
        this.sound.start();
        this.input.enabled = true;
        this.input.lock();
        // Ease from the title orbit to a view from behind.
        this.camYaw = Math.atan2(Math.sin(this.camYaw), Math.cos(this.camYaw));
        this.camPitch = 0.2;
        this.settle = 1;
        this.showHint(hud.touch ? 'Tap Dive to flood the ballast tanks and start sinking' : 'Press F to flood the ballast tanks and start sinking', 12);
    }
    private settle = 0;

    act(a: Action): void {
        switch (a) {
            case 'dive':
                hud.diving = !hud.diving && this.pos.y > -FLOOR_DEPTH + 6;
                if (hud.diving) {
                    this.sound.ballast();
                    this.bubbles.emit(this.pos, 60, 1.6, 0.16);
                    hud.hint = null;
                } else this.sound.toggle(false);
                break;
            case 'view':
                hud.view = hud.view === 'third' ? 'first' : 'third';
                this.sub.setFirstPerson(hud.view === 'first');
                if (hud.view === 'first') {
                    this.camYaw = this.heading;
                    this.camPitch = 0;
                } else this.camPitch = 0.2;
                this.sound.toggle(true);
                break;
            case 'lights':
                hud.lights = !hud.lights;
                this.lightsTouched = true;
                this.sound.toggle(hud.lights);
                break;
            case 'sonar':
                this.firePing();
                break;
            case 'log':
                hud.logOpen = !hud.logOpen;
                if (hud.logOpen) {
                    this.input.release();
                    this.input.unlock();
                } else this.input.lock();
                break;
            case 'mute':
                hud.muted = !hud.muted;
                this.sound.muted = hud.muted;
                break;
        }
    }

    /** Back to the surface, keeping the logbook. */
    resurface(): void {
        this.placeAt(0);
        hud.arrived = false;
        this.reachedFloor = false;
        this.passed.clear();
        hud.history = null;
        hud.diving = false;
        hud.seconds = 0;
        hud.lights = false;
        this.lightsTouched = false;
        this.input.lock();
    }

    /** Moves the submarine to a real depth in open water. */
    placeAt(metres: number): void {
        this.pos.set(0, metres <= 0 ? 0 : -metresToWorld(metres), 0);
        this.vel.set(0, 0, 0);
        this.life.clear();
        this.terrain.update(this.pos, 0, 400);
        this.above = metres <= 0;
    }

    private reachedFloor = false;

    private firePing(): void {
        if (this.ping > 0.35 || this.pos.y > -2) return;
        this.ping = 1;
        shared.uPing.value.set(this.pos.x, this.pos.y, this.pos.z, 0);
        this.sound.sonar();
        for (const e of this.life.encounters) {
            const d = e.pos.distanceTo(this.pos);
            if (d < 130) this.sound.echo(this.panTo(e.pos), 0.25 + d / 55);
        }
    }

    private showHint(text: string, seconds: number): void {
        hud.hint = text;
        this.timers.hint = seconds;
    }

    // ------------------------------------------------------------ frame

    private tick(ms: number): void {
        const dt = this.last ? Math.min(0.05, (ms - this.last) / 1000) : 1 / 60;
        this.last = ms;
        this.time += dt;
        this.frame++;
        this.step(dt);
        this.composer.render(dt);
        this.adapt(dt);
    }

    private step(dt: number): void {
        const t = this.time;
        shared.uTime.value = t;
        const move = this.input.move();
        if (hud.phase === 'title' || hud.logOpen || hud.arrived) move.x = move.y = move.z = move.turn = 0;
        this.steer(dt, move);
        this.drive(dt, move);
        this.pose(dt, move);
        this.aimCamera(dt, move);
        this.light(dt);

        const metres = worldToMetres(-this.pos.y - 0.4);
        // The horizon needs no terrain; underwater the budget covers a full-speed run.
        this.terrain.update(this.pos, dt, hud.phase === 'title' ? 3 : 5);
        if (this.pos.y < -3) this.life.update(dt, t, this.pos, this.vel, this.heading, metres, this.sight, this.known);
        else if (this.life.encounters.length) this.life.clear();
        this.observe(dt);
        this.bubbles.update(dt, t);

        this.timers.vents -= dt;
        if (this.timers.vents <= 0) {
            this.timers.vents = 0.5;
            this.smoke.set(this.terrain.nearestVents(this.camera.position, 6), this.pointScale);
        }
        const effort = Math.min(1, Math.hypot(move.x, move.z) + Math.abs(move.y) * 0.7 + (hud.diving ? 0.25 : 0));
        this.sound.update(dt, metres, this.above, effort);
        this.report(dt, metres);
    }

    private steer(dt: number, move: { x: number; z: number; turn: number }): void {
        const look = this.input.look();
        const first = hud.view === 'first';
        if (hud.phase === 'title') {
            // Drift slowly around the submarine behind the title.
            this.camYaw = this.heading + 2.45 + (this.calm ? 0 : Math.sin(this.time * 0.07) * 0.5);
            this.camPitch = 0.13;
            return;
        }
        this.camYaw -= look.x * 0.0023 + move.turn * dt * 1.25;
        this.camPitch = clamp(this.camPitch + look.y * 0.0019, first ? -0.95 : -1.1, first ? 0.95 : 1.25);
        this.camDist = clamp(this.camDist * Math.exp(look.zoom * 0.0011), CAM_MIN, CAM_MAX);
        if (look.x || look.y || move.turn) this.settle = 0;

        const under = Math.hypot(move.x, move.z) > 0.05;
        const diff = Math.atan2(Math.sin(this.camYaw - this.heading), Math.cos(this.camYaw - this.heading));
        if (this.settle > 0 && !under) {
            // Swing the camera behind the submarine after the title.
            this.camYaw -= diff * ease(1.6, dt);
            if (Math.abs(diff) < 0.02) this.settle = 0;
        } else if (first || under || move.turn) {
            const turn = diff * ease(first ? 5 : 2.4, dt);
            this.heading += turn;
            this.tilt.roll += clamp(turn * 1.4, -0.05, 0.05);
        }
    }

    private drive(dt: number, move: { x: number; y: number; z: number }): void {
        const { pos, vel } = this;
        const fx = Math.sin(this.heading);
        const fz = Math.cos(this.heading);
        const ahead = move.z > 0 ? move.z * 13 : move.z * 7;
        const side = move.x * 8;
        // Facing +Z with Y up, starboard is -X.
        let tx = fx * ahead - fz * side;
        let tz = fz * ahead + fx * side;
        let ty = move.y * 8;
        if (hud.diving) {
            ty -= 4.6;
            // Autopilot: slide sideways when a shelf blocks the way down.
            if (pos.y > -FLOOR_DEPTH + 24 && this.field.density(pos.x, pos.y - 9, pos.z) > -3.5) {
                this.field.towardsOpenWater(pos.x, pos.z, tmp2);
                tx += tmp2.x * 5;
                tz += tmp2.z * 5;
                ty *= 0.55;
            }
        }
        vel.x += (tx - vel.x) * ease(1.5, dt);
        vel.z += (tz - vel.z) * ease(1.5, dt);
        vel.y += (ty - vel.y) * ease(1.7, dt);

        const wave = waveHeight(pos.x, pos.z, this.time);
        const float = wave + 0.1;
        const floating = pos.y > -3 && !hud.diving && move.y >= 0;
        if (floating) {
            // Sprung to the swell
            vel.y += ((float - pos.y) * 5 - vel.y * 1.2) * dt * 2;
        }
        pos.addScaledVector(vel, dt);
        if (pos.y > float + 0.25) {
            pos.y = float + 0.25;
            vel.y = Math.min(vel.y, 0);
        }

        // Hull contact, tested at bow, midships and stern.
        this.bumpIn -= dt;
        for (const [along, r] of [[1.9, 2.1], [0, 2.4], [-3, 1.9]] as const) {
            const x = pos.x + fx * along;
            const z = pos.z + fz * along;
            const d = this.field.density(x, pos.y, z);
            if (d <= -r) continue;
            this.field.normal(x, pos.y, z, tmpN, d);
            pos.addScaledVector(tmpN, Math.min(d + r, 6 * dt + (d > 0 ? 0.3 : 0.05)));
            const into = -vel.dot(tmpN);
            if (into > 0) {
                vel.addScaledVector(tmpN, into);
                if (into > 2.2 && this.bumpIn <= 0) {
                    this.bumpIn = 0.6;
                    const s = clamp(into / 11, 0.15, 1);
                    this.sound.bump(s);
                    this.shake = Math.max(this.shake, s);
                    this.bubbles.emit(tmpA.set(x, pos.y, z).addScaledVector(tmpN, -r * 0.8), 22, 0.7, 0.12);
                }
            }
        }

        // Arrival at the bottom of the trench
        if (!this.reachedFloor && -pos.y > FLOOR_DEPTH - 14) {
            const g = this.field.groundBelow(pos.x, pos.y, pos.z, 6);
            if (g !== null && pos.y - g < 3.6) {
                this.reachedFloor = true;
                hud.diving = false;
                hud.arrived = true;
                this.input.release();
                this.input.unlock();
                this.sound.arrived();
                this.bubbles.emit(tmpA.set(pos.x, pos.y - 2, pos.z), 50, 2.2, 0.1);
            }
        }

        // Diving but wedged on something
        this.stuck = hud.diving && Math.abs(vel.y) < 0.5 ? this.stuck + dt : 0;
        if (this.stuck > 5) {
            this.stuck = 0;
            this.showHint('Rock below. Steer to one side to find the way down', 5);
        }
    }

    private pose(dt: number, move: { x: number; y: number; z: number }): void {
        const { pos } = this;
        const t = this.time;
        const afloat = 1 - smoothstep(0.6, 4, -pos.y);
        const fx = Math.sin(this.heading);
        const fz = Math.cos(this.heading);
        const bow = waveHeight(pos.x + fx * 3, pos.z + fz * 3, t);
        const stern = waveHeight(pos.x - fx * 3, pos.z - fz * 3, t);
        const port = waveHeight(pos.x + fz * 1.6, pos.z - fx * 1.6, t);
        const star = waveHeight(pos.x - fz * 1.6, pos.z + fx * 1.6, t);
        // Positive pitch puts the nose down.
        const pitch = lerp(-this.vel.y * 0.024 + move.z * 0.035 + Math.sin(t * 0.7) * 0.012, -Math.atan2(bow - stern, 6) * 0.8, afloat);
        const roll = lerp(move.x * 0.14 + Math.sin(t * 0.53) * 0.014, Math.atan2(port - star, 3.2) * 0.55, afloat);
        this.tilt.pitch += (pitch - this.tilt.pitch) * ease(2.6, dt);
        this.tilt.roll += (roll - this.tilt.roll) * ease(2.6, dt);
        const g = this.sub.group;
        g.position.copy(pos);
        g.position.y += Math.sin(t * 0.9) * 0.05 * (1 - afloat);
        g.rotation.set(this.tilt.pitch, this.heading, this.tilt.roll, 'YXZ');
        g.updateMatrixWorld(true);

        if (pos.y < -1.5) {
            const n = Math.abs(move.z) * 26 * dt;
            if (Math.random() < n) {
                tmpA.set(0, 0, -4.4).applyMatrix4(g.matrixWorld);
                tmpB.set(-fx * 4 * move.z, 0, -fz * 4 * move.z);
                this.bubbles.emit(tmpA, 1, 0.55, 0.075, tmpB);
            }
            if (hud.diving && pos.y > -260 && Math.random() < 20 * dt * (1 + pos.y / 260)) {
                const s = Math.random() < 0.5 ? -1 : 1;
                this.bubbles.emit(tmpA.set(s * 1.2, -0.6, -1.4).applyMatrix4(g.matrixWorld), 1, 0.3, 0.11);
            }
        }

        // Lamps come on by themselves the first time it gets dark.
        if (!this.lightsTouched && !hud.lights && -pos.y > 235) {
            hud.lights = true;
            this.sound.toggle(true);
        }
        this.lampLevel += ((hud.lights ? 1 : 0) - this.lampLevel) * ease(6, dt);
        this.sub.update(t, dt, {
            thrust: move.z,
            strafe: move.x,
            lift: clamp(move.y - (hud.diving ? 0.4 : 0), -1, 1),
            lights: this.lampLevel,
            daylight: 1 - smoothstep(60, 470, -pos.y),
        });
        shared.uLampPos.value.set(0, 1.55, 1.5).applyMatrix4(g.matrixWorld);
        shared.uLampDir.value.set(0, -0.14, 1).transformDirection(g.matrixWorld);
    }

    private aimCamera(dt: number, move: { z: number }): void {
        const { camera, pos } = this;
        const cp = Math.cos(this.camPitch);
        const dir = tmpB.set(Math.sin(this.camYaw) * cp, -Math.sin(this.camPitch), Math.cos(this.camYaw) * cp);
        this.shake = Math.max(0, this.shake - dt * 2.2);
        const jolt = this.calm ? 0 : this.shake ** 2 * 0.35;

        if (hud.view === 'first' && hud.phase === 'playing') {
            camera.position.copy(EYE).applyMatrix4(this.sub.group.matrixWorld);
            tmpA.copy(camera.position).add(dir);
            camera.up.set(0, 1, 0).applyAxisAngle(dir, this.tilt.roll * -0.7);
            camera.lookAt(tmpA);
            this.shownDist = 6;
            this.setFov(74);
        } else {
            const title = hud.phase === 'title';
            const want = title ? 12.5 : this.camDist + Math.max(0, move.z) * 1.6;
            const focus = tmpA.set(pos.x, pos.y + (title ? 0.75 : 1.5), pos.z);
            // Pull in when rock gets between the camera and the submarine.
            let free = want;
            for (let d = 3; d <= want + 1; d += 0.75)
                if (this.field.density(focus.x - dir.x * d, focus.y - dir.y * d, focus.z - dir.z * d) > -0.9) {
                    free = Math.max(3.2, d - 0.9);
                    break;
                }
            this.shownDist += (free - this.shownDist) * ease(free < this.shownDist ? 14 : 2.5, dt);
            camera.position.copy(focus).addScaledVector(dir, -this.shownDist);
            // Do not let the lens sit exactly on the waterline.
            const wave = waveHeight(camera.position.x, camera.position.z, this.time);
            const gap = camera.position.y - wave;
            if (pos.y > -2.6) camera.position.y = Math.max(camera.position.y, wave + 0.9);
            else if (Math.abs(gap) < 0.5) camera.position.y = wave + (gap > 0 ? 0.5 : -0.5);
            camera.up.set(0, 1, 0);
            camera.lookAt(focus);
            this.setFov(58);
        }
        if (jolt) camera.position.add(tmpN.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(jolt));

        // Leave room for the title on wide screens.
        const w = this.canvas.clientWidth;
        const h = this.canvas.clientHeight;
        if (hud.phase === 'title') {
            if (w > h * 1.1) camera.setViewOffset(w, h, -w * 0.19, 0, w, h);
            else camera.setViewOffset(w, h, 0, -h * 0.24, w, h);
        } else if (camera.view?.enabled) camera.clearViewOffset();
        camera.updateMatrixWorld(true);
    }

    private setFov(v: number): void {
        // Widen on tall screens so the submarine still fits.
        const want = this.camera.aspect < 1 ? Math.min(88, v * 1.25) : v;
        if (this.camera.fov === want) return;
        this.camera.fov = want;
        this.camera.updateProjectionMatrix();
    }

    private sight = 90;

    private light(dt: number): void {
        const cam = this.camera.position;
        const above = cam.y > waveHeight(cam.x, cam.z, this.time);
        if (above !== this.above) {
            this.above = above;
            this.splash = this.calm ? 0 : 1;
            if (hud.phase === 'playing') this.sound.splash();
            if (!above) this.bubbles.emit(tmpA.copy(cam).addScaledVector(this.camera.getWorldDirection(tmpB), 5), 120, 3.2, 0.13);
        }
        this.splash = Math.max(0, this.splash - dt * 1.3);

        const depth = Math.max(0, -cam.y);
        let i = 1;
        while (i < MOODS.length - 1 && MOODS[i]!.depth < depth) i++;
        const a = MOODS[i - 1]!;
        const b = MOODS[i]!;
        const k = clamp((depth - a.depth) / (b.depth - a.depth), 0, 1);
        const mix = (p: 'density' | 'ambient' | 'sun' | 'snow' | 'sparkle' | 'sight') => lerp(a[p], b[p], k);

        shared.uUnderwater.value = above ? 0 : 1;
        shared.uWater.value.lerpColors(a.water, b.water, k);
        shared.uWaterDensity.value = mix('density');
        shared.uRim.value.lerpColors(a.rim, b.rim, k);
        shared.uCaustics.value = above ? 0 : 1.1 * (1 - smoothstep(25, 130, depth));
        this.sight = mix('sight');
        if (above) {
            this.fog.color.copy(HORIZON);
            this.fog.density = 0.0009;
            shared.uRim.value.copy(NO_RIM);
            this.sunLight.intensity = 3.4;
            this.skyLight.intensity = 1.1;
            this.scene.environmentIntensity = 0.75;
        } else {
            this.fog.color.copy(shared.uWater.value);
            this.fog.density = shared.uWaterDensity.value;
            this.sunLight.intensity = mix('sun');
            this.skyLight.intensity = mix('ambient');
            this.scene.environmentIntensity = 0.4 * (1 - smoothstep(0, 330, depth)) + 0.012;
        }
        this.skyLight.color.copy(above ? AIR : WATER_SKY);
        this.sunLight.position.copy(this.pos).addScaledVector(shared.uSunDir.value, 80);
        this.sunLight.target.position.copy(this.pos);

        this.backdrop.mesh.position.copy(cam);
        this.backdrop.uniforms.uSun.value = 1 - smoothstep(20, 300, depth);
        this.sea.update(cam, this.pos, this.heading);
        this.shafts.power = above ? 0 : 0.17 * (1 - smoothstep(30, 250, depth)) * smoothstep(0, 6, depth);

        this.snow.points.visible = !above;
        this.snow.uniforms.uAmbient.value = clamp(mix('ambient') * 0.55, 0.05, 0.6);
        this.snow.uniforms.uAmount.value = mix('snow');
        this.snow.uniforms.uSparkle.value = mix('sparkle');
        this.bubbles.uniforms.uLight.value = clamp(mix('ambient') + 0.12, 0, 1);

        if (this.ping > 0) {
            shared.uPing.value.w += dt * 62;
            this.ping = Math.max(0, 1 - shared.uPing.value.w / 190);
            shared.uPingStrength.value = this.ping ** 1.5 * 1.3;
        }
        const g = this.grade.uniforms as typeof GRADE.uniforms;
        g.uTime.value = this.time;
        g.uUnder.value = above || this.calm ? 0 : 1;
        g.uSplash.value = this.splash;
        g.uVignette.value = above ? 0.18 : 0.42;
        this.bloom.strength = above ? 0.22 : lerp(0.34, 0.62, smoothstep(200, 700, depth));
        this.bloom.threshold = above ? 1.1 : lerp(1.15, 0.8, smoothstep(200, 700, depth));
    }

    private panTo(p: THREE.Vector3): number {
        const a = Math.atan2(p.x - this.pos.x, p.z - this.pos.z) - this.camYaw;
        return -Math.sin(a) * 0.85;
    }

    /** Identifies whatever the player holds in view, and lets animals call. */
    private observe(dt: number): void {
        if (hud.phase !== 'playing') return;
        const cam = this.camera;
        const forward = cam.getWorldDirection(tmpB);
        const blips: typeof hud.blips = [];
        const w = this.canvas.clientWidth;
        const h = this.canvas.clientHeight;
        for (let i = 0; i < this.life.encounters.length; i++) {
            const e = this.life.encounters[i]!;
            const s = e.species;
            const to = tmpA.subVectors(e.pos, cam.position);
            const dist = to.length();
            const range = Math.min(this.sight * 0.75, 32 + s.size * 1.3) + e.radius * 0.5;
            const centred = to.normalize().dot(forward) > 0.84;
            if (centred && dist < range) e.watched += dt;
            else e.watched = Math.max(0, e.watched - dt);
            if (e.watched > 0.9 && !this.known.has(s.id)) {
                this.known.add(s.id);
                hud.logged.push(s.id);
                hud.tag = s;
                this.timers.tag = 9;
                this.sound.logged();
            }
            if (s.call) {
                e.callIn -= dt;
                if (e.callIn <= 0) {
                    e.callIn = rand(9, 17);
                    this.sound.call(s.call, this.panTo(e.pos), clamp(1.15 - dist / 150, 0.12, 1));
                }
            }
            if (this.ping > 0) {
                const away = e.pos.distanceTo(this.pos);
                if (away > shared.uPing.value.w) continue;
                const behind = tmpA.copy(e.pos).applyMatrix4(cam.matrixWorldInverse).z > 0;
                const p = tmpA.copy(e.pos).project(cam);
                let px = behind ? -p.x : p.x;
                let py = behind ? -p.y : p.y;
                // Pin anything out of view to the edge, in the direction to turn.
                const off = Math.max(Math.abs(px) / 0.7, Math.abs(py) / 0.62);
                const edge = behind || off > 1;
                if (edge) {
                    px /= off || 1;
                    py /= off || 1;
                }
                blips.push({
                    id: i,
                    x: ((px + 1) / 2) * w,
                    y: ((1 - py) / 2) * h,
                    name: this.known.has(s.id) ? s.name : null,
                    metres: Math.round(away),
                    opacity: Math.min(1, this.ping * 2.4) * (edge ? 0.75 : 1),
                    edge,
                });
            }
        }
        if (blips.length || hud.blips.length) hud.blips = blips;
    }

    private report(dt: number, metres: number): void {
        if (hud.phase !== 'playing') return;
        if (!hud.arrived && !hud.logOpen && metres > 1) hud.seconds += dt;
        const T = this.timers;
        if (hud.tag && (T.tag -= dt) <= 0) hud.tag = null;
        if (hud.banner && (T.banner -= dt) <= 0) hud.banner = null;
        if (hud.hint && (T.hint -= dt) <= 0) hud.hint = null;
        // Only counts down while it can be read.
        if (hud.history && !hud.banner && !hud.hint && !hud.logOpen && (T.history -= dt) <= 0) hud.history = null;

        const zone = zoneIndexAt(metres);
        if (zone !== hud.zone || (metres > 3 && !this.entered)) {
            const deeper = zone > hud.zone || !this.entered;
            if (!this.entered) hud.hint = null;
            this.entered = true;
            hud.zone = zone;
            if (deeper) {
                hud.banner = ZONES[zone]!;
                T.banner = 6.5;
                // A card this interrupts comes back for its full time.
                T.history = HISTORY_SECONDS;
                this.sound.zone(zone);
                if (zone === 1) this.showHint(hud.touch ? 'Tap Sonar to find animals in the dark' : 'Press E to find animals with sonar', 9);
            }
        }
        if (metres <= 0.5) {
            this.entered = false;
            this.passed.clear();
        }
        for (const e of HISTORY) {
            if (metres < e.metres) break;
            if (this.passed.has(e.id)) continue;
            this.passed.add(e.id);
            if (!hud.passed.includes(e.id)) hud.passed.push(e.id);
            hud.history = e;
            T.history = HISTORY_SECONDS;
        }

        if (this.frame % 5 === 0) {
            hud.metres = metres;
            hud.rail = clamp(-this.pos.y / (FLOOR_DEPTH - 5), 0, 1);
        }
        T.screen -= dt;
        if (T.screen <= 0) {
            T.screen = 0.1;
            if (this.frame % 60 < 7) {
                this.depthTrace.push(metres);
                if (this.depthTrace.length > 90) this.depthTrace.shift();
            }
            if (hud.view === 'first')
                this.sub.drawScreen(
                    metres,
                    this.depthTrace,
                    this.life.encounters.map((e) => ({
                        a: this.heading - Math.atan2(e.pos.x - this.pos.x, e.pos.z - this.pos.z),
                        r: Math.min(1, e.pos.distanceTo(this.pos) / 120),
                    })),
                    this.time * 1.6,
                );
        }
    }
    private entered = false;

    // ------------------------------------------------------------ setup helpers

    private get pointScale(): number {
        return (this.canvas.clientHeight * this.pixelRatio) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    }

    /** Bakes the sky into a reflection map for paint, glass and metal. */
    private makeReflections(): void {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const s = new THREE.Scene();
        s.add(this.backdrop.mesh);
        this.scene.environment = pmrem.fromScene(s, 0.02, 1, 1000).texture;
        this.scene.add(this.backdrop.mesh);
        pmrem.dispose();
    }

    /** Starts the dive pointing at something worth seeing. */
    private faceNearestReef(): void {
        let best = Infinity;
        for (let i = 0; i < 32; i++) {
            const a = (i / 32) * Math.PI * 2;
            for (let r = 20; r < Math.min(best, 260); r += 5)
                if (this.field.density(Math.sin(a) * r, -48, Math.cos(a) * r) > 0) {
                    best = r;
                    this.heading = a;
                    break;
                }
        }
        this.camYaw = this.heading;
    }

    private resize(): void {
        const w = innerWidth;
        const h = innerHeight;
        this.renderer.setPixelRatio(this.pixelRatio);
        this.renderer.setSize(w, h, false);
        this.composer.setPixelRatio(this.pixelRatio);
        this.composer.setSize(w, h);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.snow.uniforms.uScale.value = this.pointScale;
        this.bubbles.uniforms.uScale.value = this.pointScale;
        this.timers.vents = 0;
    }

    /** Lowers the resolution on machines that cannot keep up. */
    private adapt(dt: number): void {
        this.perf.t += dt;
        this.perf.n++;
        if (this.perf.t < 2.5) return;
        const fps = this.perf.n / this.perf.t;
        this.perf.t = this.perf.n = 0;
        if (this.time > 5 && fps < 42 && this.pixelRatio > 0.7) {
            this.pixelRatio = Math.max(0.7, this.pixelRatio * 0.82);
            this.resize();
        }
    }

    /** For the automated checks in scripts/. */
    debug() {
        return {
            pos: this.pos.toArray(),
            metres: worldToMetres(-this.pos.y - 0.4),
            heading: this.heading,
            chunks: this.terrain.loadedChunks,
            life: this.life.encounters.map((e) => ({ id: e.species.id, dist: e.pos.distanceTo(this.pos), rock: this.field.density(e.pos.x, e.pos.y, e.pos.z) })),
            rock: this.field.density(this.pos.x, this.pos.y, this.pos.z),
            calls: this.renderer.info.render.calls,
            triangles: this.renderer.info.render.triangles,
            pixelRatio: this.pixelRatio,
            sunlight: sunlightAt(worldToMetres(-this.pos.y)),
            max: MAX_METRES,
        };
    }
}

/** How long a history card stays up. */
const HISTORY_SECONDS = 9;
const AIR = new THREE.Color('#cfeeff');
const WATER_SKY = new THREE.Color('#8fd6e6');
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmp2 = { x: 0, z: 0 };
const rand = (a: number, b: number) => a + Math.random() * (b - a);
