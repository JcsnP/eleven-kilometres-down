<script lang="ts">
    import { SPECIES } from '../game/creatures/species';
    import type { Game } from '../game/game';
    import { hud } from '../game/state.svelte';

    let { game }: { game: Game } = $props();
    const took = $derived.by(() => {
        const m = Math.floor(hud.seconds / 60);
        const s = Math.floor(hud.seconds % 60);
        return m ? `${m} min ${s} s` : `${s} s`;
    });
    let dialog: HTMLDialogElement;
    $effect(() => dialog.showModal());

    function stay() {
        hud.arrived = false;
        game.input.lock();
    }
</script>

<dialog
    bind:this={dialog}
    aria-labelledby="arrival-title"
    oncancel={(e) => {
        e.preventDefault();
        stay();
    }}
>
    <h2 id="arrival-title">You are on the bottom</h2>
    <p>
        Challenger Deep, {(10935).toLocaleString('en-US')} m. Mount Everest would fit above you with two kilometres of
        water to spare. The dive took {took}, and you logged {hud.logged.length} of {SPECIES.length} species.
    </p>
    <div>
        <button class="big-button" onclick={stay}>Explore the trench</button>
        <button class="plain" onclick={() => game.resurface()}>Return to the surface</button>
    </div>
</dialog>

<style>
    dialog {
        margin: auto auto 9vh;
        max-width: min(38rem, 92vw);
        padding: 0;
        color: var(--foam);
        text-align: center;
        text-shadow: var(--shade);
        background: none;
        border: 0;
        overflow: visible;
    }

    dialog::backdrop {
        background: linear-gradient(transparent 25%, rgb(1 6 10 / 0.8));
    }

    h2 {
        font: 400 clamp(2.4rem, 8vmin, 4.6rem) / 1.05 var(--display);
        color: var(--mango);
    }

    p {
        margin: 0.9rem auto 1.5rem;
        max-width: 33rem;
        text-wrap: pretty;
    }

    div {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 0.75rem 1.5rem;
    }

    .plain {
        padding: 0.6rem 0.5rem;
        border: 0;
        background: none;
        font-weight: 700;
        text-decoration: underline;
        text-underline-offset: 0.3em;
        text-shadow: inherit;
    }
</style>
