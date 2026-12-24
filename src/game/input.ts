export type Action = 'dive' | 'view' | 'lights' | 'sonar' | 'log' | 'mute';

const ACTIONS: Record<string, Action> = {
    KeyF: 'dive',
    KeyV: 'view',
    KeyL: 'lights',
    KeyE: 'sonar',
    KeyJ: 'log',
    KeyM: 'mute',
};
const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyC', 'KeyQ']);

/** Keyboard, mouse and touch, reduced to three axes, a look delta and actions. */
export class Input {
    /** Touch controls write here. */
    readonly touch = { x: 0, z: 0, y: 0 };
    enabled = false;
    locked = false;
    private readonly held = new Set<string>();
    private lookX = 0;
    private lookY = 0;
    private zoom = 0;
    private drag: { id: number; x: number; y: number } | null = null;
    private readonly off = new AbortController();

    constructor(
        private readonly canvas: HTMLCanvasElement,
        onAction: (a: Action) => void,
        onLock: (locked: boolean) => void,
    ) {
        const o = { signal: this.off.signal };
        addEventListener('keydown', (e) => {
            if (!this.enabled || e.metaKey || e.ctrlKey || e.altKey) return;
            const action = ACTIONS[e.code];
            if (action) {
                if (!e.repeat) onAction(action);
                return;
            }
            if (!MOVE.has(e.code)) return;
            // Let space activate a focused button instead of steering.
            if (e.code === 'Space' && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
            e.preventDefault();
            this.held.add(e.code);
        }, o);
        addEventListener('keyup', (e) => this.held.delete(e.code), o);
        addEventListener('blur', () => this.held.clear(), o);
        document.addEventListener('pointerlockchange', () => {
            this.locked = document.pointerLockElement === canvas;
            onLock(this.locked);
        }, o);
        document.addEventListener('mousemove', (e) => {
            if (!this.locked) return;
            // Browsers occasionally report one huge jump right after locking.
            this.lookX += Math.max(-90, Math.min(90, e.movementX));
            this.lookY += Math.max(-90, Math.min(90, e.movementY));
        }, o);
        canvas.addEventListener('pointerdown', (e) => {
            if (!this.enabled) return;
            if (e.pointerType === 'mouse') this.lock();
            this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }, o);
        addEventListener('pointermove', (e) => {
            if (this.locked || !this.drag || e.pointerId !== this.drag.id) return;
            this.lookX += (e.clientX - this.drag.x) * 1.6;
            this.lookY += (e.clientY - this.drag.y) * 1.6;
            this.drag.x = e.clientX;
            this.drag.y = e.clientY;
        }, o);
        const drop = (e: PointerEvent) => {
            if (this.drag?.id === e.pointerId) this.drag = null;
        };
        addEventListener('pointerup', drop, o);
        addEventListener('pointercancel', drop, o);
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            this.zoom += e.deltaY;
        }, { passive: false, signal: this.off.signal });
    }

    lock(): void {
        if (this.locked || !matchMedia('(pointer: fine)').matches) return;
        // Dragging still works wherever the browser refuses the lock.
        try {
            const p = this.canvas.requestPointerLock() as Promise<void> | undefined;
            p?.catch?.(() => {});
        } catch {
            /* drag to look instead */
        }
    }

    unlock(): void {
        if (this.locked) document.exitPointerLock();
    }

    private axis(neg: string[], pos: string[]): number {
        const h = (k: string) => this.held.has(k);
        return (pos.some(h) ? 1 : 0) - (neg.some(h) ? 1 : 0);
    }

    /** x = right, y = up, z = forward, turn = keyboard steering. */
    move(): { x: number; y: number; z: number; turn: number } {
        const c = (v: number) => Math.max(-1, Math.min(1, v));
        return {
            x: c(this.axis(['KeyA'], ['KeyD']) + this.touch.x),
            y: c(this.axis(['ShiftLeft', 'ShiftRight', 'KeyC'], ['Space', 'KeyQ']) + this.touch.y),
            z: c(this.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']) + this.touch.z),
            turn: this.axis(['ArrowLeft'], ['ArrowRight']),
        };
    }

    look(): { x: number; y: number; zoom: number } {
        const r = { x: this.lookX, y: this.lookY, zoom: this.zoom };
        this.lookX = this.lookY = this.zoom = 0;
        return r;
    }

    release(): void {
        this.held.clear();
        this.touch.x = this.touch.y = this.touch.z = 0;
    }

    dispose(): void {
        this.off.abort();
    }
}
