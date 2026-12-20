import type { Vec3 } from "@layoutit/polycss";

import type { QuakeGameLogicFacts } from "../prepare/gameLogicFacts";
import type { QuakeEntity } from "../types/quake";
import { PLAYER_HEIGHT, QUAKE_COLLISION_UNIT_SCALE } from "./constants";
import { quakeTriggerHurtDamageAmount } from "./triggerEffects";

export type QuakeHazardKind = "trigger" | "slime" | "lava" | "fireball";

export interface QuakeHazardDamage {
  amount: number;
  entityIndex?: number;
  kind: QuakeHazardKind;
  radsuitActive?: boolean;
}

export const QUAKE_CONTENTS_WATER = -3;
export const QUAKE_CONTENTS_SLIME = -4;
export const QUAKE_CONTENTS_LAVA = -5;

export type QuakeContentsAt = (point: Vec3) => number | null | undefined;

export interface QuakePlayerWaterState {
  contents: number | null;
  waterLevel: number;
}

export function quakeTriggerHurtDamage(
  entity: QuakeEntity,
  gameLogic?: QuakeGameLogicFacts | null,
): QuakeHazardDamage | null {
  const amount = quakeTriggerHurtDamageAmount(entity, gameLogic);
  return amount !== null && amount > 0 ? { amount, kind: "trigger" } : null;
}

export function quakeContentsDamage(contents: number | null | undefined): QuakeHazardDamage | null {
  if (contents === QUAKE_CONTENTS_LAVA) return { amount: 10, kind: "lava" };
  if (contents === QUAKE_CONTENTS_SLIME) return { amount: 4, kind: "slime" };
  if (contents === QUAKE_CONTENTS_WATER) return null;
  return null;
}

export function quakeContentsDamageForWaterLevel(
  contents: number | null | undefined,
  waterLevel: number,
): QuakeHazardDamage | null {
  const normalizedWaterLevel = Math.max(0, Math.floor(waterLevel));
  if (normalizedWaterLevel <= 0) return null;
  if (contents === QUAKE_CONTENTS_LAVA) return { amount: 10 * normalizedWaterLevel, kind: "lava" };
  if (contents === QUAKE_CONTENTS_SLIME) return { amount: 4 * normalizedWaterLevel, kind: "slime" };
  if (contents === QUAKE_CONTENTS_WATER) return null;
  return null;
}

export function quakeContentsIsLiquid(contents: number | null | undefined): boolean {
  return (
    contents === QUAKE_CONTENTS_WATER ||
    contents === QUAKE_CONTENTS_SLIME ||
    contents === QUAKE_CONTENTS_LAVA
  );
}

export function quakePlayerWaterState(
  contentsAt: QuakeContentsAt | null | undefined,
  origin: readonly [number, number, number],
  eyeHeight: number,
): QuakePlayerWaterState {
  if (!contentsAt) return { contents: null, waterLevel: 0 };
  const footZ = origin[2] - Math.max(0, eyeHeight);
  const footContents = contentsAt([origin[0], origin[1], footZ + QUAKE_COLLISION_UNIT_SCALE]) ?? null;
  if (!quakeContentsIsLiquid(footContents)) {
    return { contents: footContents, waterLevel: 0 };
  }
  let waterLevel = 1;
  if (quakeContentsIsLiquid(contentsAt([origin[0], origin[1], footZ + PLAYER_HEIGHT * 0.5]))) {
    waterLevel = 2;
    if (quakeContentsIsLiquid(contentsAt([origin[0], origin[1], footZ + PLAYER_HEIGHT]))) {
      waterLevel = 3;
    }
  }
  return { contents: footContents, waterLevel };
}

export function quakePlayerWaterLevel(
  contentsAt: QuakeContentsAt | null | undefined,
  origin: readonly [number, number, number],
  eyeHeight: number,
): number {
  return quakePlayerWaterState(contentsAt, origin, eyeHeight).waterLevel;
}

export function quakeRadsuitProtectedContentsDamage(
  hazard: QuakeHazardDamage | null,
  radsuitActive: boolean,
): QuakeHazardDamage | null {
  if (radsuitActive && hazard?.kind === "slime") return null;
  if (radsuitActive && hazard?.kind === "lava") return { ...hazard, radsuitActive: true };
  return hazard;
}
