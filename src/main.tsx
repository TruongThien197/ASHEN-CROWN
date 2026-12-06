import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { HeroLodLevel } from './assets/generators/hero/ashen-knight-mesh';
import type { TurntableViewName } from './assets/generators/hero/hero-turntable';
import type { AshenCrownGameController } from './render/ashen-crown-game';
import type { M1HudSnapshot, M1MovementSceneController } from './render/m1-movement-scene';
import type { M2CombatSceneController, M2HudSnapshot } from './render/m2-combat-scene';
import type { M3EnemiesSceneController, M3HudSnapshot } from './render/m3-enemies-scene';
import type { M4HudSnapshot, M4SpawnPreset, M4WorldSceneController } from './render/m4-world-scene';
import type {
  FeasibilityPoseId,
  QaFeasibilitySceneController,
} from './render/qa-feasibility-scene';
import type { QaLaneSceneController } from './render/qa-lane-scene';
import type { QaSceneController } from './render/qa-scene';
import { parseQualityTier } from './render/quality/quality-tier';
import {
  App,
  type M1UiOverlayState,
  type M2UiOverlayState,
  type M3UiOverlayState,
  type M4UiOverlayState,
} from './ui/App';
import type { SampleViewMode } from './ui/screens/sample-style-screen';
import { useGameUiStore } from './ui/state/game-ui-store';

export type TurntableQueryView = 'front' | 'back' | 'side' | '45';
export type TurntableQueryPose = 'idle' | 'walk' | 'light_01';

export interface AshenTurntableGlobal {
  ready: boolean;
  view: TurntableQueryView;
  pose: TurntableQueryPose;
  lod: HeroLodLevel;
  wireframe: boolean;
  triangleCount: number;
  jointCount: number;
  maxWeightError: number;
  setView(view: TurntableQueryView): void;
  setPose(pose: TurntableQueryPose, normalizedTime?: number): void;
  setLod(lod: HeroLodLevel): void;
  setWireframe(enabled: boolean): void;
}

declare global {
  interface Window {
    __ASHEN_TURNTABLE__?: AshenTurntableGlobal;
  }
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root mount element #root not found.');
}

document.body.style.margin = '0';
document.body.style.backgroundColor = '#0A0C0E';
document.body.style.overflow = 'hidden';

function renderErrorFallback(container: HTMLElement, title: string, detail: string): void {
  container.innerHTML = '';
  const wrapper = document.createElement('main');
  wrapper.setAttribute('role', 'alert');
  wrapper.style.minHeight = '100vh';
  wrapper.style.display = 'flex';
  wrapper.style.alignItems = 'center';
  wrapper.style.justifyContent = 'center';
  wrapper.style.backgroundColor = '#0A0C0E';
  wrapper.style.color = '#D7D1C3';
  wrapper.style.fontFamily = 'system-ui, -apple-system, sans-serif';
  wrapper.style.padding = '24px';

  const card = document.createElement('section');
  card.style.maxWidth = '560px';
  card.style.border = '1px solid #7D242A';
  card.style.backgroundColor = '#15191C';
  card.style.padding = '24px';

  const h1 = document.createElement('h1');
  h1.textContent = title;
  h1.style.margin = '0 0 12px 0';
  h1.style.fontSize = '1.25rem';
  h1.style.color = '#E8A15F';

  const p = document.createElement('p');
  p.textContent = detail;
  p.style.margin = '0';
  p.style.lineHeight = '1.5';

  card.append(h1, p);
  wrapper.append(card);
  container.append(wrapper);
}

function createFullViewportCanvas(container: HTMLElement, testId: string): HTMLCanvasElement {
  container.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.dataset.testid = testId;
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  canvas.style.display = 'block';
  canvas.style.outline = 'none';
  container.append(canvas);
  return canvas;
}

function parseSeed(raw: string | null): number {
  const seedRaw = Number(raw ?? '1337');
  return Number.isFinite(seedRaw) ? Math.trunc(seedRaw) >>> 0 : 1337;
}

function parseTurntableView(raw: string | null): TurntableQueryView {
  if (raw === 'back' || raw === 'side' || raw === '45') {
    return raw;
  }
  return 'front';
}

function mapViewName(view: TurntableQueryView): TurntableViewName {
  return view === '45' ? 'threeQuarter' : view;
}

