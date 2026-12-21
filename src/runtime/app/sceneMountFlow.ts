import type { Vec3 } from "@layoutit/polycss";

import type { QuakeEntity, QuakeScene } from "../../types/quake";
import { buildQuakeClipCollisionWorld, type QuakeCollisionWorld, type QuakeTouchedTrigger } from "../collision";
import { COLLISION_EPSILON, STEP_HEIGHT } from "../constants";
import {
  QUAKE_CONTENTS_LAVA,
  QUAKE_CONTENTS_SLIME,
  createQuakePlayerDrownState,
  quakeContentsDamageForWaterLevel,
  quakePlayerSurfaceGaspKind,
  quakeRadsuitProtectedContentsDamage,
  quakeTriggerHurtDamage,
  quakePlayerWaterState,
  quakeWaterTintForContents,
  quakeWaterTintForState,
  shiftQuakePlayerDrownState,
  stepQuakePlayerDrownState,
  type QuakeHazardDamage,
  type QuakePlayerDrownState,
  type QuakePlayerWaterState,
  type QuakeWaterTintKind,
} from "../hazards";
import { dotVec3 } from "../math";
import { isQuakeSolidGate, quakeSolidGateIsSolid } from "../solidGates";
import type { QuakeSoundController } from "../audio";
import type { QuakePickupModelLibrary, QuakeProgramMetadata, QuakePickupController } from "../pickups";
import type { QuakePlayerController } from "../player";
import type { QuakeShootablesController } from "../shootables";
import type { QuakeMoversController } from "../movers";
import type { QuakeTargetsController } from "../targets";
import type { QuakeTriggersController } from "../triggers";
import type { QuakeWorldController } from "../world";
import type { QuakeViewmodelController } from "../viewmodel";
import type { QuakeWeaponsController } from "../weapons";
import type { QuakeLevelCarryoverParms } from "../hud";
import type { QuakeDamageableBrushFlow } from "./damageableBrushFlow";
import type { QuakePointHazardFlow } from "./pointHazardFlow";

interface QuakeSceneMountStateHooks {
  setCollisionWorld(world: QuakeCollisionWorld | null): void;
  setCurrentScene(scene: QuakeScene | null): void;
  setEntityIndex(index: Map<number, QuakeEntity>): void;
  setModelPivot(pivot: { x: number; y: number; z: number }): void;
  setTransitionSerial(value: number): void;
}

export interface QuakeSceneMountFlowOptions {
  audio: QuakeSoundController;
  damageableBrushes: QuakeDamageableBrushFlow;
  host: HTMLElement;
  movers: QuakeMoversController;
  pickups: QuakePickupController;
  player: QuakePlayerController;
  pointHazards: QuakePointHazardFlow;
  shootables: QuakeShootablesController;
  state: QuakeSceneMountStateHooks;
  targets: QuakeTargetsController;
  triggers: QuakeTriggersController;
  viewmodel: QuakeViewmodelController;
  weapons: QuakeWeaponsController;
  world: QuakeWorldController;
  afterMountScene(): void;
  beforeDisposeScene(): void;
  beforeRespawnSetup?(): void;
  clearPlayerDeath(): void;
  clearPostControllerState(): void;
  clearPreControllerState(): void;
  currentModelLibrary(): QuakePickupModelLibrary | null;
  currentProgramMetadata(): QuakeProgramMetadata | null;
  currentServerFlags(): number;
  isMultiplayerActive?(): boolean;
  onRespawnScene?(): void;
  onWaterTintChange?(kind: QuakeWaterTintKind | null): void;
  playerForward(): Vec3;
  powerupActive(finishedField: string): boolean;
  setCamera(spawn: QuakeScene["spawn"]): void;
  syncCrosshairTarget(): void;
  trace(kind: string, details?: Record<string, unknown>): void;
  transitionSerial(): number;
  focusCurrentMenu(): void;
}

export interface QuakeSceneMountOptions {
  carryoverInventory?: QuakeLevelCarryoverParms | null;
  mapName?: string;
}

