import {
  type PolyMeshHandle,
  type Vec3,
} from "@layoutit/polycss";

import { QUAKE_LIGHT_STYLE_PATTERNS } from "../prepare/scene";
import type {
  QuakePreparedRenderBundle,
  QuakePreparedVisibilityMetadata,
  QuakeScene,
  QuakeVisibility,
  QuakeVisibilityLeafMetadata,
  QuakeVisibilitySourceFaceMetadata,
} from "../types/quake";
import {
  createQuakeWorldVisibilityChurnStats,
  recordQuakeWorldResidencyTransition,
  recordQuakeWorldVisibilitySync,
  type QuakeWorldResidencyTransitionStats,
  type QuakeWorldSemanticResidencyStats,
  type QuakeWorldVisibilityChurnStats,
} from "./debug/churnStats";
import { markQuakeTrace } from "./debug/traceMarks";
import {
  exposeQuakeRenderBundleAtlasPages,
  mountQuakeRenderBundleMesh,
  preloadQuakeRenderBundleAtlasPages,
  preloadQuakeRenderBundleElementAssets,
  registerQuakeRenderBundleDebugLeafSourceFace,
  registerQuakeRenderBundleDebugOutlineLeaves,
  stripPolyMeshMetadata,
  syncQuakeRenderBundleDebugOutlineLeaves,
} from "./renderBundleMesh";

const QUAKE_LEAF_PRESENTATION_RESYNC_DELAYS = [0, 80, 300] as const;
const QUAKE_LIGHTSTYLE_FPS = 6;
const QUAKE_LIGHTSTYLE_STARTED_AT = performance.now();
const QUAKE_TEXTURE_ANIMATION_FPS = 5;
const QUAKE_TEXTURE_ANIMATION_STARTED_AT = performance.now();
const QUAKE_SEMANTIC_RESIDENCY_DEFAULT_BUDGET = 240;
const QUAKE_SEMANTIC_RESIDENCY_MAX_BUDGET = 5000;
const QUAKE_SEMANTIC_RESIDENCY_DEFAULT_FRONTIER_HOPS = 1;
const QUAKE_SEMANTIC_RESIDENCY_MAX_FRONTIER_HOPS = 4;
const quakeTextureAnimationActiveLeaves = new WeakSet<HTMLElement>();
const quakeTextureAnimationMetadataByLeaf = new WeakMap<HTMLElement, QuakeTextureAnimationMetadata>();
const quakeBackfaceVisibleLeaves = new WeakSet<HTMLElement>();

export interface QuakeFaceLeaf {
  leafIndex: number;
  faceIndex: number;
  modelIndex?: number;
  modelHidden?: boolean;
  entityIndex?: number;
  meshKind: "world" | "lightstyle";
  tagName: string;
  atlasPageIndex?: number;
  textureName?: string;
  buttonBaseTexture?: string;
  buttonPressedTexture?: string;
  skyTexture: boolean;
  specialTexture: boolean;
  textureAnimated: boolean;
  lightstyleAnimated: boolean;
  lightstyleStyleId?: number;
  element: HTMLElement;
  parent: HTMLElement;
  previous?: QuakeFaceLeaf;
  next?: QuakeFaceLeaf;
  mounted: boolean;
  presentationNormalized: boolean;
  baseTransform: string;
  baseBackgroundImage: string;
  baseBackgroundPosition: string;
  baseBackgroundSize: string;
}

interface QuakeTextureAnimationMetadata {
  frameCount: number;
  sprite: string;
}

interface QuakeSemanticResidencyOptions {
  enabled: boolean;
  budget: number;
  frontierHops: number;
}

interface QuakeWorldMaterialOptions {
  mode: "off" | "metadata";
}

interface QuakeSemanticResidencyMetadataCache {
  metadata: QuakePreparedVisibilityMetadata;
  leavesByIndex: Map<number, QuakeVisibilityLeafMetadata>;
  sourceFacesByIndex: Map<number, QuakeVisibilitySourceFaceMetadata>;
}

interface QuakeSemanticResidencyPlan {
  currentLeafIndex: number | null;
  desiredLeaves: Set<QuakeFaceLeaf>;
  immediateLeaves: Set<QuakeFaceLeaf>;
  frontierLeaves: Set<QuakeFaceLeaf>;
  farLeaves: QuakeFaceLeaf[];
}

interface QuakeResidencyQueueApplyResult {
  addedLeaves: number;
  appliedLeaves: number;
  mutationJsMs: number;
}

interface QuakeResidencyTransitionRecordDetails {
  addCount?: number;
  deferCount?: number;
  farAddCount?: number;
  force: boolean;
  frontierAddCount?: number;
  immediateAddCount?: number;
  mountedLeafCountAfter: number;
  mountedLeafCountBefore: number;
  mutationJsMs?: number;
  nextLeafIndex: number | null;
  nextVisibleFaceKey: string | null;
  planningMs?: number;
  prevLeafIndex: number | null;
  prevVisibleFaceKey: string | null;
  reason: string;
  removeCount?: number;
  residencyQueueFarSize?: number;
  residencyQueueFrontierSize?: number;
  residencyQueueImmediateSize?: number;
  scannedFaceLeafCount?: number;
  startedAt: number;
  visibleFaceCount?: number | null;
}

export interface QuakeWorldControllerOptions {
  applyMoverLeafTransform: (leaf: QuakeFaceLeaf) => void;
  getOrigin: () => [number, number, number];
  sceneElement: HTMLElement;
  syncButtonLeafVisual: (leaf: QuakeFaceLeaf) => void;
  syncPickupsVisibility: (origin: [number, number, number]) => void;
}

export interface QuakeWorldController {
  clear: () => void;
  debugStats: () => QuakeWorldDebugStats;
  dispose: () => void;
  leafIndexAt: (origin: Vec3) => number | undefined;
  modelLeaves: (modelIndex: number) => QuakeFaceLeaf[];
  mount: (result: QuakeScene) => void;
  pixelate: (handle?: PolyMeshHandle | null) => void;
  schedulePresentationResync: (handle?: PolyMeshHandle | null) => Promise<void>;
  setDebugShellVisible: (visible: boolean) => void;
  setModelHidden: (modelIndex: number, hidden: boolean) => void;
  syncVisibilityAt: (origin: [number, number, number], force?: boolean) => void;
  syncVisibility: (force?: boolean) => void;
  visibleLeavesAt: (origin: [number, number, number]) => Set<number> | null;
  waitForVisibleAtlasPages: () => Promise<void>;
  waitForVisibleTextures: () => Promise<void>;
}

export interface QuakeWorldDebugBucket {
  total: number;
  mounted: number;
}

export interface QuakeWorldDebugStats {
  currentLeafIndex: number | null;
  visibleLeafCount: number | null;
  pvsFaceCount: number | null;
  renderFaceCount: number;
  totalLeaves: number;
  mountedLeaves: number;
  unmountedLeaves: number;
  mountedAtlasLeaves: number;
  mountedSkyTextureLeaves: number;
  mountedSpecialTextureLeaves: number;
  mountedTextureAnimatedLeaves: number;
  mountedLightstyleLeaves: number;
  mountedBrushModelLeaves: number;
  mountedEntityLeaves: number;
  leavesByMesh: Record<string, QuakeWorldDebugBucket>;
  leavesByTag: Record<string, QuakeWorldDebugBucket>;
  visibilityChurn: QuakeWorldVisibilityChurnStats;
}

interface QuakePresentationResyncTask {
  timers: number[];
  resolve: () => void;
  settled: boolean;
  promise?: Promise<void>;
}