function parseTurntablePose(raw: string | null): TurntableQueryPose {
  if (raw === 'walk' || raw === 'light_01') {
    return raw;
  }
  return 'idle';
}

function parseFeasibilityPose(raw: string | null): FeasibilityPoseId {
  if (raw === 'walk' || raw === 'light_01') {
    return raw;
  }
  return 'idle';
}

function defaultTimeForPose(pose: TurntableQueryPose, rawTime: string | null): number {
  if (rawTime !== null) {
    const parsed = Number(rawTime);
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.min(1, parsed));
    }
  }
  if (pose === 'walk') return 0.25;
  if (pose === 'light_01') return 0.427;
  return 0;
}

function parseTurntableLod(raw: string | null): HeroLodLevel {
  if (raw === '1') return 1;
  if (raw === '2') return 2;
  return 0;
}

function mountQaSceneRoute(container: HTMLElement, params: URLSearchParams): void {
  const seed = parseSeed(params.get('seed'));
  const tier = parseQualityTier(params.get('tier'));
  const canvas = createFullViewportCanvas(container, 'qa-scene-canvas');

  let controller: QaSceneController | null = null;
  let disposed = false;

  const cleanup = (): void => {
    disposed = true;
    controller?.dispose();
    controller = null;
  };
  window.addEventListener('beforeunload', cleanup, { once: true });

  void import('./render/qa-scene')
    .then(({ createQaScene }) => createQaScene(canvas, { seed, tier }))
    .then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      controller = created;
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      renderErrorFallback(container, 'QA Scene Initialization Failed', msg);
    });
}

function mountQaLaneRoute(container: HTMLElement, params: URLSearchParams): void {
  const seed = parseSeed(params.get('seed'));
  const tier = parseQualityTier(params.get('tier'));
  const grayscale = params.get('grayscale') === '1' || params.get('grayscale') === 'true';
  const postRaw = params.get('post');
  const postProcess = postRaw === null ? true : postRaw !== '0' && postRaw !== 'false';
  const canvas = createFullViewportCanvas(container, 'qa-lane-canvas');

  let controller: QaLaneSceneController | null = null;
  let disposed = false;

  const cleanup = (): void => {
    disposed = true;
    controller?.dispose();
    controller = null;
  };
  window.addEventListener('beforeunload', cleanup, { once: true });

  void import('./render/qa-lane-scene')
    .then(({ createQaLaneScene }) =>
      createQaLaneScene(canvas, { seed, tier, grayscale, postProcess }),
    )
    .then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      controller = created;
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      renderErrorFallback(container, 'QA Lane Initialization Failed', msg);
    });
}

function mountQaFeasibilityRoute(container: HTMLElement, params: URLSearchParams): void {
  const seed = parseSeed(params.get('seed'));
  const tier = parseQualityTier(params.get('tier'));
  const pose = parseFeasibilityPose(params.get('pose'));
  const reducedMotion =
    params.get('reducedMotion') === '1' || params.get('reducedMotion') === 'true';

  const canvas = createFullViewportCanvas(container, 'qa-feasibility-canvas');
  const overlayHost = document.createElement('div');
  overlayHost.id = 'qa-feasibility-hud-host';
  container.append(overlayHost);

  const reactRoot = createRoot(overlayHost);
  reactRoot.render(
    <StrictMode>
      <App mode="qa-feasibility" initialReducedMotion={reducedMotion} />
    </StrictMode>,
  );

  let controller: QaFeasibilitySceneController | null = null;
  let disposed = false;

  const cleanup = (): void => {
    disposed = true;
    controller?.dispose();
    controller = null;
    reactRoot.unmount();
  };
  window.addEventListener('beforeunload', cleanup, { once: true });

  void import('./render/qa-feasibility-scene')
    .then(({ createQaFeasibilityScene }) => createQaFeasibilityScene(canvas, { seed, tier, pose }))
    .then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      controller = created;
    })
    .catch((err: unknown) => {
      reactRoot.unmount();
      const msg = err instanceof Error ? err.message : String(err);
      renderErrorFallback(container, 'QA Feasibility Scene Initialization Failed', msg);
    });
}

