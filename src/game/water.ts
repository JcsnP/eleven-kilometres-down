import * as THREE from 'three';
import { NOISE_GLSL, shared, WATER_GLSL } from './shading';

/** [direction x, direction z, amplitude, wavelength, speed] */
const WAVES = [
    [0.8, 0.6, 0.42, 34, 5.2],
    [-0.35, 0.94, 0.26, 21, 4.4],
    [0.98, -0.2, 0.14, 11, 3.4],
    [0.2, -0.98, 0.09, 6.5, 2.7],
    [-0.7, -0.71, 0.05, 3.9, 2.2],
] as const;

export function waveHeight(x: number, z: number, t: number): number {
    let y = 0;
    for (const [dx, dz, a, l, s] of WAVES) {
        const k = (Math.PI * 2) / l;
        y += a * Math.sin(k * (dx * x + dz * z - s * t));
    }
    return y;
}

const f = (n: number) => n.toFixed(5);
const WAVE_GLSL = /* glsl */ `
    vec3 waves(vec2 p, float t) {
        vec3 r = vec3(0.0);
        float a;
        ${WAVES.map(([dx, dz, a, l, s]) => {
            const k = (Math.PI * 2) / l;
            return `a = ${f(k)} * (${f(dx)} * p.x + ${f(dz)} * p.y - ${f(s)} * t);
            r += vec3(${f(a)} * sin(a), ${f(a * k * dx)} * cos(a), ${f(a * k * dz)} * cos(a));`;
        }).join('\n')}
        return r;
    }
`;

const SKY_GLSL = /* glsl */ `
    float cloudFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 5; i++) {
            v += a * vnoise(vec3(p, 1.7));
            p = p * 2.03 + 7.1;
            a *= 0.5;
        }
        return v;
    }
    vec3 skyColor(vec3 d, vec3 sun, float detail) {
        float h = max(d.y, 0.0);
        vec3 c = mix(vec3(0.72, 0.86, 0.90), vec3(0.10, 0.34, 0.68), pow(h, 0.55));
        float s = max(dot(d, sun), 0.0);
        c += vec3(1.0, 0.82, 0.55) * (pow(s, 6.0) * 0.16 + pow(s, 90.0) * 0.55);
        if (detail > 0.5 && d.y > 0.01) {
            vec2 p = d.xz / (d.y + 0.12) * 1.15 + vec2(uTime * 0.004, 0.0);
            float n = cloudFbm(p * 1.4);
            float cover = smoothstep(0.47, 0.78, n);
            float lit = clamp(1.02 + 1.3 * (n - cloudFbm(p * 1.4 + sun.xz * 0.12)), 0.78, 1.3);
            c = mix(c, vec3(1.0, 0.985, 0.96) * lit, cover * smoothstep(0.01, 0.2, d.y) * 0.92);
        }
        c += vec3(1.0, 0.93, 0.78) * smoothstep(0.9994, 0.9998, s) * 24.0;
        return c;
    }
`;

/** Linear colour of the air right at the horizon; also the above-water fog colour. */
export const HORIZON = new THREE.Color(0.72, 0.86, 0.9);

/** Sky above the surface, open water below it. One dome follows the camera. */
export class Backdrop {
    readonly mesh: THREE.Mesh;
    readonly uniforms = {
        uTime: shared.uTime,
        uWater: shared.uWater,
        uUnderwater: shared.uUnderwater,
        uSunDir: shared.uSunDir,
        uSun: { value: 1 },
    };