export function createQuakeWorldController(options: QuakeWorldControllerOptions): QuakeWorldController {
  let currentHandle: PolyMeshHandle | null = null;
  let currentRenderBundle: QuakePreparedRenderBundle | null = null;
  let currentLightstyleOverlayHandle: PolyMeshHandle | null = null;
  let currentVisibility: QuakeVisibility | null = null;
  let faceLeaves = new Map<number, QuakeFaceLeaf[]>();
  let modelLeaves = new Map<number, QuakeFaceLeaf[]>();
  let quakeLeaves: QuakeFaceLeaf[] = [];
  let visibleFaceKey = "";
  let visibleLeafIndex: number | null = null;
  const preloadedButtonImages = new Set<HTMLImageElement>();
  const presentationResyncTasks = new Set<QuakePresentationResyncTask>();
  const presentation = createQuakeLeafPresentation();
  let visibilityChurn = createQuakeWorldVisibilityChurnStats();
  let semanticResidencyQueue: QuakeFaceLeaf[] = [];
  let semanticResidencyQueueFrame: number | null = null;
  let semanticResidencyDesiredLeaves = new Set<QuakeFaceLeaf>();
  let semanticResidencyGeneration = 0;
  let semanticResidencyMaxQueuePending = 0;
  let semanticResidencyMetadataCache: QuakeSemanticResidencyMetadataCache | null = null;
  let semanticResidencyMetadataSource: QuakePreparedVisibilityMetadata | null = null;
  let semanticResidencyStats = createQuakeWorldSemanticResidencyStats();
  const worldMaterialOptions = getQuakeWorldMaterialOptions();
  let visibleAtlasPageKey = "";
  let visibleAtlasPageSet = new Set<number>();
  let visibleAtlasPageReadyPromise: Promise<void> = Promise.resolve();
  let visibleAtlasPrewarmReadyPromise: Promise<void> = Promise.resolve();
  let visibleWorldTextureReadyPromise: Promise<void> = Promise.resolve();
  let mountedWorldTexturesDirty = true;
  let debugShellVisible = false;

  const clear = (): void => {
    cancelSemanticResidencyQueue();
    clearPresentationResyncTimers();
    presentation.clear();
    currentHandle?.remove();
    currentLightstyleOverlayHandle?.remove();
    currentHandle = null;
    currentRenderBundle = null;
    currentLightstyleOverlayHandle = null;
    currentVisibility = null;
    faceLeaves = new Map();
    modelLeaves = new Map();
    quakeLeaves = [];
    visibleFaceKey = "";
    visibleLeafIndex = null;
    preloadedButtonImages.clear();
    visibilityChurn = createQuakeWorldVisibilityChurnStats();
    semanticResidencyDesiredLeaves = new Set();
    semanticResidencyGeneration++;
    semanticResidencyMaxQueuePending = 0;
    semanticResidencyMetadataCache = null;
    semanticResidencyMetadataSource = null;
    semanticResidencyStats = createQuakeWorldSemanticResidencyStats();
    visibleAtlasPageKey = "";
    visibleAtlasPageSet = new Set();
    visibleAtlasPageReadyPromise = Promise.resolve();
    visibleAtlasPrewarmReadyPromise = Promise.resolve();
    visibleWorldTextureReadyPromise = Promise.resolve();
    mountedWorldTexturesDirty = true;
  };

  const clearPresentationResyncTimers = (): void => {
    for (const task of presentationResyncTasks) settlePresentationResyncTask(task);
  };

  const mount = (result: QuakeScene): void => {
    mountedWorldTexturesDirty = true;
    currentVisibility = result.visibility ?? null;
    semanticResidencyMetadataCache = null;
    semanticResidencyMetadataSource = null;
    if (!result.renderBundle) throw new Error(`Prepared Quake scene ${result.label} is missing its render bundle.`);
    currentHandle = addQuakeRenderBundleMesh(result.renderBundle);
    currentLightstyleOverlayHandle = result.lightstyleRenderBundle
      ? addQuakeLightstyleRenderBundleMesh(result.lightstyleRenderBundle)
      : null;
  };

  const pixelate = (handle = currentHandle): void => {
    if (!handle) return;
    for (const leaf of handle.element.querySelectorAll<HTMLElement>("b,i,s,u")) {
      presentation.apply(leaf);
    }
    hoistQuakeMeshBackgroundImages(handle.element);
    syncQuakeDebugOutlineLeavesForHandle(handle);
    presentation.observeMesh(handle.element);
  };

  const schedulePresentationResync = (handle?: PolyMeshHandle | null): Promise<void> => {
    const task: QuakePresentationResyncTask = {
      timers: [],
      resolve: () => undefined,
      settled: false,
    };
    let remaining = QUAKE_LEAF_PRESENTATION_RESYNC_DELAYS.length;
    const promise = new Promise<void>((resolve) => {
      task.resolve = resolve;
      presentationResyncTasks.add(task);
      for (const delay of QUAKE_LEAF_PRESENTATION_RESYNC_DELAYS) {
        const timer = window.setTimeout(() => {
          task.timers = task.timers.filter((item) => item !== timer);
          try {
            if (handle) {
              pixelate(handle);
            } else {
              for (const leaf of quakeLeaves) presentation.apply(leaf.element, leaf);
              syncQuakeDebugOutlineLeavesForHandle(currentHandle);
              syncQuakeDebugOutlineLeavesForHandle(currentLightstyleOverlayHandle);
            }
          } finally {
            remaining--;
            if (remaining <= 0) settlePresentationResyncTask(task);
          }
        }, delay);
        task.timers.push(timer);
      }
    });
    task.promise = promise;
    return promise;
  };

  const settlePresentationResyncTask = (task: QuakePresentationResyncTask): void => {
    if (task.settled) return;
    task.settled = true;
    for (const timer of task.timers) window.clearTimeout(timer);
    task.timers = [];
    presentationResyncTasks.delete(task);
    task.resolve();
  };

  const syncVisibility = (force = false): void => {
    syncVisibilityAt(options.getOrigin(), force);
  };

  const setModelHidden = (modelIndex: number, hidden: boolean): void => {
    for (const leaf of modelLeaves.get(modelIndex) ?? []) {
      if (Boolean(leaf.modelHidden) === hidden) continue;
      leaf.modelHidden = hidden;
      mountedWorldTexturesDirty = true;
      // Even a forced sync reuses the last face group. Re-evaluate it after a gate changes.
      visibleFaceKey = "";
      if (hidden) setQuakeLeafMounted(leaf, false);
    }
  };

  const syncVisibilityAt = (origin: [number, number, number], force = false): void => {
    const startedAt = performance.now();
    if (!currentHandle) {
      recordQuakeWorldVisibilitySync(visibilityChurn, "no-handle", startedAt, { force });
      return;
    }
    if (force) mountedWorldTexturesDirty = true;
    options.syncPickupsVisibility(origin);
    if (debugShellVisible) {
      if (!force && visibleFaceKey === "debug-shell") {
        recordQuakeWorldVisibilitySync(visibilityChurn, "same-key", startedAt, { force });
        return;
      }
      mountAllQuakeWorldLeaves(startedAt, force, "debug-shell");
      return;
    }
    const nextLeafIndexValue = currentVisibility?.leafIndexAt(origin);
    const nextLeafIndex = Number.isInteger(nextLeafIndexValue) ? nextLeafIndexValue : null;
    if (force || nextLeafIndex !== visibleLeafIndex || !visibleAtlasPageKey) {
      syncWorldAtlasResidencyPages(nextLeafIndex);
    }
    const prevLeafIndex = visibleLeafIndex;
    const prevVisibleFaceKey = visibleFaceKey || null;
    const visibleFaceGroup = currentVisibility?.visibleFaceGroupAt(origin) ?? null;
    const visibleFaces = visibleFaceGroup?.faces ?? null;
    if (!visibleFaces) {
      let addedLeaves = 0;
      let removedLeaves = 0;
      if (visibleFaceKey === "all") {
        visibleLeafIndex = nextLeafIndex;
        if (force) syncMountedAtlasResidencyPages();
        recordQuakeWorldVisibilitySync(visibilityChurn, "same-key", startedAt, { force });
        if (force) {
          markQuakeTrace("world-visibility", {
            reason: "no-pvs-same-key",
            force,
            addedLeaves,
            removedLeaves,
            mountedLeaves: quakeLeaves.length,
          });
        }
        return;
      }
      if (force || visibleFaceKey !== "all") {
        const now = performance.now();
        for (const leaf of quakeLeaves) {
          const change = setQuakeLeafMounted(leaf, true, now);
          if (change > 0) addedLeaves++;
          if (change < 0) removedLeaves++;
        }
        visibleFaceKey = "all";
        visibleLeafIndex = nextLeafIndex;
      }
      syncMountedAtlasResidencyPages();
      recordQuakeWorldVisibilitySync(visibilityChurn, "no-pvs", startedAt, { force, addedLeaves, removedLeaves });
      if (force || addedLeaves > 0 || removedLeaves > 0) {
        markQuakeTrace("world-visibility", {
          reason: "no-pvs",
          force,
          addedLeaves,
          removedLeaves,
          mountedLeaves: quakeLeaves.length,
        });
      }
      return;
    }

    const nextKey = visibleFaceGroup?.key ?? faceSetKey(visibleFaces);
    const semanticResidencyOptions = getQuakeSemanticResidencyOptions();
    if (semanticResidencyOptions.enabled &&
      syncSemanticResidencyVisibility(
        visibleFaces,
        nextKey,
        origin,
        force,
        startedAt,
        semanticResidencyOptions,
        {
          nextLeafIndex,
          prevLeafIndex,
          prevVisibleFaceKey,
        },
      )) {
      return;
    }
    if (nextKey === visibleFaceKey) {
      const leafChanged = nextLeafIndex !== visibleLeafIndex;
      visibleLeafIndex = nextLeafIndex;
      if (force) syncMountedAtlasResidencyPages();
      recordQuakeWorldVisibilitySync(visibilityChurn, "same-key", startedAt, {
        force,
        pvsFaceCount: visibleFaces.size,
      });
      if (leafChanged || force) {
        const mountedLeafCount = countMountedQuakeLeaves();
        recordResidencyTransition({
          force,
          mountedLeafCountBefore: mountedLeafCount,
          mountedLeafCountAfter: mountedLeafCount,
          nextLeafIndex,
          nextVisibleFaceKey: nextKey,
          prevLeafIndex,
          prevVisibleFaceKey,
          reason: force ? "force-same-key" : "same-key-leaf-transition",
          startedAt,
          visibleFaceCount: visibleFaces.size,
        });
        markQuakeTrace("world-visibility", {
          reason: force ? "force-same-key" : "same-key-leaf-transition",
          force,
          leafChanged,
          prevLeafIndex,
          nextLeafIndex,
          pvsFaces: visibleFaces.size,
          addedLeaves: 0,
          removedLeaves: 0,
        });
      }
      return;
    }
    const mountedLeafCountBefore = countMountedQuakeLeaves();
    const planningStartedAt = performance.now();
    const { leafMountRequests, scannedFaceLeafCount } = buildQuakeLeafVisibilityMountRequests(faceLeaves, visibleFaces);
    const planningMs = performance.now() - planningStartedAt;
    visibleFaceKey = nextKey;
    visibleLeafIndex = nextLeafIndex;
    const now = performance.now();
    let addedLeaves = 0;
    let removedLeaves = 0;
    const mutationStartedAt = performance.now();
    for (const [leaf, visible] of leafMountRequests) {
      const change = setQuakeLeafMounted(leaf, visible, now);
      if (change > 0) addedLeaves++;
      if (change < 0) removedLeaves++;
    }
    syncMountedAtlasResidencyPages();
    const mutationJsMs = performance.now() - mutationStartedAt;
    const mountedLeafCountAfter = countMountedQuakeLeaves();
    recordQuakeWorldVisibilitySync(visibilityChurn, force ? "force" : "leaf-change", startedAt, {
      force,
      pvsFaceCount: visibleFaces.size,
      addedLeaves,
      removedLeaves,
    });
    recordResidencyTransition({
      addCount: addedLeaves,
      force,
      mountedLeafCountAfter,
      mountedLeafCountBefore,
      mutationJsMs,
      nextLeafIndex,
      nextVisibleFaceKey: nextKey,
      planningMs,
      prevLeafIndex,
      prevVisibleFaceKey,
      reason: force ? "force" : "leaf-change",
      scannedFaceLeafCount,
      startedAt,
      visibleFaceCount: visibleFaces.size,
      removeCount: removedLeaves,
    });
    markQuakeTrace("world-visibility", {
      reason: force ? "force" : "leaf-change",
      force,
      prevLeafIndex,
      nextLeafIndex,
      pvsFaces: visibleFaces.size,
      addedLeaves,
      removedLeaves,
      planningMs,
      mutationJsMs,
      scannedFaceLeafCount,
    });
  };

  const syncSemanticResidencyVisibility = (
    visibleFaces: Set<number>,
    nextKey: string,
    origin: [number, number, number],
    force: boolean,
    startedAt: number,
    residencyOptions: QuakeSemanticResidencyOptions,
    transitionContext: {
      nextLeafIndex: number | null;
      prevLeafIndex: number | null;
      prevVisibleFaceKey: string | null;
    },
  ): boolean => {
    const metadata = semanticResidencyMetadataForCurrentVisibility();
    if (!metadata) {
      updateSemanticResidencyStats(residencyOptions, {
        metadataAvailable: false,
        currentLeafIndex: null,
        immediateLeaves: 0,
        frontierLeaves: 0,
        farLeaves: 0,
        syncAddedLeaves: 0,
        queuedAddedLeaves: 0,
        removedLeaves: 0,
      });
      return false;
    }

    if (nextKey === visibleFaceKey) {
      const leafChanged = transitionContext.nextLeafIndex !== visibleLeafIndex;
      visibleLeafIndex = transitionContext.nextLeafIndex;
      const recordTransition = force || leafChanged || semanticResidencyQueue.length > 0;
      const mountedLeafCountBefore = recordTransition ? countMountedQuakeLeaves() : 0;
      const queueResult = force
        ? applySemanticResidencyQueue(performance.now(), residencyOptions.budget)
        : emptyResidencyQueueApplyResult();
      if (force) syncMountedAtlasResidencyPages();
      if (semanticResidencyQueue.length > 0) scheduleSemanticResidencyQueue(residencyOptions);
      updateSemanticResidencyStats(residencyOptions, {
        metadataAvailable: true,
        reuseDrift: !force && semanticResidencyStats.metadataAvailable,
        queuedAddedLeaves: queueResult.addedLeaves,
        syncAddedLeaves: 0,
        removedLeaves: 0,
      });
      recordQuakeWorldVisibilitySync(visibilityChurn, "same-key", startedAt, {
        force,
        pvsFaceCount: visibleFaces.size,
        addedLeaves: queueResult.addedLeaves,
      });
      if (recordTransition) {
        recordResidencyTransition({
          addCount: queueResult.addedLeaves,
          deferCount: semanticResidencyQueue.length,
          force,
          mountedLeafCountBefore,
          mountedLeafCountAfter: force ? countMountedQuakeLeaves() : mountedLeafCountBefore,
          mutationJsMs: queueResult.mutationJsMs,
          nextLeafIndex: transitionContext.nextLeafIndex,
          nextVisibleFaceKey: nextKey,
          prevLeafIndex: transitionContext.prevLeafIndex,
          prevVisibleFaceKey: transitionContext.prevVisibleFaceKey,
          reason: force ? "semantic-residency-force-same-key" : "semantic-residency-same-key",
          residencyQueueFarSize: semanticResidencyQueue.length,
          startedAt,
          visibleFaceCount: visibleFaces.size,
        });
        markQuakeTrace("world-visibility", {
          reason: "semantic-residency-same-key",
          force,
          leafChanged,
          prevLeafIndex: transitionContext.prevLeafIndex,
          nextLeafIndex: transitionContext.nextLeafIndex,
          pvsFaces: visibleFaces.size,
          queuedAddedLeaves: queueResult.addedLeaves,
          queueAppliedLeaves: queueResult.appliedLeaves,
          mutationJsMs: queueResult.mutationJsMs,
          pendingLeaves: semanticResidencyQueue.length,
          desiredMinusMounted: semanticResidencyStats.desiredMinusMounted,
          mountedMinusDesired: semanticResidencyStats.mountedMinusDesired,
        });
      }
      return true;
    }

    const mountedLeafCountBefore = countMountedQuakeLeaves();
    const planningStartedAt = performance.now();
    semanticResidencyGeneration++;
    cancelSemanticResidencyQueue();
    const plan = buildSemanticResidencyPlan(visibleFaces, origin, metadata, residencyOptions);
    semanticResidencyDesiredLeaves = plan.desiredLeaves;
    const removeLeaves: QuakeFaceLeaf[] = [];
    for (const leaf of quakeLeaves) {
      if (!leaf.mounted || plan.desiredLeaves.has(leaf)) continue;
      removeLeaves.push(leaf);
    }
    const immediateLeaves = [...plan.immediateLeaves];
    const frontierLeaves = [...plan.frontierLeaves];
    semanticResidencyQueue = plan.farLeaves.filter((leaf) => !leaf.mounted);
    semanticResidencyMaxQueuePending = Math.max(semanticResidencyMaxQueuePending, semanticResidencyQueue.length);
    const planningMs = performance.now() - planningStartedAt;

    const now = performance.now();
    let removedLeaves = 0;
    let syncAddedLeaves = 0;
    const immediateAddRequests = countUnmountedLeaves(immediateLeaves);
    const frontierAddRequests = countUnmountedLeaves(frontierLeaves);
    const mutationStartedAt = performance.now();
    for (const leaf of removeLeaves) {
      if (setQuakeLeafMounted(leaf, false, now) < 0) removedLeaves++;
    }
    for (const leaf of immediateLeaves) {
      if (setQuakeLeafMounted(leaf, true, now) > 0) syncAddedLeaves++;
    }
    for (const leaf of frontierLeaves) {
      if (setQuakeLeafMounted(leaf, true, now) > 0) syncAddedLeaves++;
    }

    const queueResult = applySemanticResidencyQueue(now, residencyOptions.budget);
    syncMountedAtlasResidencyPages();
    const mutationJsMs = performance.now() - mutationStartedAt;
    if (semanticResidencyQueue.length > 0) scheduleSemanticResidencyQueue(residencyOptions);
    visibleFaceKey = nextKey;
    visibleLeafIndex = transitionContext.nextLeafIndex;

    updateSemanticResidencyStats(residencyOptions, {
      metadataAvailable: true,
      currentLeafIndex: plan.currentLeafIndex,
      immediateLeaves: plan.immediateLeaves.size,
      frontierLeaves: plan.frontierLeaves.size,
      farLeaves: plan.farLeaves.length,
      syncAddedLeaves,
      queuedAddedLeaves: queueResult.addedLeaves,
      removedLeaves,
    });
    recordQuakeWorldVisibilitySync(visibilityChurn, force ? "force" : "leaf-change", startedAt, {
      force,
      pvsFaceCount: visibleFaces.size,
      addedLeaves: syncAddedLeaves + queueResult.addedLeaves,
      removedLeaves,
    });
    const mountedLeafCountAfter = countMountedQuakeLeaves();
    recordResidencyTransition({
      addCount: syncAddedLeaves + queueResult.addedLeaves,
      deferCount: semanticResidencyQueue.length,
      farAddCount: queueResult.addedLeaves,
      force,
      frontierAddCount: frontierAddRequests,
      immediateAddCount: immediateAddRequests,
      mountedLeafCountAfter,
      mountedLeafCountBefore,
      mutationJsMs,
      nextLeafIndex: transitionContext.nextLeafIndex,
      nextVisibleFaceKey: nextKey,
      planningMs,
      prevLeafIndex: transitionContext.prevLeafIndex,
      prevVisibleFaceKey: transitionContext.prevVisibleFaceKey,
      reason: "semantic-residency",
      removeCount: removedLeaves,
      residencyQueueFarSize: semanticResidencyQueue.length,
      scannedFaceLeafCount: faceLeavesEntryCount(),
      startedAt,
      visibleFaceCount: visibleFaces.size,
    });
    markQuakeTrace("world-visibility", {
      reason: "semantic-residency",
      force,
      pvsFaces: visibleFaces.size,
      currentLeafIndex: plan.currentLeafIndex,
      prevLeafIndex: transitionContext.prevLeafIndex,
      nextLeafIndex: transitionContext.nextLeafIndex,
      desiredLeaves: plan.desiredLeaves.size,
      immediateLeaves: plan.immediateLeaves.size,
      frontierLeaves: plan.frontierLeaves.size,
      farLeaves: plan.farLeaves.length,
      syncAddedLeaves,
      queuedAddedLeaves: queueResult.addedLeaves,
      removedLeaves,
      pendingLeaves: semanticResidencyQueue.length,
      planningMs,
      mutationJsMs,
      desiredMinusMounted: semanticResidencyStats.desiredMinusMounted,
      mountedMinusDesired: semanticResidencyStats.mountedMinusDesired,
    });
    return true;
  };

  const buildSemanticResidencyPlan = (
    visibleFaces: Set<number>,
    origin: [number, number, number],
    metadata: QuakeSemanticResidencyMetadataCache,
    residencyOptions: QuakeSemanticResidencyOptions,
  ): QuakeSemanticResidencyPlan => {
    const currentLeafIndexValue = currentVisibility?.leafIndexAt(origin);
    const currentLeafIndex = Number.isInteger(currentLeafIndexValue) ? currentLeafIndexValue : null;
    const immediateSourceLeafIndexes = new Set<number>();
    const frontierSourceLeafIndexes = new Set<number>();
    const visibleSourceLeafIndexes = new Set<number>();

    if (currentLeafIndex !== null) {
      immediateSourceLeafIndexes.add(currentLeafIndex);
      const currentLeaf = metadata.leavesByIndex.get(currentLeafIndex);
      for (const leafIndex of currentLeaf?.visibleLeafIndexes ?? []) visibleSourceLeafIndexes.add(leafIndex);
      visibleSourceLeafIndexes.add(currentLeafIndex);
      for (const leafIndex of currentLeaf?.adjacentLeafIndexes ?? []) immediateSourceLeafIndexes.add(leafIndex);
      let frontier = new Set(immediateSourceLeafIndexes);
      for (let hop = 0; hop < residencyOptions.frontierHops; hop++) {
        const nextFrontier = new Set<number>();
        for (const leafIndex of frontier) {
          for (const adjacentLeafIndex of metadata.leavesByIndex.get(leafIndex)?.adjacentLeafIndexes ?? []) {
            if (immediateSourceLeafIndexes.has(adjacentLeafIndex)) continue;
            if (visibleSourceLeafIndexes.size > 0 && !visibleSourceLeafIndexes.has(adjacentLeafIndex)) continue;
            nextFrontier.add(adjacentLeafIndex);
          }
        }
        for (const leafIndex of nextFrontier) frontierSourceLeafIndexes.add(leafIndex);
        frontier = nextFrontier;
      }
    }

    const desiredLeaves = new Set<QuakeFaceLeaf>();
    const immediateLeaves = new Set<QuakeFaceLeaf>();
    const frontierLeaves = new Set<QuakeFaceLeaf>();
    const farLeaves: QuakeFaceLeaf[] = [];

    for (const [faceIndex, leaves] of faceLeaves) {
      if (!visibleFaces.has(faceIndex)) continue;
      for (const leaf of leaves) desiredLeaves.add(leaf);
      if (leaves.some((leaf) => quakeLeafRequiresSynchronousResidency(leaf)) ||
        renderFaceTouchesSourceLeaves(faceIndex, immediateSourceLeafIndexes, metadata)) {
        for (const leaf of leaves) immediateLeaves.add(leaf);
        continue;
      }
      if (renderFaceTouchesSourceLeaves(faceIndex, frontierSourceLeafIndexes, metadata)) {
        for (const leaf of leaves) frontierLeaves.add(leaf);
        continue;
      }
      for (const leaf of leaves) farLeaves.push(leaf);
    }

    return {
      currentLeafIndex,
      desiredLeaves,
      immediateLeaves,
      frontierLeaves,
      farLeaves,
    };
  };

  const renderFaceTouchesSourceLeaves = (
    faceIndex: number,
    sourceLeafIndexes: Set<number>,
    metadata: QuakeSemanticResidencyMetadataCache,
  ): boolean => {
    if (sourceLeafIndexes.size === 0) return false;
    for (const sourceFaceIndex of currentVisibility?.sourceFaceIndicesForRenderFace(faceIndex) ?? []) {
      const sourceFace = metadata.sourceFacesByIndex.get(sourceFaceIndex);
      if (!sourceFace) continue;
      for (const leafIndex of sourceFace.leafIndexes) {
        if (sourceLeafIndexes.has(leafIndex)) return true;
      }
    }
    return false;
  };

  const quakeLeafRequiresSynchronousResidency = (leaf: QuakeFaceLeaf): boolean =>
    leaf.skyTexture ||
    leaf.specialTexture ||
    leaf.textureAnimated ||
    (leaf.modelIndex !== undefined && leaf.modelIndex !== 0) ||
    leaf.entityIndex !== undefined;

  const semanticResidencyMetadataForCurrentVisibility = (): QuakeSemanticResidencyMetadataCache | null => {
    const metadata = currentVisibility?.metadata;
    if (!metadata) return null;
    if (semanticResidencyMetadataCache && semanticResidencyMetadataSource === metadata) {
      return semanticResidencyMetadataCache;
    }
    semanticResidencyMetadataSource = metadata;
    semanticResidencyMetadataCache = {
      metadata,
      leavesByIndex: new Map(metadata.leaves.map((leaf) => [leaf.leafIndex, leaf])),
      sourceFacesByIndex: new Map(metadata.sourceFaces.map((face) => [face.faceIndex, face])),
    };
    return semanticResidencyMetadataCache;
  };

  const scheduleSemanticResidencyQueue = (residencyOptions: QuakeSemanticResidencyOptions): void => {
    if (semanticResidencyQueueFrame !== null || semanticResidencyQueue.length === 0) return;
    const generation = semanticResidencyGeneration;
    semanticResidencyQueueFrame = window.requestAnimationFrame(() => {
      semanticResidencyQueueFrame = null;
      if (generation !== semanticResidencyGeneration) return;
      const queueResult = applySemanticResidencyQueue(performance.now(), residencyOptions.budget);
      updateSemanticResidencyStats(residencyOptions, {
        metadataAvailable: true,
        queuedAddedLeaves: queueResult.addedLeaves,
        syncAddedLeaves: 0,
        removedLeaves: 0,
      });
      if (queueResult.addedLeaves > 0 || semanticResidencyQueue.length > 0) {
        syncMountedAtlasResidencyPages();
        markQuakeTrace("world-visibility", {
          reason: "semantic-residency-queue",
          queuedAddedLeaves: queueResult.addedLeaves,
          queueAppliedLeaves: queueResult.appliedLeaves,
          mutationJsMs: queueResult.mutationJsMs,
          pendingLeaves: semanticResidencyQueue.length,
          desiredMinusMounted: semanticResidencyStats.desiredMinusMounted,
          mountedMinusDesired: semanticResidencyStats.mountedMinusDesired,
        });
      }
      if (semanticResidencyQueue.length > 0) scheduleSemanticResidencyQueue(residencyOptions);
    });
  };

  const applySemanticResidencyQueue = (now: number, budget: number): QuakeResidencyQueueApplyResult => {
    let addedLeaves = 0;
    let applied = 0;
    const mutationStartedAt = performance.now();
    while (applied < budget && semanticResidencyQueue.length > 0) {
      const leaf = semanticResidencyQueue.shift();
      if (!leaf || !semanticResidencyDesiredLeaves.has(leaf) || leaf.mounted) continue;
      applied++;
      if (setQuakeLeafMounted(leaf, true, now) > 0) addedLeaves++;
    }
    return {
      addedLeaves,
      appliedLeaves: applied,
      mutationJsMs: performance.now() - mutationStartedAt,
    };
  };

  const emptyResidencyQueueApplyResult = (): QuakeResidencyQueueApplyResult => ({
    addedLeaves: 0,
    appliedLeaves: 0,
    mutationJsMs: 0,
  });

  const countMountedQuakeLeaves = (): number => {
    let mountedLeaves = 0;
    for (const leaf of quakeLeaves) {
      if (leaf.mounted && leaf.element.isConnected) mountedLeaves++;
    }
    return mountedLeaves;
  };

  const countUnmountedLeaves = (leaves: Iterable<QuakeFaceLeaf>): number => {
    let count = 0;
    for (const leaf of leaves) {
      if (!leaf.mounted) count++;
    }
    return count;
  };

  const faceLeavesEntryCount = (): number => {
    let count = 0;
    for (const leaves of faceLeaves.values()) count += leaves.length;
    return count;
  };

  const recordResidencyTransition = (details: QuakeResidencyTransitionRecordDetails): void => {
    const prevVisibleFaceGroupKey = quakeVisibleFaceKeyToken(details.prevVisibleFaceKey);
    const nextVisibleFaceGroupKey = quakeVisibleFaceKeyToken(details.nextVisibleFaceKey);
    const transitionKey = quakeResidencyTransitionKey(
      details.prevLeafIndex,
      details.nextLeafIndex,
      prevVisibleFaceGroupKey,
      nextVisibleFaceGroupKey,
    );
    const planningMs = details.planningMs ?? 0;
    const mutationJsMs = details.mutationJsMs ?? 0;
    const addCount = details.addCount ?? 0;
    const removeCount = details.removeCount ?? 0;
    const deferCount = details.deferCount ?? 0;
    const immediateAddCount = details.immediateAddCount ?? 0;
    const frontierAddCount = details.frontierAddCount ?? 0;
    const farAddCount = details.farAddCount ?? 0;
    const mountedLeafPeak = Math.max(details.mountedLeafCountBefore, details.mountedLeafCountAfter);
    const transition: QuakeWorldResidencyTransitionStats = {
      prevLeafIndex: details.prevLeafIndex,
      nextLeafIndex: details.nextLeafIndex,
      prevVisibleFaceGroupKey,
      nextVisibleFaceGroupKey,
      transitionKey,
      transitionCacheHit: false,
      transitionCacheSize: 0,
      planningMs,
      mutationJsMs,
      totalMs: performance.now() - details.startedAt,
      scannedFaceLeafCount: details.scannedFaceLeafCount ?? 0,
      visibleFaceCount: details.visibleFaceCount ?? null,
      addCount,
      removeCount,
      deferCount,
      immediateAddCount,
      frontierAddCount,
      farAddCount,
      mountedLeafCountBefore: details.mountedLeafCountBefore,
      mountedLeafCountAfter: details.mountedLeafCountAfter,
      mountedLeafPeak,
      residencyQueueImmediateSize: details.residencyQueueImmediateSize ?? immediateAddCount,
      residencyQueueFrontierSize: details.residencyQueueFrontierSize ?? frontierAddCount,
      residencyQueueFarSize: details.residencyQueueFarSize ?? deferCount,
    };
    recordQuakeWorldResidencyTransition(visibilityChurn, transition);
    markQuakeTrace("world-residency-transition", {
      reason: details.reason,
      force: details.force,
      prevLeafIndex: details.prevLeafIndex,
      nextLeafIndex: details.nextLeafIndex,
      transitionKey,
      cacheHit: false,
      planningMs,
      mutationJsMs,
      totalMs: transition.totalMs,
      scannedFaceLeafCount: transition.scannedFaceLeafCount,
      visibleFaceCount: transition.visibleFaceCount,
      addCount,
      removeCount,
      deferCount,
      immediateAddCount,
      frontierAddCount,
      farAddCount,
      mountedLeafCountBefore: transition.mountedLeafCountBefore,
      mountedLeafCountAfter: transition.mountedLeafCountAfter,
      mountedLeafPeak,
    });
  };

  const cancelSemanticResidencyQueue = (): void => {
    semanticResidencyQueue = [];
    if (semanticResidencyQueueFrame === null) return;
    window.cancelAnimationFrame(semanticResidencyQueueFrame);
    semanticResidencyQueueFrame = null;
  };

  const updateSemanticResidencyStats = (
    residencyOptions: QuakeSemanticResidencyOptions,
    details: {
      metadataAvailable: boolean;
      reuseDrift?: boolean;
      currentLeafIndex?: number | null;
      immediateLeaves?: number;
      frontierLeaves?: number;
      farLeaves?: number;
      syncAddedLeaves?: number;
      queuedAddedLeaves?: number;
      removedLeaves?: number;
    },
  ): void => {
    const drift = details.reuseDrift ? semanticResidencyStats : measureSemanticResidencyDrift();
    semanticResidencyStats = {
      ...semanticResidencyStats,
      enabled: residencyOptions.enabled,
      metadataAvailable: details.metadataAvailable,
      budget: residencyOptions.budget,
      frontierHops: residencyOptions.frontierHops,
      currentLeafIndex: details.currentLeafIndex ?? semanticResidencyStats.currentLeafIndex,
      desiredLeaves: semanticResidencyDesiredLeaves.size,
      mountedDesiredLeaves: drift.mountedDesiredLeaves,
      desiredMinusMounted: drift.desiredMinusMounted,
      mountedMinusDesired: drift.mountedMinusDesired,
      queuePending: semanticResidencyQueue.length,
      maxQueuePending: Math.max(semanticResidencyMaxQueuePending, semanticResidencyQueue.length),
      converged: drift.desiredMinusMounted === 0 && drift.mountedMinusDesired === 0 &&
        semanticResidencyQueue.length === 0,
      lastImmediateLeaves: details.immediateLeaves ?? semanticResidencyStats.lastImmediateLeaves,
      lastFrontierLeaves: details.frontierLeaves ?? semanticResidencyStats.lastFrontierLeaves,
      lastFarLeaves: details.farLeaves ?? semanticResidencyStats.lastFarLeaves,
      lastSyncAddedLeaves: details.syncAddedLeaves ?? 0,
      lastQueuedAddedLeaves: details.queuedAddedLeaves ?? 0,
      lastRemovedLeaves: details.removedLeaves ?? 0,
      totalQueuedAddedLeaves: semanticResidencyStats.totalQueuedAddedLeaves + (details.queuedAddedLeaves ?? 0),
      totalSyncAddedLeaves: semanticResidencyStats.totalSyncAddedLeaves + (details.syncAddedLeaves ?? 0),
      totalRemovedLeaves: semanticResidencyStats.totalRemovedLeaves + (details.removedLeaves ?? 0),
    };
    visibilityChurn.semanticResidency = semanticResidencyStats;
  };

  const measureSemanticResidencyDrift = (): {
    mountedDesiredLeaves: number;
    desiredMinusMounted: number;
    mountedMinusDesired: number;
  } => {
    let mountedDesiredLeaves = 0;
    let mountedMinusDesired = 0;
    for (const leaf of quakeLeaves) {
      if (!leaf.mounted || !leaf.element.isConnected) continue;
      if (semanticResidencyDesiredLeaves.has(leaf)) {
        mountedDesiredLeaves++;
      } else {
        mountedMinusDesired++;
      }
    }
    return {
      mountedDesiredLeaves,
      desiredMinusMounted: Math.max(0, semanticResidencyDesiredLeaves.size - mountedDesiredLeaves),
      mountedMinusDesired,
    };
  };

  const setQuakeLeafMounted = (leaf: QuakeFaceLeaf, mounted: boolean, now = performance.now()): number => {
    if (leaf.modelHidden) mounted = false;
    if (leaf.mounted === mounted) return 0;
    if (leaf.meshKind === "world") mountedWorldTexturesDirty = true;
    if (mounted) {
      presentation.apply(leaf.element, leaf);
      options.applyMoverLeafTransform(leaf);
      options.syncButtonLeafVisual(leaf);
      syncQuakeLightstyleLeafAnimationClock(leaf.element, leaf.lightstyleStyleId, now);
      syncQuakeTextureAnimationLeafAnimationClock(leaf.element, now);
      exposeMountedLeafAtlasResidencyPage(leaf);
      insertQuakeLeafInOrder(leaf);
      leaf.element.hidden = false;
    } else {
      leaf.element.remove();
    }
    leaf.mounted = mounted;
    return mounted ? 1 : -1;
  };

  const debugStats = (): QuakeWorldDebugStats => {
    const origin = options.getOrigin();
    const currentLeafIndex = currentVisibility?.leafIndexAt(origin);
    const visibleLeaves = currentVisibility?.visibleLeavesAt(origin) ?? null;
    const visibleFaces = currentVisibility?.visibleFacesAt(origin) ?? null;
    let mountedLeaves = 0;
    let mountedAtlasLeaves = 0;
    let mountedSkyTextureLeaves = 0;
    let mountedSpecialTextureLeaves = 0;
    let mountedTextureAnimatedLeaves = 0;
    let mountedLightstyleLeaves = 0;
    let mountedBrushModelLeaves = 0;
    let mountedEntityLeaves = 0;
    const leavesByMesh: Record<string, QuakeWorldDebugBucket> = {};
    const leavesByTag: Record<string, QuakeWorldDebugBucket> = {};

    for (const leaf of quakeLeaves) {
      const mounted = leaf.mounted && leaf.element.isConnected;
      if (mounted) {
        mountedLeaves++;
        if (leaf.tagName === "s") mountedAtlasLeaves++;
        if (leaf.skyTexture) mountedSkyTextureLeaves++;
        if (leaf.specialTexture) mountedSpecialTextureLeaves++;
        if (leaf.textureAnimated) mountedTextureAnimatedLeaves++;
        if (leaf.lightstyleAnimated) mountedLightstyleLeaves++;
        if (leaf.modelIndex !== undefined && leaf.modelIndex !== 0) mountedBrushModelLeaves++;
        if (leaf.entityIndex !== undefined) mountedEntityLeaves++;
      }
      addQuakeWorldDebugBucket(leavesByMesh, leaf.meshKind, mounted);
      addQuakeWorldDebugBucket(leavesByTag, leaf.tagName, mounted);
    }

    return {
      currentLeafIndex: Number.isInteger(currentLeafIndex) ? currentLeafIndex : null,
      visibleLeafCount: visibleLeaves?.size ?? null,
      pvsFaceCount: visibleFaces?.size ?? null,
      renderFaceCount: faceLeaves.size,
      totalLeaves: quakeLeaves.length,
      mountedLeaves,
      unmountedLeaves: quakeLeaves.length - mountedLeaves,
      mountedAtlasLeaves,
      mountedSkyTextureLeaves,
      mountedSpecialTextureLeaves,
      mountedTextureAnimatedLeaves,
      mountedLightstyleLeaves,
      mountedBrushModelLeaves,
      mountedEntityLeaves,
      leavesByMesh,
      leavesByTag,
      visibilityChurn: { ...visibilityChurn },
    };
  };

  const addQuakeRenderBundleMesh = (renderBundle: QuakePreparedRenderBundle): PolyMeshHandle => {
    const handle = mountQuakeRenderBundleMesh(options.sceneElement, renderBundle);
    currentRenderBundle = renderBundle;
    const element = handle.element;
    element.classList.add("quake-world-mesh");
    stripQuakeWorldMeshMetadata(element);
    faceLeaves = indexQuakeFaceLeaves(handle, renderBundle, new Map(), true, "world");
    preloadQuakeButtonStateTextures();
    return handle;
  };

  const setDebugShellVisible = (visible: boolean): void => {
    if (debugShellVisible === visible) return;
    mountedWorldTexturesDirty = true;
    debugShellVisible = visible;
    if (visible) {
      mountAllQuakeWorldLeaves(performance.now(), true, "debug-shell-enable");
    }
  };

  const mountAllQuakeWorldLeaves = (startedAt: number, force: boolean, reason: string): void => {
    const mountedLeafCountBefore = countMountedQuakeLeaves();
    const prevLeafIndex = visibleLeafIndex;
    const prevVisibleFaceKey = visibleFaceKey || null;
    const now = performance.now();
    let addedLeaves = 0;
    const mutationStartedAt = performance.now();
    for (const leaf of quakeLeaves) {
      if (setQuakeLeafMounted(leaf, true, now) > 0) addedLeaves++;
    }
    syncMountedAtlasResidencyPages();
    visibleFaceKey = "debug-shell";
    visibleLeafIndex = null;
    semanticResidencyDesiredLeaves = new Set(quakeLeaves);
    semanticResidencyQueue = [];
    const mutationJsMs = performance.now() - mutationStartedAt;
    const mountedLeafCountAfter = countMountedQuakeLeaves();
    recordQuakeWorldVisibilitySync(visibilityChurn, force ? "force" : "same-key", startedAt, {
      force,
      addedLeaves,
      removedLeaves: 0,
    });
    recordResidencyTransition({
      addCount: addedLeaves,
      force,
      mountedLeafCountAfter,
      mountedLeafCountBefore,
      mutationJsMs,
      nextLeafIndex: null,
      nextVisibleFaceKey: "debug-shell",
      prevLeafIndex,
      prevVisibleFaceKey,
      reason,
      scannedFaceLeafCount: quakeLeaves.length,
      startedAt,
      visibleFaceCount: null,
      removeCount: 0,
    });
    if (force || addedLeaves > 0) {
      markQuakeTrace("world-visibility", {
        reason,
        force,
        addedLeaves,
        removedLeaves: 0,
        mountedLeaves: mountedLeafCountAfter,
        mutationJsMs,
      });
    }
  };

  const waitForVisibleAtlasPages = (): Promise<void> => visibleAtlasPageReadyPromise;
  const waitForVisibleTextures = (): Promise<void> => {
    if (mountedWorldTexturesDirty && currentHandle) {
      visibleWorldTextureReadyPromise = preloadQuakeRenderBundleElementAssets(
        currentHandle.element,
        mountedWorldTextureElements(),
      );
      mountedWorldTexturesDirty = false;
    }
    return Promise.all([
      visibleAtlasPageReadyPromise,
      visibleAtlasPrewarmReadyPromise,
      visibleWorldTextureReadyPromise,
    ]).then(() => undefined);
  };

  const syncWorldAtlasResidencyPages = (leafIndex: number | null): void => {
    const atlasResidency = currentRenderBundle?.atlasResidency;
    if (!currentHandle || !currentRenderBundle || atlasResidency?.mode !== "pvs-pages") return;
    const allPages = atlasResidency.pages.map((page) => page.index);
    const currentPages = leafIndex === null
      ? allPages
      : atlasResidency.visibilityLeafPages[leafIndex] ?? [];
    const prewarmPages = leafIndex === null
      ? currentPages
      : atlasResidency.visibilityLeafPrewarmPages[leafIndex] ?? currentPages;
    const exposedPages = currentPages.length ? currentPages : allPages;
    const warmPages = prewarmPages.length ? prewarmPages : exposedPages;
    setVisibleAtlasResidencyPages(exposedPages);
    visibleAtlasPrewarmReadyPromise = preloadQuakeRenderBundleAtlasPages(currentRenderBundle, warmPages);
  };

  const setVisibleAtlasResidencyPages = (pageIndexes: readonly number[]): void => {
    if (!currentHandle || !currentRenderBundle) return;
    const nextPages = normalizedAtlasResidencyPageIndexes(pageIndexes);
    exposeQuakeRenderBundleAtlasPages(currentHandle.element, currentRenderBundle, nextPages);
    visibleAtlasPageSet = new Set(nextPages);
    const pageKey = nextPages.join(",");
    if (pageKey !== visibleAtlasPageKey) {
      visibleAtlasPageKey = pageKey;
      visibleAtlasPageReadyPromise = preloadQuakeRenderBundleAtlasPages(currentRenderBundle, nextPages);
    }
  };

  const syncMountedAtlasResidencyPages = (): void => {
    if (!currentHandle || !currentRenderBundle) return;
    if (currentRenderBundle.atlasResidency?.mode === "pvs-pages") {
      const nextPages = mountedAtlasResidencyPageIndexes(visibleAtlasPageSet);
      const pageKey = nextPages.join(",");
      if (pageKey !== visibleAtlasPageKey) {
        exposeQuakeRenderBundleAtlasPages(currentHandle.element, currentRenderBundle, nextPages);
        visibleAtlasPageSet = new Set(nextPages);
        visibleAtlasPageKey = pageKey;
        visibleAtlasPageReadyPromise = preloadQuakeRenderBundleAtlasPages(currentRenderBundle, nextPages);
      }
    }
  };

  const mountedWorldTextureElements = (): HTMLElement[] => {
    const elements: HTMLElement[] = [];
    for (const leaf of quakeLeaves) {
      if (leaf.meshKind !== "world" || !leaf.mounted || !leaf.element.isConnected) continue;
      elements.push(leaf.element);
    }
    return elements;
  };

  const normalizedAtlasResidencyPageIndexes = (pageIndexes: Iterable<number>): number[] =>
    [...new Set([...pageIndexes].filter((pageIndex) => Number.isInteger(pageIndex) && pageIndex >= 0))]
      .sort((a, b) => a - b);

  const mountedAtlasResidencyPageIndexes = (pageIndexes: Iterable<number>): number[] => {
    const pages = new Set(normalizedAtlasResidencyPageIndexes(pageIndexes));
    const leafPageIndexes = currentRenderBundle?.atlasResidency?.leafPageIndexes;
    if (!leafPageIndexes) return normalizedAtlasResidencyPageIndexes(pages);
    for (const leaf of quakeLeaves) {
      if (leaf.meshKind !== "world" || !leaf.mounted || !leaf.element.isConnected) continue;
      const pageIndex = leafPageIndexes[leaf.leafIndex];
      if (Number.isInteger(pageIndex) && pageIndex >= 0) pages.add(pageIndex);
    }
    return normalizedAtlasResidencyPageIndexes(pages);
  };

  const exposeMountedLeafAtlasResidencyPage = (leaf: QuakeFaceLeaf): void => {
    if (leaf.meshKind !== "world" || !currentHandle || !currentRenderBundle) return;
    const pageIndex = currentRenderBundle.atlasResidency?.leafPageIndexes[leaf.leafIndex];
    if (!Number.isInteger(pageIndex) || pageIndex < 0) return;
    if (visibleAtlasPageSet.has(pageIndex)) return;
    exposeQuakeRenderBundleAtlasPages(currentHandle.element, currentRenderBundle, [pageIndex]);
    visibleAtlasPageSet.add(pageIndex);
    visibleAtlasPageKey = [...visibleAtlasPageSet].sort((a, b) => a - b).join(",");
    const pagePromise = preloadQuakeRenderBundleAtlasPages(currentRenderBundle, [pageIndex]);
    visibleAtlasPageReadyPromise = Promise.all([visibleAtlasPageReadyPromise, pagePromise]).then(() => undefined);
  };

  const addQuakeLightstyleRenderBundleMesh = (renderBundle: QuakePreparedRenderBundle): PolyMeshHandle => {
    const handle = mountQuakeRenderBundleMesh(options.sceneElement, renderBundle);
    handle.element.classList.add("quake-lightstyle-mesh");
    stripQuakeWorldMeshMetadata(handle.element);
    indexQuakeFaceLeaves(handle, renderBundle, faceLeaves, false, "lightstyle");
    syncQuakeLightstyleOverlayAnimations(handle);
    return handle;
  };

  const indexQuakeFaceLeaves = (
    handle: PolyMeshHandle,
    renderBundle: QuakePreparedRenderBundle,
    leaves = new Map<number, QuakeFaceLeaf[]>(),
    reset = true,
    meshKind: QuakeFaceLeaf["meshKind"] = "world",
  ): Map<number, QuakeFaceLeaf[]> => {
    if (reset) {
      quakeLeaves = [];
      modelLeaves = new Map();
    }
    const previousByParent = new Map<HTMLElement, QuakeFaceLeaf>();
    const elements = [...handle.element.querySelectorAll<HTMLElement>("b,i,s,u")];
    registerQuakeRenderBundleDebugOutlineLeaves(
      handle.element,
      elements.filter((element) => element.tagName.toLowerCase() === "s"),
    );
    if (elements.length !== renderBundle.leafMetadata.length) {
      throw new Error(
        `Quake render bundle metadata mismatch: expected ${elements.length} leaves, got ${renderBundle.leafMetadata.length}.`,
      );
    }
    for (let index = 0; index < elements.length; index++) {
      const leaf = elements[index];
      const metadata = renderBundle.leafMetadata[index];
      if (!leaf || !metadata) continue;
      const parent = leaf.parentElement;
      if (!parent) continue;
      const faceIndex = metadata.f;
      if (!Number.isInteger(faceIndex)) continue;
      const modelIndex = metadata.m;
      const entityIndex = metadata.e;
      const textureName = metadata.t;
      const atlasPageIndex = renderBundle.atlasResidency?.leafPageIndexes[index];
      const lightstyleValue = Number(metadata.l);
      const lightstyleAnimation = Number(leaf.dataset.lsAnim);
      const lightstyleStyleId = Number.isInteger(lightstyleAnimation) ? lightstyleAnimation : undefined;
      const buttonBaseTexture = leaf.dataset.base;
      const buttonPressedTexture = leaf.dataset.pressed;
      const tagName = leaf.tagName.toLowerCase();
      const normalizedTextureName = textureName?.toLowerCase() ?? "";
      const skyTexture = normalizedTextureName.startsWith("sky");
      const specialTexture = normalizedTextureName.startsWith("*");
      if (specialTexture) quakeBackfaceVisibleLeaves.add(leaf);
      const textureAnimated = presentation.apply(leaf);
      if (meshKind === "world") {
        leaf.removeAttribute("data-ls-anim");
        leaf.removeAttribute("data-ls-pattern");
      }
      const previous = previousByParent.get(parent);
      const sourceFaceIndices = meshKind === "world"
        ? currentVisibility?.sourceFaceIndicesForRenderFace(faceIndex) ?? []
        : [];
      const record: QuakeFaceLeaf = {
        leafIndex: index,
        faceIndex,
        ...(Number.isInteger(modelIndex) ? { modelIndex } : {}),
        ...(Number.isInteger(entityIndex) ? { entityIndex } : {}),
        meshKind,
        tagName,
        ...(Number.isInteger(atlasPageIndex) && atlasPageIndex >= 0 ? { atlasPageIndex } : {}),
        ...(textureName ? { textureName } : {}),
        ...(buttonBaseTexture ? { buttonBaseTexture } : {}),
        ...(buttonPressedTexture ? { buttonPressedTexture } : {}),
        skyTexture,
        specialTexture,
        textureAnimated,
        lightstyleAnimated: lightstyleStyleId !== undefined || Number.isInteger(lightstyleValue),
        ...(lightstyleStyleId !== undefined ? { lightstyleStyleId } : {}),
        element: leaf,
        parent,
        ...(previous ? { previous } : {}),
        mounted: true,
        presentationNormalized: true,
        baseTransform: leaf.style.transform,
        baseBackgroundImage: leaf.style.backgroundImage,
        baseBackgroundPosition: leaf.style.backgroundPosition,
        baseBackgroundSize: leaf.style.backgroundSize,
      };
      registerQuakeRenderBundleDebugLeafSourceFace(
        record.element,
        record.tagName === "s" ? sourceFaceIndices : undefined,
      );
      applyQuakeWorldMaterialDebugMetadata(record, metadata, worldMaterialOptions);
      if (previous) previous.next = record;
      previousByParent.set(parent, record);
      quakeLeaves.push(record);
      const visibilityFaceIndexes = normalizedQuakeLeafVisibilityFaceIndexes(metadata);
      for (const visibilityFaceIndex of visibilityFaceIndexes) {
        const bucket = leaves.get(visibilityFaceIndex);
        if (bucket) {
          bucket.push(record);
        } else {
          leaves.set(visibilityFaceIndex, [record]);
        }
      }
      if (Number.isInteger(modelIndex)) {
        const modelBucket = modelLeaves.get(modelIndex);
        if (modelBucket) {
          modelBucket.push(record);
        } else {
          modelLeaves.set(modelIndex, [record]);
        }
      }
    }
    return leaves;
  };

  const preloadQuakeButtonStateTextures = (): void => {
    const urls = new Set<string>();
    for (const leaf of quakeLeaves) {
      const animation = quakeTextureAnimationMetadataByLeaf.get(leaf.element);
      if (leaf.buttonBaseTexture) urls.add(leaf.buttonBaseTexture);
      if (leaf.buttonPressedTexture) urls.add(leaf.buttonPressedTexture);
      if (animation) urls.add(animation.sprite);
    }
    preloadedButtonImages.clear();
    for (const url of urls) {
      const image = new Image();
      image.decoding = "sync";
      image.loading = "eager";
      image.src = url;
      void image.decode().catch(() => undefined);
      preloadedButtonImages.add(image);
    }
  };

  const syncQuakeDebugOutlineLeavesForHandle = (handle: PolyMeshHandle | null): void => {
    if (!handle) return;
    syncQuakeRenderBundleDebugOutlineLeaves(handle.element, handle.element.querySelectorAll<HTMLElement>("s"));
  };

  return {
    clear,
    debugStats,
    dispose: clear,
    leafIndexAt: (origin: Vec3) => currentVisibility?.leafIndexAt(origin),
    modelLeaves: (modelIndex: number) => modelLeaves.get(modelIndex) ?? [],
    mount,
    pixelate,
    schedulePresentationResync,
    setDebugShellVisible,
    setModelHidden,
    syncVisibilityAt,
    syncVisibility,
    visibleLeavesAt: (origin: [number, number, number]) => currentVisibility?.visibleLeavesAt(origin) ?? null,
    waitForVisibleAtlasPages,
    waitForVisibleTextures,
  };
}

