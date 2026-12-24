import * as THREE from 'three';
import { shared, WATER_GLSL } from './shading';

const SOFT_DOT = /* glsl */ `
    float softDot() {
        vec2 q = gl_PointCoord - 0.5;
        return smoothstep(0.5, 0.05, length(q));
    }
`;

/** Marine snow and plankton in a box that wraps around the camera forever. */
export class MarineSnow {
    readonly points: THREE.Points;
    readonly uniforms = {
        uTime: shared.uTime,
        uWater: shared.uWater,
        uWaterDensity: shared.uWaterDensity,
        uLampPos: shared.uLampPos,
        uLampDir: shared.uLampDir,
        uLamp: shared.uLamp,
        uPing: shared.uPing,
        uPingStrength: shared.uPingStrength,
        uAmbient: { value: 0.4 },
        uFall: { value: 0.3 },
        uSparkle: { value: 0 },
        uAmount: { value: 1 },
        uScale: { value: 1 },
    };

    constructor(count = 5200) {
        const g = new THREE.BufferGeometry();
        const p = new Float32Array(count * 3);
        const s = new Float32Array(count * 2);
        for (let i = 0; i < p.length; i++) p[i] = Math.random();
        for (let i = 0; i < s.length; i++) s[i] = Math.random();
        g.setAttribute('position', new THREE.BufferAttribute(p, 3));
        g.setAttribute('seed', new THREE.BufferAttribute(s, 2));
        const mat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
            uniforms: this.uniforms,
            vertexShader: /* glsl */ `
                attribute vec2 seed;
                uniform float uTime, uWaterDensity, uLamp, uAmbient, uFall, uSparkle, uAmount, uScale, uPingStrength;
                uniform vec3 uWater, uLampPos, uLampDir;
                uniform vec4 uPing;
                varying vec3 vC;
                ${WATER_GLSL}
                void main() {
                    const float BOX = 64.0;
                    vec3 drift = vec3(sin(uTime * 0.13 + seed.x * 20.0) * 1.4, -uTime * uFall * (0.5 + seed.y), cos(uTime * 0.11 + seed.y * 20.0) * 1.4);
                    vec3 w = mod(position * BOX + drift - cameraPosition, BOX) - BOX * 0.5 + cameraPosition;
                    vec4 mv = viewMatrix * vec4(w, 1.0);
                    float d = length(mv.xyz);
                    vec3 toP = w - uLampPos;
                    float along = length(toP);
                    float cone = smoothstep(0.84, 0.95, dot(toP / max(along, 0.01), uLampDir));
                    float lamp = uLamp * cone * 2.6 / (1.0 + along * 0.09);
                    vec3 c = uWater * uAmbient * 2.2 + vec3(0.75, 0.92, 1.0) * lamp * 0.5;
                    float tw = pow(max(0.0, sin(uTime * (0.5 + seed.x * 1.6) + seed.y * 60.0)), 18.0);
                    vec3 hue = mix(vec3(0.1, 0.75, 1.0), vec3(0.25, 1.0, 0.65), step(0.7, seed.x));
                    c += hue * tw * uSparkle * step(0.72, seed.y) * 3.0;
                    float pd = distance(w, uPing.xyz) - uPing.w;
                    c += vec3(0.1, 0.8, 1.0) * exp(-pd * pd * 0.3) * uPingStrength;
                    c *= waterTransmission(uWaterDensity, d) * smoothstep(BOX * 0.5, BOX * 0.34, d) * smoothstep(0.5, 2.5, d);
                    c *= step(seed.x, uAmount) * step(w.y, -0.3);
                    vC = c;
                    gl_PointSize = clamp((0.035 + seed.y * seed.y * 0.085) * uScale / max(d, 0.3), 1.0, 26.0);
                    gl_Position = projectionMatrix * mv;
                }`,
            fragmentShader: /* glsl */ `
                varying vec3 vC;
                ${SOFT_DOT}
                void main() {
                    if (vC.r + vC.g + vC.b < 0.004) discard;
                    gl_FragColor = vec4(vC * softDot(), 1.0);
                }`,
        });
        this.points = new THREE.Points(g, mat);
        this.points.frustumCulled = false;
        this.points.renderOrder = 7;
    }
}

