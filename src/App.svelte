<script lang="ts">
    import { onMount } from 'svelte';
    import type { Game } from './game/game';
    import { hud } from './game/state.svelte';
    import Arrival from './ui/Arrival.svelte';
    import Hud from './ui/Hud.svelte';
    import Logbook from './ui/Logbook.svelte';
    import TitleScreen from './ui/TitleScreen.svelte';

    let canvas: HTMLCanvasElement;
    let game = $state.raw<Game | null>(null);

    onMount(() => {
        let gone = false;
        hud.touch = !matchMedia('(pointer: fine)').matches;
        void (async () => {
            try {
                // The hull lettering is painted with these fonts, so wait for them.
                await Promise.all([
                    document.fonts.load('400 40px "Bagel Fat One"'),
                    document.fonts.load('700 40px "B612"'),
                ]);
                const { Game } = await import('./game/game');
                if (gone) return;
                const seed = Number(new URLSearchParams(location.search).get('seed'));
                game = new Game(canvas, seed || Math.floor(Math.random() * 2 ** 31));
                if (import.meta.env.DEV) Object.assign(window, { __game: game, __hud: hud });
            } catch (error) {
                console.error(error);
                hud.failed = String(error);
            }
        })();
        return () => {
            gone = true;
            game?.dispose();
        };
    });
</script>

<canvas bind:this={canvas} class={{ ready: hud.ready }} aria-label="View of the submarine in the ocean"></canvas>

{#if hud.failed}
    <div class="failed" role="alert">
        <h1>The 3D view could not start</h1>
        <p>
            This game needs WebGL 2. Turn on hardware acceleration in your browser settings, or try a current
            version of Chrome, Firefox, Safari or Edge.
        </p>
    </div>
{:else if game && hud.phase === 'title'}
    <TitleScreen onstart={() => game?.begin()} />
{:else if game}
    <Hud {game} />
    {#if hud.logOpen}
        <Logbook onclose={() => game?.act('log')} />
    {/if}
    {#if hud.arrived}
        <Arrival {game} />
    {/if}
{/if}

<style>
    canvas {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        display: block;
        touch-action: none;
        opacity: 0;
        transition: opacity 900ms ease-out;
    }

    canvas.ready {
        opacity: 1;
    }

    .failed {
        position: fixed;
        inset: 0;
        display: grid;
        place-content: center;
        gap: 0.75rem;
        padding: 2rem;
        max-width: 38rem;
        margin: auto;
    }

    .failed h1 {
        font: 400 2rem/1.15 var(--display);
        color: var(--mango);
    }
</style>