function mountQaM1Route(container: HTMLElement, params: URLSearchParams): void {
  const seed = parseSeed(params.get('seed'));
  const tier = parseQualityTier(params.get('tier'));
  const reducedMotion =
    params.get('reducedMotion') === '1' || params.get('reducedMotion') === 'true';

  const canvas = createFullViewportCanvas(container, 'qa-m1-canvas');
  const overlayHost = document.createElement('div');
  overlayHost.id = 'qa-m1-hud-host';
  container.append(overlayHost);

  const reactRoot = createRoot(overlayHost);
  let controller: M1MovementSceneController | null = null;
  let disposed = false;

  const renderHud = (snapshot: M1HudSnapshot): void => {
    if (disposed) return;
    const m1State: M1UiOverlayState = {
      paused: snapshot.paused,
      requiresExplicitResume: snapshot.requiresExplicitResume,
      pauseReason: snapshot.pauseReason,
      gait: snapshot.gait,
      speedMps: snapshot.speedMps,
      lockedTargetId: snapshot.lockedTargetId,
      lockedTargetLabel: snapshot.lockedTargetLabel,
      cameraOccluded: snapshot.cameraOccluded,
      cameraDistanceM: snapshot.cameraDistanceM,
    };
    reactRoot.render(
      <StrictMode>
        <App
          mode="qa-m1"
          initialReducedMotion={reducedMotion}
          m1State={m1State}
          onM1Resume={() => {
            controller?.resumeFromPause();
          }}
        />
      </StrictMode>,
    );
  };

  renderHud({
    paused: false,
    requiresExplicitResume: false,
    pauseReason: null,
    gait: 'idle',
    speedMps: 0,
    lockedTargetId: null,
    lockedTargetLabel: null,
    cameraOccluded: false,
    cameraDistanceM: 3.6,
  });

  const cleanup = (): void => {
    disposed = true;
    controller?.dispose();
    controller = null;
    reactRoot.unmount();
  };
  window.addEventListener('beforeunload', cleanup, { once: true });

  void import('./render/m1-movement-scene')
    .then(({ createM1MovementScene }) =>
      createM1MovementScene(canvas, {
        seed,
        tier,
        onHudSnapshot: renderHud,
      }),
    )
    .then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      controller = created;
    })
    .catch((err: unknown) => {
      reactRoot.unmount();
      const msg = err instanceof Error ? err.message : String(err);
      renderErrorFallback(container, 'M1 Movement Scene Initialization Failed', msg);
    });
}

function mountQaM2Route(container: HTMLElement, params: URLSearchParams): void {
  const seed = parseSeed(params.get('seed'));
  const tier = parseQualityTier(params.get('tier'));
  const reducedMotion =
    params.get('reducedMotion') === '1' || params.get('reducedMotion') === 'true';

  const canvas = createFullViewportCanvas(container, 'qa-m2-canvas');
  const overlayHost = document.createElement('div');
  overlayHost.id = 'qa-m2-hud-host';
  container.append(overlayHost);

  const reactRoot = createRoot(overlayHost);
  let controller: M2CombatSceneController | null = null;
  let disposed = false;

  const renderHud = (snapshot: M2HudSnapshot): void => {
    if (disposed) return;
    const m2State: M2UiOverlayState = { ...snapshot };
    reactRoot.render(
      <StrictMode>
        <App
          mode="qa-m2"
          initialReducedMotion={snapshot.reducedMotion}
          m2State={m2State}
          onM2Resume={() => {
            controller?.resumeFromPause();
          }}
          onM2ToggleReducedMotion={() => {
            if (controller) {
              const next = !controller.getSnapshot().reducedMotion;
              controller.setReducedMotion(next);
            }
          }}
        />
      </StrictMode>,
    );
  };

  renderHud({
    paused: false,
    requiresExplicitResume: false,
    pauseReason: null,
    reducedMotion,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    resonance: 60,
    maxResonance: 100,
    flaskCharges: 3,
    maxFlaskCharges: 3,
    emberShieldActive: false,
    emberShieldAbsorb: 0,
    combatState: 'idle',
    gait: 'idle',
    lockedTargetId: null,
    dummyHp: 250,
    dummyMaxHp: 250,
    dummyPoise: 0,
    dummyMaxPoise: 35,
    dummyAttackPhase: 'idle',
    dummyAttackKind: null,
    dummyStaggered: false,
    riposteEligible: false,
    lastOutcome: null,
  });

  const cleanup = (): void => {
    disposed = true;
    controller?.dispose();
    controller = null;
    reactRoot.unmount();
  };
  window.addEventListener('beforeunload', cleanup, { once: true });

  void import('./render/m2-combat-scene')
    .then(({ createM2CombatScene }) =>
      createM2CombatScene(canvas, {
        seed,
        tier,
        reducedMotion,
        onHudSnapshot: renderHud,
      }),
    )
    .then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      controller = created;
    })
    .catch((err: unknown) => {
      reactRoot.unmount();
      const msg = err instanceof Error ? err.message : String(err);
      renderErrorFallback(container, 'M2 Combat Scene Initialization Failed', msg);
    });
}