const BUBBLES = 420;

/** Bubbles from the propeller, ballast tanks and hull knocks. */
export class Bubbles {
    readonly points: THREE.Points;
    private readonly pos = new Float32Array(BUBBLES * 3);
    private readonly size = new Float32Array(BUBBLES);
    private readonly vel = new Float32Array(BUBBLES * 3);
    private readonly life = new Float32Array(BUBBLES);
    private next = 0;
    readonly uniforms = { uWater: shared.uWater, uWaterDensity: shared.uWaterDensity, uScale: { value: 1 }, uLight: { value: 1 } };

    constructor() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
        g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
        const mat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false,
            uniforms: this.uniforms,
            vertexShader: /* glsl */ `
                attribute float size;
                uniform float uScale;
                uniform float uWaterDensity;
                varying float vF;
                void main() {
                    vec4 mv = viewMatrix * vec4(position, 1.0);
                    float d = length(mv.xyz);
                    vF = exp(-uWaterDensity * d) * step(0.001, size);
                    gl_PointSize = clamp(size * uScale / max(d, 0.4), 0.0, 60.0);
                    gl_Position = projectionMatrix * mv;
                }`,
            fragmentShader: /* glsl */ `
                uniform vec3 uWater;
                uniform float uLight;
                varying float vF;
                void main() {
                    vec2 q = gl_PointCoord * 2.0 - 1.0;
                    float r = length(q);
                    if (r > 1.0 || vF < 0.01) discard;
                    float rim = smoothstep(0.55, 0.95, r) * smoothstep(1.0, 0.94, r);
                    float hi = smoothstep(0.32, 0.0, length(q - vec2(-0.35, -0.4)));
                    vec3 c = (uWater * 1.8 + 0.14 * uLight) + vec3(0.8, 0.95, 1.0) * (rim * 0.55 + hi) * uLight;
                    gl_FragColor = vec4(c, (0.12 + rim * 0.6 + hi * 0.85) * vF);
                }`,
        });
        this.points = new THREE.Points(g, mat);
        this.points.frustumCulled = false;
        this.points.renderOrder = 8;
    }

    emit(at: THREE.Vector3, n: number, spread: number, size: number, push?: THREE.Vector3): void {
        const r = () => (Math.random() - 0.5) * 2;
        for (let i = 0; i < n; i++) {
            const k = this.next;
            this.next = (this.next + 1) % BUBBLES;
            this.pos[k * 3] = at.x + r() * spread;
            this.pos[k * 3 + 1] = at.y + r() * spread;
            this.pos[k * 3 + 2] = at.z + r() * spread;
            this.vel[k * 3] = (push?.x ?? 0) + r() * 0.7;
            this.vel[k * 3 + 1] = (push?.y ?? 0) + r() * 0.5;
            this.vel[k * 3 + 2] = (push?.z ?? 0) + r() * 0.7;
            this.size[k] = size * (0.35 + Math.random() ** 2 * 1.2);
            this.life[k] = 2.5 + Math.random() * 3.5;
        }
    }

    update(dt: number, t: number): void {
        const drag = Math.exp(-dt * 1.6);
        for (let k = 0; k < BUBBLES; k++) {
            if (this.life[k]! <= 0) continue;
            this.life[k]! -= dt;
            const rise = 1.6 + this.size[k]! * 7;
            this.vel[k * 3]! *= drag;
            this.vel[k * 3 + 2]! *= drag;
            this.vel[k * 3 + 1] = this.vel[k * 3 + 1]! * drag + rise * (1 - drag);
            this.pos[k * 3]! += (this.vel[k * 3]! + Math.sin(t * 5 + k) * 0.35) * dt;
            this.pos[k * 3 + 1]! += this.vel[k * 3 + 1]! * dt;
            this.pos[k * 3 + 2]! += (this.vel[k * 3 + 2]! + Math.cos(t * 4.3 + k) * 0.35) * dt;
            if (this.life[k]! <= 0 || this.pos[k * 3 + 1]! > -0.15) {
                this.life[k] = 0;
                this.size[k] = 0;
            }
        }
        const g = this.points.geometry;
        g.attributes.position!.needsUpdate = true;
        g.attributes.size!.needsUpdate = true;
    }
}

