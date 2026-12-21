import type { QuakeEntity, QuakeScene } from "../../types/quake";
import type { QuakeMoversController } from "../movers";
import type { QuakeFaceLeaf } from "../world";

export interface QuakeShootablePrewarmLeavesOptions {
  getScene: () => QuakeScene | null;
  getEntity: (entityIndex: number) => Pick<QuakeEntity, "modelIndex"> | undefined;
  getMovers: () => Pick<QuakeMoversController, "forEachOpenMover" | "openMoverRevision">;
  modelLeaves: (modelIndex: number) => readonly QuakeFaceLeaf[];
}

interface QuakeShootablePrewarmLeavesCacheEntry {
  leafIndex: number;
  moverRevision: number;
  leaves: Set<number>;
}

/**
 * Returns the visible PVS leaves plus adjacent and currently-open mover leaves.
 * Cache entries are keyed by scene identity, player leaf, and mover membership
 * revision without retaining scenes after they are unloaded.
 */
export function createQuakeShootablePrewarmLeavesAt(
  options: QuakeShootablePrewarmLeavesOptions,
): (origin: [number, number, number]) => Set<number> | null {
  const cacheByScene = new WeakMap<QuakeScene, QuakeShootablePrewarmLeavesCacheEntry>();

  return (origin): Set<number> | null => {
    const scene = options.getScene();
    const visibility = scene?.visibility;
    if (!scene || !visibility) return null;
    const metadata = visibility.metadata;
    if (!metadata) return visibility.visibleLeavesAt(origin);

    const leafIndex = visibility.leafIndexAt(origin);
    const movers = options.getMovers();
    const moverRevision = movers.openMoverRevision();
    const cached = cacheByScene.get(scene);
    if (cached?.leafIndex === leafIndex && cached.moverRevision === moverRevision) return cached.leaves;

    const visibleLeaves = visibility.visibleLeavesAt(origin);
    if (!visibleLeaves) return null;
    const leaf = metadata.leaves[leafIndex];
    if (!leaf) return visibleLeaves;

    const prewarmLeaves = new Set(visibleLeaves);
    for (const adjacentLeafIndex of leaf.adjacentLeafIndexes) {
      const adjacentLeaf = metadata.leaves[adjacentLeafIndex];
      if (!adjacentLeaf) continue;
      prewarmLeaves.add(adjacentLeafIndex);
      for (const visibleLeafIndex of adjacentLeaf.visibleLeafIndexes ?? []) {
        prewarmLeaves.add(visibleLeafIndex);
      }
    }
    movers.forEachOpenMover((entityIndex) => {
      const modelIndex = options.getEntity(entityIndex)?.modelIndex;
      if (modelIndex === undefined) return;
      for (const moverLeaf of options.modelLeaves(modelIndex)) {
        const leaf = metadata.leaves[moverLeaf.leafIndex];
        if (!leaf) continue;
        prewarmLeaves.add(moverLeaf.leafIndex);
        for (const visibleLeafIndex of leaf.visibleLeafIndexes ?? []) {
          prewarmLeaves.add(visibleLeafIndex);
        }
      }
    });

    cacheByScene.set(scene, { leafIndex, leaves: prewarmLeaves, moverRevision });
    return prewarmLeaves;
  };
}