function addQuakeWorldDebugBucket(
  buckets: Record<string, QuakeWorldDebugBucket>,
  key: string,
  mounted: boolean,
): void {
  const bucket = buckets[key] ?? { total: 0, mounted: 0 };
  bucket.total++;
  if (mounted) bucket.mounted++;
  buckets[key] = bucket;
}

function createQuakeWorldSemanticResidencyStats(): QuakeWorldSemanticResidencyStats {
  return {
    enabled: false,
    metadataAvailable: false,
    budget: QUAKE_SEMANTIC_RESIDENCY_DEFAULT_BUDGET,
    frontierHops: QUAKE_SEMANTIC_RESIDENCY_DEFAULT_FRONTIER_HOPS,
    currentLeafIndex: null,
    desiredLeaves: 0,
    mountedDesiredLeaves: 0,
    desiredMinusMounted: 0,
    mountedMinusDesired: 0,
    queuePending: 0,
    maxQueuePending: 0,
    converged: true,
    lastImmediateLeaves: 0,
    lastFrontierLeaves: 0,
    lastFarLeaves: 0,
    lastSyncAddedLeaves: 0,
    lastQueuedAddedLeaves: 0,
    lastRemovedLeaves: 0,
    totalQueuedAddedLeaves: 0,
    totalSyncAddedLeaves: 0,
    totalRemovedLeaves: 0,
  };
}