const VENTS = 6;
const PUFFS = 90;

/** Mineral smoke from the nearest hydrothermal chimneys. */
export class VentSmoke {
    readonly points: THREE.Points;
    private readonly uniforms = {
        uTime: shared.uTime,
        uWater: shared.uWater,
        uWaterDensity: shared.uWaterDensity,
        uLampPos: shared.uLampPos,
        uLampDir: shared.uLampDir,
        uLamp: shared.uLamp,
        uVents: { value: Array.from({ length: VENTS }, () => new THREE.Vector4()) },
        uScale: { value: 1 },
    };

    constructor() {
        const n = VENTS * PUFFS;
        const g = new THREE.BufferGeometry();
        const seed = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
            seed[i * 4] = i % VENTS;
            seed[i * 4 + 1] = Math.floor(i / VENTS) / PUFFS;
            seed[i * 4 + 2] = Math.random();
            seed[i * 4 + 3] = Math.random();
        }
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
        const mat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false,
            uniforms: this.uniforms,
            vertexShader: /* glsl */ `
                attribute vec4 seed;
                uniform float uTime, uScale, uWaterDensity, uLamp;
                uniform vec3 uLampPos, uLampDir;
                uniform vec4 uVents[${VENTS}];
                varying float vA;
                varying vec3 vC;
                void main() {
                    vec4 v = uVents[int(seed.x + 0.5)];
                    float t = fract(seed.y + uTime * 0.075);
                    float a = seed.z * 6.283 + t * 4.0;
                    float r = 0.12 + t * 2.6;
                    vec3 p = v.xyz + vec3(cos(a) * r * seed.w + sin(uTime * 0.3 + t * 5.0) * t * 1.6, t * 17.0, sin(a) * r * seed.w + t * t * 2.4);
                    vec4 mv = viewMatrix * vec4(p, 1.0);
                    float d = length(mv.xyz);
                    vec3 toP = p - uLampPos;
                    float along = length(toP);
                    float lamp = uLamp * smoothstep(0.86, 0.95, dot(toP / along, uLampDir)) / (1.0 + along * 0.05);
                    vC = vec3(0.012, 0.011, 0.012) + vec3(0.17, 0.16, 0.15) * lamp + vec3(0.9, 0.22, 0.04) * exp(-t * 26.0) * 0.8;
                    vA = v.w * smoothstep(0.0, 0.03, t) * pow(1.0 - t, 1.3) * 0.5 * exp(-uWaterDensity * d * 0.8);
                    gl_PointSize = clamp((0.7 + t * 5.0) * uScale / max(d, 0.5), 0.0, 260.0);
                    gl_Position = projectionMatrix * mv;
                }`,
            fragmentShader: /* glsl */ `
                varying float vA;
                varying vec3 vC;
                ${SOFT_DOT}
                void main() {
                    float a = softDot() * vA;
                    if (a < 0.004) discard;
                    gl_FragColor = vec4(vC, a);
                }`,
        });
        this.points = new THREE.Points(g, mat);
        this.points.frustumCulled = false;
        this.points.renderOrder = 3;
    }

    set(vents: readonly THREE.Vector3[], scale: number): void {
        this.uniforms.uVents.value.forEach((v, i) => {
            const p = vents[i];
            if (p) v.set(p.x, p.y, p.z, 1);
            else v.w = 0;
        });
        this.uniforms.uScale.value = scale;
        this.points.visible = vents.length > 0;
    }
}
