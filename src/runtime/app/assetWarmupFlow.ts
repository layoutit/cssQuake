import type { QuakeEntity, QuakePreparedRenderBundle, QuakeScene } from "../../types/quake";
import { shouldSpawnQuakeEntityForCurrentGame, shouldSpawnQuakeEntityForGameMode } from "../entities";
import { markQuakeTrace } from "../debug/traceMarks";
import {
  quakeLoadingProgressGroup,
  type QuakeLoadingProgressTracker,
} from "../loadingConsole";
import {
  quakePickupModelPath,
  quakePickupModelRenderBundleFrameSet,
  type QuakePickupModelLibrary,
  type QuakeProgramMetadata,
} from "../pickups";
import { preloadQuakeRenderBundleAssets } from "../renderBundleMesh";
import { quakeShootableModelPath } from "../shootables";
import { QuakeAssetsRegeneratingError, type QuakeAssetManifest } from "./session";

export interface QuakeAssetWarmupSpawnContext {
  scene?: QuakeScene;
  skill?: number;
}

export interface QuakeAssetWarmupFlowOptions {
  assetManifest(): QuakeAssetManifest;
  isDisposed(): boolean;
  onPickupModelLibrary(library: QuakePickupModelLibrary): void;
  onProgramMetadata(metadata: QuakeProgramMetadata): void;
  shouldSpawnPickup?(entity: QuakeEntity, context?: QuakeAssetWarmupSpawnContext): boolean;
  shouldSpawnShootable?(entity: QuakeEntity, context?: QuakeAssetWarmupSpawnContext): boolean;
}

export interface QuakeAssetWarmupFlow {
  loadPickupModels(progress?: QuakeLoadingProgressTracker): Promise<void>;
  loadProgramMetadata(progress?: QuakeLoadingProgressTracker): Promise<void>;
  modelLibrary(): QuakePickupModelLibrary | null;
  preloadMapModelAssets(mapName: string, progress?: QuakeLoadingProgressTracker): Promise<void>;
  preloadSceneModelAssets(
    scene: QuakeScene,
    progress?: QuakeLoadingProgressTracker,
    preloadOptions?: { skill?: number },
  ): Promise<void>;
  programMetadata(): QuakeProgramMetadata | null;
}

