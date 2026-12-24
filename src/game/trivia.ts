/** Something that happened, or came to rest, at a real depth. Shown once per dive on the way down. */
export interface HistoryEvent {
    id: string;
    /** Real depth in metres. */
    metres: number;
    title: string;
    where: string;
    text: string;
}

/** Sorted by depth. Leave about 300 m between entries so each card has time to be read. */
export const HISTORY: readonly HistoryEvent[] = [
    {
        id: 'lusitania', metres: 93, title: 'The Lusitania lies this deep', where: 'Off Ireland, 1915',
        text: 'A German submarine torpedoed the liner. She sank in 18 minutes.',
    },
    {
        id: 'scuba', metres: 332, title: 'The deepest scuba dive', where: 'Red Sea, 2014',
        text: 'Ahmed Gabr got here in about 12 minutes. Coming back up safely took around 14 hours.',
    },
    {
        id: 'hydra', metres: 534, title: 'The deepest divers at work in the open sea', where: 'Off Marseille, 1988',
        text: 'Breathing a mix that was half hydrogen, they connected a pipeline, then spent 18 days decompressing.',
    },
    {
        id: 'bathysphere', metres: 923, title: 'The first people to see the deep', where: 'Off Bermuda, 1934',
        text: 'William Beebe and Otis Barton hung here in a steel ball, until the cable had almost run out.',
    },
    {
        id: 'alvin', metres: 1515, title: 'The lunch that would not rot', where: 'Off Cape Cod, 1968',
        text: 'The submersible Alvin sank here. Its crew escaped, but their sandwiches did not. Ten months later they were soggy and still edible.',
    },
    {
        id: 'vents', metres: 2500, title: 'Life found without sunlight', where: 'Galápagos Rift, 1977',
        text: 'Scientists in Alvin came across hot vents crowded with animals that depend on chemicals instead of light.',
    },
    {
        id: 'endurance', metres: 3008, title: 'Shackleton’s Endurance lies this deep', where: 'Weddell Sea, 1915',
        text: 'Crushed by Antarctic ice. She was found in 2022, upright, with her name still on the stern.',
    },
    {
        id: 'titanic', metres: 3800, title: 'The Titanic lies this deep', where: 'North Atlantic, 1912',
        text: 'She hit an iceberg on her first voyage. It took 73 years to find her, broken in two.',
    },
    {
        id: 'bismarck', metres: 4790, title: 'The Bismarck lies this deep', where: 'North Atlantic, 1941',
        text: 'The German battleship sank on her first mission. Robert Ballard, who had helped find the Titanic, found her in 1989.',
    },
    {
        id: 'indianapolis', metres: 5500, title: 'The USS Indianapolis lies this deep', where: 'Philippine Sea, 1945',
        text: 'Sunk days after delivering parts of the Hiroshima bomb. Her wreck was missing for 72 years.',
    },
    {
        id: 'roberts', metres: 6865, title: 'The USS Samuel B. Roberts lies this deep', where: 'Philippine Sea, 1944',
        text: 'A small escort ship that took on far bigger warships. When found in 2022, she was the deepest wreck known.',
    },
    {
        id: 'snailfish', metres: 8336, title: 'The deepest fish ever filmed', where: 'Izu-Ogasawara Trench, 2022',
        text: 'A young snailfish swam up to a baited camera. Fish probably cannot live much deeper than this.',
    },
    {
        id: 'trieste', metres: 9875, title: 'A bang shakes the Trieste', where: 'Mariana Trench, 1960',
        text: 'A window in the entrance tunnel had cracked. Jacques Piccard and Don Walsh kept going, and were the first to reach the bottom.',
    },
];

/** [metres, what to say from that depth on], sorted by depth. */
export const COMPARISONS: ReadonlyArray<readonly [number, string]> = [
    [93, 'Deeper than the Statue of Liberty is tall'],
    [139, 'Deeper than the Great Pyramid is tall'],
    [330, 'Deeper than the Eiffel Tower is tall'],
    [443, 'Deeper than the Empire State Building is tall'],
    [632, 'Deeper than the Shanghai Tower is tall'],
    [828, 'Deeper than the Burj Khalifa is tall'],
    [979, 'Deeper than Angel Falls is high'],
    [1857, 'Deeper than the Grand Canyon'],
    [2918, 'Deeper than Mount Olympus is high'],
    [3776, 'Deeper than Mount Fuji is high'],
    [4806, 'Deeper than Mont Blanc is high'],
    [5895, 'Deeper than Kilimanjaro is high'],
    [6961, 'Deeper than Aconcagua is high'],
    [8091, 'Deeper than Annapurna is high'],
    [8611, 'Deeper than K2 is high'],
    [8849, 'Deeper than Mount Everest is high'],
    [10700, 'As far down as airliners fly up'],
];

/** The largest thing the submarine has already out-dived, or null near the surface. */
export function comparisonAt(metres: number): (typeof COMPARISONS)[number] | null {
    return COMPARISONS.findLast(([m]) => metres >= m) ?? null;
}