let semanticResidencyCache: { search: string; options: QuakeSemanticResidencyOptions } | undefined;

function getQuakeSemanticResidencyOptions(): QuakeSemanticResidencyOptions {
  const search = typeof window === "undefined" ? "" : window.location.search;
  if (search === semanticResidencyCache?.search) return semanticResidencyCache.options;
  const params = new URLSearchParams(search);
  const flag = params.get("debugWorldSemanticResidency");
  const enabled = flag !== null && flag !== "0" && flag !== "false";
  const options = {
    enabled,
    budget: clampedIntegerParam(
      params.get("debugWorldSemanticResidencyBudget"),
      QUAKE_SEMANTIC_RESIDENCY_DEFAULT_BUDGET,
      1,
      QUAKE_SEMANTIC_RESIDENCY_MAX_BUDGET,
    ),
    frontierHops: clampedIntegerParam(
      params.get("debugWorldSemanticResidencyFrontierHops"),
      QUAKE_SEMANTIC_RESIDENCY_DEFAULT_FRONTIER_HOPS,
      0,
      QUAKE_SEMANTIC_RESIDENCY_MAX_FRONTIER_HOPS,
    ),
  };
  semanticResidencyCache = { search, options };
  return options;
}

function getQuakeWorldMaterialOptions(): QuakeWorldMaterialOptions {
  if (typeof window === "undefined") return { mode: "off" };
  const params = new URLSearchParams(window.location.search);
  const mode = params.get("debugWorldMaterial")?.trim().toLowerCase();
  return {
    mode: mode === "metadata" ? mode : "off",
  };
}