    constructor() {
        const mat = new THREE.ShaderMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            depthTest: false,
            uniforms: this.uniforms,
            vertexShader: /* glsl */ `
                varying vec3 vDir;
                void main() {
                    vDir = position;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }`,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                uniform vec3 uWater;
                uniform float uUnderwater;
                uniform vec3 uSunDir;
                uniform float uSun;
                varying vec3 vDir;
                ${NOISE_GLSL}
                ${WATER_GLSL}
                ${SKY_GLSL}
                void main() {
                    vec3 d = normalize(vDir);
                    vec3 c;
                    if (uUnderwater > 0.5) {
                        c = waterTint(uWater, d.y);
                        float s = max(dot(d, normalize(uSunDir + vec3(0.0, 0.7, 0.0))), 0.0);
                        c += uWater * (pow(s, 5.0) * 1.6 + pow(s, 40.0) * 2.0) * uSun;
                    } else {
                        c = skyColor(d, uSunDir, 1.0);
                    }
                    gl_FragColor = vec4(c, 1.0);
                }`,
        });
        this.mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), mat);
        this.mesh.renderOrder = -10;
        this.mesh.frustumCulled = false;
    }
}

/** The sea surface, seen from either side. */
export class SeaSurface {
    readonly mesh: THREE.Mesh;
    private readonly uniforms = {
        uTime: shared.uTime,
        uWater: shared.uWater,
        uWaterDensity: shared.uWaterDensity,
        uUnderwater: shared.uUnderwater,
        uSunDir: shared.uSunDir,
        uSub: { value: new THREE.Vector4(0, 0, 0, 0) },
        uSubHeading: { value: new THREE.Vector2(0, 1) },
    };

    constructor() {
        const geo = new THREE.PlaneGeometry(2, 2, 240, 240);
        geo.rotateX(-Math.PI / 2);
        const p = geo.attributes.position as THREE.BufferAttribute;
        // Pack vertices around the camera, stretch them towards the horizon.
        const warp = (v: number) => Math.sign(v) * (Math.abs(v) * 0.09 + Math.abs(v) ** 3.4 * 0.91) * 850;
        for (let i = 0; i < p.count; i++) p.setXYZ(i, warp(p.getX(i)), 0, warp(p.getZ(i)));
        const mat = new THREE.ShaderMaterial({
            side: THREE.DoubleSide,
            transparent: true,
            uniforms: this.uniforms,
            vertexShader: /* glsl */ `
                uniform float uTime;
                varying vec3 vW;
                ${WAVE_GLSL}
                void main() {
                    vec4 w = modelMatrix * vec4(position, 1.0);
                    float far = length(w.xz - cameraPosition.xz);
                    w.y += waves(w.xz, uTime).x * (1.0 - smoothstep(180.0, 500.0, far));
                    vW = w.xyz;
                    gl_Position = projectionMatrix * viewMatrix * w;
                }`,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                uniform vec3 uWater;
                uniform float uWaterDensity;
                uniform float uUnderwater;
                uniform vec3 uSunDir;
                uniform vec4 uSub;
                uniform vec2 uSubHeading;
                varying vec3 vW;
                ${NOISE_GLSL}
                ${WATER_GLSL}
                ${WAVE_GLSL}
                ${SKY_GLSL}
                float ripple(vec2 p) {
                    return vnoise(vec3(p * 0.9 + uTime * 0.35, uTime * 0.5))
                         + 0.5 * vnoise(vec3(p * 2.3 - uTime * 0.5, uTime * 0.7));
                }
                void main() {
                    vec3 toCam = cameraPosition - vW;
                    float dist = length(toCam);
                    vec3 V = toCam / dist;
                    vec3 w = waves(vW.xz, uTime);
                    float calm = 1.0 - smoothstep(40.0, 420.0, dist) * 0.8;
                    float e = 0.12;
                    float r0 = ripple(vW.xz);
                    vec2 rg = vec2(ripple(vW.xz + vec2(e, 0.0)) - r0, ripple(vW.xz + vec2(0.0, e)) - r0) / e;
                    vec3 N = normalize(vec3(-(w.y + rg.x * 0.13) * calm, 1.0, -(w.z + rg.y * 0.13) * calm));
                    vec3 col;
                    float alpha = 1.0;
                    if (uUnderwater < 0.5) {
                        float ndv = max(dot(N, V), 0.02);
                        float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
                        vec3 R = reflect(-V, N);
                        R.y = abs(R.y);
                        vec3 refl = skyColor(R, uSunDir, 0.0);
                        vec3 deep = vec3(0.004, 0.075, 0.115);
                        vec3 crest = vec3(0.02, 0.36, 0.38);
                        float sss = clamp(0.32 + w.x * 0.5, 0.0, 1.0) * (0.45 + 0.55 * pow(max(dot(-V, uSunDir), 0.0), 2.0));
                        col = mix(mix(deep, crest, sss * 0.85), refl, fres);
                        float spec = pow(max(dot(R, uSunDir), 0.0), 700.0);
                        col += vec3(1.0, 0.92, 0.74) * spec * mix(1.6, 6.0, smoothstep(8.0, 60.0, dist));
                        // Foam where the hull sits in the water
                        vec2 q = vW.xz - uSub.xz;
                        vec2 local = vec2(dot(q, vec2(-uSubHeading.y, uSubHeading.x)), dot(q, uSubHeading));
                        float ring = length(local / vec2(2.0, 3.9));
                        float fo = smoothstep(1.5, 0.95, ring) * uSub.w;
                        float foamN = vnoise(vec3(vW.xz * 2.4, uTime * 0.9)) * 0.6 + vnoise(vec3(vW.xz * 6.5, uTime * 1.3)) * 0.4;
                        float caps = smoothstep(0.62, 0.95, w.x) * 0.55;
                        float foam = smoothstep(0.42, 0.72, foamN + fo * 0.42 + caps * 0.3 - 0.22) * max(fo, caps);
                        col = mix(col, vec3(0.92, 0.97, 0.97), foam * 0.85);
                        float haze = smoothstep(140.0, 780.0, dist);
                        col = mix(col, vec3(0.72, 0.86, 0.90), haze);
                        alpha = mix(0.95, 1.0, max(fres, haze));
                    } else {
                        vec3 I = -V;
                        vec3 T = refract(I, -N, 1.33);
                        float cosI = max(dot(I, N), 0.0);
                        vec3 mirror = waterTint(uWater, -abs(I.y)) * 1.15;
                        if (dot(T, T) > 0.0) {
                            float fres = 0.03 + 0.97 * pow(1.0 - clamp((cosI - 0.66) / 0.34, 0.0, 1.0), 4.0);
                            col = mix(skyColor(normalize(T), uSunDir, 0.0) * 1.35, mirror, fres);
                        } else {
                            col = mirror;
                        }
                        vec3 tr = waterTransmission(uWaterDensity, dist);
                        col = col * tr + waterTint(uWater, I.y) * (1.0 - tr);
                    }
                    gl_FragColor = vec4(col, alpha);
                }`,
        });
        this.mesh = new THREE.Mesh(geo, mat);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 2;
    }

    update(camera: THREE.Vector3, sub: THREE.Vector3, heading: number): void {
        this.mesh.position.set(camera.x, 0, camera.z);
        const awash = THREE.MathUtils.clamp(1 - (Math.abs(sub.y) - 0.8) / 1.6, 0, 1);
        this.uniforms.uSub.value.set(sub.x, sub.y, sub.z, awash);
        this.uniforms.uSubHeading.value.set(Math.sin(heading), Math.cos(heading));
        this.mesh.visible = camera.y > -260;
    }
}

