import type { BufferGeometry } from 'three';
import * as model from './models';

/**
 * school: many instances moving together. cruise: swims with purpose.
 * drift: hangs in the water. floor: lives on the ground. upright: drifts, body vertical.
 */
export type Behaviour = 'school' | 'cruise' | 'drift' | 'floor';
export type Call = 'whale' | 'dolphin' | 'clicks';

export interface Species {
    id: string;
    name: string;
    latin: string;
    /** Real depth range in metres. */
    depth: readonly [number, number];
    fact: string;
    behaviour: Behaviour;
    /** Length in world units. Small animals are enlarged so they can be seen. */
    size: number;
    count?: number;
    speed: number;
    /** Swimming rhythm, radians per second. */
    beat: number;
    wave: number;
    glow?: number;
    flicker?: number;
    roughness?: number;
    metalness?: number;
    jelly?: boolean;
    opacity?: number;
    /** How often it is picked compared to others at the same depth. */
    weight: number;
    call?: Call;
    build: () => BufferGeometry;
}

export const SPECIES: readonly Species[] = [
    // Sunlight
    {
        id: 'blue-tang', name: 'Blue tang', latin: 'Paracanthurus hepatus', depth: [4, 45],
        fact: 'Carries a scalpel-sharp spine on each side of its tail.',
        behaviour: 'school', size: 1.1, count: 34, speed: 3.2, beat: 11, wave: 5, roughness: 0.35, weight: 3, build: model.blueTang,
    },
    {
        id: 'anthias', name: 'Sea goldie', latin: 'Pseudanthias squamipinnis', depth: [4, 60],
        fact: 'Every one is born female. When the lead male dies, a female becomes male.',
        behaviour: 'school', size: 0.8, count: 60, speed: 2.8, beat: 13, wave: 5, roughness: 0.4, weight: 3, build: model.anthias,
    },
    {
        id: 'green-turtle', name: 'Green sea turtle', latin: 'Chelonia mydas', depth: [2, 110],
        fact: 'Named for the colour of its fat, not its shell.',
        behaviour: 'cruise', size: 2.6, speed: 2, beat: 1.9, wave: 1.2, weight: 2, build: model.turtle,
    },
    {
        id: 'moon-jelly', name: 'Moon jelly', latin: 'Aurelia aurita', depth: [3, 130],
        fact: 'Has no brain, heart or lungs, and is about 95% water.',
        behaviour: 'drift', size: 1.5, count: 9, speed: 0.4, beat: 2.3, wave: 2.4, jelly: true, opacity: 0.6, weight: 2, build: model.moonJelly,
    },
    {
        id: 'reef-manta', name: 'Reef manta ray', latin: 'Mobula alfredi', depth: [8, 300],
        fact: 'The spots on its belly are as individual as a fingerprint.',
        behaviour: 'cruise', size: 6, speed: 4, beat: 1.5, wave: 1.4, weight: 2, build: model.manta,
    },
    {
        id: 'dolphin', name: 'Bottlenose dolphin', latin: 'Tursiops truncatus', depth: [2, 180],
        fact: 'Each one has a signature whistle that works like a name.',
        behaviour: 'school', size: 3.2, count: 5, speed: 7, beat: 5, wave: 3, roughness: 0.3, weight: 1.6, call: 'dolphin', build: model.dolphin,
    },
    {
        id: 'hammerhead', name: 'Scalloped hammerhead', latin: 'Sphyrna lewini', depth: [20, 500],
        fact: 'The wide head spreads out the pores it uses to sense electric fields.',
        behaviour: 'school', size: 4.2, count: 4, speed: 4.4, beat: 3.6, wave: 5, weight: 1.6, build: model.hammerhead,
    },
    {
        id: 'humpback', name: 'Humpback whale', latin: 'Megaptera novaeangliae', depth: [8, 260],
        fact: 'Males in one ocean all sing the same song, and it changes every year.',
        behaviour: 'cruise', size: 19, speed: 3.4, beat: 0.9, wave: 2, weight: 1.4, call: 'whale', build: model.humpback,
    },
    // Twilight
    {
        id: 'swordfish', name: 'Swordfish', latin: 'Xiphias gladius', depth: [150, 900],
        fact: 'Heats its eyes and brain so it can see fast prey in cold water.',
        behaviour: 'cruise', size: 4.6, speed: 8, beat: 6, wave: 5, roughness: 0.3, metalness: 0.2, weight: 1.4, build: model.swordfish,
    },
    {
        id: 'nautilus', name: 'Chambered nautilus', latin: 'Nautilus pompilius', depth: [120, 700],
        fact: 'Its relatives were already jetting around the sea 500 million years ago.',
        behaviour: 'drift', size: 2, count: 3, speed: 0.6, beat: 2, wave: 3, roughness: 0.3, weight: 1.6, build: model.nautilus,
    },
    {
        id: 'lanternfish', name: 'Spotted lanternfish', latin: 'Myctophum punctatum', depth: [240, 1050],
        fact: 'Lanternfish shoals are so dense that early sonar mistook them for the seabed.',
        behaviour: 'school', size: 0.75, count: 70, speed: 2.4, beat: 10, wave: 5, glow: 1, flicker: 0.3, metalness: 0.4, weight: 3, build: model.lanternfish,
    },
    {
        id: 'hatchetfish', name: 'Marine hatchetfish', latin: 'Argyropelecus aculeatus', depth: [220, 900],
        fact: 'Lights its belly to match the glow above and erase its own shadow.',
        behaviour: 'school', size: 0.8, count: 40, speed: 1.4, beat: 9, wave: 5, glow: 1, metalness: 0.55, roughness: 0.25, weight: 2.4, build: model.hatchetfish,
    },
    {
        id: 'giant-squid', name: 'Giant squid', latin: 'Architeuthis dux', depth: [380, 1150],
        fact: 'Eyes the size of dinner plates. Nobody filmed one at depth until 2012.',
        behaviour: 'cruise', size: 15, speed: 3, beat: 1.7, wave: 4, weight: 1.6, build: model.giantSquid,
    },
    {
        id: 'sperm-whale', name: 'Sperm whale', latin: 'Physeter macrocephalus', depth: [260, 1900],
        fact: 'Can hold its breath for over an hour, and makes the loudest clicks of any animal.',
        behaviour: 'cruise', size: 21, speed: 3.6, beat: 0.9, wave: 2, weight: 1.3, call: 'clicks', build: model.spermWhale,
    },
    {
        id: 'siphonophore', name: 'Giant siphonophore', latin: 'Praya dubia', depth: [500, 1500],
        fact: 'A colony of clones on one string. It can outgrow a blue whale.',
        behaviour: 'cruise', size: 38, speed: 0.7, beat: 0.8, wave: 7, glow: 1.1, flicker: 0.35, weight: 1.6, build: model.siphonophore,
    },
    // Midnight
    {
        id: 'vampire-squid', name: 'Vampire squid', latin: 'Vampyroteuthis infernalis', depth: [650, 1900],
        fact: 'Neither vampire nor squid. It lives on falling scraps, and startles attackers with glowing slime.',
        behaviour: 'drift', size: 2.2, count: 2, speed: 0.6, beat: 1.7, wave: 2.5, glow: 1, weight: 1.7, build: model.vampireSquid,
    },
    {
        id: 'atolla', name: 'Crown jelly', latin: 'Atolla wyvillei', depth: [1000, 4200],
        fact: 'When grabbed, it flashes a ring of blue light to call in something bigger.',
        behaviour: 'drift', size: 2, count: 4, speed: 0.4, beat: 1.9, wave: 2.2, glow: 1.1, flicker: 0.8, jelly: true, opacity: 0.85, weight: 2, build: model.atolla,
    },
    {
        id: 'anglerfish', name: 'Humpback anglerfish', latin: 'Melanocetus johnsonii', depth: [1000, 4300],
        fact: 'The light on her lure is made by bacteria. The males are as small as a thumbnail.',
        behaviour: 'cruise', size: 2.4, speed: 0.9, beat: 2.6, wave: 5, glow: 1, flicker: 0.4, roughness: 0.6, weight: 2.4, build: model.anglerfish,
    },
    {
        id: 'viperfish', name: 'Viperfish', latin: 'Chauliodus sloani', depth: [900, 2900],
        fact: 'Its fangs do not fit in its mouth. They curve back almost to its eyes.',
        behaviour: 'school', size: 2, count: 4, speed: 2.4, beat: 4.6, wave: 8, glow: 1, metalness: 0.4, roughness: 0.3, weight: 2, build: model.viperfish,
    },
    {
        id: 'gulper-eel', name: 'Gulper eel', latin: 'Eurypharynx pelecanoides', depth: [1100, 3300],
        fact: 'Can swallow prey bigger than itself. The light on its tail is a decoy.',
        behaviour: 'cruise', size: 4.6, speed: 1.6, beat: 2.6, wave: 8, glow: 1, weight: 2, build: model.gulperEel,
    },
    // Abyss
    {
        id: 'dumbo', name: 'Dumbo octopus', latin: 'Grimpoteuthis', depth: [3000, 7000],
        fact: 'The deepest-living octopus family. It swims by flapping its ears.',
        behaviour: 'drift', size: 2.4, count: 2, speed: 0.8, beat: 2.2, wave: 2, weight: 2.4, build: model.dumbo,
    },
    {
        id: 'headless-chicken', name: 'Headless chicken monster', latin: 'Enypniastes eximia', depth: [2600, 5600],
        fact: 'A sea cucumber that got up and swam. That really is its nickname.',
        behaviour: 'drift', size: 2, count: 3, speed: 0.6, beat: 1.9, wave: 1.8, glow: 0.9, jelly: true, opacity: 0.85, weight: 2, build: model.seaDragonCucumber,
    },
    {
        id: 'tripod-fish', name: 'Tripod fish', latin: 'Bathypterois grallator', depth: [3700, 4900],
        fact: 'Stands on fin rays up to a metre long and waits for dinner to drift into its fins.',
        behaviour: 'floor', size: 2.2, count: 3, speed: 0, beat: 1, wave: 2, weight: 6, build: model.tripodfish,
    },
    {
        id: 'sea-pig', name: 'Sea pig', latin: 'Scotoplanes globosa', depth: [3700, 6500],
        fact: 'Marches across the mud in herds, all facing into the current.',
        behaviour: 'floor', size: 1.4, count: 9, speed: 0.12, beat: 1.6, wave: 4, roughness: 0.35, weight: 6, build: model.seaPig,
    },
    // Hadal
    {
        id: 'cusk-eel', name: 'Hadal cusk-eel', latin: 'Abyssobrotula galatheae', depth: [5000, 8370],
        fact: 'One was trawled up from 8,370 m in 1970, a record that stood for decades.',
        behaviour: 'cruise', size: 2.6, speed: 1.3, beat: 2.6, wave: 7, weight: 1.8, build: model.cuskEel,
    },
    {
        id: 'mariana-snailfish', name: 'Mariana snailfish', latin: 'Pseudoliparis swirei', depth: [6100, 8100],
        fact: 'Top predator of the trench. Its bones are partly cartilage and its skull is not fully closed.',
        behaviour: 'school', size: 1.8, count: 6, speed: 1.4, beat: 4, wave: 6, roughness: 0.3, weight: 3, build: model.snailfish,
    },
    {
        id: 'hadal-cucumber', name: 'Swimming sea cucumber', latin: 'Peniagone', depth: [5600, 10935],
        fact: 'Below 8,000 m, sea cucumbers make up most of the animal weight on the trench floor.',
        behaviour: 'drift', size: 1.6, count: 5, speed: 0.5, beat: 1.8, wave: 4, glow: 0.8, jelly: true, opacity: 0.9, weight: 2, build: model.hadalCucumber,
    },
    {
        id: 'hirondellea', name: 'Trench amphipod', latin: 'Hirondellea gigas', depth: [6500, 10935],
        fact: 'Lives in Challenger Deep, and can digest sunken wood.',
        behaviour: 'school', size: 0.7, count: 44, speed: 2.2, beat: 16, wave: 4, weight: 2.6, build: model.amphipod,
    },
];
