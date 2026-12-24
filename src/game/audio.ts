import { zoneIndexAt } from './depth';
import { clamp, smoothstep } from './noise';
import type { Call } from './creatures/species';

/**
 * Every sound is synthesised, there are no audio files.
 * Each depth has its own bed of layers that crossfade, plus occasional one-off sounds.
 */
interface Layer {
    gain: GainNode;
    /** Loudness by depth in metres. */
    level: (m: number, above: boolean) => number;
}

const between = (a0: number, a1: number, b0: number, b1: number) => (m: number) => smoothstep(a0, a1, m) * (1 - smoothstep(b0, b1, m));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class Sound {
    private ctx: AudioContext | null = null;
    private master!: GainNode;
    private world!: BiquadFilterNode;
    private reverb!: ConvolverNode;
    private noise!: AudioBuffer;
    private layers: Layer[] = [];
    private motor!: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode; wash: GainNode; filter: BiquadFilterNode };
    private nextShot = 3;
    private isMuted = false;

    /** Must be called from a click or key press. */
    start(): void {
        if (this.ctx) {
            void this.ctx.resume();
            return;
        }
        const ctx = (this.ctx = new AudioContext());
        this.master = ctx.createGain();
        this.master.gain.value = 0;
        const squash = ctx.createDynamicsCompressor();
        squash.threshold.value = -16;
        squash.ratio.value = 5;
        this.master.connect(squash).connect(ctx.destination);
        this.master.gain.setTargetAtTime(this.isMuted ? 0 : 0.85, ctx.currentTime, 0.8);

        // The world is heard through the water; the interface is not.
        this.world = ctx.createBiquadFilter();
        this.world.type = 'lowpass';
        this.world.frequency.value = 16000;
        this.world.connect(this.master);
        this.reverb = ctx.createConvolver();
        this.reverb.buffer = this.impulse(5.5, 2.4);
        const wet = ctx.createGain();
        wet.gain.value = 0.9;
        this.reverb.connect(wet).connect(this.world);

        this.noise = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

        this.buildLayers();
        this.buildMotor();
    }

    set muted(v: boolean) {
        this.isMuted = v;
        if (this.ctx) this.master.gain.setTargetAtTime(v ? 0 : 0.85, this.ctx.currentTime, 0.08);
    }

    suspend(hidden: boolean): void {
        if (!this.ctx) return;
        void (hidden ? this.ctx.suspend() : this.ctx.resume());
    }

    private impulse(seconds: number, decay: number): AudioBuffer {
        const ctx = this.ctx!;
        const n = Math.floor(ctx.sampleRate * seconds);
        const b = ctx.createBuffer(2, n, ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
            const d = b.getChannelData(c);
            let low = 0;
            for (let i = 0; i < n; i++) {
                const t = i / n;
                // Tail gets darker as it fades
                low += (Math.random() * 2 - 1 - low) * (0.5 * (1 - t) + 0.04);
                d[i] = low * (1 - t) ** decay;
            }
        }
        return b;
    }

    private noiseSource(): AudioBufferSourceNode {
        const s = this.ctx!.createBufferSource();
        s.buffer = this.noise;
        s.loop = true;
        s.start(0, Math.random() * 4);
        return s;
    }

    private filter(type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
        const b = this.ctx!.createBiquadFilter();
        b.type = type;
        b.frequency.value = f;
        b.Q.value = q;
        return b;
    }

    private gain(v: number): GainNode {
        const g = this.ctx!.createGain();
        g.gain.value = v;
        return g;
    }

    /** Slow random-feeling movement on a parameter. */
    private wobble(target: AudioParam, hz: number, depth: number): void {
        const o = this.ctx!.createOscillator();
        o.frequency.value = hz;
        const g = this.gain(depth);
        o.connect(g).connect(target);
        o.start(0);
    }

    private layer(level: Layer['level'], wet = 0): GainNode {
        const g = this.gain(0);
        g.connect(this.world);
        if (wet) g.connect(this.gain(wet)).connect(this.reverb);
        this.layers.push({ gain: g, level });
        return g;
    }

    private pad(out: AudioNode, notes: readonly number[], type: OscillatorType, cutoff: number, level: number): void {
        const f = this.filter('lowpass', cutoff, 0.8);
        this.wobble(f.frequency, 0.05, cutoff * 0.35);
        f.connect(out);
        notes.forEach((hz, i) => {
            for (const cents of [-5, 6]) {
                const o = this.ctx!.createOscillator();
                o.type = type;
                o.frequency.value = hz;
                o.detune.value = cents + rand(-2, 2);
                const g = this.gain(level / notes.length);
                this.wobble(g.gain, 0.035 + i * 0.017, (level / notes.length) * 0.55);
                o.connect(g).connect(f);
                o.start();
            }
        });
    }

    private buildLayers(): void {
        const ctx = this.ctx!;

        // Air: wind and waves slapping the hull
        const air = this.layer((_, above) => (above ? 0.5 : 0));
        const swell = this.filter('bandpass', 520, 0.5);
        const swellGain = this.gain(0.42);
        this.wobble(swellGain.gain, 0.13, 0.22);
        this.wobble(swellGain.gain, 0.31, 0.12);
        this.noiseSource().connect(swell).connect(swellGain).connect(air);
        const hiss = this.filter('highpass', 3200);
        const hissGain = this.gain(0.05);
        this.wobble(hissGain.gain, 0.13, 0.035);
        this.noiseSource().connect(hiss).connect(hissGain).connect(air);

        // Shared underwater hush, darker with depth
        const hush = this.layer((m, above) => (above ? 0 : 0.42 - 0.2 * smoothstep(200, 3000, m)));
        this.noiseSource().connect(this.filter('lowpass', 240)).connect(hush);

        // Sunlight: snapping shrimp crackle over a warm chord
        const reef = this.layer((m, above) => (above ? 0 : 1 - smoothstep(90, 240, m)), 0.25);
        const crackle = ctx.createBuffer(2, ctx.sampleRate * 6, ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
            const d = crackle.getChannelData(c);
            for (let k = 0; k < 420; k++) {
                const at = Math.floor(Math.random() * (d.length - 400));
                const amp = Math.random() ** 3 * 0.5;
                const f = rand(0.35, 0.9);
                for (let i = 0; i < 260; i++) d[at + i]! += Math.sin(i * f) * Math.exp(-i / 26) * amp;
            }
        }
        const snap = ctx.createBufferSource();
        snap.buffer = crackle;
        snap.loop = true;
        snap.start();
        snap.connect(this.gain(0.34)).connect(reef);
        this.pad(reef, [110, 164.81, 220, 277.18, 329.63], 'triangle', 900, 0.26);

        // Twilight: suspended, cooler chord
        const dusk = this.layer(between(130, 320, 850, 1250), 0.6);
        this.pad(dusk, [73.42, 110, 146.83, 174.61, 246.94], 'triangle', 620, 0.34);

        // Midnight: drone with vent rumble
        const dark = this.layer(between(850, 1400, 3600, 4400), 0.45);
        this.pad(dark, [55, 58.27, 82.41, 110], 'sawtooth', 210, 0.36);
        const rumble = this.filter('lowpass', 85, 1.2);
        const rumbleGain = this.gain(1.1);
        this.wobble(rumbleGain.gain, 0.21, 0.5);
        this.noiseSource().connect(rumble).connect(rumbleGain).connect(dark);

        // Abyss: wide, hollow, glassy overtones
        const cold = this.layer(between(3500, 4500, 5700, 6600), 0.8);
        this.pad(cold, [49, 73.42, 103.83], 'triangle', 300, 0.5);
        this.pad(cold, [830.61, 1244.51, 1479.98], 'sine', 2200, 0.028);

        // Hadal: beating sub-bass and metallic resonance of the hull under load
        const trench = this.layer((m) => smoothstep(5700, 6800, m), 0.7);
        this.pad(trench, [36.71, 38.2, 73.4, 77.78], 'sawtooth', 150, 0.6);
        for (const [hz, hzLfo] of [[187, 0.043], [311, 0.031], [523, 0.057]] as const) {
            const ring = this.filter('bandpass', hz, 38);
            const g = this.gain(0.32);
            this.wobble(g.gain, hzLfo, 0.3);
            this.wobble(ring.frequency, hzLfo * 0.6, hz * 0.03);
            this.noiseSource().connect(ring).connect(g).connect(trench);
        }
    }

    private buildMotor(): void {
        const ctx = this.ctx!;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = 46;
        const osc2 = ctx.createOscillator();
        osc2.type = 'triangle';
        osc2.frequency.value = 138;
        const filter = this.filter('lowpass', 260, 1.5);
        const gain = this.gain(0);
        const g2 = this.gain(0.35);
        osc.connect(filter);
        osc2.connect(g2).connect(filter);
        filter.connect(gain).connect(this.master);
        const wash = this.gain(0);
        this.noiseSource().connect(this.filter('bandpass', 420, 0.6)).connect(wash).connect(this.master);
        osc.start();
        osc2.start();
        this.motor = { osc, osc2, gain, wash, filter };
    }

    update(dt: number, metres: number, above: boolean, throttle: number): void {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running') return;
        const now = ctx.currentTime;
        this.world.frequency.setTargetAtTime(above ? 16000 : 5200 - 2600 * smoothstep(100, 5000, metres), now, 0.12);
        for (const l of this.layers) l.gain.gain.setTargetAtTime(l.level(metres, above) * 0.5, now, 1.1);

        const p = clamp(throttle, 0, 1);
        this.motor.osc.frequency.setTargetAtTime(44 + p * 34, now, 0.25);
        this.motor.osc2.frequency.setTargetAtTime(131 + p * 104, now, 0.25);
        this.motor.filter.frequency.setTargetAtTime(190 + p * 330, now, 0.25);
        this.motor.gain.gain.setTargetAtTime(0.028 + p * 0.075, now, 0.2);
        this.motor.wash.gain.setTargetAtTime(p * (above ? 0.09 : 0.05), now, 0.25);

        this.nextShot -= dt;
        if (this.nextShot <= 0) {
            this.nextShot = rand(5, 13);
            if (above) this.gull();
            else [this.bubbleRun, this.farSong, this.creak, this.bell, this.groan][zoneIndexAt(metres)]!.call(this, 0.6);
        }
    }

    // ------------------------------------------------------------ one-off sounds

    private tone(o: {
        type?: OscillatorType; from: number; to?: number; at?: number; dur: number; level: number;
        attack?: number; wet?: number; pan?: number; bend?: ReadonlyArray<readonly [number, number]>; dry?: number; ui?: boolean;
    }): void {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime + (o.at ?? 0);
        const osc = ctx.createOscillator();
        osc.type = o.type ?? 'sine';
        osc.frequency.setValueAtTime(o.from, t);
        if (o.bend) for (const [k, f] of o.bend) osc.frequency.exponentialRampToValueAtTime(f, t + k * o.dur);
        else if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
        const g = this.gain(0);
        const a = o.attack ?? 0.01;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(o.level, t + a);
        g.gain.setTargetAtTime(0, t + Math.max(a, o.dur * 0.55), o.dur * 0.16);
        const pan = ctx.createStereoPanner();
        pan.pan.value = clamp(o.pan ?? 0, -1, 1);
        osc.connect(g).connect(pan);
        const dry = this.gain(o.dry ?? 1);
        pan.connect(dry).connect(o.ui ? this.master : this.world);
        if (o.wet) pan.connect(this.gain(o.wet)).connect(this.reverb);
        osc.start(t);
        osc.stop(t + o.dur * 1.8 + 0.1);
    }

    private burst(o: { type: BiquadFilterType; from: number; to?: number; q?: number; at?: number; dur: number; level: number; attack?: number; wet?: number; pan?: number }): void {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime + (o.at ?? 0);
        const s = this.noiseSource();
        const f = this.filter(o.type, o.from, o.q ?? 1);
        f.frequency.setValueAtTime(o.from, t);
        if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
        const g = this.gain(0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(o.level, t + (o.attack ?? 0.01));
        g.gain.setTargetAtTime(0, t + (o.attack ?? 0.01), o.dur * 0.3);
        const pan = ctx.createStereoPanner();
        pan.pan.value = clamp(o.pan ?? 0, -1, 1);
        s.connect(f).connect(g).connect(pan).connect(this.world);
        if (o.wet) pan.connect(this.gain(o.wet)).connect(this.reverb);
        s.stop(t + o.dur * 2.5);
    }

    private gull(): void {
        const pan = rand(-0.8, 0.8);
        const n = 2 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++)
            this.tone({ type: 'sawtooth', from: 1150, bend: [[0.25, 1750], [1, 980]], at: i * 0.34, dur: 0.26, level: 0.018, attack: 0.04, wet: 0.2, pan });
    }

    private bubbleRun(): void {
        const pan = rand(-0.7, 0.7);
        for (let i = 0; i < 9; i++) {
            const f = rand(280, 900);
            this.tone({ from: f, to: f * 1.9, at: i * rand(0.05, 0.1), dur: 0.09, level: 0.05, pan, wet: 0.15 });
        }
    }

    private farSong(level = 0.6): void {
        this.call('whale', rand(-0.8, 0.8), level * 0.45);
    }

    private creak(level = 0.6): void {
        const pan = rand(-0.5, 0.5);
        const base = rand(95, 170);
        for (let i = 0; i < 16; i++)
            this.burst({ type: 'bandpass', from: base * (1 + i * 0.035), q: 14, at: i * (0.055 - i * 0.0014), dur: 0.05, level: level * 0.55, wet: 0.5, pan });
    }

    private bell(level = 0.6): void {
        const f = [415.3, 466.16, 622.25, 698.46][Math.floor(Math.random() * 4)]!;
        const pan = rand(-0.9, 0.9);
        for (const [k, a] of [[1, 1], [2.76, 0.4], [5.4, 0.18]] as const) this.tone({ from: f * k, dur: 4.5 / k ** 0.5, level: 0.045 * level * a, attack: 0.02, wet: 1.4, dry: 0.3, pan });
    }

    private groan(level = 0.6): void {
        const pan = rand(-0.6, 0.6);
        const f = rand(48, 74);
        this.tone({ type: 'sawtooth', from: f, bend: [[0.3, f * 1.32], [0.7, f * 0.86], [1, f * 0.7]], dur: 4.2, level: 0.085 * level, attack: 0.9, wet: 1.1, dry: 0.5, pan });
        this.tone({ type: 'sine', from: f * 5.1, bend: [[0.4, f * 6.2], [1, f * 4.1]], dur: 3.4, level: 0.02 * level, attack: 1.1, wet: 1.6, dry: 0.2, pan });
        this.creak(level * 0.7);
    }

    /** Animal voices. `level` already includes distance. */
    call(kind: Call, pan: number, level: number): void {
        if (kind === 'whale') {
            let at = 0;
            const root = rand(150, 230);
            for (let i = 0; i < 3 + Math.random() * 2; i++) {
                const dur = rand(1.1, 2.6);
                const f = root * [1, 1.5, 0.75, 2, 1.26][Math.floor(Math.random() * 5)]!;
                this.tone({ from: f, bend: [[0.35, f * rand(1.1, 1.7)], [0.7, f * rand(0.7, 1.1)], [1, f * rand(0.5, 0.9)]], at, dur, level: 0.17 * level, attack: 0.25, wet: 1.3, dry: 0.5, pan });
                this.tone({ type: 'triangle', from: f * 2, bend: [[0.35, f * 2.8], [1, f * 1.4]], at, dur, level: 0.03 * level, attack: 0.3, wet: 1.3, dry: 0.4, pan });
                at += dur * rand(0.8, 1.3);
            }
        } else if (kind === 'dolphin') {
            for (let i = 0; i < 3; i++) {
                const f = rand(2300, 3300);
                this.tone({ from: f, bend: [[0.4, f * 1.7], [0.7, f * 1.15], [1, f * 1.8]], at: i * 0.42, dur: 0.34, level: 0.032 * level, attack: 0.05, wet: 0.5, pan });
            }
            for (let i = 0; i < 26; i++) this.burst({ type: 'highpass', from: 3500, at: 1.35 + i * (0.042 - i * 0.0011), dur: 0.012, level: 0.16 * level, attack: 0.001, wet: 0.25, pan });
        } else {
            for (let i = 0; i < 11; i++) this.burst({ type: 'bandpass', from: 1500, q: 2.2, at: i * 0.46, dur: 0.035, level: 0.75 * level, attack: 0.001, wet: 0.9, pan });
        }
    }

    sonar(): void {
        this.tone({ from: 1180, to: 1120, dur: 0.9, level: 0.15, attack: 0.004, wet: 1.5 });
        this.tone({ from: 2360, dur: 0.25, level: 0.03, attack: 0.004, wet: 1 });
    }

    echo(pan: number, delay: number): void {
        this.tone({ from: 1180, dur: 0.35, at: delay, level: 0.05, attack: 0.01, wet: 1.2, pan });
    }

    splash(): void {
        this.burst({ type: 'lowpass', from: 3400, to: 260, dur: 1.5, level: 0.75, attack: 0.03, wet: 0.35 });
        for (let i = 0; i < 16; i++) {
            const f = rand(240, 1100);
            this.tone({ from: f, to: f * 1.8, at: 0.1 + Math.random() * 1.3, dur: 0.1, level: 0.055, pan: rand(-0.8, 0.8) });
        }
    }

    bump(strength: number): void {
        this.tone({ from: 95, to: 38, dur: 0.45, level: 0.45 * strength, attack: 0.004, wet: 0.5 });
        this.burst({ type: 'bandpass', from: 380, q: 3, dur: 0.22, level: 0.65 * strength, attack: 0.002, wet: 0.7 });
    }

    ballast(): void {
        this.burst({ type: 'bandpass', from: 1500, to: 420, q: 0.8, dur: 2, level: 0.3, attack: 0.12 });
        this.tone({ type: 'square', from: 150, to: 100, dur: 0.1, level: 0.04, ui: true });
    }

    toggle(on: boolean): void {
        this.tone({ type: 'square', from: on ? 520 : 380, dur: 0.035, level: 0.028, attack: 0.002, ui: true });
        this.burst({ type: 'bandpass', from: 2100, q: 4, dur: 0.03, level: 0.22, attack: 0.001 });
    }

    logged(): void {
        [659.25, 830.61, 987.77, 1318.51].forEach((f, i) => this.tone({ type: 'triangle', from: f, at: i * 0.085, dur: 0.5, level: 0.06, attack: 0.006, wet: 0.5, ui: true }));
    }

    zone(i: number): void {
        const root = [220, 174.61, 146.83, 110, 82.41][i]!;
        for (const [k, at] of [[1, 0], [1.5, 0.18], [2, 0.36], [i > 2 ? 2.378 : 2.52, 0.6]] as const)
            this.tone({ type: 'triangle', from: root * k, at, dur: 3.2, level: 0.07, attack: 0.08, wet: 1.2, ui: true });
    }

    arrived(): void {
        this.bump(0.7);
        [82.41, 123.47, 164.81, 246.94, 329.63, 493.88].forEach((f, i) => this.tone({ type: 'triangle', from: f, at: 0.5 + i * 0.24, dur: 5.5, level: 0.075, attack: 0.15, wet: 1.3, ui: true }));
    }
}
