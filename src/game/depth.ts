/**
 * The world is vertically compressed: about 2,000 world units stand in for the
 * real 10,935 m, so a full descent takes minutes rather than hours.
 * Everything the player reads is in metres, everything the engine uses is in units.
 */
export type ZoneId = 'sunlight' | 'twilight' | 'midnight' | 'abyss' | 'hadal';

export interface Zone {
    id: ZoneId;
    name: string;
    line: string;
    /** Real depth in metres. */
    top: number;
    bottom: number;
}

export const MAX_METRES = 10935;
/** World depth (units, positive down) at which the trench floor sits. */
export const FLOOR_DEPTH = 1994;

/** [world units, metres] */
const MAP: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [220, 200],
    [560, 1000],
    [1000, 4000],
    [1400, 6000],
    [FLOOR_DEPTH - 5, MAX_METRES],
];

export const ZONES: readonly Zone[] = [
    {
        id: 'sunlight',
        name: 'Sunlight zone',
        line: 'Warm water, coral shelves, and almost everything you have ever seen on a plate.',
        top: 0,
        bottom: 200,
    },
    {
        id: 'twilight',
        name: 'Twilight zone',
        line: 'The last blue light. From here down, animals start making their own.',
        top: 200,
        bottom: 1000,
    },
    {
        id: 'midnight',
        name: 'Midnight zone',
        line: 'No sunlight reaches this water. Hot vents feed the walls instead.',
        top: 1000,
        bottom: 4000,
    },
    {
        id: 'abyss',
        name: 'Abyssal zone',
        line: 'Just above freezing. Food falls from above, slowly, as snow.',
        top: 4000,
        bottom: 6000,
    },
    {
        id: 'hadal',
        name: 'Mariana Trench',
        line: 'The hadal zone. Fewer people have reached its floor than have flown in space.',
        top: 6000,
        bottom: MAX_METRES,
    },
];

export function worldToMetres(units: number): number {
    if (units <= 0) return 0;
    for (let i = 1; i < MAP.length; i++) {
        const [w1, m1] = MAP[i]!;
        if (units <= w1) {
            const [w0, m0] = MAP[i - 1]!;
            return m0 + ((units - w0) / (w1 - w0)) * (m1 - m0);
        }
    }
    return MAX_METRES;
}

export function metresToWorld(metres: number): number {
    if (metres <= 0) return 0;
    for (let i = 1; i < MAP.length; i++) {
        const [w1, m1] = MAP[i]!;
        if (metres <= m1) {
            const [w0, m0] = MAP[i - 1]!;
            return w0 + ((metres - m0) / (m1 - m0)) * (w1 - w0);
        }
    }
    return MAP[MAP.length - 1]![0];
}

export function zoneIndexAt(metres: number): number {
    for (let i = 0; i < ZONES.length; i++) if (metres < ZONES[i]!.bottom) return i;
    return ZONES.length - 1;
}

/** Absolute pressure in atmospheres, including compression of seawater at depth. */
export function pressureAt(metres: number): number {
    return 1 + metres / 10.05 + (metres * metres) / 4.6e7;
}

/** Western Pacific temperature profile, °C. */
export function temperatureAt(metres: number): number {
    const t = 1.5 + 27 * Math.exp(-metres / 330);
    // Below ~4,500 m, pressure itself warms the water slightly.
    return t + Math.max(0, metres - 4500) * 0.00015;
}

/** Percentage of surface light left. */
export function sunlightAt(metres: number): number {
    return 100 * Math.exp(-metres / 43.4);
}