function applyQuakeWorldMaterialDebugMetadata(
  leaf: QuakeFaceLeaf,
  metadata: QuakeVisibilityLeafMetadata,
  options: QuakeWorldMaterialOptions,
): void {
  if (options.mode === "off") return;
  leaf.element.dataset.qLeafIndex = String(leaf.leafIndex);
  leaf.element.dataset.qFaceIndex = String(leaf.faceIndex);
  if (leaf.atlasPageIndex !== undefined) leaf.element.dataset.qAtlasPage = String(leaf.atlasPageIndex);
  if (leaf.textureName) leaf.element.dataset.qTexture = leaf.textureName;
  if (metadata.l !== undefined) leaf.element.dataset.qLightstyle = String(metadata.l);
  if (leaf.modelIndex !== undefined) leaf.element.dataset.qModel = String(leaf.modelIndex);
  if (leaf.entityIndex !== undefined) leaf.element.dataset.qEntity = String(leaf.entityIndex);
}

function normalizedQuakeLeafVisibilityFaceIndexes(metadata: QuakePreparedRenderBundle["leafMetadata"][number]): number[] {
  const indexes = Array.isArray(metadata.fs) ? metadata.fs : [metadata.f];
  return [...new Set(indexes.filter((faceIndex) => Number.isInteger(faceIndex) && faceIndex >= 0))]
    .sort((a, b) => a - b);
}

