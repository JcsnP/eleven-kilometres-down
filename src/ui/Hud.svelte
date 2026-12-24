<script lang="ts">
    import { fade, fly } from 'svelte/transition';
    import { SPECIES } from '../game/creatures/species';
    import { pressureAt, sunlightAt, temperatureAt } from '../game/depth';
    import type { Game } from '../game/game';
    import { hud } from '../game/state.svelte';
    import { comparisonAt } from '../game/trivia';
    import DepthRail from './DepthRail.svelte';
    import TouchControls from './TouchControls.svelte';

    let { game }: { game: Game } = $props();

    const light = $derived.by(() => {
        const s = sunlightAt(hud.metres);
        if (s >= 10) return `${Math.round(s)}%`;
        if (s >= 0.1) return `${s.toFixed(1)}%`;
        return hud.metres < 1000 ? 'A trace' : 'None';
    });
    const comparison = $derived(comparisonAt(hud.metres));
    const tools = $derived([
        { act: 'lights', key: 'L', label: hud.lights ? 'Lights on' : 'Lights off', on: hud.lights },
        { act: 'sonar', key: 'E', label: 'Sonar', on: false },
        { act: 'view', key: 'V', label: hud.view === 'third' ? 'Look from cockpit' : 'Look from outside', on: false },
        { act: 'log', key: 'J', label: `Logbook ${hud.logged.length}/${SPECIES.length}`, on: false },
        { act: 'mute', key: 'M', label: hud.muted ? 'Sound off' : 'Sound on', on: false },
    ] as const);
</script>

