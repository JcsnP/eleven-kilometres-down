<script lang="ts">
    import { SPECIES } from '../game/creatures/species';
    import { ZONES } from '../game/depth';
    import { hud } from '../game/state.svelte';
    import { HISTORY } from '../game/trivia';

    let { onclose }: { onclose: () => void } = $props();
    const range = (d: readonly [number, number]) => `${d[0].toLocaleString('en-US')} to ${d[1].toLocaleString('en-US')} m`;
    // File each animal under the zone where its range begins.
    const pages = $derived(
        ZONES.map((z) => ({
            zone: z,
            species: SPECIES.filter((s) => s.depth[0] >= z.top && s.depth[0] < z.bottom).map((s) => ({
                ...s,
                seen: hud.logged.includes(s.id),
            })),
        })),
    );
    let dialog: HTMLDialogElement;
    $effect(() => dialog.showModal());
</script>

<dialog
    bind:this={dialog}
    aria-labelledby="log-title"
    oncancel={(e) => {
        e.preventDefault();
        onclose();
    }}
>
    <header>
        <h2 id="log-title">Logbook</h2>
        <p>{hud.logged.length} of {SPECIES.length} species identified. Hold an animal in view to log it.</p>
        <button class="close" onclick={onclose}>Close</button>
    </header>
    {#each pages as p (p.zone.id)}
        <section>
            <h3>{p.zone.name}</h3>
            <ul>
                {#each p.species as s (s.id)}
                    <li class={{ seen: s.seen }}>
                        {#if s.seen}
                            <strong>{s.name}</strong> <em>{s.latin}</em>
                            <p>{s.fact}</p>
                        {:else}
                            <strong>Not seen yet</strong>
                        {/if}
                        <p class="range">{range(s.depth)}</p>
                    </li>
                {/each}
            </ul>
        </section>
    {/each}
    <section>
        <h3>History on the way down</h3>
        <ul>
            {#each HISTORY as e (e.id)}
                <li class={{ seen: hud.passed.includes(e.id) }}>
                    {#if hud.passed.includes(e.id)}
                        <strong>{e.title}</strong>
                        <p>{e.text}</p>
                        <p class="range">{e.metres.toLocaleString('en-US')} m. {e.where}</p>
                    {:else}
                        <strong>Not reached yet</strong>
                        <p class="range">{e.metres.toLocaleString('en-US')} m</p>
                    {/if}
                </li>
            {/each}
        </ul>
    </section>
</dialog>

<style>
    dialog {
        width: min(58rem, 94vw);
        max-height: 88vh;
        padding: 1.75rem 2rem 2rem;
        overflow: auto;
        color: var(--ink);
        background: #f4eedb;
        border: 0;
        border-left: 14px solid var(--coral);
        border-radius: 4px 14px 14px 4px;
    }

    dialog::backdrop {
        background: rgb(2 16 24 / 0.6);
    }

    header {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 0.25rem 1rem;
        align-items: start;
    }

    h2 {
        font: 400 2.25rem/1.1 var(--display);
    }

    header p {
        grid-column: 1;
        color: #45606b;
    }

    .close {
        grid-area: 1 / 2 / span 2;
        padding: 0.5rem 1.1rem;
        border: 2px solid var(--ink);
        border-radius: 999px;
        background: none;
        font-weight: 700;
    }

    .close:hover {
        color: #f4eedb;
        background: var(--ink);
    }

    :focus-visible {
        outline-color: var(--ink);
    }

    section {
        margin-top: 1.6rem;
    }

    h3 {
        font: 400 1.25rem/1.2 var(--display);
        padding-bottom: 0.35rem;
        border-bottom: 2px solid rgb(4 32 46 / 0.2);
    }

    ul {
        list-style: none;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
        gap: 1.1rem 1.75rem;
        margin-top: 0.9rem;
        font-size: 0.9375rem;
        line-height: 1.45;
    }

    li:not(.seen) {
        color: #6a7f86;
    }

    .range {
        font-size: 0.8125rem;
        color: #45606b;
    }
</style>