export function buildQuakeLeafVisibilityMountRequests(
  faceLeaves: Map<number, QuakeFaceLeaf[]>,
  visibleFaces: Set<number>,
): { leafMountRequests: Map<QuakeFaceLeaf, boolean>; scannedFaceLeafCount: number } {
  const leafMountRequests = new Map<QuakeFaceLeaf, boolean>();
  let scannedFaceLeafCount = 0;
  for (const [faceIndex, leaves] of faceLeaves) {
    const visible = visibleFaces.has(faceIndex);
    scannedFaceLeafCount += leaves.length;
    for (const leaf of leaves) {
      leafMountRequests.set(leaf, visible || leafMountRequests.get(leaf) === true);
    }
  }
  return { leafMountRequests, scannedFaceLeafCount };
}

function clampedIntegerParam(value: string | null, fallback: number, min: number, max: number): number {
  if (value === null) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function stripQuakeWorldMeshMetadata(element: HTMLElement): void {
  stripPolyMeshMetadata(element);
}

export function injectQuakeWorldAnimations(): void {
  const lightstyle = document.getElementById("quake-lightstyle-animations") ?? document.createElement("style");
  lightstyle.id = "quake-lightstyle-animations";
  lightstyle.textContent = quakeLightstyleBaseRules().join("\n");
  if (!lightstyle.parentNode) document.head.append(lightstyle);

  const textureAnimation = document.getElementById("quake-texture-animation-animations") ?? document.createElement("style");
  textureAnimation.id = "quake-texture-animation-animations";
  textureAnimation.textContent = quakeTextureAnimationBaseRules().join("\n");
  if (!textureAnimation.parentNode) document.head.append(textureAnimation);
}

export function quakeCssUrl(url: string): string {
  return `url("${url.replace(/["\\\n\r\f]/g, "\\$&")}")`;
}

// A scene owns its observers. Sharing them across targets lets removed projectiles
// be collected without keeping a strong list of every mesh until the next map.
function createQuakeLeafPresentation() {
  let meshObserver: MutationObserver | null = null;
  let textureObserver: MutationObserver | null = null;
  let observedMeshes = new WeakSet<HTMLElement>();
  const pendingMeshes = new Set<HTMLElement>();
  const pendingTextures = new Set<HTMLElement>();
  let frame: number | null = null;

  function schedule(): void {
    if (frame !== null) return;
    frame = window.requestAnimationFrame(() => {
      frame = null;
      for (const mesh of pendingMeshes) {
        for (const leaf of mesh.querySelectorAll<HTMLElement>("b,i,s,u")) apply(leaf);
        hoistQuakeMeshBackgroundImages(mesh);
      }
      pendingMeshes.clear();
      for (const leaf of pendingTextures) {
        if (quakeTextureAnimationLeafNeedsPresentation(leaf)) applyQuakeTextureAnimationLeafPresentation(leaf);
      }
      pendingTextures.clear();
    });
  }

  function observeMesh(mesh: HTMLElement): void {
    if (observedMeshes.has(mesh)) return;
    observedMeshes.add(mesh);
    meshObserver ??= new MutationObserver((records) => {
      for (const record of records) {
        let target: HTMLElement | null = record.target as HTMLElement;
        while (target && !observedMeshes.has(target)) target = target.parentElement;
        if (target) pendingMeshes.add(target);
      }
      if (pendingMeshes.size) schedule();
    });
    meshObserver.observe(mesh, { attributes: true, attributeFilter: ["style"], subtree: true });
  }

  function observeTexture(leaf: HTMLElement): void {
    textureObserver ??= new MutationObserver((records) => {
      for (const record of records) {
        const target = record.target as HTMLElement;
        if (quakeTextureAnimationLeafNeedsPresentation(target)) pendingTextures.add(target);
      }
      if (pendingTextures.size) schedule();
    });
    textureObserver.observe(leaf, { attributes: true, attributeFilter: ["style"] });
  }

  function apply(leaf: HTMLElement, record?: QuakeFaceLeaf): boolean {
    if (record?.presentationNormalized) {
      if (record.textureAnimated) applyQuakeTextureAnimationLeafPresentation(leaf);
      return record.textureAnimated;
    }
    const animation = registerQuakeTextureAnimationLeaf(leaf);
    if (animation) {
      observeTexture(leaf);
      applyQuakeTextureAnimationLeafPresentation(leaf);
    }
    normalizeQuakeLeafPresentation(leaf);
    return Boolean(animation);
  }

  function clear(): void {
    meshObserver?.disconnect();
    textureObserver?.disconnect();
    meshObserver = textureObserver = null;
    observedMeshes = new WeakSet();
    if (frame !== null) window.cancelAnimationFrame(frame);
    frame = null;
    pendingMeshes.clear();
    pendingTextures.clear();
  }

  return { apply, clear, observeMesh };
}

function normalizeQuakeLeafPresentation(leaf: HTMLElement): void {
  leaf.style.removeProperty("filter");
  const backfaceVisible = quakeBackfaceVisibleLeaves.has(leaf) ||
    quakeLeafUsesSpecialTexture(leaf);
  if (backfaceVisible) {
    quakeBackfaceVisibleLeaves.add(leaf);
    leaf.style.backfaceVisibility = "visible";
  } else {
    leaf.style.removeProperty("backface-visibility");
  }
  stripQuakeLeafMetadata(leaf);
}

function quakeLeafUsesSpecialTexture(leaf: HTMLElement): boolean {
  return leaf.dataset.tex?.startsWith("*") === true;
}

function stripQuakeLeafMetadata(leaf: HTMLElement): void {
  if (leaf.hasAttribute("data-poly-index")) leaf.removeAttribute("data-poly-index");
  leaf.removeAttribute("data-f");
  leaf.removeAttribute("data-m");
  leaf.removeAttribute("data-e");
  leaf.removeAttribute("data-lit");
  leaf.removeAttribute("data-ls");
  leaf.removeAttribute("data-tex");
  leaf.removeAttribute("data-lm-bake");
  leaf.removeAttribute("data-lm-range");
  leaf.removeAttribute("data-lm-texels");
  leaf.removeAttribute("data-base");
  leaf.removeAttribute("data-pressed");
  leaf.removeAttribute("data-sprite");
  leaf.removeAttribute("data-frames");
  if (leaf.hasAttribute("data-two-sided")) {
    leaf.style.backfaceVisibility = "visible";
    leaf.removeAttribute("data-two-sided");
  }
  stripQuakeLeafStyleMetadata(leaf);
}

function insertQuakeLeafInOrder(leaf: QuakeFaceLeaf): void {
  let previous = leaf.previous;
  while (previous && (!previous.mounted || previous.element.parentNode !== leaf.parent)) {
    previous = previous.previous;
  }
  if (previous) {
    leaf.parent.insertBefore(leaf.element, previous.element.nextSibling);
    return;
  }

  let next = leaf.next;
  while (next && (!next.mounted || next.element.parentNode !== leaf.parent)) {
    next = next.next;
  }
  leaf.parent.insertBefore(leaf.element, next?.element ?? null);
}

function stripQuakeLeafStyleMetadata(leaf: HTMLElement): void {
  leaf.style.removeProperty("--pnx");
  leaf.style.removeProperty("--pny");
  leaf.style.removeProperty("--pnz");
}

function hoistQuakeMeshBackgroundImages(element: HTMLElement): void {
  const leaves = [...element.querySelectorAll<HTMLElement>("[style]")];
  const imageUseCounts = quakeBackgroundImageUseCounts(leaves);
  const usedVarNames = quakeBackgroundVarNames(leaves);
  const reservedVarNames = new Set(usedVarNames);
  const varByImage = quakeExistingBackgroundVars(element, usedVarNames);
  for (const leaf of leaves) {
    const style = leaf.getAttribute("style") ?? "";
    if (!style.includes("background")) continue;
    const nextStyle = compactQuakeBackgroundStyle(
      style.replace(/(background(?:-image)?):\s*url\(([^)]+)\)/g, (_match, property: string, image: string) => {
        if ((imageUseCounts.get(image) ?? 0) <= 1) return _match;
        let varName = varByImage.get(image);
        if (!varName) {
          varName = nextQuakeBackgroundVarName(reservedVarNames);
          varByImage.set(image, varName);
        }
        return `${property}:var(${varName})`;
      }),
    );
    if (nextStyle !== style) leaf.setAttribute("style", nextStyle);
  }

  const finalUsedVarNames = quakeBackgroundVarNames(leaves);
  for (const [image, varName] of varByImage) {
    if (finalUsedVarNames.has(varName)) {
      element.style.setProperty(varName, `url(${image})`);
    }
  }
  for (const property of [...Array(element.style.length)].map((_value, index) => element.style.item(index))) {
    if (/^--bg\d+$/.test(property) && !finalUsedVarNames.has(property)) {
      element.style.removeProperty(property);
    }
  }
}

