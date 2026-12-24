import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { shared, withWaterLight } from './shading';

const HULL_R = 1.45;
const HULL_BACK = -3.55;
const HULL_FRONT = 1.52;
const DOME_Z = 1.42;
const DOME_R = 1.46;

const YELLOW = '#ffb90f';
const INK = '#0d2c3a';
const FOAM = '#f3f1e6';

/** Pilot's eye position, in submarine space. */
export const EYE = new THREE.Vector3(0, 0.4, 1.0);

/** Even spacing along the outline, so painted-on artwork does not stretch. */
function outline(points: THREE.Vector2[], n: number): THREE.Vector2[] {
    return new THREE.SplineCurve(points).getSpacedPoints(n);
}

function hullOutline(): THREE.Vector2[] {
    return outline(
        [
            [0.2, HULL_BACK],
            [0.42, -3.42],
            [0.74, -2.95],
            [1.08, -2.3],
            [1.32, -1.5],
            [1.43, -0.6],
            [HULL_R, 0.3],
            [HULL_R, 1.1],
            [HULL_R, HULL_FRONT],
        ].map(([r, z]) => new THREE.Vector2(r!, z!)),
        72,
    );
}

/** Painted hull: colour, bump (seams and rivets) and roughness (wear). */
function hullTextures(aniso: number) {
    const W = 2048;
    const H = 1152;
    const make = () => {
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        return [c, c.getContext('2d')!] as const;
    };
    const [colorC, g] = make();
    const [bumpC, b] = make();
    const [roughC, r] = make();

    // u: 0 and 1 = keel, 0.25 = port side, 0.5 = top, 0.75 = starboard side.
    g.fillStyle = YELLOW;
    g.fillRect(0, 0, W, H);
    const belly = (x0: number, x1: number) => {
        g.fillStyle = FOAM;
        g.fillRect(x0 * W, 0, (x1 - x0) * W, H);
    };
    belly(0, 0.125);
    belly(0.875, 1);
    g.fillStyle = INK;
    g.fillRect(0.125 * W, 0, 13, H);
    g.fillRect(0.875 * W - 13, 0, 13, H);
    // Orange tail band
    g.fillStyle = '#ff5a36';
    g.fillRect(0, H * 0.84, W, H * 0.035);

    // Soft weathering
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) {
        const x = rnd() * W;
        const y = rnd() * H;
        const R = 30 + rnd() * 130;
        const grad = g.createRadialGradient(x, y, 0, x, y, R);
        grad.addColorStop(0, rnd() > 0.5 ? 'rgba(120,60,0,0.05)' : 'rgba(255,240,170,0.07)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(x - R, y - R, R * 2, R * 2);
    }

    b.fillStyle = '#808080';
    b.fillRect(0, 0, W, H);
    r.fillStyle = '#5a5a5a';
    r.fillRect(0, 0, W, H);
    for (let i = 0; i < 1400; i++) {
        r.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},${rnd() * 0.08})`;
        const w = rnd() * 90;
        r.fillRect(rnd() * W, rnd() * H, w, 1 + rnd() * 2);
    }

    const seam = (x: number, y: number, w: number, h: number) => {
        b.fillStyle = '#3a3a3a';
        b.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(70,35,0,0.38)';
        g.fillRect(x, y, w, h);
    };
    const rivet = (x: number, y: number) => {
        const grad = b.createRadialGradient(x, y, 0, x, y, 6);
        grad.addColorStop(0, '#f0f0f0');
        grad.addColorStop(0.7, '#d8d8d8');
        grad.addColorStop(1, '#808080');
        b.fillStyle = grad;
        b.beginPath();
        b.arc(x, y, 6, 0, 7);
        b.fill();
    };
    for (const y of [0.13, 0.36, 0.6, 0.815]) {
        seam(0, y * H, W, 3);
        for (let x = 12; x < W; x += 32) {
            rivet(x, y * H - 13);
            rivet(x, y * H + 16);
        }
    }
    for (const x of [0.19, 0.4, 0.6, 0.81]) {
        seam(x * W, 0, 3, H);
        for (let y = 12; y < H; y += 36) rivet(x * W + 14, y);
    }

    const label = (u: number, v: number, rot: number, text: string, font: string, color: string) => {
        g.save();
        g.translate(u * W, (1 - v) * H);
        g.rotate(rot);
        g.font = font;
        g.fillStyle = color;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, 0, 0);
        g.restore();
    };
    const DISPLAY = '"Bagel Fat One", sans-serif';
    for (const [name, small, rot] of [
        [0.366, 0.232, Math.PI / 2],
        [0.634, 0.768, -Math.PI / 2],
    ] as const) {
        label(name, 0.57, rot, 'Mango', `400 168px ${DISPLAY}`, INK);
        label(small, 0.57, rot, 'Deep research vessel 07', '700 25px B612, sans-serif', INK);
    }

    const tex = (c: HTMLCanvasElement, color: boolean) => {
        const t = new THREE.CanvasTexture(c);
        t.wrapS = THREE.RepeatWrapping;
        t.anisotropy = aniso;
        if (color) t.colorSpace = THREE.SRGBColorSpace;
        return t;
    };
    return { map: tex(colorC, true), bump: tex(bumpC, false), rough: tex(roughC, false) };
}

/** Collects static parts per material and merges them, so detail stays cheap to draw. */
class Kit {
    private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

    add(
        mat: THREE.Material,
        geo: THREE.BufferGeometry,
        pos: readonly [number, number, number] = [0, 0, 0],
        rot: readonly [number, number, number] = [0, 0, 0],
        scale: number | readonly [number, number, number] = 1,
    ): this {
        const m = new THREE.Matrix4().compose(
            new THREE.Vector3(...pos),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
            typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale),
        );
        const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
        if (m.determinant() < 0) {
            // Mirrored parts need their triangles turned back to face outwards.
            for (const a of Object.values(g.attributes) as THREE.BufferAttribute[])
                for (let i = 0; i < a.count; i += 3)
                    for (let c = 0; c < a.itemSize; c++) {
                        const v = a.getComponent(i + 1, c);
                        a.setComponent(i + 1, c, a.getComponent(i + 2, c));
                        a.setComponent(i + 2, c, v);
                    }
        }
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
        const list = this.parts.get(mat) ?? [];
        list.push(g);
        this.parts.set(mat, list);
        return this;
    }

    build(): THREE.Group {
        const group = new THREE.Group();
        for (const [mat, list] of this.parts) group.add(new THREE.Mesh(mergeGeometries(list), mat));
        return group;
    }
}

const cyl = (r0: number, r1: number, h: number, n = 32, open = false) => new THREE.CylinderGeometry(r0, r1, h, n, 1, open);
const box = (x: number, y: number, z: number, r = 0.04) => new RoundedBoxGeometry(x, y, z, 5, Math.min(r, x / 2.01, y / 2.01, z / 2.01));
const torus = (R: number, r: number, arc = Math.PI * 2) => new THREE.TorusGeometry(R, r, 18, 72, arc);
const ball = (r: number) => new THREE.SphereGeometry(r, 32, 24);
const pipe = (pts: Array<readonly [number, number, number]>, r: number, seg = 40) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 12);

function propeller(blades: number, radius: number, hub: number, metal: THREE.Material, brass: THREE.Material): THREE.Group {
    const kit = new Kit();
    kit.add(brass, new THREE.SphereGeometry(hub, 28, 20), [0, 0, 0], [0, 0, 0], [1, 1, 1.7]);
    const blade = new THREE.PlaneGeometry(1, 1, 10, 22);
    const p = blade.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
        const t = p.getY(i) + 0.5;
        const c = p.getX(i);
        const width = radius * (0.2 + 0.46 * Math.sin(Math.min(1, t * 0.8 + 0.18) * Math.PI));
        const twist = 1.05 - t * 0.62;
        const skew = t * t * 0.22 * radius;
        const x = c * width + skew;
        p.setXYZ(i, x * Math.cos(twist), hub * 0.7 + t * (radius - hub * 0.7), x * Math.sin(twist) - c * c * 0.05);
    }
    blade.computeVertexNormals();
    for (let i = 0; i < blades; i++) kit.add(metal, blade, [0, 0, 0], [0, 0, (i / blades) * Math.PI * 2]);
    return kit.build();
}

export interface SubmarineState {
    /** -1..1 forward thrust. */
    thrust: number;
    strafe: number;
    lift: number;
    lights: number;
    /** 0 = pitch dark water, 1 = daylight. */
    daylight: number;
}

/** The research submarine Mango, its pilot, lamps and moving parts. */
export class Submarine {
    readonly group = new THREE.Group();
    readonly spots: THREE.SpotLight[] = [];
    /** Everything that should disappear when looking out from the pilot's seat. */
    private readonly outsideOnly = new THREE.Group();
    private readonly pilot = new THREE.Group();
    private readonly pilotHead = new THREE.Group();
    private readonly mainProp: THREE.Group;
    private readonly sideProps: THREE.Group[] = [];
    private readonly rudder = new THREE.Group();
    private readonly arms: Array<{ upper: THREE.Group; fore: THREE.Group; side: number }> = [];
    private readonly lens: THREE.MeshStandardMaterial;
    private readonly beacon: THREE.MeshStandardMaterial;
    private readonly cabin: THREE.PointLight;
    private readonly fill: THREE.PointLight;
    private readonly beamMat: THREE.ShaderMaterial;
    private readonly beams = new THREE.Group();
    private readonly screen: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture };

    constructor(renderer: THREE.WebGLRenderer) {
        const tex = hullTextures(renderer.capabilities.getMaxAnisotropy());
        const paint = withWaterLight(
            new THREE.MeshPhysicalMaterial({
                map: tex.map, bumpMap: tex.bump, bumpScale: 1.6, roughnessMap: tex.rough, roughness: 0.95,
                clearcoat: 0.9, clearcoatRoughness: 0.14,
            }),
        );
        const yellow = withWaterLight(new THREE.MeshPhysicalMaterial({ color: YELLOW, roughness: 0.36, clearcoat: 0.9, clearcoatRoughness: 0.14 }));
        const orange = withWaterLight(new THREE.MeshPhysicalMaterial({ color: '#ff5a36', roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.2, side: THREE.DoubleSide }));
        const white = withWaterLight(new THREE.MeshPhysicalMaterial({ color: FOAM, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2 }));
        const steel = withWaterLight(new THREE.MeshStandardMaterial({ color: '#aeb9bd', roughness: 0.26, metalness: 0.95, side: THREE.DoubleSide }));
        const dark = withWaterLight(new THREE.MeshStandardMaterial({ color: '#20292d', roughness: 0.55, metalness: 0.45 }));
        const rubber = withWaterLight(new THREE.MeshStandardMaterial({ color: '#12181a', roughness: 0.85 }));
        const brass = withWaterLight(new THREE.MeshStandardMaterial({ color: '#d9a441', roughness: 0.42, metalness: 1, side: THREE.DoubleSide }));
        const bronze = withWaterLight(new THREE.MeshStandardMaterial({ color: '#c98f3a', roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide }));
        const warmGlass = new THREE.MeshStandardMaterial({ color: '#2a1c08', emissive: '#ffbe62', emissiveIntensity: 1.1, roughness: 0.08 });
        this.lens = new THREE.MeshStandardMaterial({ color: '#dff2f5', emissive: '#e9fbff', emissiveIntensity: 0, roughness: 0.08 });
        this.beacon = new THREE.MeshStandardMaterial({ color: '#801505', emissive: '#ff3a1c', emissiveIntensity: 0, roughness: 0.2 });

        const kit = new Kit();
        this.buildHull(kit, { paint, yellow, orange, white, steel, dark, rubber, brass, warmGlass });
        this.group.add(this.outsideOnly);
        const body = kit.build();
        this.group.add(body);

        // Cabin shell seen through the glass
        const inside = new THREE.MeshStandardMaterial({ color: '#28505c', roughness: 0.8, side: THREE.BackSide });
        const shell = new THREE.Mesh(cyl(1.37, 1.37, 1.0, 48, true), inside);
        shell.rotation.x = Math.PI / 2;
        shell.position.z = 1.02;
        this.group.add(shell);

        this.group.add(this.buildDome(steel, yellow));
        this.screen = this.makeScreen();
        this.group.add(this.buildConsole(dark, steel, rubber, brass));
        this.buildPilot(dark, rubber);
        this.group.add(this.pilot);

        // Main propeller in its shroud
        this.mainProp = propeller(5, 0.84, 0.17, bronze, bronze);
        this.mainProp.position.z = -3.95;
        this.group.add(this.mainProp);
        for (const side of [-1, 1]) {
            const p = propeller(4, 0.33, 0.075, bronze, steel);
            p.position.set(side * 1.98, 0.12, -1.05);
            this.sideProps.push(p);
            this.group.add(p);
        }

        this.buildRudder(orange, steel);
        this.buildArms(yellow, steel, dark);

        // Lamps
        for (const x of [-0.62, 0.62]) {
            const s = new THREE.SpotLight('#fff3df', 0, 170, 0.62, 0.8, 1);
            s.position.set(x, 1.62, 3.2);
            s.target.position.set(x * 5, -4, 26);
            this.group.add(s, s.target);
            this.spots.push(s);
        }
        this.cabin = new THREE.PointLight('#ffc985', 2.2, 4.5, 1.6);
        this.cabin.position.set(0, 0.95, 1.35);
        this.fill = new THREE.PointLight('#ffe9c4', 0, 22, 1.2);
        this.fill.position.set(0, 6, -6.5);
        this.group.add(this.cabin, this.fill);

        this.beamMat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
            uniforms: { uPower: { value: 0 }, uTime: shared.uTime },
            vertexShader: /* glsl */ `
                varying float vT;
                varying vec3 vN;
                varying vec3 vV;
                varying vec3 vP;
                void main() {
                    vT = 1.0 - uv.y;
                    vN = normalize(normalMatrix * normal);
                    vec4 mv = modelViewMatrix * vec4(position, 1.0);
                    vV = normalize(-mv.xyz);
                    vP = position;
                    gl_Position = projectionMatrix * mv;
                }`,
            fragmentShader: /* glsl */ `
                uniform float uPower;
                uniform float uTime;
                varying float vT;
                varying vec3 vN;
                varying vec3 vV;
                varying vec3 vP;
                void main() {
                    float body = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
                    float fade = pow(clamp(1.0 - vT, 0.0, 1.0), 2.4) * smoothstep(0.0, 0.03, vT);
                    float drift = 0.85 + 0.15 * sin(vP.y * 0.8 + uTime * 0.6 + vP.x);
                    gl_FragColor = vec4(vec3(0.55, 0.85, 0.95) * body * fade * drift * uPower, 1.0);
                }`,
        });
        for (const x of [-0.62, 0.62]) {
            const g = new THREE.CylinderGeometry(0.13, 8.2, 30, 40, 1, true);
            g.translate(0, -15, 0);
            g.rotateX(-Math.PI / 2);
            const m = new THREE.Mesh(g, this.beamMat);
            m.position.set(x, 1.62, 1.55);
            m.lookAt(x * 5, -4, 26);
            m.renderOrder = 6;
            this.beams.add(m);
        }
        this.group.add(this.beams);
    }

    private buildHull(kit: Kit, m: Record<'paint' | 'yellow' | 'orange' | 'white' | 'steel' | 'dark' | 'rubber' | 'brass' | 'warmGlass', THREE.Material>): void {
        const hull = new THREE.LatheGeometry(hullOutline(), 112);
        hull.rotateX(Math.PI / 2);
        kit.add(m.paint, hull);
        kit.add(m.dark, new THREE.CircleGeometry(HULL_R - 0.05, 48), [0, 0, 0.52]);

        // Dome seat ring with bolts
        kit.add(m.steel, torus(HULL_R + 0.015, 0.085), [0, 0, HULL_FRONT]);
        kit.add(m.dark, torus(HULL_R + 0.03, 0.045), [0, 0, HULL_FRONT - 0.11]);
        for (let i = 0; i < 28; i++) {
            const a = (i / 28) * Math.PI * 2;
            kit.add(m.brass, cyl(0.026, 0.026, 0.05, 6), [Math.cos(a) * 1.475, Math.sin(a) * 1.475, HULL_FRONT + 0.085], [Math.PI / 2, 0, 0]);
        }

        // Portholes
        for (const side of [-1, 1])
            for (const [z, r] of [[0.28, 1.445], [-0.62, 1.425], [-1.5, 1.32]] as const) {
                const a = 0.24;
                const at = [side * Math.cos(a) * r, Math.sin(a) * r, z] as const;
                const tilt = new THREE.Euler().setFromQuaternion(
                    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(side * Math.cos(a), Math.sin(a), z < -1 ? -0.16 : 0).normalize()),
                );
                const e = [tilt.x, tilt.y, tilt.z] as const;
                kit.add(m.brass, torus(0.235, 0.052), at, e);
                kit.add(m.warmGlass, new THREE.SphereGeometry(0.225, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), at, e, [1, 1, 0.2]);
                for (let i = 0; i < 8; i++) {
                    const b = (i / 8) * Math.PI * 2;
                    const o = new THREE.Vector3(Math.cos(b) * 0.235, Math.sin(b) * 0.235, 0.05).applyEuler(tilt);
                    kit.add(m.steel, ball(0.017), [at[0] + o.x, at[1] + o.y, at[2] + o.z]);
                }
            }

        // Sail with hatch, rail, periscope and antenna
        const sail = new THREE.Shape();
        sail.absellipse(0, 0, 0.62, 1.12, 0, Math.PI * 2, false, 0);
        const sailGeo = new THREE.ExtrudeGeometry(sail, { depth: 0.86, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.09, bevelSegments: 8, curveSegments: 56 });
        sailGeo.rotateX(-Math.PI / 2);
        kit.add(m.yellow, sailGeo, [0, 1.16, -0.75]);
        kit.add(m.orange, torus(0.72, 0.035), [0, 1.98, -0.75], [Math.PI / 2, 0, 0], [0.975, 1.68, 1]);
        kit.add(m.steel, cyl(0.42, 0.46, 0.1, 48), [0, 2.15, -0.62]);
        kit.add(m.yellow, new THREE.SphereGeometry(0.4, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), [0, 2.19, -0.62], [0, 0, 0], [1, 0.4, 1]);
        kit.add(m.steel, torus(0.18, 0.02), [0, 2.41, -0.62], [Math.PI / 2, 0, 0]);
        for (let i = 0; i < 3; i++) kit.add(m.steel, cyl(0.014, 0.014, 0.36, 10), [0, 2.41, -0.62], [Math.PI / 2, 0, (i / 3) * Math.PI]);
        kit.add(m.steel, cyl(0.03, 0.03, 0.1, 12), [0, 2.36, -0.62]);
        const rail: Array<readonly [number, number, number]> = [];
        for (let i = 0; i <= 20; i++) {
            const a = -0.9 - (i / 20) * (Math.PI - 1.8) - 0.0;
            rail.push([Math.cos(a) * 0.55, 2.5, -0.85 + Math.sin(a) * 0.98]);
        }
        kit.add(m.steel, pipe(rail, 0.021, 80));
        for (const i of [0, 5, 10, 15, 20]) kit.add(m.steel, cyl(0.017, 0.017, 0.42, 10), [rail[i]![0], 2.3, rail[i]![2]]);
        kit.add(m.steel, cyl(0.055, 0.055, 1.0, 20), [0.22, 2.55, -1.18]);
        kit.add(m.dark, box(0.17, 0.15, 0.24, 0.05), [0.22, 3.08, -1.13]);
        kit.add(m.warmGlass, cyl(0.05, 0.05, 0.03, 20), [0.22, 3.08, -1.0], [Math.PI / 2, 0, 0]);
        kit.add(m.steel, cyl(0.007, 0.016, 1.5, 8), [-0.24, 2.85, -1.4], [-0.12, 0, 0]);
        kit.add(m.dark, cyl(0.05, 0.06, 0.16, 16), [-0.24, 2.16, -1.31]);
        kit.add(this.beacon, new THREE.SphereGeometry(0.085, 24, 16), [0, 2.3, -1.62]);
        kit.add(m.dark, cyl(0.1, 0.12, 0.1, 20), [0, 2.2, -1.62]);
        for (const s of [-1, 1]) kit.add(m.warmGlass, box(0.03, 0.17, 0.4, 0.014), [s * 0.685, 1.7, -0.62]);

        // Lamp bar over the dome
        kit.add(m.steel, pipe([[-1.05, 1.12, 1.1], [-0.92, 1.62, 1.36], [0, 1.78, 1.42], [0.92, 1.62, 1.36], [1.05, 1.12, 1.1]], 0.036, 60));
        for (const x of [-0.78, -0.27, 0.27, 0.78]) {
            const y = 1.77 - x * x * 0.17;
            kit.add(m.dark, cyl(0.155, 0.095, 0.25, 28), [x, y, 1.45], [Math.PI / 2 + 0.12, 0, 0]);
            kit.add(m.steel, torus(0.15, 0.018), [x, y - 0.014, 1.575], [0.12, 0, 0]);
            kit.add(this.lens, new THREE.SphereGeometry(0.142, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), [x, y - 0.014, 1.565], [Math.PI / 2 + 0.12, 0, 0], [1, 0.4, 1]);
        }

        // Ballast tanks, struts and landing skids
        for (const s of [-1, 1]) {
            kit.add(m.white, new THREE.CapsuleGeometry(0.4, 3.0, 20, 40), [s * 1.2, -1.02, -0.55], [Math.PI / 2, 0, 0]);
            for (const z of [-1.65, -0.55, 0.55]) kit.add(m.steel, torus(0.405, 0.024), [s * 1.2, -1.02, z]);
            kit.add(m.orange, new THREE.SphereGeometry(0.404, 36, 14, 0, Math.PI * 2, 0, 0.75), [s * 1.2, -1.02, 0.955], [Math.PI / 2, 0, 0]);
            kit.add(m.steel, pipe([[s * 1.32, -1.78, 1.55], [s * 1.32, -1.95, 1.2], [s * 1.32, -1.98, 0.6], [s * 1.32, -1.98, -1.8], [s * 1.32, -1.9, -2.2]], 0.062, 60));
            for (const z of [0.5, -0.6, -1.65]) kit.add(m.dark, pipe([[s * 1.15, -1.3, z], [s * 1.26, -1.6, z], [s * 1.32, -1.96, z]], 0.04, 12));

            // Side thruster ducts
            kit.add(m.orange, torus(0.4, 0.052), [s * 1.98, 0.12, -1.05]);
            kit.add(m.yellow, new THREE.CylinderGeometry(0.4, 0.375, 0.42, 48, 1, true), [s * 1.98, 0.12, -1.1], [Math.PI / 2, 0, 0]);
            kit.add(m.dark, new THREE.CylinderGeometry(0.384, 0.36, 0.42, 48, 1, true).scale(-1, 1, 1), [s * 1.98, 0.12, -1.1], [Math.PI / 2, 0, 0]);
            kit.add(m.dark, new THREE.CapsuleGeometry(0.075, 0.3, 8, 20), [s * 1.98, 0.12, -1.27], [Math.PI / 2, 0, 0]);
            kit.add(m.yellow, box(0.34, 0.12, 0.36, 0.055), [s * 1.5, 0.12, -1.1]);
            for (let i = 0; i < 3; i++) {
                const a = (i / 3) * Math.PI * 2 + 0.5;
                kit.add(m.steel, cyl(0.014, 0.014, 0.35, 8), [s * 1.98 + Math.cos(a) * 0.2, 0.12 + Math.sin(a) * 0.2, -1.27], [0, 0, a + Math.PI / 2]);
            }
        }

        // Tail shroud
        const duct = new THREE.LatheGeometry(outline([[0.98, -4.3], [1.02, -4.05], [1.06, -3.75], [1.01, -3.58], [0.94, -3.62], [0.92, -3.9], [0.95, -4.28], [0.98, -4.3]].map(([r, z]) => new THREE.Vector2(r!, z!)), 36), 80);
        duct.rotateX(Math.PI / 2);
        kit.add(m.orange, duct);
        for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
            kit.add(m.yellow, box(0.055, 0.75, 0.3, 0.025), [Math.cos(a) * 0.66, Math.sin(a) * 0.66, -3.56], [0, 0, a + Math.PI / 2]);
        }
        kit.add(m.dark, cyl(0.12, 0.2, 0.4, 28), [0, 0, -3.65], [-Math.PI / 2, 0, 0]);

        // Stern planes
        for (const s of [-1, 1]) {
            const plane = new THREE.Shape();
            plane.moveTo(0, 0.42);
            plane.bezierCurveTo(0.3, 0.38, 0.72, 0.12, 0.8, -0.1);
            plane.bezierCurveTo(0.82, -0.22, 0.76, -0.3, 0.66, -0.3);
            plane.lineTo(0, -0.34);
            const g = new THREE.ExtrudeGeometry(plane, { depth: 0.05, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.025, bevelSegments: 5, curveSegments: 24 });
            g.rotateX(Math.PI / 2);
            kit.add(m.orange, g, [s * 0.86, 0.03, -2.75], [0, 0, 0], [s, 1, 1]);
        }

        // Sample basket with jars
        const by = -1.62;
        for (const [x0, z0, x1, z1] of [[-0.62, 1.35, 0.62, 1.35], [-0.62, 2.25, 0.62, 2.25], [-0.62, 1.35, -0.62, 2.25], [0.62, 1.35, 0.62, 2.25]] as const)
            for (const y of [by, by + 0.27]) kit.add(m.steel, pipe([[x0, y, z0], [(x0 + x1) / 2, y, (z0 + z1) / 2], [x1, y, z1]], 0.018, 4));
        for (let i = 0; i <= 8; i++) kit.add(m.steel, cyl(0.007, 0.007, 0.9, 6), [-0.62 + i * 0.155, by, 1.8], [Math.PI / 2, 0, 0]);
        for (const x of [-0.62, 0, 0.62]) for (const z of [1.35, 2.25]) kit.add(m.steel, cyl(0.013, 0.013, 0.27, 8), [x, by + 0.135, z]);
        for (const s of [-1, 1]) kit.add(m.dark, pipe([[s * 0.55, -1.3, 0.9], [s * 0.58, -1.45, 1.1], [s * 0.6, by + 0.27, 1.36]], 0.03, 12));
        const jars = ['#4fd1c5', '#ff7a59', '#b18cff'];
        jars.forEach((c, i) => {
            const glass = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.25, roughness: 0.1, transparent: true, opacity: 0.85 });
            kit.add(glass, cyl(0.085, 0.085, 0.27, 24), [-0.36 + i * 0.3, by + 0.16, 1.62]);
            kit.add(m.dark, cyl(0.092, 0.092, 0.05, 24), [-0.36 + i * 0.3, by + 0.32, 1.62]);
        });
        // Forward sonar dome
        kit.add(m.dark, new THREE.SphereGeometry(0.2, 32, 20), [0, -1.42, 1.28]);
        kit.add(m.steel, torus(0.2, 0.018), [0, -1.42, 1.28], [Math.PI / 2, 0, 0]);
    }

    private buildDome(steel: THREE.Material, yellow: THREE.Material): THREE.Group {
        const g = new THREE.Group();
        const glassGeo = new THREE.SphereGeometry(DOME_R, 64, 40, 0, Math.PI * 2, 0, Math.PI / 2);
        glassGeo.rotateX(Math.PI / 2);
        const glass = new THREE.Mesh(
            glassGeo,
            new THREE.MeshPhysicalMaterial({
                color: '#c9f3f7', transparent: true, opacity: 0.17, roughness: 0.02, metalness: 0,
                clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.4, depthWrite: false,
            }),
        );
        glass.position.z = DOME_Z;
        glass.renderOrder = 4;
        this.outsideOnly.add(glass);
        const frame = new Kit();
        for (const a of [-0.86, 0.86]) {
            const arc = torus(DOME_R + 0.005, 0.034, Math.PI);
            // Half hoop from top to bottom, swung out to each side
            arc.rotateZ(-Math.PI / 2);
            frame.add(yellow, arc, [0, 0, DOME_Z], [0, -Math.PI / 2 + a, 0]);
        }
        frame.add(steel, torus(0.2, 0.02), [0, DOME_R * 0.99, DOME_Z + 0.12], [Math.PI / 2, 0, 0], 0.5);
        g.add(frame.build());
        return g;
    }

    private makeScreen() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 256;
        const ctx = c.getContext('2d')!;
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        return { ctx, tex: t };
    }

    private buildConsole(dark: THREE.Material, steel: THREE.Material, rubber: THREE.Material, brass: THREE.Material): THREE.Group {
        const kit = new Kit();
        const desk = new THREE.MeshStandardMaterial({ color: '#1d4654', roughness: 0.55 });
        kit.add(desk, box(1.72, 0.09, 0.5, 0.04), [0, -0.33, 2.02], [0.35, 0, 0]);
        kit.add(desk, box(1.5, 0.5, 0.1, 0.04), [0, -0.6, 2.14]);
        kit.add(dark, box(0.76, 0.36, 0.05, 0.03), [0, -0.14, 2.245], [0.32, 0, 0]);
        const knobs: Array<[string, number]> = [['#ff5a36', 1.4], ['#ffc01e', 1.2], ['#54e0c7', 1.2], ['#54e0c7', 1.2], ['#ffffff', 0.7]];
        knobs.forEach(([c, e], i) => {
            const mat = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: e, roughness: 0.4 });
            kit.add(mat, cyl(0.02, 0.022, 0.03, 16), [-0.76 + i * 0.065, -0.265, 1.98], [0.35, 0, 0]);
            kit.add(mat, cyl(0.02, 0.022, 0.03, 16), [0.76 - i * 0.065, -0.265, 1.98], [0.35, 0, 0]);
        });
        for (const s of [-1, 1]) {
            // Brass gauges either side of the screen
            const dial = new THREE.MeshStandardMaterial({ color: '#f3efe0', emissive: '#ffe9b8', emissiveIntensity: 0.08, roughness: 0.7 });
            for (let i = 0; i < 2; i++) {
                const x = s * (0.51 + i * 0.22);
                kit.add(brass, torus(0.088, 0.015), [x, -0.17 - i * 0.02, 2.2 - i * 0.07], [0.32, Math.PI + s * 0.3, 0]);
                kit.add(dial, new THREE.CircleGeometry(0.086, 32), [x, -0.17 - i * 0.02, 2.2 - i * 0.07], [0.32, Math.PI + s * 0.3, 0]);
                kit.add(rubber, box(0.008, 0.066, 0.006, 0.002), [x - s * 0.01, -0.145 - i * 0.02, 2.19 - i * 0.07], [0.32, 0, i * 1.1 - 0.6]);
            }
            // Control yoke handles
            kit.add(steel, pipe([[s * 0.24, -0.32, 1.86], [s * 0.25, -0.2, 1.8], [s * 0.24, -0.08, 1.8]], 0.017, 14));
            kit.add(rubber, new THREE.CapsuleGeometry(0.03, 0.1, 8, 16), [s * 0.24, -0.09, 1.8]);
        }
        const g = kit.build();
        const screen = new THREE.Mesh(
            new THREE.PlaneGeometry(0.7, 0.3),
            new THREE.MeshBasicMaterial({ map: this.screen.tex, toneMapped: false, fog: false }),
        );
        screen.position.set(0, -0.132, 2.21);
        screen.rotation.set(0.32, Math.PI, 0);
        g.add(screen);
        return g;
    }

    private buildPilot(dark: THREE.Material, rubber: THREE.Material): void {
        const coat = new THREE.MeshStandardMaterial({ color: '#f7f7f2', roughness: 0.85 });
        const shirt = new THREE.MeshStandardMaterial({ color: '#1f8a8c', roughness: 0.8 });
        const skin = new THREE.MeshStandardMaterial({ color: '#d99a6c', roughness: 0.6 });
        const hair = new THREE.MeshStandardMaterial({ color: '#2a1a12', roughness: 0.75 });
        const lensMat = new THREE.MeshStandardMaterial({ color: '#d8f6ff', roughness: 0.05, transparent: true, opacity: 0.45 });
        const body = new Kit();
        body.add(coat, new THREE.CapsuleGeometry(0.25, 0.34, 14, 32), [0, -0.32, 1.02], [0, 0, 0], [1.12, 1, 0.8]);
        body.add(shirt, new THREE.CapsuleGeometry(0.1, 0.22, 8, 20), [0, -0.17, 1.17], [-0.1, 0, 0], [1, 1, 0.5]);
        for (const s of [-1, 1]) {
            body.add(coat, box(0.085, 0.34, 0.025, 0.012), [s * 0.1, -0.2, 1.215], [-0.08, 0, s * 0.28]);
            body.add(coat, pipe([[s * 0.27, -0.12, 1.03], [s * 0.37, -0.32, 1.16], [s * 0.33, -0.3, 1.45], [s * 0.25, -0.13, 1.7]], 0.082, 28));
            body.add(skin, ball(0.066), [s * 0.245, -0.08, 1.77]);
        }
        body.add(skin, cyl(0.075, 0.085, 0.16, 20), [0, 0.1, 1.05]);
        // Seat
        body.add(rubber, box(0.74, 0.95, 0.15, 0.07), [0, -0.22, 0.72], [-0.1, 0, 0]);
        body.add(dark, box(0.36, 0.2, 0.12, 0.05), [0, 0.38, 0.68]);
        this.pilot.add(body.build());

        const head = new Kit();
        head.add(skin, ball(0.21), [0, 0, 0], [0, 0, 0], [0.92, 1.06, 0.96]);
        head.add(skin, ball(0.034), [0, -0.025, 0.205]);
        for (const s of [-1, 1]) {
            head.add(skin, ball(0.045), [s * 0.193, -0.01, 0], [0, 0, 0], [0.55, 1, 0.8]);
            head.add(dark, torus(0.062, 0.011), [s * 0.073, 0.03, 0.198]);
            head.add(lensMat, new THREE.CircleGeometry(0.06, 24), [s * 0.073, 0.03, 0.2]);
            head.add(rubber, ball(0.019), [s * 0.07, 0.03, 0.184]);
            head.add(dark, cyl(0.007, 0.007, 0.19, 8), [s * 0.165, 0.035, 0.11], [Math.PI / 2, 0, s * 0.35]);
            head.add(hair, box(0.07, 0.016, 0.02, 0.007), [s * 0.073, 0.115, 0.185], [0.2, 0, s * -0.12]);
        }
        head.add(dark, cyl(0.008, 0.008, 0.03, 8), [0, 0.035, 0.205], [0, 0, Math.PI / 2]);
        const smile = torus(0.055, 0.008, Math.PI * 0.8);
        head.add(rubber, smile, [0, -0.075, 0.178], [0.2, 0, Math.PI * 1.1]);
        head.add(hair, new THREE.SphereGeometry(0.222, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.56), [0, 0.028, -0.022], [-0.42, 0, 0], [0.96, 1.05, 1]);
        head.add(hair, ball(0.1), [0, 0.225, -0.1]);
        this.pilotHead.add(head.build());
        this.pilotHead.position.set(0, 0.35, 1.08);
        this.pilot.add(this.pilotHead);
    }

    private buildRudder(orange: THREE.Material, steel: THREE.Material): void {
        const fin = new THREE.Shape();
        fin.moveTo(0.35, 0);
        fin.bezierCurveTo(0.25, 0.4, 0.05, 0.85, -0.2, 0.98);
        fin.bezierCurveTo(-0.32, 1.02, -0.42, 0.98, -0.42, 0.86);
        fin.lineTo(-0.38, 0);
        const g = new THREE.ExtrudeGeometry(fin, { depth: 0.05, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.025, bevelSegments: 5, curveSegments: 28 });
        g.translate(0, 0, -0.025);
        g.rotateY(-Math.PI / 2);
        this.rudder.add(new THREE.Mesh(g, orange));
        const post = new THREE.Mesh(cyl(0.03, 0.03, 1.0, 14), steel);
        post.position.y = 0.42;
        this.rudder.add(post);
        this.rudder.position.set(0, 0.84, -2.85);
        this.group.add(this.rudder);
    }

    private buildArms(yellow: THREE.Material, steel: THREE.Material, dark: THREE.Material): void {
        for (const side of [-1, 1]) {
            const upper = new THREE.Group();
            upper.position.set(side * 0.98, -1.12, 1.32);
            const a = new Kit();
            a.add(dark, ball(0.13));
            a.add(yellow, new THREE.CapsuleGeometry(0.08, 0.62, 10, 24), [0, 0, 0.42], [Math.PI / 2, 0, 0]);
            a.add(steel, cyl(0.027, 0.027, 0.6, 14), [0, 0.12, 0.42], [Math.PI / 2, 0, 0]);
            a.add(dark, cyl(0.045, 0.045, 0.3, 14), [0, 0.12, 0.27], [Math.PI / 2, 0, 0]);
            upper.add(a.build());
            const fore = new THREE.Group();
            fore.position.z = 0.84;
            const f = new Kit();
            f.add(dark, cyl(0.1, 0.1, 0.22, 24), [0, 0, 0], [0, 0, Math.PI / 2]);
            f.add(yellow, new THREE.CapsuleGeometry(0.062, 0.48, 10, 20), [0, 0, 0.32], [Math.PI / 2, 0, 0]);
            f.add(steel, cyl(0.075, 0.06, 0.12, 20), [0, 0, 0.64], [Math.PI / 2, 0, 0]);
            for (let i = 0; i < 3; i++) {
                const r = (i / 3) * Math.PI * 2 + 0.5;
                const c = Math.cos(r);
                const s = Math.sin(r);
                f.add(steel, pipe([[c * 0.05, s * 0.05, 0.68], [c * 0.13, s * 0.13, 0.79], [c * 0.1, s * 0.1, 0.92], [c * 0.02, s * 0.02, 0.98]], 0.02, 20));
            }
            fore.add(f.build());
            upper.add(fore);
            this.arms.push({ upper, fore, side });
            this.group.add(upper);
        }
    }

    setFirstPerson(on: boolean): void {
        this.outsideOnly.visible = !on;
        this.pilot.visible = !on;
        this.beams.visible = !on;
    }

    /** Draws the cockpit screen: a small depth trace and heading. */
    drawScreen(metres: number, history: readonly number[], blips: ReadonlyArray<{ a: number; r: number }>, sweep: number): void {
        const { ctx: c, tex } = this.screen;
        c.fillStyle = '#04202a';
        c.fillRect(0, 0, 512, 256);
        c.strokeStyle = '#1c5a66';
        c.lineWidth = 2;
        for (const r of [40, 75, 110]) {
            c.beginPath();
            c.arc(128, 128, r, 0, 7);
            c.stroke();
        }
        const grad = c.createConicGradient(sweep, 128, 128);
        grad.addColorStop(0, 'rgba(84,224,199,0)');
        grad.addColorStop(0.82, 'rgba(84,224,199,0)');
        grad.addColorStop(1, 'rgba(84,224,199,0.6)');
        c.fillStyle = grad;
        c.beginPath();
        c.arc(128, 128, 110, 0, 7);
        c.fill();
        c.fillStyle = '#ffc01e';
        for (const b of blips) {
            c.beginPath();
            c.arc(128 + Math.sin(b.a) * b.r * 110, 128 - Math.cos(b.a) * b.r * 110, 6, 0, 7);
            c.fill();
        }
        c.beginPath();
        c.moveTo(128, 118);
        c.lineTo(136, 138);
        c.lineTo(120, 138);
        c.fill();
        c.fillStyle = '#eaf6f0';
        c.font = '700 50px B612, sans-serif';
        c.textAlign = 'right';
        c.fillText(`${Math.round(metres).toLocaleString('en-US')} m`, 488, 70);
        c.strokeStyle = '#54e0c7';
        c.lineWidth = 4;
        c.beginPath();
        history.forEach((m, i) => {
            const x = 272 + (i / Math.max(1, history.length - 1)) * 216;
            const y = 104 + (m / 11000) * 126;
            if (i) c.lineTo(x, y);
            else c.moveTo(x, y);
        });
        c.stroke();
        tex.needsUpdate = true;
    }

    update(t: number, dt: number, s: SubmarineState): void {
        const idle = 0.6;
        this.mainProp.rotation.z -= (idle + s.thrust * 22) * dt;
        this.sideProps[0]!.rotation.z += (idle + s.strafe * 20 + Math.abs(s.lift) * 14) * dt;
        this.sideProps[1]!.rotation.z += (idle - s.strafe * 20 + Math.abs(s.lift) * 14) * dt;
        this.rudder.rotation.y += (s.strafe * 0.35 - this.rudder.rotation.y) * Math.min(1, dt * 4);
        for (const { upper, fore, side } of this.arms) {
            const w = Math.sin(t * 0.6 + side);
            upper.rotation.set(0.12 + w * 0.05, side * (-0.12 + w * 0.03), 0);
            fore.rotation.set(-0.42 - w * 0.09, side * (-0.45 - w * 0.05), t * 0.0);
        }
        this.pilotHead.rotation.set(Math.sin(t * 0.7) * 0.06 + s.lift * -0.18, Math.sin(t * 0.43) * 0.34 - s.strafe * 0.35, Math.sin(t * 0.9) * 0.03);

        const dark = 1 - s.daylight;
        const blink = Math.max(0, Math.sin(t * 2.6)) ** 24;
        this.beacon.emissiveIntensity = 0.4 + blink * 9;
        this.lens.emissiveIntensity = s.lights * (1.5 + dark * 3);
        for (const l of this.spots) l.intensity = s.lights * (14 + dark * 300);
        this.cabin.intensity = 1.4 + dark * 1.6;
        this.fill.intensity = dark * 17;
        const power = s.lights * dark ** 1.5 * 0.34;
        this.beamMat.uniforms.uPower!.value = power;
        this.beamMat.visible = power > 0.002;
        shared.uLamp.value = s.lights * (0.15 + 0.85 * dark);
    }
}
