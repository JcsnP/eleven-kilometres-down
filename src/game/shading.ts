import * as THREE from 'three';

/** Uniform objects shared by reference between every custom material. */
export const shared = {
    uTime: { value: 0 },
    /** xyz = where the sonar ping started, w = current radius. */
    uPing: { value: new THREE.Vector4(0, 0, 0, -100) },
    uPingStrength: { value: 0 },
    uCaustics: { value: 0 },
    uRim: { value: new THREE.Color(0, 0, 0) },
    uWater: { value: new THREE.Color(0x0f7f9c) },
    uWaterDensity: { value: 0.012 },
    uUnderwater: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.45, 0.62, 0.64).normalize() },
    uLampPos: { value: new THREE.Vector3() },
    uLampDir: { value: new THREE.Vector3(0, 0, 1) },
    uLamp: { value: 0 },
};

/** Water looks brighter towards the surface and darker towards the bottom. */
export const WATER_GLSL = /* glsl */ `
    vec3 waterTint(vec3 base, float y) {
        float up = max(y, 0.0);
        float dn = max(-y, 0.0);
        return base * (1.0 + 0.35 * up + 1.5 * up * up) * (1.0 - 0.62 * dn);
    }
    vec3 waterTransmission(float density, float dist) {
        // Red goes first, blue lasts longest.
        return exp(-density * dist * vec3(1.3, 1.0, 0.86));
    }
`;

export const NOISE_GLSL = /* glsl */ `
    float hash31(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.x + p.y) * p.z);
    }
    float vnoise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
            mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x),
                mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x),
                mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y),
            f.z);
    }
`;

let patched = false;

/**
 * Replaces three's fog with underwater light absorption for every built-in material.
 * Above water the scene uses a tiny fog density; that is how the shader tells air from sea.
 */
export function patchFog(): void {
    if (patched) return;
    patched = true;
    const chunk = THREE.ShaderChunk as Record<string, string>;
    chunk.fog_pars_vertex = /* glsl */ `
        #ifdef USE_FOG
            varying float vFogDepth;
            varying vec3 vFogDir;
        #endif
    `;
    chunk.fog_vertex = /* glsl */ `
        #ifdef USE_FOG
            vFogDepth = length(mvPosition.xyz);
            vFogDir = mvPosition.xyz * mat3(viewMatrix);
        #endif
    `;
    chunk.fog_pars_fragment = /* glsl */ `
        #ifdef USE_FOG
            uniform vec3 fogColor;
            uniform float fogDensity;
            varying float vFogDepth;
            varying vec3 vFogDir;
            ${WATER_GLSL}
        #endif
    `;
    chunk.fog_fragment = /* glsl */ `
        #ifdef USE_FOG
            float sea = step(0.004, fogDensity);
            vec3 tr = mix(vec3(exp(-fogDensity * vFogDepth)), waterTransmission(fogDensity, vFogDepth), sea);
            vec3 veil = mix(fogColor, waterTint(fogColor, normalize(vFogDir).y), sea);
            gl_FragColor.rgb = clamp(gl_FragColor.rgb * tr + veil * (1.0 - tr), 0.0, 60.0);
        #endif
    `;
}

const FX_PARS = /* glsl */ `
    uniform float uTime;
    uniform vec4 uPing;
    uniform float uPingStrength;
    uniform float uCaustics;
    uniform vec3 uLampPos;
    uniform float uLamp;
    varying vec3 vWPos;
    /** Wide, soft spill from the lamps. Not a real light, so it never overexposes the hull. */
    vec3 floodLight(vec3 p, vec3 n) {
        vec3 l = uLampPos - p;
        float d = length(l);
        float facing = 0.3 + 0.7 * max(dot(n, l / max(d, 0.01)), 0.0);
        return vec3(1.0, 0.95, 0.86) * uLamp * facing * 0.85 * exp(-d * 0.02) / (1.0 + d * 0.012);
    }
    vec3 pingLight(vec3 p) {
        float d = distance(p, uPing.xyz) - uPing.w;
        // min() matters: far from the last ping exp() would overflow, and infinity * 0 is NaN.
        float ring = exp(-d * d * 0.35) + 0.22 * step(d, 0.0) * exp(min(d, 0.0) * 0.09);
        return vec3(0.12, 0.85, 1.0) * ring * uPingStrength;
    }
    float caustics(vec3 p) {
        vec2 q = p.xz * 0.33 + p.y * 0.12;
        vec2 i = q;
        float c = 1.0;
        for (int n = 0; n < 4; n++) {
            float t = uTime * 0.7 * (1.0 - 3.2 / float(n + 1));
            i = q + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
            c += 1.0 / length(vec2(q.x / (sin(i.x + t) * 190.0), q.y / (cos(i.y + t) * 190.0)) + 1e-4);
        }
        c = clamp(1.17 - pow(c / 4.0, 1.4) * 0.02, 0.0, 1.0);
        return pow(1.0 - c, 2.0);
    }
`;

