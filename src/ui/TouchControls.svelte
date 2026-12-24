<script lang="ts">
    import type { Input } from '../game/input';

    let { input }: { input: Input } = $props();
    const R = 52;
    let knob = $state({ x: 0, y: 0 });
    let stick: HTMLDivElement;

    function push(e: PointerEvent) {
        if (e.type === 'pointerdown') stick.setPointerCapture(e.pointerId);
        else if (!stick.hasPointerCapture(e.pointerId)) return;
        const b = stick.getBoundingClientRect();
        let x = e.clientX - b.left - b.width / 2;
        let y = e.clientY - b.top - b.height / 2;
        const l = Math.hypot(x, y);
        if (l > R) {
            x *= R / l;
            y *= R / l;
        }
        knob = { x, y };
        input.touch.x = x / R;
        input.touch.z = -y / R;
    }

    function drop() {
        knob = { x: 0, y: 0 };
        input.touch.x = input.touch.z = 0;
    }

    const lift = (v: number) => (e: PointerEvent) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        input.touch.y = v;
    };
    const rest = () => (input.touch.y = 0);
</script>

<div
    class="stick"
    bind:this={stick}
    role="application"
    aria-label="Move"
    onpointerdown={push}
    onpointermove={push}
    onpointerup={drop}
    onpointercancel={drop}
>
    <div class="knob" style:translate="{knob.x}px {knob.y}px"></div>
</div>
<div class="lift">
    <button onpointerdown={lift(1)} onpointerup={rest} onpointercancel={rest}>Up</button>
    <button onpointerdown={lift(-1)} onpointerup={rest} onpointercancel={rest}>Down</button>
</div>

<style>
    .stick {
        position: absolute;
        left: 1.25rem;
        bottom: max(1.25rem, env(safe-area-inset-bottom));
        width: 8.5rem;
        height: 8.5rem;
        display: grid;
        place-items: center;
        border: 3px solid rgb(238 247 241 / 0.6);
        border-radius: 50%;
        background: rgb(4 32 46 / 0.3);
        pointer-events: auto;
        touch-action: none;
    }

    .knob {
        width: 3.6rem;
        height: 3.6rem;
        border-radius: 50%;
        background: var(--mango);
        box-shadow: inset 0 -5px 0 var(--mango-deep);
    }

    .lift {
        position: absolute;
        right: 3.6rem;
        bottom: calc(max(1.25rem, env(safe-area-inset-bottom)) + 4.6rem);
        display: grid;
        gap: 0.6rem;
    }

    .lift button {
        width: 4.6rem;
        height: 3.2rem;
        border: 3px solid rgb(238 247 241 / 0.6);
        border-radius: 999px;
        background: rgb(4 32 46 / 0.4);
        font-weight: 700;
        pointer-events: auto;
        touch-action: none;
    }

    .lift button:active {
        color: var(--ink);
        background: var(--mango);
    }
</style>
