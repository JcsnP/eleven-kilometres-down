<script lang="ts">
    import { hud } from '../game/state.svelte';

    let { onstart }: { onstart: () => void } = $props();
</script>

<main>
    <h1>Eleven<br />kilometres<br />down</h1>
    <p>
        Take the research submarine Mango from the surface to the floor of the Mariana Trench, and log what
        lives on the way.
    </p>
    <!-- svelte-ignore a11y_autofocus -->
    <button class="big-button" autofocus onclick={onstart}>Climb aboard</button>
    {#if hud.touch}
        <p class="controls">Left thumb moves, right thumb looks around.</p>
    {:else}
        <dl class="controls">
            <div><dt><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd></dt><dd>Move</dd></div>
            <div><dt><kbd>Space</kbd> <kbd>Shift</kbd></dt><dd>Up and down</dd></div>
            <div><dt>Mouse</dt><dd>Look and steer</dd></div>
        </dl>
    {/if}
</main>

<style>
    main {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: flex-start;
        gap: 1.4rem;
        padding: 2rem max(6vw, var(--edge));
        pointer-events: none;
        background: linear-gradient(90deg, rgb(4 48 66 / 0.62), rgb(4 48 66 / 0.3) 34%, transparent 58%);
    }

    main > :global(*) {
        pointer-events: auto;
    }

    h1 {
        font: 400 clamp(3.2rem, 9.2vmin, 7.2rem) / 0.9 var(--display);
        letter-spacing: -0.015em;
        color: var(--mango);
        /* A second coat of paint, like lettering on a hull */
        text-shadow:
            0 0.045em 0 var(--mango-deep),
            0 0.09em 0.35em rgb(2 30 44 / 0.5);
    }

    p {
        max-width: 25rem;
        font-size: 1.125rem;
        text-shadow: var(--shade);
    }

    .controls {
        display: flex;
        flex-wrap: wrap;
        gap: 0.9rem 1.9rem;
        margin-top: 0.6rem;
        font-size: 0.9375rem;
        text-shadow: var(--shade);
    }

    dt {
        min-height: 1.75rem;
        font-weight: 700;
    }

    @media (max-aspect-ratio: 11/10) {
        main {
            justify-content: flex-start;
            padding-top: max(3rem, env(safe-area-inset-top));
            background: linear-gradient(180deg, rgb(4 48 66 / 0.6), transparent 62%);
        }
    }

    @media (max-height: 560px) {
        main {
            gap: 0.8rem;
        }

        h1 {
            font-size: 2.7rem;
        }

        .controls {
            display: none;
        }
    }
</style>
