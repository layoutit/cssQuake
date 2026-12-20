import type { Vec3 } from "@layoutit/polycss";

import type { QuakeGameLogicFacts } from "../prepare/gameLogicFacts";
import type { QuakeEntity } from "../types/quake";
import { PLAYER_HEIGHT, QUAKE_COLLISION_UNIT_SCALE } from "./constants";
import { quakeTriggerHurtDamageAmount } from "./triggerEffects";

export type QuakeHazardKind = "trigger" | "slime" | "lava" | "fireball" | "drown";

export const QUAKE_DROWN_AIR_MS = 12_000;
export const QUAKE_DROWN_DAMAGE_INTERVAL_MS = 1_000;
export const QUAKE_DROWN_INITIAL_DAMAGE = 2;
export const QUAKE_DROWN_GASP_THRESHOLD_MS = 9_000;

export type QuakeWaterTintKind = "water" | "slime" | "lava";
export type QuakeSurfaceGaspKind = "light" | "heavy";

export interface QuakePlayerDrownState {
  airFinishedAt: number;
  drownDamage: number;
  drownPainFinishedAt?: number;
}

export interface QuakePlayerDrownStepResult {
  damage: number;
  nextCheckAt: number | null;
  state: QuakePlayerDrownState;
}

export interface QuakeHazardDamage {
  amount: number;
  entityIndex?: number;
  kind: QuakeHazardKind;
  radsuitActive?: boolean;
}

export const QUAKE_CONTENTS_SOLID = -2;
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
    // Quake 1.06 SV_CheckWater samples Probe 3 at origin.z + view_ofs.z (eye height).
    if (quakeContentsIsLiquid(contentsAt([origin[0], origin[1], origin[2]]))) {
      waterLevel = 3;
    }
  }
  return { contents: footContents, waterLevel };
}

export function createQuakePlayerDrownState(now: number): QuakePlayerDrownState {
  return {
    airFinishedAt: now + QUAKE_DROWN_AIR_MS,
    drownDamage: QUAKE_DROWN_INITIAL_DAMAGE,
  };
}

export function shiftQuakePlayerDrownState(
  state: QuakePlayerDrownState,
  deltaMs: number,
): QuakePlayerDrownState {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) return state;
  return {
    ...state,
    airFinishedAt: state.airFinishedAt + deltaMs,
    ...(state.drownPainFinishedAt !== undefined
      ? { drownPainFinishedAt: state.drownPainFinishedAt + deltaMs }
      : {}),
  };
}

export function stepQuakePlayerDrownState(
  state: QuakePlayerDrownState,
  options: {
    now: number;
    radsuitActive?: boolean;
    waterLevel: number;
  },
): QuakePlayerDrownStepResult {
  if (options.waterLevel !== 3 || options.radsuitActive) {
    return {
      damage: 0,
      nextCheckAt: null,
      state: createQuakePlayerDrownState(options.now),
    };
  }
  if (
    state.airFinishedAt < options.now &&
    (state.drownPainFinishedAt ?? -Infinity) < options.now
  ) {
    const nextRaw = state.drownDamage + 2;
    const damage = nextRaw > 15 ? 10 : nextRaw;
    const drownPainFinishedAt = options.now + QUAKE_DROWN_DAMAGE_INTERVAL_MS;
    return {
      damage,
      nextCheckAt: drownPainFinishedAt + 1,
      state: {
        ...state,
        drownDamage: damage,
        drownPainFinishedAt,
      },
    };
  }
  const nextDeadline = Math.max(state.airFinishedAt, state.drownPainFinishedAt ?? -Infinity);
  return {
    damage: 0,
    nextCheckAt: nextDeadline + 1,
    state,
  };
}

export function quakePlayerWaterLevel(
  contentsAt: QuakeContentsAt | null | undefined,
  origin: readonly [number, number, number],
  eyeHeight: number,
): number {
  return quakePlayerWaterState(contentsAt, origin, eyeHeight).waterLevel;
}

export function quakeWaterTintForContents(
  contents: number | null | undefined,
): QuakeWaterTintKind | null {
  if (contents === QUAKE_CONTENTS_WATER) return "water";
  if (contents === QUAKE_CONTENTS_SLIME) return "slime";
  if (contents === QUAKE_CONTENTS_LAVA) return "lava";
  return null;
}

export function quakeWaterTintForState(waterState: QuakePlayerWaterState): QuakeWaterTintKind | null {
  if (waterState.waterLevel !== 3) return null;
  return quakeWaterTintForContents(waterState.contents);
}

export function quakePlayerSurfaceGaspKind(
  drownState: QuakePlayerDrownState | null,
  now: number,
): QuakeSurfaceGaspKind | null {
  if (!drownState) return null;
  // Quake 1.06 WaterMove: air_finished < time -> gasp2 (heavy); air_finished < time + 9 -> gasp1 (light).
  if (drownState.airFinishedAt < now) return "heavy";
  if (drownState.airFinishedAt < now + QUAKE_DROWN_GASP_THRESHOLD_MS) return "light";
  return null;
}

export function quakeRadsuitProtectedContentsDamage(
  hazard: QuakeHazardDamage | null,
  radsuitActive: boolean,
): QuakeHazardDamage | null {
  if (radsuitActive && hazard?.kind === "slime") return null;
  if (radsuitActive && hazard?.kind === "lava") return { ...hazard, radsuitActive: true };
  return hazard;
}