function quakeBackgroundImageUseCounts(leaves: HTMLElement[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const leaf of leaves) {
    const style = leaf.getAttribute("style") ?? "";
    if (!style.includes("background")) continue;
    for (const match of style.matchAll(/background(?:-image)?:\s*url\(([^)]+)\)/g)) {
      counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
    }
  }
  return counts;
}

function quakeBackgroundVarNames(leaves: HTMLElement[]): Set<string> {
  const names = new Set<string>();
  for (const leaf of leaves) {
    const style = leaf.getAttribute("style") ?? "";
    if (!style.includes("var(--bg")) continue;
    for (const match of style.matchAll(/var\(--bg(\d+)\)/g)) {
      names.add(`--bg${match[1]}`);
    }
  }
  return names;
}

function quakeExistingBackgroundVars(element: HTMLElement, usedVarNames: Set<string>): Map<string, string> {
  const varByImage = new Map<string, string>();
  for (const property of [...Array(element.style.length)].map((_value, index) => element.style.item(index))) {
    if (!usedVarNames.has(property)) continue;
    const image = quakeCssUrlImage(element.style.getPropertyValue(property).trim());
    if (image) varByImage.set(image, property);
  }
  return varByImage;
}

function quakeCssUrlImage(value: string): string | null {
  const match = value.match(/^url\((.*)\)$/);
  return match?.[1] ?? null;
}