<div class={['hud', { quiet: hud.arrived }]}>
    <section class="readings" aria-label="Instruments">
        <p class="depth"><span class="number">{Math.round(hud.metres).toLocaleString('en-US')}</span> m</p>
        <dl>
            <div><dt>Pressure</dt><dd>{Math.round(pressureAt(hud.metres)).toLocaleString('en-US')} atm</dd></div>
            <div><dt>Water</dt><dd>{temperatureAt(hud.metres).toFixed(1)} °C</dd></div>
            <div><dt>Sunlight</dt><dd>{light}</dd></div>
        </dl>
        {#if comparison}
            {#key comparison[0]}
                <p class="comparison" in:fade={{ duration: 600 }}>
                    {comparison[1]} <span>({comparison[0].toLocaleString('en-US')} m)</span>
                </p>
            {/key}
        {/if}
    </section>

    <DepthRail />

    {#each hud.blips as b (b.id)}
        <div class={['blip', { edge: b.edge }]} style:left="{b.x}px" style:top="{b.y}px" style:opacity={b.opacity}>
            <span>{b.name ?? 'Unknown'}, {b.metres} m</span>
        </div>
    {/each}

    {#if hud.banner}
        {#key hud.banner.id}
            <div class="banner" role="status" in:fade={{ duration: 900 }} out:fade={{ duration: 700 }}>
                <h2>{hud.banner.name}</h2>
                <p>{hud.banner.line}</p>
            </div>
        {/key}
    {:else if hud.hint}
        <p class="hint" role="status" transition:fade={{ duration: 300 }}>{hud.hint}</p>
    {:else if hud.history}
        {#key hud.history.id}
            <div class="banner history" role="status" in:fade={{ duration: 600, delay: 300 }} out:fade={{ duration: 300 }}>
                <h2>{hud.history.title}</h2>
                <p class="where">{hud.history.metres.toLocaleString('en-US')} m. {hud.history.where}</p>
                <p>{hud.history.text}</p>
            </div>
        {/key}
    {/if}

    {#if hud.tag}
        {#key hud.tag.id}
            <article class="tag" role="status" in:fly={{ y: 24, duration: 350 }} out:fade={{ duration: 250 }}>
                <h3>{hud.tag.name}</h3>
                <p class="latin">{hud.tag.latin}</p>
                <p>{hud.tag.fact}</p>
            </article>
        {/key}
    {/if}

    {#if hud.touch}
        <TouchControls input={game.input} />
    {/if}

    <div class={['controls', { touch: hud.touch }]}>
        <button class="big-button dive" aria-pressed={hud.diving} onclick={() => game.act('dive')}>
            {hud.diving ? 'Hold depth' : 'Dive'}{#if !hud.touch}<kbd>F</kbd>{/if}
        </button>
        <div class="tools">
            {#each tools as t (t.act)}
                <button class={['tool', { on: t.on }]} onclick={() => game.act(t.act)}>
                    {#if !hud.touch}<kbd>{t.key}</kbd>{/if}{t.label}
                </button>
            {/each}
        </div>
    </div>

    {#if !hud.touch && !hud.locked && !hud.arrived && !hud.logOpen}
        <p class="unlocked">Click the water to steer with the mouse. Press Esc to get the pointer back.</p>
    {/if}
</div>

<style>
    .hud {
        position: fixed;
        inset: 0;
        pointer-events: none;
        text-shadow: var(--shade);
    }

    /* The arrival screen speaks alone. */
    .quiet > :global(:not(.readings):not(.rail)) {
        visibility: hidden;
    }

    .readings {
        position: absolute;
        top: max(1.5rem, env(safe-area-inset-top));
        left: var(--edge);
    }

    .depth {
        font-size: 1.375rem;
        line-height: 1;
    }

    .number {
        font: 400 clamp(2.75rem, 7vmin, 4.25rem) / 1 var(--display);
        color: var(--mango);
        font-variant-numeric: tabular-nums;
    }

    dl {
        margin-top: 0.75rem;
        display: grid;
        gap: 0.15rem;
        font-size: 0.875rem;
    }

    dl div {
        display: grid;
        grid-template-columns: 5.25rem auto;
    }

    dt {
        opacity: 0.8;
    }

    dd {
        font-weight: 700;
    }

    .comparison {
        margin-top: 0.75rem;
        width: min(15rem, 44vw);
        font-size: 0.875rem;
        text-wrap: balance;
        color: var(--mango);
    }

    .comparison span {
        white-space: nowrap;
    }

    .blip {
        position: absolute;
        width: 26px;
        height: 26px;
        translate: -50% -50%;
        border: 2px solid #7feaff;
        border-radius: 50%;
        font-size: 0.8125rem;
    }

    .blip.edge {
        width: 14px;
        height: 14px;
        background: #7feaff;
    }

    .blip.edge span {
        left: 20px;
    }

    .blip span {
        position: absolute;
        left: 32px;
        top: 50%;
        translate: 0 -50%;
        white-space: nowrap;
        color: #c5f6ff;
    }

    .banner {
        position: absolute;
        top: 15%;
        left: 50%;
        width: min(34rem, 84vw);
        translate: -50% 0;
        text-align: center;
    }

    .banner h2 {
        font: 400 clamp(2.4rem, 7.5vmin, 4.5rem) / 1.05 var(--display);
        color: var(--foam);
    }

    .banner p {
        margin: 0.5rem auto 0;
        max-width: 28rem;
        text-wrap: balance;
    }

    .history h2 {
        font-size: clamp(1.5rem, 4vmin, 2.25rem);
        text-wrap: balance;
    }

    .history .where {
        margin-top: 0.35rem;
        font-size: 0.875rem;
        font-weight: 700;
        color: var(--mango);
    }

    .history p:last-child {
        margin-top: 0.35rem;
    }

    .hint {
        position: absolute;
        top: 20%;
        left: 50%;
        translate: -50% 0;
        width: max-content;
        max-width: 84vw;
        text-align: center;
        font-size: 1.125rem;
    }

    /* A paper specimen tag: the one light surface in the interface. */
    .tag {
        position: absolute;
        left: var(--edge);
        bottom: 11.5rem;
        width: min(20rem, 70vw);
        padding: 0.95rem 1.15rem 1.05rem 2.6rem;
        color: var(--ink);
        text-shadow: none;
        background: radial-gradient(circle at 1.3rem 50%, transparent 0.36rem, var(--coral) 0.38rem 0.6rem, #f4eedb 0.63rem);
        clip-path: polygon(1.1rem 0, 100% 0, 100% 100%, 1.1rem 100%, 0 calc(100% - 1.4rem), 0 1.4rem);
        font-size: 0.9375rem;
        line-height: 1.45;
    }

    .tag h3 {
        font: 400 1.375rem/1.15 var(--display);
    }

    .latin {
        margin-bottom: 0.4rem;
        font-style: italic;
        font-size: 0.8125rem;
        color: #45606b;
    }

    .controls {
        position: absolute;
        left: var(--edge);
        bottom: max(1.5rem, env(safe-area-inset-bottom));
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.9rem;
    }

    .dive {
        display: inline-flex;
        align-items: center;
        gap: 0.8rem;
        pointer-events: auto;
        text-shadow: none;
    }

    .tools {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem 1.25rem;
    }

    .tool {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.3rem 0;
        border: 0;
        background: none;
        font-size: 0.875rem;
        text-shadow: var(--shade);
        pointer-events: auto;
    }

    .tool:hover {
        color: var(--mango);
    }

    .tool.on kbd {
        background: var(--mango);
    }

    .unlocked {
        position: absolute;
        bottom: max(1.7rem, env(safe-area-inset-bottom));
        right: 9.5rem;
        max-width: 17rem;
        text-align: right;
        font-size: 0.8125rem;
    }

    .controls.touch {
        left: auto;
        right: 3.6rem;
        bottom: max(1.25rem, env(safe-area-inset-bottom));
        align-items: flex-end;
    }

    .controls.touch .tools {
        position: fixed;
        top: max(1rem, env(safe-area-inset-top));
        right: 3.2rem;
        flex-direction: column;
        align-items: flex-end;
        gap: 0;
    }

    .controls.touch .tool {
        min-height: 44px;
    }

    @media (max-width: 1100px) {
        .unlocked {
            display: none;
        }
    }

    @media (max-width: 700px) {
        .banner,
        .hint {
            top: 34%;
        }

        .tag {
            bottom: 13.5rem;
        }
    }
</style>
