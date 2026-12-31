# MY-GAME — Kaze Horizon

Japanese-inspired open-world automotive simulator built with **TypeScript**, **Three.js**, **Vite**, **Web Audio**, **Vitest**, and a real **Node.js WebSocket + HTTP** multiplayer/marketplace backend.

## Implemented Systems

- **Vehicle Physics (`src/physics/`)**:
  - 120Hz fixed-timestep 6-DOF rigid-body chassis simulation with weight transfer, inertia tensor, drag, and front/rear downforce.
  - Pacejka-inspired combined-slip Magic Formula tire model (`TireModel.ts`) with load sensitivity, tire temperature, tread wear, surface multipliers (asphalt, circuit, wet-asphalt, tunnel, cobble, gravel, grass), and dynamic rain wetness.
  - Realistic engine simulation (`EngineSim.ts`): RPM torque curves, inertia, turbo/twin-turbo/supercharger spool, blow-off valve detection, rev limiter, radiator cooling, overheating wear, and fuel consumption.
  - Drivetrain & transmission (`Transmission.ts`): Manual/automatic shifting, clutch engagement, gear/final-drive ratios, FWD/RWD/AWD splits, and open / 1-way / 1.5-way / 2-way LSD / welded differentials.
  - Four-wheel independent suspension (`Suspension.ts`) with spring/damper bump & rebound, anti-roll bars, progressive bump stops, ride height, camber, and Ackermann steering geometry.
  - Driver assists: ABS, TCS, ESC, subtle counter-steer assist.
- **Open World (`src/world/`)**:
  - Seamless 2400m × 2400m multi-biome Japanese map: Shinjuku Neon Loop, Wangan Bay Expressway (with bridge & tunnel), Mount Kaze Touge Pass, Kaze Grand Prix Circuit, Hinoki Forest Shrine gravel trail, Harbor Industrial Dragway.
  - Dynamic 24-hour day/night cycle, weather transitions (clear, overcast, fog, rain, storm), rain accumulation wetness, and reflective wet asphalt.
  - Ambient Japanese left-hand-drive traffic AI, neon towers, traditional houses, vermilion torii gates, instanced cedar & sakura trees, streetlamps, and guardrails.
- **Vehicles & Customization (`src/vehicles/`)**:
  - 8 original vehicles across JDM sports, drift, classic, supercar, hypercar, muscle, sedan, and off-road classes.
  - Multi-part procedural PBR meshes with functional headlights/brake/reverse lights, articulated suspension/steering/spinning wheels, brake calipers, liveries, aero kits, and RHD cockpit interiors.
  - Real physics-linked mechanical tuning (engine swaps, turbo/ECU/intake/weight/brake/clutch/aero stages, tire compounds, diff, final drive, ride height, springs, camber, brake bias, drift angle kit).
- **Racing & AI (`src/racing/`)**:
  - 7 disciplines: Street, Circuit, Highway, Touge Battle, Drift Trial, Drag Strip, and Gravel Time Trial.
  - AI rivals driving real `VehiclePhysics` along spline racing lines with corner braking and overtaking.
- **Audio, Input & Cameras (`src/audio/`, `src/input/`, `src/graphics/`)**:
  - Procedural Web Audio synthesizer: multi-harmonic RPM engine, turbo whine, BOV hiss, tire screech, wind, rain, gear shift pop, collision impact, horn, and cockpit low-pass filter.
  - Keyboard (rebindable), Gamepad API, and mobile touchscreen controls.
  - 6 cameras: Chase, Close Chase, Hood, Cockpit (RHD), Bumper, Free Orbit.
- **Multiplayer & Marketplace (`server/index.ts`, `src/network/`)**:
  - Real Node.js HTTP + WebSocket backend with persistent atomic JSON storage, account tokens, public/private session rooms, speed anti-cheat check, server-verified race rewards, and atomic vehicle marketplace trading.

## Commands

```bash
npm install
npm run dev          # Start client dev server (proxies /api & /ws to :8787)
npm run server       # Start real Node.js multiplayer & marketplace backend
npm run typecheck    # Strict TypeScript check
npm test             # Run Vitest unit + server integration tests
npm run build        # Production bundle
npm run test:e2e     # Real Chromium Playwright gameplay test
```
