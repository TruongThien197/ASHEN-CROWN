<div align="center">

# ASHEN CROWN

**A Dark-Fantasy Third-Person Action RPG Built Entirely in the Browser**

_Babylon.js WebGL2 · Havok Physics V2 · TypeScript · React 19 · Zustand · 100% Procedural 3D & Web Audio_

![Babylon.js](https://img.shields.io/badge/Babylon.js-9.38-BB464B?style=flat-square)
![Havok Physics](https://img.shields.io/badge/Physics-Havok%20V2%20WASM-C87535?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0%20Strict-3178C6?style=flat-square)
![React](https://img.shields.io/badge/React-19.3-61DAFB?style=flat-square&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8.4-646CFF?style=flat-square)
![Offline Ready](https://img.shields.io/badge/Runtime-100%25%20Offline%20Static-4E5D45?style=flat-square)

<br />

![ASHEN CROWN — The Ashen Knight advancing down the ruined lane of Ashen March](media/screenshots/hero-banner.png)

_A resurrected masked knight crosses ruined Elarion to face the Hollow Guard and restore the First Ember._

</div>

---

## Overview

**ASHEN CROWN** is a single-player medieval dark-fantasy third-person action RPG vertical slice engineered from scratch for desktop web browsers. Every 3D character, enemy, modular ruin, PBR material map, skeletal rig, pose curve, SVG icon, and synthesized sound effect is generated procedurally in TypeScript—bundled into a self-contained static web application with **zero external CDNs, zero backend servers, and zero third-party asset packs**.

### Core Highlights

- **Deliberate 60 Hz Soulslike Combat** — Fixed-timestep (`1/60s`) state machine with `150 ms` input buffering, 3-hit light combos, heavy cleaves, directional frontal guarding (`±60°`, `80%` reduction), normal & perfect parries (`90 ms` sweet spot) leading into ripostes, dodge i-frames (`110 ms`), poise/stagger, hit-stop freezes, and 2 unlockable Ashen skills (**Ashen Strike**, **Ember Shield**).
- **Three-Phase Boss Encounter** — Face **The Hollow Guard** (`3.2 m` towering boss) inside a sealed `11 m` crypt arena across three escalating phases (`>65%`, `30–65%`, `<=30%` HP) featuring armor-plate shedding, invulnerable transition shields, 2-hit combos, and a `4.0 m` ground-telegraphed curse ring.
- **Connected Semi-Open Region (`Ashen March`)** — Explore 5 seamlessly streamed zones (**The Last Hearth**, **Ruined Village**, **Ashen Woods**, **Chapel Ruins**, **Hollow Crypt**) linked by **4 Ember Shrines** and **3 unlockable shortcuts**.
- **Complete RPG Progression & Local Save** — 3 Hub NPCs (**Keeper**, **Smith**, **Archivist**), 2 quests (main & side), 10 curated items, weapon upgrades (`+0` to `+2`), character levels `1–8` (`VIT`/`END`/`STR`/`WILL`), a 12-node skill tree (**Vanguard**, **Warden**, **Ashbound**), death Cinders drop/recovery, and **IndexedDB A/B atomic saves** with FNV-1a checksum corruption recovery.
- **100% Procedural Art & Web Audio Pipeline** — Custom indexed Babylon.js meshes with multi-level LODs (`25/25` validated procedural assets), 24-bone humanoid and 22-bone quadruped rigs, procedural PBR textures, volumetric ember lighting, and a 23-cue Web Audio synthesizer with 5 zone ambience profiles.
- **Accessible Gothic Editorial UI** — Full keyboard navigation (`Tab`/`Shift+Tab`/`Enter`/`Esc`), focus traps, `>= 44px` controls, customizable key bindings, `High`/`Low` quality tiers, and Reduced Motion support (`<= 80 ms` transitions, camera shake disabled).

---

## Visual Showcase

### Main Menu & Procedural Hero Rig

<table>
  <tr>
    <td align="center" width="50%">
      <img src="media/screenshots/main-menu.png" alt="ASHEN CROWN Main Menu" />
      <br /><sub><b>Main Menu</b> — Gothic editorial UI with keyboard navigation & save state summary</sub>
    </td>
    <td align="center" width="50%">
      <img src="media/screenshots/ashen-knight-turntable.png" alt="Ashen Knight 3D Turntable" />
      <br /><sub><b>Ashen Knight</b> — Procedural layered plate, glowing ember sigil, 24-bone humanoid rig</sub>
    </td>
  </tr>
</table>

### World, Combat & Boss Encounter

<table>
  <tr>
    <td align="center" width="50%">
      <img src="media/screenshots/world-last-hearth.png" alt="The Last Hearth Hub" />
      <br /><sub><b>The Last Hearth</b> — Safe sanctuary featuring the Keeper, Smith's forge, and Archivist</sub>
    </td>
    <td align="center" width="50%">
      <img src="media/screenshots/combat-encounter.png" alt="Multi-Enemy Combat Encounter" />
      <br /><sub><b>Tactical Encounters</b> — Group attack coordinator vs. Hollow Soldier, Ash Hound & Fallen Knight</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="media/screenshots/boss-hollow-guard.png" alt="The Hollow Guard Boss Fight" />
      <br /><sub><b>The Hollow Guard</b> — 3-phase crypt arena boss with phase threshold bar (65% / 30%) & widened 4.2m camera framing</sub>
    </td>
  </tr>
</table>

### RPG Systems & Interface

<table>
  <tr>
    <td align="center" width="33%">
      <img src="media/screenshots/ui-skills.png" alt="Character Attributes and Skill Tree" />
      <br /><sub><b>Character & 12-Node Skill Tree</b></sub>
    </td>
    <td align="center" width="33%">
      <img src="media/screenshots/ui-inventory.png" alt="Equipment and Inventory Panel" />
      <br /><sub><b>Equipment & Curated Inventory</b></sub>
    </td>
    <td align="center" width="33%">
      <img src="media/screenshots/ui-region-map.png" alt="Ashen March Region Map" />
      <br /><sub><b>Ashen March Schematic Map</b></sub>
    </td>
  </tr>
</table>

---

## Quick Start

### Prerequisites

- **Node.js** `>= 20` (tested with Node `v24.16.0` / `npm` `11.13.0`)
- Desktop browser with **WebGL2** support (Chrome, Edge, or Chromium at `1280x720` – `1920x1080`)

### Run Locally (Development)

```bash
git clone https://github.com/TruongThien197/ASHEN-CROWN.git
cd ASHEN-CROWN
npm ci
npm run dev
```

Open `http://localhost:5173/` in your browser.

### Build & Preview Production Bundle

```bash
npm run build
npm run preview
```

Open `http://localhost:4173/` to run the self-contained offline production build (`dist/`, including locally bundled `/havok/HavokPhysics.wasm`).

---

## Controls

All keyboard and mouse bindings can be remapped in the **Settings** menu (`src/core/input/input-bindings.ts`).

| Action                | Default Binding       | Description                                            |
| --------------------- | --------------------- | ------------------------------------------------------ |
| Move                  | `W` / `A` / `S` / `D` | Camera-relative locomotion                             |
| Look                  | Mouse move            | Third-person orbit camera (pointer lock in gameplay)   |
| Sprint                | `Shift`               | High-speed sprint (drains stamina)                     |
| Dodge                 | `Space`               | Evade roll with `110 ms` invulnerability frames        |
| Light Attack          | `LMB`                 | 3-hit sword combo chain                                |
| Heavy Attack          | `F`                   | High-poise cleave                                      |
| Guard                 | `RMB` (hold)          | `80%` frontal damage mitigation (`±60°` arc)           |
| Parry                 | `Q`                   | `180 ms` active window (`45–135 ms` perfect parry)     |
| Lock-On / Cycle       | `Tab` / `[` `]`       | Acquire target up to `14 m`, break at `18 m`           |
| Interact              | `E`                   | Shrines, NPCs, pickups, shortcuts, dropped Cinders     |
| Heal Flask            | `R`                   | Restore `45` HP (`3` charges, refilled at shrines)     |
| Ashen Skills          | `1` / `2`             | Cast **Ashen Strike** / **Ember Shield**               |
| Inventory / Equipment | `I`                   | Inspect gear, equip relics, use consumables            |
| Character & Skills    | `K`                   | Allocate stats & unlock skills (editable at shrines)   |
| Quest Journal         | `J`                   | Track main and side quests                             |
| Region Map            | `M`                   | View discovered zones, shrines, and unlocked shortcuts |
| Pause / Unlock        | `Esc`                 | Freeze simulation and open pause menu                  |

---

## Architecture

The codebase enforces strict unidirectional layer boundaries verified via ESLint (`eslint.config.js`) and a zero-cycle import graph check (`scripts/check-cycles.mjs`):

```text
src/
├── data/        # Validated JSON content, combat tuning, asset manifest & schemas (pure data)
├── core/        # Fixed 60 Hz clock, input bindings/buffer, event bus, Web Audio synth, IndexedDB A/B save, ports
├── game/        # Pure authoritative simulation (player, combat FSM, enemy & boss AI, world graph, RPG systems)
├── assets/      # Procedural Babylon.js mesh generators, PBR textures, humanoid/quadruped rigs & pose clips
├── render/      # Babylon.js WebGL2 engine adapter, Havok Physics V2 adapter, 3rd-person camera, VFX, chunk streaming
├── ui/          # React DOM HUD/screens/modals & throttled (<=20 Hz) Zustand read model
└── main.tsx     # Composition root & route dispatcher
scripts/         # Data validation, import cycle check, bundle budget, perf & visual capture scripts
tests/           # Vitest unit/Havok integration suites & Playwright production E2E suites
media/           # Curated README showcase screenshots (excluded from production dist/)
```

**Key Architectural Invariants:**

- **Authoritative Simulation Outside React**: `src/game/**` and `src/core/**` have zero imports from Babylon.js, React, or Zustand; the UI subscribes to bounded `<= 20 Hz` snapshots and dispatches typed commands.
- **Deterministic Fixed-Step Physics**: Havok `scene.physicsEnabled` is explicitly disabled so `stepWorld(1/60)` executes exactly once per fixed simulation tick with zero double-stepping.
- **Zero-Cycle Dependency Graph**: Verified across all TypeScript modules on every lint run.

---

## Available Scripts

| Script                 | Purpose                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `npm run dev`          | Start Vite dev server with local Havok WASM middleware (`http://localhost:5173`)                         |
| `npm run build`        | Build deterministic static production bundle into `dist/`                                                |
| `npm run preview`      | Serve static `dist/` build locally (`http://localhost:4173`)                                             |
| `npm run format:check` | Check Prettier formatting                                                                                |
| `npm run lint`         | Run ESLint layer-boundary rules + circular dependency check (`scripts/check-cycles.mjs`)                 |
| `npm run typecheck`    | Run strict TypeScript typechecking (`tsc --noEmit`)                                                      |
| `npm run test`         | Run Vitest unit & Havok Physics integration suites                                                       |
| `npm run budget`       | Validate JSON schemas, bundle/chunk budgets, and live preview Havok WASM smoke                           |
| `npm run test:e2e`     | Run Playwright E2E suite against the production preview build                                            |
| `npm run verify`       | Full serial gate: `format:check` -> `lint` -> `typecheck` -> `test` -> `build` -> `budget` -> `test:e2e` |
| `npm run perf`         | Run deterministic 60s performance benchmark (`--route=game --tier=high                                   | low`) & leak checks |
| `npm run visual`       | Capture multi-viewport screenshots (`1920x1080`, `1440x900`, `1280x720`)                                 |

---

## Branching Workflow

- **`main`** — Protected release branch managed exclusively by the repository owner.
- **`dev`** — Primary integration and development branch; all ongoing feature work, fixes, and pull requests target `dev` before promotion to `main`.