function mountQaM3Route(container: HTMLElement, params: URLSearchParams): void {
  const seed = parseSeed(params.get('seed'));
  const tier = parseQualityTier(params.get('tier'));
  const reducedMotion =
    params.get('reducedMotion') === '1' || params.get('reducedMotion') === 'true';
  const extraEnemies = params.get('extra') === '1' || params.get('extra') === 'true';

  const canvas = createFullViewportCanvas(container, 'qa-m3-canvas');
  const overlayHost = document.createElement('div');
  overlayHost.id = 'qa-m3-hud-host';
  container.append(overlayHost);

  const reactRoot = createRoot(overlayHost);
  let controller: M3EnemiesSceneController | null = null;
  let disposed = false;

  const renderHud = (snapshot: M3HudSnapshot): void => {
    if (disposed) return;
    const m3State: M3UiOverlayState = { ...snapshot };
    reactRoot.render(
      <StrictMode>
        <App
          mode="qa-m3"
          initialReducedMotion={snapshot.reducedMotion}
          m3State={m3State}
          onM3Resume={() => {
            controller?.resumeFromPause();
          }}
          onM3ToggleReducedMotion={() => {
            if (controller) {
              const next = !controller.getSnapshot().reducedMotion;
              controller.setReducedMotion(next);
            }
          }}
        />
      </StrictMode>,
    );
  };

  renderHud({
    paused: false,
    requiresExplicitResume: false,
    pauseReason: null,
    reducedMotion,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    resonance: 60,
    maxResonance: 100,
    flaskCharges: 3,
    maxFlaskCharges: 3,
    cinders: 0,
    emberShieldActive: false,
    emberShieldAbsorb: 0,
    combatState: 'idle',
    gait: 'idle',
    lockedTargetId: null,
    lastOutcome: null,
    targetId: 'hollow-soldier-1',
    targetName: 'Hollow Soldier',
    targetHp: 65,
    targetMaxHp: 65,
    targetPoise: 0,
    targetMaxPoise: 35,
    targetState: 'patrol',
    targetGuarding: false,
    targetUnblockable: false,
    targetRiposteEligible: false,
    targetHasToken: false,
    activeRegularCount: extraEnemies ? 4 : 3,
    maxActiveRegular: 4,
    tokenHolderCount: 0,
    maxAttackTokens: 2,
    aliveCount: extraEnemies ? 6 : 3,
    totalEnemies: extraEnemies ? 6 : 3,
  });

  const cleanup = (): void => {
    disposed = true;
    controller?.dispose();
    controller = null;
    reactRoot.unmount();
  };
  window.addEventListener('beforeunload', cleanup, { once: true });

  void import('./render/m3-enemies-scene')
    .then(({ createM3EnemiesScene }) =>
      createM3EnemiesScene(canvas, {
        seed,
        tier,
        reducedMotion,
        extraEnemies,
        onHudSnapshot: renderHud,
      }),
    )
    .then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      controller = created;
    })
    .catch((err: unknown) => {
      reactRoot.unmount();
      const msg = err instanceof Error ? err.message : String(err);
      renderErrorFallback(container, 'M3 Enemies Scene Initialization Failed', msg);
    });
}

function parseM4SpawnPreset(raw: string | null): M4SpawnPreset {
  if (raw === 'village' || raw === 'woods' || raw === 'chapel' || raw === 'crypt') {
    return raw;
  }
  return 'hearth';
}