export function createQuakeAssetWarmupFlow(options: QuakeAssetWarmupFlowOptions): QuakeAssetWarmupFlow {
  let currentModelLibrary: QuakePickupModelLibrary | null = null;
  let currentProgramMetadata: QuakeProgramMetadata | null = null;

  function modelLibrary(): QuakePickupModelLibrary | null {
    return currentModelLibrary;
  }

  function programMetadata(): QuakeProgramMetadata | null {
    return currentProgramMetadata;
  }

  async function loadPickupModels(progress?: QuakeLoadingProgressTracker): Promise<void> {
    const completePickupTask = progress?.startTask("Pickup definitions");
    try {
      const url = options.assetManifest().assets.pickupModelsUrl;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load ${url}.`);
      let library: QuakePickupModelLibrary;
      try {
        library = await response.json() as QuakePickupModelLibrary;
      } catch (error) {
        if (error instanceof SyntaxError) throw new QuakeAssetsRegeneratingError();
        throw error;
      }
      if (options.isDisposed()) return;
      currentModelLibrary = library;
      options.onPickupModelLibrary(library);
    } finally {
      completePickupTask?.();
    }
  }

  async function loadProgramMetadata(progress?: QuakeLoadingProgressTracker): Promise<void> {
    const completeMetadataTask = progress?.startTask("Game logic");
    try {
      const url = options.assetManifest().assets.programMetadataUrl;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load ${url}.`);
      let metadata: QuakeProgramMetadata;
      try {
        metadata = await response.json() as QuakeProgramMetadata;
      } catch (error) {
        if (error instanceof SyntaxError) throw new QuakeAssetsRegeneratingError();
        throw error;
      }
      if (options.isDisposed()) return;
      currentProgramMetadata = metadata;
      options.onProgramMetadata(metadata);
    } finally {
      completeMetadataTask?.();
    }
  }

  async function preloadMapModelAssets(
    mapName: string,
    progress?: QuakeLoadingProgressTracker,
  ): Promise<void> {
    const library = currentModelLibrary;
    if (!library) return;
    const map = options.assetManifest().maps.find((item) => item.mapName === mapName);
    const modelPaths = map?.modelPaths;
    if (!modelPaths) return;
    await preloadPickupModelRenderBundleAssets(
      library,
      modelPaths,
      quakeLoadingProgressGroup(progress, "Map model assets"),
    );
  }

  async function preloadSceneModelAssets(
    scene: QuakeScene,
    progress?: QuakeLoadingProgressTracker,
    preloadOptions?: { skill?: number },
  ): Promise<void> {
    const library = currentModelLibrary;
    if (!library) return;
    const spawnContext: QuakeAssetWarmupSpawnContext = {
      scene,
      ...(typeof preloadOptions?.skill === "number" && Number.isFinite(preloadOptions.skill)
        ? { skill: preloadOptions.skill }
        : {}),
    };
    const pickupModelPaths = new Set<string>();
    const monsterModelPaths = new Set<string>();
    const runtime = scene.entityManifest.runtime;
    const entitiesByIndex = new Map(scene.entities.map((entity) => [entity.index, entity]));
    const pickupEntities = sceneEntitiesForIndexes(entitiesByIndex, runtime.pickupEntityIndexes);
    for (const entity of pickupEntities) {
      if (!shouldSpawnPickup(entity, spawnContext)) continue;
      const modelPath = quakePickupModelPath(entity, currentProgramMetadata, scene.gameLogic);
      if (modelPath) pickupModelPaths.add(modelPath);
    }
    const shootableEntities = sceneEntitiesForIndexes(entitiesByIndex, runtime.shootableEntityIndexes);
    for (const entity of shootableEntities) {
      if (!shouldSpawnShootable(entity, spawnContext)) continue;
      const modelPath = quakeShootableModelPath(entity, currentProgramMetadata);
      if (modelPath) monsterModelPaths.add(modelPath);
    }
    await Promise.all([
      preloadOptionalModelRenderBundleAssets(
        "pickup",
        library,
        pickupModelPaths,
        quakeLoadingProgressGroup(progress, "Pickup models"),
      ),
      preloadOptionalModelRenderBundleAssets(
        "monster",
        library,
        monsterModelPaths,
        quakeLoadingProgressGroup(progress, "Monster models"),
      ),
    ]);
  }

  function shouldSpawnPickup(entity: QuakeEntity, context?: QuakeAssetWarmupSpawnContext): boolean {
    if (options.shouldSpawnPickup) return options.shouldSpawnPickup(entity, context);
    if (typeof context?.skill === "number" && Number.isFinite(context.skill)) {
      return shouldSpawnQuakeEntityForGameMode(entity, { skill: context.skill });
    }
    return shouldSpawnQuakeEntityForCurrentGame(entity);
  }

  function shouldSpawnShootable(entity: QuakeEntity, context?: QuakeAssetWarmupSpawnContext): boolean {
    if (options.shouldSpawnShootable) return options.shouldSpawnShootable(entity, context);
    if (typeof context?.skill === "number" && Number.isFinite(context.skill)) {
      return shouldSpawnQuakeEntityForGameMode(entity, { skill: context.skill });
    }
    return shouldSpawnQuakeEntityForCurrentGame(entity);
  }

  return {
    loadPickupModels,
    loadProgramMetadata,
    modelLibrary,
    preloadMapModelAssets,
    preloadSceneModelAssets,
    programMetadata,
  };
}

function sceneEntitiesForIndexes(
  entitiesByIndex: ReadonlyMap<number, QuakeEntity>,
  indexes: readonly number[],
): QuakeEntity[] {
  const out: QuakeEntity[] = [];
  const seen = new Set<number>();
  for (const index of indexes) {
    if (seen.has(index)) continue;
    seen.add(index);
    const entity = entitiesByIndex.get(index);
    if (entity) out.push(entity);
  }
  return out;
}

async function preloadPickupModelRenderBundleAssets(
  library: QuakePickupModelLibrary,
  modelPaths: Iterable<string>,
  progress?: QuakeLoadingProgressTracker,
): Promise<void> {
  const bundles = new Set<QuakePreparedRenderBundle>();
  for (const modelPath of modelPaths) {
    const model = library.models[modelPath];
    if (!model) continue;
    if (model.renderBundle) bundles.add(model.renderBundle);
    const frameSet = quakePickupModelRenderBundleFrameSet(model);
    if (frameSet) {
      bundles.add(frameSet.renderBundle);
    }
    for (const frame of model.animationFrames ?? []) bundles.add(frame.renderBundle);
  }
  await Promise.all([...bundles].map((renderBundle) => preloadQuakeRenderBundleAssets(renderBundle, progress)));
}

async function preloadOptionalModelRenderBundleAssets(
  kind: "monster" | "pickup",
  library: QuakePickupModelLibrary,
  modelPaths: Iterable<string>,
  progress?: QuakeLoadingProgressTracker,
): Promise<void> {
  try {
    await preloadPickupModelRenderBundleAssets(library, modelPaths, progress);
  } catch (error) {
    markQuakeTrace("asset-warmup-skip", {
      kind,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}
