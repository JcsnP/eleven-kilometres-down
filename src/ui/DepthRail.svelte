<script lang="ts">
    import { metresToWorld, ZONES } from '../game/depth';
    import { hud } from '../game/state.svelte';

    const total = metresToWorld(ZONES[ZONES.length - 1]!.bottom);
    const COLORS = ['#35b5c0', '#0a4f86', '#0b1a3c', '#120f26', '#2a1220'];
    const strata = ZONES.map((z, i) => ({
        ...z,
        color: COLORS[i],
        from: metresToWorld(z.top) / total,
        size: (metresToWorld(z.bottom) - metresToWorld(z.top)) / total,
    }));
</script>

<!-- A sounding line: each stratum is painted the colour of the water it stands for. -->
<div class="rail" aria-hidden="true">
    <div class="line">
        {#each strata as s, i (s.id)}
            <div class={['stratum', { here: i === hud.zone }]} style:flex-grow={s.size} style:background={s.color}>
                <span class="name">{s.name}</span>
                <span class="top">{s.top.toLocaleString('en-US')}</span>
            </div>
        {/each}
        <svg class="marker" style:top="{hud.rail * 100}%" viewBox="0 0 44 24">
            <path d="M15 1h8v7h-8z" fill="#ffc01e" />
            <rect x="2" y="5" width="32" height="16" rx="8" fill="#ffc01e" />
            <circle cx="27" cy="13" r="5" fill="#d8f6fa" stroke="#04202e" stroke-width="1.6" />
            <path d="M34 9l8 4-8 4z" fill="#ff5a36" />
        </svg>
    </div>
    <span class="end">10,935 m</span>
</div>

<style>
    .rail {
        position: absolute;
        top: max(1.75rem, env(safe-area-inset-top));
        bottom: max(1.75rem, env(safe-area-inset-bottom));
        right: max(1.75rem, env(safe-area-inset-right));
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 0.35rem;
        font-size: 0.75rem;
        text-shadow: var(--shade);
    }

    .line {
        position: relative;
        flex: 1;
        width: 12px;
        display: flex;
        flex-direction: column;
        border-radius: 6px;
        box-shadow: 0 0 0 2px rgb(238 247 241 / 0.85);
    }

    .stratum {
        position: relative;
    }

    .stratum:first-child {
        border-radius: 6px 6px 0 0;
    }

    .stratum:nth-last-child(2) {
        border-radius: 0 0 6px 6px;
    }

    .stratum span {
        position: absolute;
        right: 24px;
        white-space: nowrap;
        line-height: 1;
    }

    .top {
        top: -0.4em;
        opacity: 0.75;
    }

    .name {
        top: 50%;
        translate: 0 -50%;
        opacity: 0;
        margin-right: 14px;
        font-weight: 700;
        transition: opacity 500ms;
    }

    .here .name {
        opacity: 1;
    }

    .marker {
        position: absolute;
        right: -7px;
        width: 40px;
        translate: 0 -50%;
        filter: drop-shadow(0 1px 3px rgb(2 20 30 / 0.7));
        transition: top 200ms linear;
    }

    .end {
        opacity: 0.75;
        line-height: 1;
    }

    @media (max-width: 700px), (max-height: 480px) {
        .rail {
            right: 0.9rem;
        }

        .name,
        .top,
        .end {
            display: none;
        }
    }
</style>
