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

- **Procedural world.** An endless, curving highway that moves between five biomes:
  - a palm-lined seaside promenade;
  - a downtown canyon of glass towers;
  - a cable-stayed bridge over the bay;
  - pine forest on rolling hills above a rocky shore;
  - lit road tunnels bored through the hills, with portals, lamp rows and real darkness inside.

  It has a sky shader with sun, clouds and a city skyline, street lights, billboards and
  overhead gantry signs. The water has layered swell, close-up ripples, Fresnel sky
  reflection, crest scatter and a sharp sun glint with sparkles.
- **Living nature.** The forests have layered, drooping pines, bushes and moss-topped
  boulders. Every tree and bush has its own tint and sways in the wind. The grass varies
  in colour across the hills, with dry patches. The asphalt has large-scale tone changes,
  repair patches and, in the rain, puddles that reflect the street lights.
- **Living city blocks.** Buildings come in five facade styles (glass towers, offices,
  residential, art deco and red brick).
  - **Real rooms behind the glass.** Every window looks into a room with depth (interior
    mapping): walls, floor, ceiling lights, furniture, screens, doors and blinds. Rooms are
    lit by day and glow at night.
  - **Shops.** Shops at street level have shelves, counters and lights inside. Closed ones
    have roll-down shutters.
  - **Glass** reflects the sky, the sun and the lit buildings across the street, with a
    slightly different angle on every pane.
  - **Weathering:** grime streaks, cornice shadows and ambient occlusion at corners and at
    the base.
  - Setback crowns and rooftop kits (parapets, AC units, water tanks, stair housings).
    Antennas carry blinking red lights.
- **Seamless streaming.** The world streams in 40 m chunks that are recycled in place. New
  scenery fades in with a dithered dissolve instead of popping, and the rebuild budget adapts
  when the car outruns the streamer.
- **Seven tracks**, each with its own layout character and time of day:
  - **Sunset Coast**: palm-lined seafront, downtown towers and the bay bridge.
  - **Neon Downtown**: tight, twisting, rain-soaked canyons of glass and neon at midnight.
  - **Harbor Bridges**: long sweeping spans high over the bay in daylight.
  - **Dawn Ridge**: rolling hills and fast esses at first light.
  - **Alpine Pass**: pine forest, hillside switchbacks and tunnels in bright daylight.
  - **Midnight Expressway**: a fast night run through downtown, long tunnels and bridges.
  - **Pine Lake**: golden hour along the water, through woods and lakeside towns.
- **Four times of day:** sunset, night (lit windows, light pools, headlights), day and dawn.
  By default each track uses its own; Settings can force one.
- **Rain.** GPU-animated rain streaks, a wet, glossy road that reflects the lights, an overcast
  sky, tyre spray and a rain ambience. Neon Downtown is wet by default; Settings can turn rain
  on or off anywhere.
- **HDR rendering:** bloom on lamps, tail lights, headlights and neon (stronger at night), ACES
  tone mapping, MSAA and a lens vignette. Bloom is off on the Low preset.
- **18 detailed cars**, from hot hatches and a super-SUV to a W16 hypercar. They are built from
  lofted body surfaces with real wheel arches, lights, spoilers, diffusers and spinning, steering
  wheels. Each car has its own acceleration, top speed, handling, nitro capacity and engine
  sound. A **performance index (PI)** and class badge (D, C, B, A, S, S+) sum up every car and
  rise as you upgrade it.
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
- **Career.** 25 events in five tiers (Rookie, Street, Pro, Elite, Legend) that mix every
  mode and track. Each event has three star goals, such as a finishing place, a score or a
  time. Stars pay coins and unlock the next tier, 75 in all. Each event shows a suggested PI
  next to your car's.
- **Ten more modes:**
  - **Daily Challenge.** A new road every day: the same track, time of day, weather and traffic
    for every player, with a target score. Endless rules (3 lives). The first clear each day pays
    500 coins, plus 100 for each day of your streak (up to +500).
  - **Street Race.** Eight cars on a closed road with no traffic: you against seven AI drivers
    over 5 km, starting from a grid. A progress bar shows the field, and the results screen
    shows the finishing order. Coins are paid by finishing place.
  - **Championship.** Five rounds on five different tracks, with points for every finish
    (10-8-6-5-4-3-2-1). The top three overall win a coin prize.
  - **Duel.** One on one against a top driver over 3 km, side by side from the start.
  - **Pursuit.** Three police interceptors chase you through traffic, and you must escape
    over 5 km. The closer they get, the faster the BUSTED meter fills, and being boxed in
    fills it faster still. Crashes don't end the run but they add heat. Lose every unit by
    more than 320 m for an EVADED bonus. Escaping pays 320 coins.
  - **Speed Trap.** Eight speed cameras through traffic; each one scores the speed you carry
    through it.
  - **Knockout.** Through live traffic, a gate closes every kilometre and the last car through
    it is out. Be the last one standing.
  - **Thrill Ride.** Sixty seconds in rush-hour traffic. Near misses score triple and add
    2 seconds; crashes cost 5 seconds.
  - **Endless.** You have 3 lives and the traffic thickens as you go.
  - **Time Attack.** Checkpoint gates add time and crashes cost 3 seconds.