function mountQaM4Route(container: HTMLElement, params: URLSearchParams): void {
  const seed = parseSeed(params.get('seed'));
  const tier = parseQualityTier(params.get('tier'));
  const reducedMotion =
    params.get('reducedMotion') === '1' || params.get('reducedMotion') === 'true';
  const spawnPreset = parseM4SpawnPreset(params.get('spawn'));

  const canvas = createFullViewportCanvas(container, 'qa-m4-canvas');
  const overlayHost = document.createElement('div');
  overlayHost.id = 'qa-m4-hud-host';
  container.append(overlayHost);

  const reactRoot = createRoot(overlayHost);
  let controller: M4WorldSceneController | null = null;
  let disposed = false;

  const renderHud = (snapshot: M4HudSnapshot): void => {
    if (disposed) return;
    const m4State: M4UiOverlayState = { ...snapshot };
    reactRoot.render(
      <StrictMode>
        <App
          mode="qa-m4"
          initialReducedMotion={snapshot.reducedMotion}
          m4State={m4State}
          onM4Resume={() => {
            controller?.resumeFromPause();
          }}
          onM4ToggleReducedMotion={() => {
            if (controller) {
              const next = !controller.getSnapshot().reducedMotion;
              controller.setReducedMotion(next);
            }
          }}
        />
      </StrictMode>,
    );
  };

  renderHud({
    paused: false,
    requiresExplicitResume: false,
    pauseReason: null,
    reducedMotion,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    resonance: 60,
    maxResonance: 100,
    flaskCharges: 3,
    maxFlaskCharges: 3,
    cinders: 0,
    emberShieldActive: false,
    emberShieldAbsorb: 0,
    combatState: 'idle',
    gait: 'idle',
    lockedTargetId: null,
    activeChunkId: 'hub-last-hearth',
    activeChunkName: 'The Last Hearth',
    residentChunkCount: 0,
    unlockedShrinesCount: 1,
    totalShrines: 4,
    openedShortcutsCount: 0,
    totalShortcuts: 3,
    aliveEncounterCount: 0,
    interactPrompt: null,
    onboardingPrompt: null,
    lastOutcome: null,
  });

  const cleanup = (): void => {
    disposed = true;
    controller?.dispose();
    controller = null;
    reactRoot.unmount();
  };
  window.addEventListener('beforeunload', cleanup, { once: true });

  void import('./render/m4-world-scene')
    .then(({ createM4WorldScene }) =>
      createM4WorldScene(canvas, {
        seed,
        tier,
        reducedMotion,
        spawnPreset,
        onHudSnapshot: renderHud,
      }),
    )
    .then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      controller = created;
    })
    .catch((err: unknown) => {
      reactRoot.unmount();
      const msg = err instanceof Error ? err.message : String(err);
      renderErrorFallback(container, 'M4 World Scene Initialization Failed', msg);
    });
}

