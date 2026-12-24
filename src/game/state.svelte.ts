import type { Species } from './creatures/species';
import type { Zone } from './depth';
import type { HistoryEvent } from './trivia';

export interface Blip {
    id: number;
    x: number;
    y: number;
    name: string | null;
    metres: number;
    opacity: number;
    /** Out of view: drawn at the screen edge. */
    edge: boolean;
}

/** Everything the interface shows. The game writes it, Svelte renders it. */
export const hud = $state({
    ready: false,
    failed: null as string | null,
    phase: 'title' as 'title' | 'playing',
    metres: 0,
    /** Position down the depth rail, 0 to 1. */
    rail: 0,
    zone: 0,
    view: 'third' as 'third' | 'first',
    diving: false,
    lights: false,
    muted: false,
    locked: false,
    touch: false,
    logOpen: false,
    logged: [] as string[],
    /** Species just identified. */
    tag: null as Species | null,
    /** Zone just entered. */
    banner: null as Zone | null,
    /** History at the depth just passed. Waits for the banner and hint to clear. */
    history: null as HistoryEvent | null,
    /** Ids of all history passed so far, for the logbook. */
    passed: [] as string[],
    hint: null as string | null,
    arrived: false,
    seconds: 0,
    blips: [] as Blip[],
});