/** Shafts of sunlight that wrap endlessly around the camera. */
export class SunShafts {
    readonly mesh: THREE.InstancedMesh;
    private readonly uniforms = {
        uTime: shared.uTime,
        uSunDir: shared.uSunDir,
        uPower: { value: 0 },
    };

    constructor(count = 26) {
        const g = new THREE.PlaneGeometry(1, 1, 1, 8);
        g.translate(0, -0.5, 0);
        const seeds = new Float32Array(count * 4);
        for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
        g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
        const mat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
            uniforms: this.uniforms,
            vertexShader: /* glsl */ `
                attribute vec4 seed;
                uniform vec3 uSunDir;
                uniform float uTime;
                varying vec2 vUv2;
                varying float vK;
                void main() {
                    const float BOX = 130.0;
                    vec2 c = mod(seed.xy * BOX - cameraPosition.xz, BOX) - BOX * 0.5;
                    float edge = 1.0 - smoothstep(BOX * 0.3, BOX * 0.5, length(c));
                    float len = 75.0 + seed.z * 45.0;
                    float width = 1.6 + seed.w * 5.5;
                    vec3 axis = normalize(uSunDir + vec3(0.0, 1.1, 0.0));
                    vec3 top = vec3(cameraPosition.x + c.x, min(0.0, cameraPosition.y + 42.0), cameraPosition.z + c.y);
                    vec3 side = normalize(cross(axis, normalize(top - cameraPosition + vec3(0.001))));
                    vec3 p = top + axis * position.y * len + side * position.x * width * (1.0 - position.y * 0.6);
                    vUv2 = vec2(uv.x, -position.y);
                    vK = edge * (0.45 + 0.55 * sin(uTime * (0.25 + seed.z * 0.4) + seed.x * 40.0));
                    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
                }`,
            fragmentShader: /* glsl */ `
                uniform float uPower;
                varying vec2 vUv2;
                varying float vK;
                void main() {
                    float x = sin(vUv2.x * 3.14159);
                    float a = x * x * smoothstep(0.0, 0.12, vUv2.y) * pow(clamp(1.0 - vUv2.y, 0.0, 1.0), 1.5) * max(vK, 0.0) * uPower;
                    gl_FragColor = vec4(vec3(0.55, 0.95, 0.88) * a, 1.0);
                }`,
        });
        this.mesh = new THREE.InstancedMesh(g, mat, count);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 5;
    }

    set power(v: number) {
        this.uniforms.uPower.value = v;
        this.mesh.visible = v > 0.003;
    }
}