- **Trophies.** Twenty one-time achievements (Four Hundred, Five Hundred, Daredevil,
  Champion, Street Legend, Escape Artist and more), each paying coins, listed on the Trophies screen in
  the main menu.
- **Car mastery.** Every kilometre you drive in a car counts towards its mastery. There are
  ten levels, and each one pays coins. The garage shows your progress and the results
  screen shows what you gained.
- **Photo mode.** Pause and open the camera to orbit the car freely: drag to orbit, pinch
  or scroll to zoom, and slide to set the field of view. Pick a filter (vivid, warm, cool or
  noir) and save a PNG.
- **Daily login reward.** Seven days of growing rewards (coins plus free boosters) for coming
  back each day in a row.
- **AI racers** (BLAZE, NOVA, RONIN, VIPER, KITE, MAKO and JUNO) each have a driving style:
  - *Aggressive* drivers block you when you close in from behind and burn nitro early.
  - *Tacticians* live in the slipstream, slingshot past and save nitro for the line.
  - *Steady* drivers rarely make a mistake.

  Everyone picks lanes, slipstreams, pulls out of a tow to pass, makes the odd mistake, sprints
  for the line in the last 700 m and leans on you door to door. The field is tuned to your car's
  stock top speed, so every car can win and upgrades give a real edge. **AI difficulty** (Easy,
  Normal, Hard) changes their pace, mistakes and blocking, and the race coins (-20% / +35%).
- **Garage and Upgrade Station.** Browse, unlock and select cars. Each car you own has seven
  parts, each with six levels:
  - Engine: top speed.
  - Turbo: acceleration.
  - Nitro Tank: nitro duration.
  - Booster: nitro speed.
  - Grip: handling.
  - Aero Kit: top speed and handling.
  - Lightweight: acceleration and handling.
- **Paint shop.** Repaint any car you own in 16 colours with five finishes (gloss, metallic,
  matte, pearl and chrome). You can also choose a rim colour and a neon underglow, and see the
  change live before you pay.
- **Boosters.** One-use items bought in the Upgrade Station and equipped on the mode screen
  before a race:
  - Rocket Start: a guaranteed launch with a long boost.
  - Spare Tank: a second full nitro tank.
  - Crash Shield: shrugs off your first big crash.
  - Overdrive: +6% top speed for one race.
  - Coin Doubler: doubles the race's coins.
  - XP Doubler: doubles the race's XP.
- **Driver level and missions.** Every race earns XP, and each level-up pays coins. Three
  missions are always active, such as "make 25 near misses" or "win a Duel". Completing one
  pays coins and XP and deals a new one.
- Progress is saved in `localStorage`.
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

| Car           |  Price | Top speed | Engine          |
| ------------- | -----: | --------: | --------------- |
| Vortex GT     |   free |  288 km/h | V6              |
| Kaze R        |    350 |  302 km/h | turbo 4         |
| Dune Raider   |    550 |  306 km/h | turbo 4         |
| Ronin Drift   |    700 |  314 km/h | turbo 4         |
| Thunder V8    |    800 |  326 km/h | V8              |
| Hornet RS     |    950 |  318 km/h | turbo 4         |
| Stallion GT   |  1,100 |  336 km/h | V8              |
| Brutus TRX    |  1,300 |  330 km/h | supercharged V8 |
| Aero EV       |  1,500 |  340 km/h | electric        |
| Falcon 300R   |  2,100 |  356 km/h | V12             |
| Neon Spectre  |  2,600 |  366 km/h | V10             |
| Titan GTR     |  3,300 |  378 km/h | V8              |
| Phantom X     |  4,200 |  394 km/h | V12             |
| Volt One      |  5,200 |  386 km/h | electric        |
| Zephyr S      |  6,200 |  410 km/h | V12             |
| Apex LM       |  7,500 |  420 km/h | V10             |
| Nebula X      | 10,000 |  445 km/h | electric        |
| Omega W16     | 14,000 |  470 km/h | quad-turbo W16  |

Top speeds are stock. A fully upgraded engine and aero kit add about 23%, the Overdrive booster
adds 6%, and nitro adds another 25–37% on top.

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
index.html              all UI screens (menu, modes, career, garage, paint shop, HUD, pause, results, settings)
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
tests/                  unit tests (track, physics, scoring, traffic fairness, save data, career)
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
