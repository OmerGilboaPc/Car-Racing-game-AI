# STREET RUSH

A fast, neon-lit 3D arcade racer that runs in the browser on iPhone, Android and desktop.
Weave through coastal-city traffic at sunset, chain near misses for huge multipliers, hunt down
rival racers, and earn coins to unlock faster cars.

Built with **Three.js + TypeScript + Vite**. Every model, texture, sound and music track is
generated procedurally in code. There are no downloaded assets, no backend, no accounts, and
no external services.

**Play:** `https://omergilboapc.github.io/Car-Racing-game-AI/` (live once GitHub Pages is
enabled, see [Deployment](#deploying-to-github-pages)).

---

## Features

- **Procedural coastal city.** An endless, curving highway that moves between a palm-lined
  seaside promenade, a downtown canyon of glass towers and a cable-stayed bridge over the bay.
  It has a sky shader with sun, clouds and a city skyline, an animated sea with sun glitter,
  street lights, billboards and overhead gantry signs.
- **Three times of day:** sunset (default), night (lit windows, light pools, headlights) and day.
- **6 detailed sports cars**, built from lofted body surfaces with real wheel arches, lights,
  spoilers, diffusers and spinning, steering wheels. Each car has its own acceleration, top speed,
  handling, nitro capacity and engine sound.
- **Arcade handling.** The car yaws into a turn instead of sliding sideways. The rear steps out
  a little at speed and the car straightens up by itself when you let go. Body roll, a camera that
  leans and looks into the turn, tyre smoke and tyre squeal all respond to how hard you corner.
- **Traffic AI** that follows the car ahead, signals before changing lanes and never forms an
  unpassable wall. Six civilian vehicle types are drawn with GPU instancing.
- **Rival racers** appear about every 2 km in Endless and Time Attack. Overtake one for a big bonus.
- **Slipstream.** Tuck in 4–30 m behind any car for extra top speed and a slow nitro refill.
- **Nitro** with exhaust flames, speed lines, a wider field of view and camera shake.
  **Boost pads** and **nitro canisters** sit on the road.
- **Scoring:** points for distance, overtakes and near misses, and a combo chain that builds a
  multiplier of up to x5. After every run you earn garage coins: 1 per 300 points, plus 25 for
  each rival you beat.
- **Four modes:**
  - **Endless.** You have 3 lives and the traffic thickens as you go.
  - **Time Attack.** Checkpoint gates add time and crashes cost 3 seconds.
  - **Street Race.** You against five AI drivers over 5 km of traffic. Finish first to win.
    Coins are paid by finishing place.
  - **Knockout.** A gate closes every kilometre and the last car through it is out. Be the last
    one standing.
- **AI racers** (BLAZE, NOVA, RONIN, VIPER and KITE) pick lanes through traffic, slipstream,
  use nitro on clear road and lean on you door to door. The field is tuned to your car's top
  speed, so every car in the garage can win. A live standings board shows the gaps.
- **Garage.** Browse, unlock and select cars. Progress is saved in `localStorage`.
- **Procedural audio** through the Web Audio API: an engine synth per car with gear shifts,
  wind, nitro hiss, tyre squeal, barrier scrape, crashes, UI sounds and a synthwave soundtrack.
- **Mobile first:**
  - Large multi-touch buttons. You can slide a thumb between GAS and NITRO.
  - Safe-area aware layout for notched iPhones.
  - A rotate prompt in portrait, and the race pauses if the phone is rotated mid-race.
  - Auto pause when the app goes to the background.
  - Optional auto-accelerate.
- **Adaptive performance:**
  - Quality presets, plus dynamic resolution scaling in Auto mode.
  - A 30 FPS battery saver.
  - Instanced scenery and traffic, chunked road geometry rewritten in place, and no
    allocations in the frame loop.

## Controls

| Action     | Keyboard            | Touch                | Gamepad          |
| ---------- | ------------------- | -------------------- | ---------------- |
| Steer      | ← → / A D           | ◀ ▶ buttons          | Left stick / D-pad |
| Accelerate | ↑ / W               | GAS                  | RT               |
| Brake      | ↓ / S               | BRAKE                | LT               |
| Nitro      | Space / Shift / N   | NITRO                | A / RB           |
| Pause      | Esc / P             | ❚❚ button            | Start            |
| Restart    | R                   | Pause → Restart      |                  |
| Mute       | M                   | Settings             |                  |

## Cars

| Car           | Price | Top speed | Engine          |
| ------------- | ----: | --------: | --------------- |
| Vortex GT     |  free |  250 km/h | V6              |
| Kaze R        |   350 |  262 km/h | turbo 4         |
| Thunder V8    |   800 |  284 km/h | V8              |
| Aero EV       | 1,500 |  296 km/h | electric        |
| Neon Spectre  | 2,600 |  318 km/h | V10             |
| Phantom X     | 4,200 |  342 km/h | V12             |

---

## Development

Requirements: **Node.js 20.19+** (22 recommended).

```bash
npm ci            # install exact dependency versions
npm run dev       # dev server on http://localhost:5173 (also reachable from your phone on the LAN)
npm test          # unit tests (Vitest)
npm run build     # type-check + production build into dist/
npm run preview   # serve the production build locally
```

To test the production build exactly as GitHub Pages will serve it (under the repository sub-path):

```bash
BASE_PATH=/Car-Racing-game-AI/ npm run build
BASE_PATH=/Car-Racing-game-AI/ npm run preview
# open http://localhost:4173/Car-Racing-game-AI/
```

### How the base path works

GitHub Pages serves a project site from `https://<user>.github.io/<repository>/`, so every asset
URL must start with `/<repository>/`. `vite.config.ts` reads the `BASE_PATH` environment variable.
The deploy workflow sets it to `/${{ github.event.repository.name }}/`, so the build follows the
repository's name even if you rename it. Without `BASE_PATH`, the build uses a relative base
(`./`), which works on any static host or sub-folder.

### Project structure

```
index.html              all UI screens (menu, mode select, garage, HUD, pause, game over, settings)
public/                 icons + web app manifest (copied as-is)
src/main.ts             boot sequence, loading screen, main loop, lifecycle (pause on hide)
src/core/               renderer/quality presets, input (keyboard, touch, gamepad), math utils
src/world/              procedural track, road chunks, scenery, sky, sea, fog, textures, signage
src/vehicles/           loft-based procedural car builder + car/traffic designs
src/game/               game state machine, player physics, traffic AI, pickups, scoring, camera, save data
src/fx/                 particles (flames, sparks, smoke), glow sprites, speed lines
src/audio/              Web Audio engine synth, sound effects and music sequencer
src/ui/                 DOM UI controller (HUD, popups, garage, settings)
src/styles/main.css     neon UI theme
tests/                  unit tests (track, physics, scoring, traffic fairness, save data)
dev/                    developer harness pages (world/car viewers); not part of the build
.github/workflows/      CI: test, build and deploy to GitHub Pages
```

The pages in `dev/` are visual test harnesses. They work while `npm run dev` is running:

- `/dev/world.html?s=1200&atm=night&view=aerial` shows a world view.
- `/dev/cars.html?view=side` shows the car showroom.

---

## Deploying to GitHub Pages

The workflow `.github/workflows/deploy.yml` runs on every push to `main`. It installs the
dependencies, runs the unit tests, builds with the correct base path and publishes `dist/` to
GitHub Pages. Pull requests are built and tested but not deployed.

**One-time setup** (needs repository admin rights):

1. On GitHub, open the repository and go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Merge the game into the `main` branch, or push to `main`.
4. Open the **Actions** tab and wait for **Build & Deploy to GitHub Pages** to finish (about
   1–2 minutes).
5. The game is live at **https://omergilboapc.github.io/Car-Racing-game-AI/**.

After that, every push to `main` redeploys automatically. You can also redeploy by hand from
**Actions → Build & Deploy to GitHub Pages → Run workflow** on `main`.

### Troubleshooting

- **The deploy job fails with "Get Pages site failed" or "Not Found".** Pages is not enabled yet,
  or its source is not set to *GitHub Actions*. Do the one-time setup above, then re-run the
  workflow.
- **The page is blank or assets return 404.** Make sure the site was built by the workflow, or
  with `BASE_PATH=/<repository>/`.
- **There is no sound on iPhone.** Audio starts after the first tap, as Safari requires. Also
  check that the ringer switch is not on silent and that the in-game volume is up.
- **Low frame rate.** In Settings, set Graphics to **Low** or turn on **Battery saver**. *Auto*
  lowers the resolution, and then the quality level, by itself when the frame rate drops.

## Credits & licenses

- [three.js](https://threejs.org) (MIT).
- Fonts: [Orbitron](https://fonts.google.com/specimen/Orbitron) and
  [Rajdhani](https://fonts.google.com/specimen/Rajdhani), under the SIL Open Font License. They
  are self-hosted through Fontsource, so the game makes no requests to Google Fonts.
- The game is original. All 3D models, textures, sounds and music are generated procedurally at
  runtime. Every brand, sign and billboard name is fictional.