async function mountTurntableRoute(container: HTMLElement, params: URLSearchParams): Promise<void> {
  let activeView = parseTurntableView(params.get('view'));
  let activePose = parseTurntablePose(params.get('pose'));
  let activeLod = parseTurntableLod(params.get('lod'));
  const wfRaw = params.get('wireframe');
  let activeWireframe = wfRaw === '1' || wfRaw === 'true';
  const initialPoseTime = defaultTimeForPose(activePose, params.get('time'));

  if (typeof WebGL2RenderingContext === 'undefined') {
    renderErrorFallback(
      container,
      'WebGL2 Unavailable',
      'WebGL2 is required to render the Ashen Knight turntable.',
    );
    return;
  }

  const canvas = createFullViewportCanvas(container, 'qa-turntable-canvas');

  const [
    { Engine },
    { Scene },
    { ArcRotateCamera },
    { Color4 },
    { Vector3 },
    { ImageProcessingConfiguration },
    { createHeroTurntable },
  ] = await Promise.all([
    import('@babylonjs/core/Engines/engine'),
    import('@babylonjs/core/scene'),
    import('@babylonjs/core/Cameras/arcRotateCamera'),
    import('@babylonjs/core/Maths/math.color'),
    import('@babylonjs/core/Maths/math.vector'),
    import('@babylonjs/core/Materials/imageProcessingConfiguration'),
    import('./assets/generators/hero/hero-turntable'),
  ]);

  let engine: InstanceType<typeof Engine>;
  try {
    engine = new Engine(
      canvas,
      true,
      {
        disableWebGL2Support: false,
        preserveDrawingBuffer: true,
        stencil: true,
        powerPreference: 'high-performance',
        loseContextOnDispose: true,
      },
      true,
    );
  } catch (err) {
    renderErrorFallback(
      container,
      'Turntable Engine Error',
      err instanceof Error ? err.message : String(err),
    );
    return;
  }

  if (engine.webGLVersion < 2) {
    engine.dispose();
    renderErrorFallback(
      container,
      'WebGL2 Unavailable',
      `Resolved WebGL version ${engine.webGLVersion}; WebGL2 is required.`,
    );
    return;
  }

  const scene = new Scene(engine);
  scene.clearColor = new Color4(10 / 255, 12 / 255, 14 / 255, 1);
  scene.imageProcessingConfiguration.toneMappingEnabled = true;
  scene.imageProcessingConfiguration.toneMappingType =
    ImageProcessingConfiguration.TONEMAPPING_ACES;
  scene.imageProcessingConfiguration.contrast = 1.1;
  scene.imageProcessingConfiguration.exposure = 1.05;

  const turntable = createHeroTurntable(scene, {
    initialPoseClip: activePose,
    initialPoseTime,
  });
  turntable.setLod(activeLod);
  turntable.setWireframe(activeWireframe);

  const initialPreset = turntable.getCameraPreset(mapViewName(activeView));
  const camera = new ArcRotateCamera(
    'turntable-camera',
    initialPreset.alpha,
    initialPreset.beta,
    Math.min(initialPreset.radius, 2.75),
    new Vector3(initialPreset.target.x, initialPreset.target.y, initialPreset.target.z),
    scene,
  );
  camera.fov = (50 * Math.PI) / 180;
  camera.minZ = 0.05;
  camera.maxZ = 50;
  scene.activeCamera = camera;

  const syncGlobal = (): void => {
    const metrics = turntable.getMetrics();
    const maxWeightError = Math.max(
      ...metrics.weightValidations.map((validation) => validation.maxWeightSumError),
    );
    window.__ASHEN_TURNTABLE__ = {
      ready: true,
      view: activeView,
      pose: activePose,
      lod: activeLod,
      wireframe: activeWireframe,
      triangleCount: metrics.activeTotalTris,
      jointCount: metrics.jointCount,
      maxWeightError,
      setView(nextView: TurntableQueryView): void {
        activeView = nextView;
        const preset = turntable.getCameraPreset(mapViewName(nextView));
        camera.alpha = preset.alpha;
        camera.beta = preset.beta;
        camera.radius = Math.min(preset.radius, 2.75);
        camera.setTarget(new Vector3(preset.target.x, preset.target.y, preset.target.z));
        scene.render();
        syncGlobal();
      },
      setPose(nextPose: TurntableQueryPose, normalizedTime?: number): void {
        activePose = nextPose;
        const t =
          normalizedTime !== undefined
            ? Math.max(0, Math.min(1, normalizedTime))
            : defaultTimeForPose(nextPose, null);
        turntable.setPose(nextPose, t, 1.0);
        scene.render();
        syncGlobal();
      },
      setLod(nextLod: HeroLodLevel): void {
        activeLod = nextLod;
        turntable.setLod(nextLod);
        scene.render();
        syncGlobal();
      },
      setWireframe(enabled: boolean): void {
        activeWireframe = enabled;
        turntable.setWireframe(enabled);
        scene.render();
        syncGlobal();
      },
    };
  };

  await scene.whenReadyAsync(true);
  scene.render();
  syncGlobal();

  engine.runRenderLoop(() => {
    scene.render();
  });

  const handleResize = (): void => {
    engine.resize();
  };
  window.addEventListener('resize', handleResize);

  const cleanup = (): void => {
    window.removeEventListener('resize', handleResize);
    engine.stopRenderLoop();
    delete window.__ASHEN_TURNTABLE__;
    turntable.dispose();
    scene.dispose();
    engine.dispose();
  };
  window.addEventListener('beforeunload', cleanup, { once: true });
}