export interface QuakeSceneMountFlow {
  currentTouchedTriggers(origin: [number, number, number]): QuakeTouchedTrigger[];
  disposeCurrentScene(): void;
  entitiesForIndexes(indexes: readonly number[]): QuakeEntity[];
  isPointInPlayerView(point: Vec3, minDot: number): boolean;
  lineOfSight(start: Vec3, end: Vec3): boolean;
  mountScene(scene: QuakeScene, onBeforeMount?: () => void, mountOptions?: QuakeSceneMountOptions): void;
  playerViewDot(point: Vec3): number;
  resetDrownState(): void;
  resetWaterTransition(): void;
  respawnScene(scene: QuakeScene, previousOrigin: [number, number, number]): boolean;
  resumeAfterPause(pausedForMs: number): void;
  setupMonsterJumpTriggers(scene: QuakeScene): void;
  shootableRuntimeEntities(runtime: QuakeScene["entityManifest"]["runtime"]): QuakeEntity[];
  syncDebugGameplay(origin: [number, number, number]): void;
  syncHazards(origin: [number, number, number], triggers?: QuakeTouchedTrigger[]): boolean;
  syncSolidGates(): void;
  syncTouchedTriggers(origin: [number, number, number]): QuakeTouchedTrigger[];
  syncWaterTintAt(origin: [number, number, number]): void;
}

const QUAKE_WATER_SPLASH_COOLDOWN_MS = 350;

