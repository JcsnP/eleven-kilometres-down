# Eleven Kilometres Down

A browser game about taking a small yellow research submarine from the surface of the Pacific to the floor of the Mariana Trench. Built with Svelte 5, TypeScript and three.js. Every model, texture and sound is generated in code, so there are no asset files.

```sh
npm install
npm run dev      # play at http://localhost:5173
npm run build    # static site in dist/
npm run check    # types
npm test         # world generation tests
```

To put it online with Cloudflare Workers (settings in `wrangler.jsonc`):

```sh
npx wrangler login           # once, opens the browser
npm run preview:cloudflare   # try the build locally in Cloudflare's runtime
npm run deploy               # build and publish, public to anyone with the link
```

Add `?seed=42` to the address to get the same ocean every time.

## Controls

| Key | Action |
| --- | --- |
| W A S D or arrows | Move (left and right arrows turn) |
| Space / Shift | Up / down |
| F | Dive slowly on autopilot, or hold depth |
| Mouse, wheel | Steer, zoom |
| V | Third person or cockpit |
| L / E | Lights / sonar |
| J / M | Logbook / mute |

Touch devices get an on-screen stick and buttons.

## How it fits together

- `src/game/depth.ts`: zones, and the mapping from world units to real metres. The world is about 2,000 units deep, so a dive takes around seven minutes.
- `src/game/trivia.ts`: history cards and height comparisons, by depth. Add to the lists to add more.
- `src/game/field.ts`: the endless canyon, as a density function. `PROFILE` sets how wide it is at each depth.
- `src/game/surface-nets.ts`, `terrain.ts`: turn the field into chunks around the submarine and drop them behind it.
- `src/game/decor.ts`: corals, vents, sponges and everything else rooted to the rock, by depth.
- `src/game/creatures/`: `species.ts` is the list to edit, `models.ts` builds the meshes, `ocean-life.ts` spawns and moves them.
- `src/game/audio.ts`: ambience layers per depth and one-off sounds.
- `src/game/game.ts`: the loop. `MOODS` controls water colour, light and visibility by depth.