function mountGameRoute(container: HTMLElement, params: URLSearchParams): void {
  const seed = parseSeed(params.get('seed'));
  const canvas = createFullViewportCanvas(container, 'game-canvas');
  const overlayHost = document.createElement('div');
  overlayHost.id = 'game-ui-host';
  overlayHost.style.position = 'fixed';
  overlayHost.style.inset = '0';
  overlayHost.style.pointerEvents = 'none';
  overlayHost.style.zIndex = '10';
  container.append(overlayHost);

  const reactRoot = createRoot(overlayHost);
  reactRoot.render(
    <StrictMode>
      <App mode="game" />
    </StrictMode>,
  );

  let controller: AshenCrownGameController | null = null;
  let disposed = false;

  const cleanup = (): void => {
    disposed = true;
    controller?.dispose();
    controller = null;
    reactRoot.unmount();
  };
  window.addEventListener('beforeunload', cleanup, { once: true });

  void import('./render/ashen-crown-game')
    .then(({ createAshenCrownGame }) =>
      createAshenCrownGame({
        canvas,
        seed,
        attachWindowGlobal: true,
        onSnapshot: (snapshot, immediate) => {
          if (disposed) return;
          useGameUiStore.getState().pushSnapshot(snapshot, immediate);
        },
        onReady: (created) => {
          if (disposed) {
            created.dispose();
            return;
          }
          controller = created;
          useGameUiStore.getState().bindCommands(created.commands);
          useGameUiStore.getState().pushSnapshot(created.getSnapshot(), true);
        },
      }),
    )
    .then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      controller = created;
      if (params.get('reducedMotion') === '1' || params.get('reducedMotion') === 'true') {
        created.commands.updateSettingsDraft({ reducedMotion: true });
        void created.commands.applySettings();
      }
    })
    .catch((err: unknown) => {
      reactRoot.unmount();
      const msg = err instanceof Error ? err.message : String(err);
      renderErrorFallback(container, 'Ashen Crown Initialization Failed', msg);
    });
}

const searchParams = new URLSearchParams(window.location.search);
const qaParam = searchParams.get('qa');
const routeParam = searchParams.get('route');
const playParam = searchParams.get('play');
const isPlayFlag = playParam === '1' || playParam === 'true';
const effectiveMode =
  qaParam ??
  (routeParam === 'qa-scene'
    ? 'scene'
    : routeParam === 'qa-feasibility'
      ? 'feasibility'
      : routeParam === 'qa-lane'
        ? 'lane'
        : routeParam === 'qa-m1'
          ? 'm1'
          : routeParam === 'qa-m2'
            ? 'm2'
            : routeParam === 'qa-m3'
              ? 'm3'
              : routeParam === 'qa-m4'
                ? 'm4'
                : routeParam === 'qa-m5'
                  ? 'm5'
                  : routeParam);

if (effectiveMode === 'scene') {
  mountQaSceneRoute(rootEl, searchParams);
} else if (effectiveMode === 'lane') {
  mountQaLaneRoute(rootEl, searchParams);
} else if (effectiveMode === 'feasibility') {
  mountQaFeasibilityRoute(rootEl, searchParams);
} else if (effectiveMode === 'm1') {
  mountQaM1Route(rootEl, searchParams);
} else if (effectiveMode === 'm2') {
  mountQaM2Route(rootEl, searchParams);
} else if (effectiveMode === 'm3') {
  mountQaM3Route(rootEl, searchParams);
} else if (effectiveMode === 'm4') {
  mountQaM4Route(rootEl, searchParams);
} else if (effectiveMode === 'm5' || effectiveMode === 'game' || isPlayFlag) {
  mountGameRoute(rootEl, searchParams);
} else if (effectiveMode === 'turntable') {
  void mountTurntableRoute(rootEl, searchParams).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    renderErrorFallback(rootEl, 'Turntable Initialization Failed', msg);
  });
} else if (effectiveMode === 'scaffold') {
  document.body.style.overflow = 'auto';
  createRoot(rootEl).render(
    <StrictMode>
      <App mode="scaffold" />
    </StrictMode>,
  );
} else if (effectiveMode === 'ui') {
  document.body.style.overflow = 'auto';
  const uiMode: SampleViewMode = searchParams.get('view') === 'hud' ? 'hud' : 'menu';
  const reducedMotion = searchParams.get('reducedMotion') === '1';
  createRoot(rootEl).render(
    <StrictMode>
      <App mode="qa-ui" initialUiMode={uiMode} initialReducedMotion={reducedMotion} />
    </StrictMode>,
  );
} else {
  mountGameRoute(rootEl, searchParams);
}