export function createQuakeSceneMountFlow(options: QuakeSceneMountFlowOptions): QuakeSceneMountFlow {
  let entityByIndex = new Map<number, QuakeEntity>();
  let currentScene: QuakeScene | null = null;
  let currentCollisionWorld: QuakeCollisionWorld | null = null;
  let modelPivot = { x: 0, y: 0, z: 0 };
  let drownState: QuakePlayerDrownState | null = null;
  let lastWaterState: QuakePlayerWaterState | null = null;
  let lastWaterSplashSoundAt = -Infinity;

  function resetDrownState(): void {
    drownState = null;
  }

  function resetWaterTransition(): void {
    lastWaterState = null;
    lastWaterSplashSoundAt = -Infinity;
  }

  function syncWaterTintAt(origin: [number, number, number]): void {
    const contents = currentCollisionWorld?.contentsAt?.(origin) ?? null;
    options.onWaterTintChange?.(quakeWaterTintForContents(contents));
  }

  function resumeAfterPause(pausedForMs: number): void {
    if (drownState && pausedForMs > 0) {
      drownState = shiftQuakePlayerDrownState(drownState, pausedForMs);
    }
  }

  function disposeCurrentScene(): void {
    resetDrownState();
    resetWaterTransition();
    options.onWaterTintChange?.(null);
    options.beforeDisposeScene();
    options.clearPreControllerState();
    options.viewmodel.remove();
    options.world.clear();
    options.movers.clear();
    options.pickups.clear();
    options.shootables.clear();
    options.clearPostControllerState();
    options.player.resetForSceneDispose();
    setCollisionWorld(null);
    setCurrentScene(null);
    setEntityIndex(new Map());
    options.damageableBrushes.clear();
    options.targets.clear();
    options.pointHazards.clear();
    setModelPivot({ x: 0, y: 0, z: 0 });
    options.audio.syncAmbientEntities([]);
    options.weapons.reset();
    options.state.setTransitionSerial(0);
  }

  function mountScene(
    scene: QuakeScene,
    onBeforeMount?: () => void,
    mountOptions?: QuakeSceneMountOptions,
  ): void {
    const collisionWorld = scene.collision ? buildQuakeClipCollisionWorld(scene.collision) : null;
    if (!collisionWorld) throw new Error(`Prepared Quake scene ${scene.label} is missing collision data.`);
    disposeCurrentScene();
    onBeforeMount?.();
    try {
      setCurrentScene(scene);
      clearSkyBackground();
      setCollisionWorld(collisionWorld);
      options.world.mount(scene);
      setupEntityActions(scene);
      syncSolidGates();
      const runtime = scene.entityManifest.runtime;
      options.audio.syncAmbientEntities(entitiesForIndexes(runtime.ambientEntityIndexes));
      options.setCamera(scene.spawn);
      options.shootables.spawn(shootableRuntimeEntities(runtime), options.currentModelLibrary(), options.currentProgramMetadata());
      setupMonsterJumpTriggers(scene);
      options.player.resetInventory(
        mountOptions?.carryoverInventory ?? null,
        mountOptions?.mapName ? { targetMapName: mountOptions.mapName } : undefined,
      );
      const origin = options.player.currentOrigin();
      options.shootables.syncVisibility(origin, true);
      options.pickups.spawn(entitiesForIndexes(runtime.pickupEntityIndexes), options.currentModelLibrary(), origin);
      const triggers = syncTouchedTriggers(origin);
      syncHazards(origin, triggers);
      options.pickups.syncCollision(origin, options.player.eyeHeight(), STEP_HEIGHT);
      options.viewmodel.syncTransform();
      options.world.syncVisibility(true);
      options.syncCrosshairTarget();
      void options.world.schedulePresentationResync();
      options.focusCurrentMenu();
      options.afterMountScene();
    } catch (error) {
      disposeCurrentScene();
      throw error;
    }
  }

  function respawnScene(scene: QuakeScene, previousOrigin: [number, number, number]): boolean {
    resetDrownState();
    resetWaterTransition();
    options.onWaterTintChange?.(null);
    options.clearPlayerDeath();
    const runtime = scene.entityManifest.runtime;
    if (options.isMultiplayerActive?.()) {
      options.triggers.resetActive();
      options.shootables.spawn(shootableRuntimeEntities(runtime), options.currentModelLibrary(), options.currentProgramMetadata());
      setupMonsterJumpTriggers(scene);
      options.pickups.spawn(entitiesForIndexes(runtime.pickupEntityIndexes), options.currentModelLibrary(), previousOrigin);
      return false;
    }
    options.beforeRespawnSetup?.();
    options.weapons.reset();
    setupEntityActions(scene);
    syncSolidGates();
    options.setCamera(scene.spawn);
    const spawnOrigin = options.player.currentOrigin();
    options.shootables.spawn(shootableRuntimeEntities(runtime), options.currentModelLibrary(), options.currentProgramMetadata());
    setupMonsterJumpTriggers(scene);
    options.shootables.syncVisibility(spawnOrigin, true);
    options.pickups.spawn(entitiesForIndexes(runtime.pickupEntityIndexes), options.currentModelLibrary(), spawnOrigin);
    options.onRespawnScene?.();
    return true;
  }

  function clearSkyBackground(): void {
    options.host.style.removeProperty("background-image");
    options.host.style.removeProperty("background-position");
    options.host.style.removeProperty("background-repeat");
    options.host.style.removeProperty("background-size");
    options.host.style.removeProperty("image-rendering");
  }

  function setupEntityActions(scene: QuakeScene): void {
    setEntityIndex(new Map(scene.entities.map((entity) => [entity.index, entity])));
    setModelPivot(scene.collision?.pivot ?? { x: 0, y: 0, z: 0 });
    const runtime = scene.entityManifest.runtime;
    options.damageableBrushes.setup(runtime.damageableBrushEntityIndexes);
    options.targets.setup(runtime, scene.gameLogic);
    options.pointHazards.setup(runtime.fireballEmitterEntityIndexes);
    options.triggers.clear();
    options.movers.setup(
      entitiesForIndexes([...runtime.moverEntityIndexes, ...runtime.moverSupportEntityIndexes]),
      scene.models,
      modelPivot,
      scene.gameLogic,
    );
  }

  function syncSolidGates(): void {
    if (options.isMultiplayerActive?.() || !currentCollisionWorld) return;
    for (const entity of entityByIndex.values()) {
      if (!isQuakeSolidGate(entity)) continue;
      const open = !quakeSolidGateIsSolid(entity, options.currentServerFlags());
      currentCollisionWorld.setBrushDisabled(entity.index, open);
      if (entity.modelIndex !== undefined) options.world.setModelHidden(entity.modelIndex, open);
    }
  }

  function entitiesForIndexes(indexes: readonly number[]): QuakeEntity[] {
    const out: QuakeEntity[] = [];
    const seen = new Set<number>();
    for (const index of indexes) {
      if (seen.has(index)) continue;
      seen.add(index);
      const entity = entityByIndex.get(index);
      if (entity) out.push(entity);
    }
    return out;
  }

  function lineOfSight(start: Vec3, end: Vec3): boolean {
    const trace = currentCollisionWorld?.traceUse?.(start, end);
    return !trace || trace.fraction >= 0.96;
  }

  function isPointInPlayerView(point: Vec3, minDot: number): boolean {
    return playerViewDot(point) >= minDot;
  }

  function playerViewDot(point: Vec3): number {
    const origin = options.player.currentOrigin();
    const toPoint: Vec3 = [point[0] - origin[0], point[1] - origin[1], 0];
    const toPointLength = Math.hypot(toPoint[0], toPoint[1]);
    if (toPointLength <= COLLISION_EPSILON) return 1;

    const forward = options.playerForward();
    const forwardHorizontal: Vec3 = [forward[0], forward[1], 0];
    const forwardLength = Math.hypot(forwardHorizontal[0], forwardHorizontal[1]);
    if (forwardLength <= COLLISION_EPSILON) return 1;

    const toPointUnit: Vec3 = [toPoint[0] / toPointLength, toPoint[1] / toPointLength, 0];
    const forwardUnit: Vec3 = [forwardHorizontal[0] / forwardLength, forwardHorizontal[1] / forwardLength, 0];
    return dotVec3(toPointUnit, forwardUnit);
  }

  function syncTouchedTriggers(origin: [number, number, number]): QuakeTouchedTrigger[] {
    return options.triggers.sync(origin);
  }

  function syncHazards(
    origin: [number, number, number],
    triggers = currentTouchedTriggers(origin),
  ): boolean {
    if (options.player.isDead() || options.player.isGameplayPaused()) {
      options.player.pauseHazards();
      return false;
    }
    const { drownHazard, drownNextCheckDelayMs, hazard } = evaluateCurrentHazard(origin, triggers);
    const diedFromHazard = options.player.syncHazard(hazard);
    if (diedFromHazard || options.player.isDead()) {
      return true;
    }
    return options.player.syncDrownHazard(drownHazard, drownNextCheckDelayMs);
  }

  function syncDebugGameplay(origin: [number, number, number]): void {
    const transitionSerial = options.transitionSerial();
    const triggers = syncTouchedTriggers(origin);
    if (options.transitionSerial() !== transitionSerial) return;

    const currentOrigin = options.player.currentOrigin();
    if (syncHazards(currentOrigin, triggers)) return;
    options.pickups.syncCollision(currentOrigin, options.player.eyeHeight(), STEP_HEIGHT);
    options.shootables.syncVisibility(currentOrigin, true);
    options.viewmodel.syncTransform();
    options.world.syncVisibility(true);
    options.syncCrosshairTarget();
  }

  function currentTouchedTriggers(origin: [number, number, number]): QuakeTouchedTrigger[] {
    return [
      ...(currentCollisionWorld?.touchingTriggers?.(origin, options.player.eyeHeight()) ?? []),
      ...options.movers.touchingDoorTriggerFields(origin, options.player.eyeHeight()),
    ].filter((trigger) => !options.targets.isDisabled(trigger.entityIndex));
  }

  function evaluateCurrentHazard(
    origin: [number, number, number],
    triggers = currentTouchedTriggers(origin),
  ): {
    drownHazard: QuakeHazardDamage | null;
    drownNextCheckDelayMs: number | null;
    hazard: QuakeHazardDamage | null;
  } {
    let hazard: QuakeHazardDamage | null = null;
    for (const trigger of triggers) {
      const entity = entityByIndex.get(trigger.entityIndex);
      if (!entity) continue;
      const triggerHazard = quakeTriggerHurtDamage(entity, currentScene?.gameLogic);
      hazard = strongerHazard(
        hazard,
        triggerHazard ? { ...triggerHazard, entityIndex: trigger.entityIndex } : null,
      );
    }
    hazard = strongerHazard(hazard, options.pointHazards.hazardAt(origin));
    const waterState = quakePlayerWaterState(
      currentCollisionWorld?.contentsAt,
      origin,
      options.player.eyeHeight(),
    );
    const { contents, waterLevel } = waterState;
    const now = performance.now();
    const radsuitPowerupActive = options.powerupActive("radsuit_finished");
    options.onWaterTintChange?.(quakeWaterTintForState(waterState));
    if (lastWaterState !== null) {
      if (lastWaterState.waterLevel === 0 && waterLevel > 0) {
        if (now - lastWaterSplashSoundAt >= QUAKE_WATER_SPLASH_COOLDOWN_MS) {
          lastWaterSplashSoundAt = now;
          const enterEvent = contents === QUAKE_CONTENTS_LAVA
            ? "lavaEnter"
            : contents === QUAKE_CONTENTS_SLIME
              ? "slimeEnter"
              : "waterEnter";
          options.audio.playEvent?.(enterEvent, { volume: 0.56 });
        }
      } else if (lastWaterState.waterLevel > 0 && waterLevel === 0) {
        if (now - lastWaterSplashSoundAt >= QUAKE_WATER_SPLASH_COOLDOWN_MS) {
          lastWaterSplashSoundAt = now;
          options.audio.playEvent?.("waterExit", { volume: 0.52 });
        }
      }
      if (lastWaterState.waterLevel < 3 && waterLevel === 3) {
        // Fresh dive from dry/waist: never inherit a stale airFinishedAt from idle time above water.
        drownState = createQuakePlayerDrownState(now);
      } else if (lastWaterState.waterLevel === 3 && waterLevel < 3 && !radsuitPowerupActive) {
        const gasp = quakePlayerSurfaceGaspKind(drownState, now);
        if (gasp === "heavy") {
          options.audio.playEvent?.("waterGaspHeavy", { volume: 0.62 });
        } else if (gasp === "light") {
          options.audio.playEvent?.("waterGaspLight", { volume: 0.54 });
        }
      }
    }
    lastWaterState = { contents, waterLevel };
    const contentsHazard = quakeContentsDamageForWaterLevel(contents, waterLevel);
    const radsuitActive = (
      contentsHazard?.kind === "slime" ||
      contentsHazard?.kind === "lava"
    ) && radsuitPowerupActive;
    const protectedContentsHazard = quakeRadsuitProtectedContentsDamage(contentsHazard, radsuitActive);
    if (contentsHazard && !protectedContentsHazard) {
      options.trace("hazard-blocked", { kind: contentsHazard.kind, reason: "radsuit" });
    }
    hazard = strongerHazard(hazard, protectedContentsHazard);

    const activeDrownState = drownState ?? createQuakePlayerDrownState(now);
    const drownStep = stepQuakePlayerDrownState(activeDrownState, {
      now,
      radsuitActive: radsuitPowerupActive,
      waterLevel,
    });
    drownState = drownStep.state;
    const drownHazard: QuakeHazardDamage | null = drownStep.damage > 0
      ? { amount: drownStep.damage, kind: "drown" }
      : null;
    const drownNextCheckDelayMs = drownStep.nextCheckAt !== null
      ? Math.max(0, drownStep.nextCheckAt - now)
      : null;
    return { drownHazard, drownNextCheckDelayMs, hazard };
  }

  function shootableRuntimeEntities(runtime: QuakeScene["entityManifest"]["runtime"]): QuakeEntity[] {
    return entitiesForIndexes([
      ...runtime.shootableEntityIndexes,
      ...runtime.moverSupportEntityIndexes,
    ]);
  }

  function setupMonsterJumpTriggers(scene: QuakeScene): void {
    options.shootables.setupMonsterJumpTriggers(
      scene.entities.filter((entity) => entity.classname === "trigger_monsterjump"),
      scene.models,
      scene.collision?.pivot ?? modelPivot,
      scene.gameLogic,
    );
  }

  function setEntityIndex(index: Map<number, QuakeEntity>): void {
    entityByIndex = index;
    options.state.setEntityIndex(index);
  }

  function setCollisionWorld(world: QuakeCollisionWorld | null): void {
    currentCollisionWorld = world;
    options.state.setCollisionWorld(world);
  }

  function setCurrentScene(scene: QuakeScene | null): void {
    currentScene = scene;
    options.state.setCurrentScene(scene);
  }

  function setModelPivot(pivot: { x: number; y: number; z: number }): void {
    modelPivot = pivot;
    options.state.setModelPivot(pivot);
  }

  return {
    currentTouchedTriggers,
    disposeCurrentScene,
    entitiesForIndexes,
    isPointInPlayerView,
    lineOfSight,
    mountScene,
    playerViewDot,
    resetDrownState,
    resetWaterTransition,
    respawnScene,
    resumeAfterPause,
    setupMonsterJumpTriggers,
    shootableRuntimeEntities,
    syncDebugGameplay,
    syncHazards,
    syncSolidGates,
    syncTouchedTriggers,
    syncWaterTintAt,
  };
}

function strongerHazard(a: QuakeHazardDamage | null, b: QuakeHazardDamage | null): QuakeHazardDamage | null {
  if (!a) return b;
  if (!b) return a;
  return b.amount > a.amount ? b : a;
}