function nextQuakeBackgroundVarName(reservedVarNames: Set<string>): string {
  for (let index = 0; ; index += 1) {
    const varName = `--bg${index}`;
    if (reservedVarNames.has(varName)) continue;
    reservedVarNames.add(varName);
    return varName;
  }
}

function compactQuakeBackgroundStyle(style: string): string {
  const declarations = style
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part, index) => {
      const separator = part.indexOf(":");
      return separator > 0
        ? { index, name: part.slice(0, separator).trim(), value: part.slice(separator + 1).trim() }
        : null;
    })
    .filter((part): part is { index: number; name: string; value: string } => part !== null && part.value !== "");
  const image = declarations.find((part) => part.name === "background-image");
  const position = declarations.find((part) => part.name === "background-position");
  const size = declarations.find((part) => part.name === "background-size");
  const compactDeclarations = image && position && size
    ? [
        ...declarations.filter((part) => ![
          "background-image",
          "background-position",
          "background-size",
          "background-repeat",
        ].includes(part.name)),
        {
          index: Math.min(image.index, position.index, size.index),
          name: "background",
          value: `${image.value} ${position.value}/${size.value}`,
        },
      ]
    : declarations;
  return orderQuakeStyleDeclarations(compactDeclarations);
}

function orderQuakeStyleDeclarations(
  declarations: readonly { index: number; name: string; value: string }[],
): string {
  const order = new Map([
    ["transform", 0],
    ["width", 1],
    ["height", 2],
    ["background", 3],
  ]);
  return [...declarations]
    .sort((a, b) => {
      const aOrder = order.get(a.name);
      const bOrder = order.get(b.name);
      if (aOrder !== undefined && bOrder !== undefined) return aOrder - bOrder;
      if (aOrder !== undefined) return -1;
      if (bOrder !== undefined) return 1;
      return a.index - b.index;
    })
    .map((part) => `${part.name}:${part.value}`)
    .join(";");
}

function registerQuakeTextureAnimationLeaf(leaf: HTMLElement): QuakeTextureAnimationMetadata | undefined {
  const existing = quakeTextureAnimationMetadataByLeaf.get(leaf);
  if (existing) return existing;
  const sprite = leaf.dataset.sprite;
  const frameCount = Number(leaf.dataset.frames);
  if (!sprite || !Number.isInteger(frameCount) || frameCount <= 1) return undefined;
  const metadata = { frameCount, sprite };
  quakeTextureAnimationMetadataByLeaf.set(leaf, metadata);
  return metadata;
}

function applyQuakeTextureAnimationLeafPresentation(leaf: HTMLElement): void {
  const animation = quakeTextureAnimationMetadataByLeaf.get(leaf) ?? registerQuakeTextureAnimationLeaf(leaf);
  if (!animation) return;
  if (quakeTextureAnimationActiveLeaves.has(leaf)) return;
  if (quakeLeafDebugOutlineBackgroundIsApplied(leaf)) return;
  leaf.style.backgroundImage = quakeCssUrl(animation.sprite);
  leaf.style.backgroundPosition = "0px 0px";
  leaf.style.backgroundPositionY = "0px";
  leaf.style.backgroundSize = `${animation.frameCount * 100}% 100%`;
  leaf.style.animationName = quakeTextureAnimationName(animation.frameCount);
  leaf.style.animationDuration = `${(animation.frameCount / QUAKE_TEXTURE_ANIMATION_FPS).toFixed(3)}s`;
  leaf.style.animationTimingFunction = "linear";
  leaf.style.animationIterationCount = "infinite";
  syncQuakeTextureAnimationLeafAnimationClock(leaf);
}

function quakeTextureAnimationLeafNeedsPresentation(leaf: HTMLElement): boolean {
  const animation = quakeTextureAnimationMetadataByLeaf.get(leaf);
  if (!animation || quakeTextureAnimationActiveLeaves.has(leaf)) return false;
  return !quakeLeafBackgroundImageReferences(leaf, animation.sprite) ||
    leaf.style.backgroundPositionY !== "0px" ||
    leaf.style.backgroundSize !== `${animation.frameCount * 100}% 100%` ||
    leaf.style.animationName !== quakeTextureAnimationName(animation.frameCount);
}

function quakeLeafBackgroundImageReferences(leaf: HTMLElement, url: string): boolean {
  const needle = url.slice(0, 64);
  if (leaf.style.backgroundImage.includes(needle)) return true;
  const match = /^var\((--[^)]+)\)$/.exec(leaf.style.backgroundImage.trim());
  if (!match) return false;
  const varName = match[1];
  const mesh = leaf.closest<HTMLElement>(".polycss-mesh");
  return Boolean(
    leaf.style.getPropertyValue(varName).includes(needle) ||
      mesh?.style.getPropertyValue(varName).includes(needle),
  );
}

function quakeLeafDebugOutlineBackgroundIsApplied(leaf: HTMLElement): boolean {
  return leaf.style.backgroundImage.includes("var(--qdbg");
}

export function syncQuakeTextureAnimationLeafAnimationClock(leaf: HTMLElement, now = performance.now()): void {
  const animation = quakeTextureAnimationMetadataByLeaf.get(leaf);
  if (!animation) return;
  const duration = animation.frameCount / QUAKE_TEXTURE_ANIMATION_FPS;
  const elapsed = (now - QUAKE_TEXTURE_ANIMATION_STARTED_AT) / 1000;
  leaf.style.animationDelay = `${(-(elapsed % duration)).toFixed(4)}s`;
}

export function setQuakeTextureAnimationLeafActive(leaf: HTMLElement, active: boolean): void {
  if (active) {
    quakeTextureAnimationActiveLeaves.add(leaf);
  } else {
    quakeTextureAnimationActiveLeaves.delete(leaf);
  }
}

function syncQuakeLightstyleOverlayAnimations(handle: PolyMeshHandle): void {
  const now = performance.now();
  for (const leaf of handle.element.querySelectorAll<HTMLElement>("[data-ls-pattern]")) {
    const pattern = leaf.dataset.lsPattern;
    if (!pattern) continue;
    const styleId = Number(leaf.dataset.lsAnim);
    const opacities = parseLightstyleOverlayPattern(pattern);
    for (let i = 0; i < opacities.length; i++) {
      leaf.style.setProperty(`--quake-lightstyle-frame-${i}`, Math.max(0, Math.min(0.85, opacities[i] ?? 0)).toFixed(3));
    }
    if (Number.isInteger(styleId)) {
      leaf.style.opacity = "0";
      leaf.style.pointerEvents = "none";
      leaf.style.animationName = quakeLightstyleAnimationName(styleId);
      leaf.style.animationDuration = `${(opacities.length / QUAKE_LIGHTSTYLE_FPS).toFixed(3)}s`;
      leaf.style.animationTimingFunction = "linear";
      leaf.style.animationIterationCount = "infinite";
      syncQuakeLightstyleLeafAnimationClock(leaf, styleId, now);
    }
    leaf.removeAttribute("data-ls-overlay");
    leaf.removeAttribute("data-ls-anim");
    leaf.removeAttribute("data-ls-pattern");
  }
}

function syncQuakeLightstyleLeafAnimationClock(
  leaf: HTMLElement,
  styleId: number | undefined,
  now = performance.now(),
): void {
  if (!Number.isInteger(styleId)) return;
  const pattern = QUAKE_LIGHT_STYLE_PATTERNS.get(styleId);
  if (!pattern) return;
  const duration = pattern.length / QUAKE_LIGHTSTYLE_FPS;
  if (duration <= 0) return;
  const elapsed = (now - QUAKE_LIGHTSTYLE_STARTED_AT) / 1000;
  leaf.style.animationDelay = `${(-(elapsed % duration)).toFixed(4)}s`;
}

function quakeLightstyleBaseRules(): string[] {
  const rules: string[] = [];
  for (const [styleId, pattern] of QUAKE_LIGHT_STYLE_PATTERNS) {
    if (styleId === 0) continue;
    const name = quakeLightstyleAnimationName(styleId);
    rules.push(`@keyframes ${name} { ${lightstyleKeyframes(pattern.length)} }`);
  }
  return rules;
}

function quakeLightstyleAnimationName(styleId: number): string {
  return `quake-lightstyle-${styleId}`;
}

function quakeTextureAnimationBaseRules(): string[] {
  const rules: string[] = [];
  for (let frameCount = 2; frameCount <= 10; frameCount++) {
    const name = quakeTextureAnimationName(frameCount);
    rules.push(
      `@keyframes ${name} { ${textureAnimationKeyframes(frameCount)} }`,
    );
  }
  return rules;
}

function quakeTextureAnimationName(frameCount: number): string {
  return `quake-texture-animation-${frameCount}`;
}

function textureAnimationKeyframes(frameCount: number): string {
  const frames: string[] = [];
  for (let i = 0; i < frameCount; i++) {
    const start = (i / frameCount) * 100;
    const end = Math.max(start, ((i + 1) / frameCount) * 100 - 0.001);
    const position = frameCount <= 1 ? 0 : (i / (frameCount - 1)) * 100;
    frames.push(`${start.toFixed(4)}% { background-position-x: ${position.toFixed(4)}%; }`);
    if (end < 100) frames.push(`${end.toFixed(4)}% { background-position-x: ${position.toFixed(4)}%; }`);
  }
  const finalPosition = frameCount <= 1 ? 0 : 100;
  frames.push(`100% { background-position-x: ${finalPosition.toFixed(4)}%; }`);
  return frames.join(" ");
}

function parseLightstyleOverlayPattern(pattern: string): number[] {
  return pattern
    .split(",")
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
}

function lightstyleKeyframes(frameCount: number): string {
  const frames: string[] = [];
  for (let i = 0; i < frameCount; i++) {
    const pct = ((i / frameCount) * 100).toFixed(4);
    frames.push(`${pct}% { opacity: var(--quake-lightstyle-frame-${i}, 0); }`);
  }
  frames.push("100% { opacity: var(--quake-lightstyle-frame-0, 0); }");
  return frames.join(" ");
}

function faceSetKey(faces: Set<number>): string {
  return [...faces].sort((a, b) => a - b).join(",");
}

function quakeVisibleFaceKeyToken(key: string | null): string | null {
  if (!key) return null;
  if (key.length <= 80) return key;
  return `${key.length}:${quakeStringHash(key)}`;
}

function quakeResidencyTransitionKey(
  prevLeafIndex: number | null,
  nextLeafIndex: number | null,
  prevVisibleFaceGroupKey: string | null,
  nextVisibleFaceGroupKey: string | null,
): string {
  return [
    prevLeafIndex ?? "none",
    nextLeafIndex ?? "none",
    prevVisibleFaceGroupKey ?? "none",
    nextVisibleFaceGroupKey ?? "none",
  ].join("|");
}

function quakeStringHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