const WORLD_POS = /* glsl */ `
    #include <project_vertex>
    {
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
        #endif
        vWPos = (modelMatrix * wp).xyz;
    }
`;

function bindShared(shader: THREE.WebGLProgramParametersWithUniforms): void {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uPing = shared.uPing;
    shader.uniforms.uPingStrength = shared.uPingStrength;
    shader.uniforms.uCaustics = shared.uCaustics;
    shader.uniforms.uRim = shared.uRim;
    shader.uniforms.uLampPos = shared.uLampPos;
    shader.uniforms.uLamp = shared.uLamp;
}

export function terrainMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0,
        envMapIntensity: 0.5,
    });
    mat.onBeforeCompile = (shader) => {
        bindShared(shader);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
            .replace('#include <project_vertex>', WORLD_POS);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${FX_PARS}\n${NOISE_GLSL}`)
            .replace(
                '#include <color_fragment>',
                /* glsl */ `
                #include <color_fragment>
                float rockA = vnoise(vWPos * 0.42);
                float rockB = vnoise(vWPos * vec3(1.7, 2.6, 1.7));
                float near = 1.0 - smoothstep(18.0, 60.0, length(vViewPosition));
                float rockC = near > 0.0 ? vnoise(vWPos * 6.5) : 0.5;
                float rockH = rockA * 0.9 + rockB * 0.38 + (rockC - 0.5) * 0.12 * near;
                diffuseColor.rgb *= 0.52 + 0.5 * rockA + 0.3 * rockB + 0.35 * (rockC - 0.5) * near;
                `,
            )
            .replace(
                '#include <normal_fragment_maps>',
                /* glsl */ `
                #include <normal_fragment_maps>
                {
                    // Bump from the same noise that colours the rock.
                    vec3 px = dFdx(vViewPosition);
                    vec3 py = dFdy(vViewPosition);
                    vec3 r1 = cross(py, normal);
                    vec3 r2 = cross(normal, px);
                    float det = dot(px, r1);
                    vec3 g = sign(det) * (dFdx(rockH) * r1 + dFdy(rockH) * r2);
                    float fadeBump = 1.0 - smoothstep(25.0, 95.0, length(vViewPosition));
                    normal = normalize(max(abs(det), 1e-6) * normal + g * 0.85 * fadeBump);
                }
                `,
            )
            .replace(
                '#include <emissivemap_fragment>',
                /* glsl */ `
                #include <emissivemap_fragment>
                vec3 wn = inverseTransformDirection(normal, viewMatrix);
                totalEmissiveRadiance += pingLight(vWPos) * (0.35 + 0.65 * rockA);
                totalEmissiveRadiance += diffuseColor.rgb * floodLight(vWPos, wn);
                if (uCaustics > 0.002) {
                    totalEmissiveRadiance += diffuseColor.rgb * vec3(0.8, 1.0, 0.9)
                        * caustics(vWPos) * uCaustics * smoothstep(-0.1, 0.8, wn.y);
                }
                `,
            );
    };
    mat.customProgramCacheKey = () => 'terrain';
    return mat;
}

export interface LivingOptions {
    /** Animation cycles, radians per second. */
    speed: number;
    /** Spatial frequency of the travelling wave through the body. */
    wave: number;
    phase?: number;
    glow?: number;
    roughness?: number;
    metalness?: number;
    /** See-through, brighter at the edges: jellies and sea cucumbers. */
    jelly?: boolean;
    opacity?: number;
    /** Glow strength pulses over time. */
    flicker?: number;
}

export interface LivingMaterial extends THREE.MeshStandardMaterial {
    living: {
        uSpeedPhase: { value: number };
        uGlow: { value: number };
    };
}

/**
 * Material for everything alive. Geometry carries an `anim` vec4:
 * x = sideways sway, y = vertical flap, z = radial pulse, w = bioluminescence.
 */
export function livingMaterial(o: LivingOptions): LivingMaterial {
    const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        roughness: o.roughness ?? 0.5,
        metalness: o.metalness ?? 0,
        transparent: o.jelly ?? false,
        depthWrite: !(o.jelly ?? false),
        opacity: o.opacity ?? 1,
    }) as LivingMaterial;
    const own = {
        uSpeedPhase: { value: o.phase ?? 0 },
        uGlow: { value: o.glow ?? 1 },
        uWave: { value: o.wave },
        uFlicker: { value: o.flicker ?? 0 },
    };
    mat.living = own;
    mat.onBeforeCompile = (shader) => {
        bindShared(shader);
        Object.assign(shader.uniforms, own);
        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                /* glsl */ `
                #include <common>
                attribute vec4 anim;
                uniform float uSpeedPhase;
                uniform float uWave;
                varying vec3 vWPos;
                varying float vGlow;
                varying float vPhase;
                `,
            )
            .replace(
                '#include <begin_vertex>',
                /* glsl */ `
                #include <begin_vertex>
                float ph = uSpeedPhase;
                #ifdef USE_INSTANCING
                    ph += float(gl_InstanceID) * 2.399;
                #endif
                vPhase = ph;
                vGlow = anim.w;
                transformed.x += anim.x * sin(ph + (position.z + position.y * 0.45) * uWave);
                transformed.y += anim.y * sin(ph + position.z * uWave * 0.6 - abs(position.x) * uWave * 0.55);
                transformed.xz *= 1.0 + anim.z * sin(ph + position.y * uWave);
                `,
            )
            .replace('#include <project_vertex>', WORLD_POS);
        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                `#include <common>\n${FX_PARS}
                uniform vec3 uRim;
                uniform float uGlow;
                uniform float uFlicker;
                varying float vGlow;
                varying float vPhase;`,
            )
            .replace(
                '#include <emissivemap_fragment>',
                /* glsl */ `
                #include <emissivemap_fragment>
                float ndv = abs(dot(normalize(vViewPosition), normal));
                float edge = pow(1.0 - ndv, 3.0);
                float beat = 1.0 - uFlicker * (0.5 + 0.5 * sin(vPhase * 1.7 + vWPos.y * 0.6));
                totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlow * beat;
                vec3 wn = inverseTransformDirection(normal, viewMatrix);
                totalEmissiveRadiance += uRim * edge + pingLight(vWPos) * 0.8;
                totalEmissiveRadiance += diffuseColor.rgb * floodLight(vWPos, wn);
                if (uCaustics > 0.002) {
                    totalEmissiveRadiance += diffuseColor.rgb * caustics(vWPos) * uCaustics * 0.8
                        * smoothstep(0.0, 0.8, wn.y);
                }
                ${
                    o.jelly
                        ? 'diffuseColor.a = clamp(diffuseColor.a * (0.35 + 1.1 * pow(1.0 - ndv, 1.5)) + vGlow * 0.5, 0.0, 1.0);\ntotalEmissiveRadiance += diffuseColor.rgb * edge * 0.25;'
                        : ''
                }
                `,
            );
    };
    mat.customProgramCacheKey = () => (o.jelly ? 'living-jelly' : 'living');
    return mat;
}

/** Adds sonar and caustic light to an ordinary material (used on the submarine). */
export function withWaterLight<T extends THREE.MeshStandardMaterial>(mat: T): T {
    mat.onBeforeCompile = (shader) => {
        bindShared(shader);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
            .replace('#include <project_vertex>', WORLD_POS);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${FX_PARS}\nuniform vec3 uRim;`)
            .replace(
                '#include <emissivemap_fragment>',
                /* glsl */ `
                #include <emissivemap_fragment>
                float ndv = abs(dot(normalize(vViewPosition), normal));
                totalEmissiveRadiance += uRim * pow(1.0 - ndv, 3.0);
                if (uCaustics > 0.002) {
                    vec3 wn = inverseTransformDirection(normal, viewMatrix);
                    totalEmissiveRadiance += diffuseColor.rgb * caustics(vWPos) * uCaustics * 0.5
                        * smoothstep(0.0, 0.8, wn.y);
                }
                `,
            );
    };
    mat.customProgramCacheKey = () => 'water-light';
    return mat;
}
