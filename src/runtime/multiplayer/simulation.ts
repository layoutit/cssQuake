import type { QuakeCollisionWorld } from "../collision";
import {
  COLLISION_EPSILON,
  QUAKE_PLAYER_MINS_Z,
  QUAKE_PLAYER_VIEW_Z,
} from "../constants";
import {
  QUAKE_CONTENTS_WATER,
  QUAKE_CONTENTS_LAVA,
  QUAKE_CONTENTS_SLIME,
  QUAKE_DROWN_AIR_MS,
  QUAKE_DROWN_DAMAGE_INTERVAL_MS,
  QUAKE_DROWN_INITIAL_DAMAGE,
  quakePlayerWaterState,
  stepQuakePlayerDrownState,
} from "../hazards";
import {
  QUAKE_PMOVE_WATER_DAMPING,
  quakePlayerFallDamageFromVelocityZ,
} from "../playerPhysics";
import { quakeMultiplayerAdvancePlayerWithInputResult } from "./movement";
import type {
  QuakeMultiplayerAuthoritativePlayerState,
  QuakeMultiplayerFireIntent,
  QuakeMultiplayerLocalInputIntent,
} from "./protocol";

export const QUAKE_MULTIPLAYER_ROOM_SIMULATION_TICK_MS = 50;
export const QUAKE_MULTIPLAYER_MAX_ROOM_SIMULATION_CATCHUP_TICKS = 4;
export const QUAKE_MULTIPLAYER_MAX_QUEUED_INPUTS = 8;
export const QUAKE_MULTIPLAYER_ACCEPTED_INPUT_HISTORY_LIMIT = 32;
export const QUAKE_MULTIPLAYER_INPUT_HOLD_MS = 250;
export const QUAKE_MULTIPLAYER_FIRE_INPUT_HISTORY_TOLERANCE_MS = QUAKE_MULTIPLAYER_INPUT_HOLD_MS + 100;
export const QUAKE_MULTIPLAYER_TELEPORT_BACKPEDAL_LOCK_MS = 700;
export const QUAKE_MULTIPLAYER_DROWN_AIR_MS = QUAKE_DROWN_AIR_MS;
export const QUAKE_MULTIPLAYER_DROWN_DAMAGE_INTERVAL_MS = QUAKE_DROWN_DAMAGE_INTERVAL_MS;
export const QUAKE_MULTIPLAYER_DROWN_INITIAL_DAMAGE = QUAKE_DROWN_INITIAL_DAMAGE;
export const QUAKE_MULTIPLAYER_LAVA_DAMAGE_INTERVAL_MS = 200;
export const QUAKE_MULTIPLAYER_LIQUID_RADSUIT_DAMAGE_INTERVAL_MS = 1000;
export const QUAKE_MULTIPLAYER_SLIME_DAMAGE_INTERVAL_MS = 1000;
export const QUAKE_MULTIPLAYER_WATER_VELOCITY_DAMPING = QUAKE_PMOVE_WATER_DAMPING;

export interface QuakeMultiplayerRoomPlayerSimulationState {
  airFinishedAt: number;
  drownDamage: number;
  drownPainFinishedAt?: number;
  playerId: string;
  grounded: boolean;
  jumpReleased?: boolean;
  floorZ?: number;
  fallVelocityZ?: number;
  acceptedInputHistory: readonly QuakeMultiplayerLocalInputIntent[];
  lastAcceptedInput?: QuakeMultiplayerLocalInputIntent;
  lastAcceptedInputSequence: number;
  lastSimulatedAt: number;
  lastSimulatedTick: number;
  nextLiquidDamageAt?: number;
  pendingInputs: readonly QuakeMultiplayerLocalInputIntent[];
  teleportBackpedalLockUntil?: number;
}

export interface QuakeMultiplayerRoomHazardDamage {
  damagedAt: number;
  damage: number;
  kind: "drown" | "fall" | "lava" | "slime";
  waterLevel: number;
}

export interface QuakeMultiplayerRoomSimulationAdvanceOptions {
  now: number;
  tickMs?: number;
  maxCatchupTicks?: number;
  maxInputHoldMs?: number;
  collisionWorld?: Pick<QuakeCollisionWorld, "contentsAt" | "floorAt" | "resolve"> | null;
  playerEyeHeight?: number;
  radsuitActive?: boolean;
}

export interface QuakeMultiplayerRoomInputQueueResult {
  accepted: boolean;
  state: QuakeMultiplayerRoomPlayerSimulationState;
}

export type QuakeMultiplayerRoomFireInputHistoryRejectReason =
  | "fire-after-input-history"
  | "fire-before-input-history"
  | "fire-between-input-history-gap";

export type QuakeMultiplayerRoomFireInputHistoryValidation =
  | {
      ok: true;
      closestInputSequence?: number;
      deltaMs?: number;
      historySize: number;
    }
  | {
      ok: false;
      closestInputSequence?: number;
      deltaMs?: number;
      historySize: number;
      reason: QuakeMultiplayerRoomFireInputHistoryRejectReason;
    };

export interface QuakeMultiplayerRoomSimulationAdvanceResult {
  advancedTicks: number;
  consumedInputSequences: number[];
  hazardDamages: QuakeMultiplayerRoomHazardDamage[];
  player: QuakeMultiplayerAuthoritativePlayerState;
  state: QuakeMultiplayerRoomPlayerSimulationState;
}

export function createQuakeMultiplayerRoomPlayerSimulationState(input: {
  playerId: string;
  now: number;
  grounded?: boolean;
  floorZ?: number;
  lastAcceptedInputSequence?: number;
  lastSimulatedTick?: number;
  teleportBackpedalLockUntil?: number;
}): QuakeMultiplayerRoomPlayerSimulationState {
  return {
    playerId: input.playerId,
    grounded: input.grounded ?? true,
    ...(input.floorZ !== undefined ? { floorZ: input.floorZ } : {}),
    ...(input.teleportBackpedalLockUntil !== undefined
      ? { teleportBackpedalLockUntil: input.teleportBackpedalLockUntil }
      : {}),
    airFinishedAt: input.now + QUAKE_MULTIPLAYER_DROWN_AIR_MS,
    drownDamage: QUAKE_MULTIPLAYER_DROWN_INITIAL_DAMAGE,
    lastAcceptedInputSequence: input.lastAcceptedInputSequence ?? 0,
    lastSimulatedAt: input.now,
    lastSimulatedTick: input.lastSimulatedTick ?? 0,
    acceptedInputHistory: [],
    pendingInputs: [],
  };
}

export function queueQuakeMultiplayerRoomInput(
  state: QuakeMultiplayerRoomPlayerSimulationState,
  input: QuakeMultiplayerLocalInputIntent,
): QuakeMultiplayerRoomInputQueueResult {
  if (input.inputSequence <= state.lastAcceptedInputSequence) {
    return { accepted: false, state };
  }
  const pending = state.pendingInputs.filter((candidate) =>
    candidate.inputSequence > state.lastAcceptedInputSequence &&
    candidate.inputSequence !== input.inputSequence
  );
  pending.push(input);
  pending.sort((left, right) => left.inputSequence - right.inputSequence);
  return {
    accepted: true,
    state: {
      ...state,
      acceptedInputHistory: appendQuakeMultiplayerAcceptedInputHistory(state.acceptedInputHistory, input),
      pendingInputs: pending.slice(-QUAKE_MULTIPLAYER_MAX_QUEUED_INPUTS),
    },
  };
}

export function validateQuakeMultiplayerRoomFireInputHistory(
  state: QuakeMultiplayerRoomPlayerSimulationState | null | undefined,
  fire: QuakeMultiplayerFireIntent,
  options: {
    toleranceMs?: number;
  } = {},
): QuakeMultiplayerRoomFireInputHistoryValidation {
  const history = quakeMultiplayerAcceptedInputHistoryForValidation(state);
  if (history.length <= 0) return { ok: true, historySize: 0 };
  const toleranceMs = normalizePositiveNumber(
    options.toleranceMs,
    QUAKE_MULTIPLAYER_FIRE_INPUT_HISTORY_TOLERANCE_MS,
  );
  const firedAt = fire.firedAt;
  let closest = history[0];
  let closestDelta = Math.abs(firedAt - closest.sampledAt);
  let earliest = history[0];
  let latest = history[0];
  for (const input of history.slice(1)) {
    const delta = Math.abs(firedAt - input.sampledAt);
    if (delta < closestDelta) {
      closest = input;
      closestDelta = delta;
    }
    if (input.sampledAt < earliest.sampledAt) earliest = input;
    if (input.sampledAt > latest.sampledAt) latest = input;
  }
  if (closestDelta <= toleranceMs) {
    return {
      ok: true,
      closestInputSequence: closest.inputSequence,
      deltaMs: closestDelta,
      historySize: history.length,
    };
  }
  const reason: QuakeMultiplayerRoomFireInputHistoryRejectReason = firedAt < earliest.sampledAt
    ? "fire-before-input-history"
    : firedAt > latest.sampledAt
      ? "fire-after-input-history"
      : "fire-between-input-history-gap";
  return {
    ok: false,
    closestInputSequence: closest.inputSequence,
    deltaMs: closestDelta,
    historySize: history.length,
    reason,
  };
}

function quakeMultiplayerAcceptedInputHistoryForValidation(
  state: QuakeMultiplayerRoomPlayerSimulationState | null | undefined,
): QuakeMultiplayerLocalInputIntent[] {
  if (!state) return [];
  const bySequence = new Map<number, QuakeMultiplayerLocalInputIntent>();
  for (const input of state.acceptedInputHistory) bySequence.set(input.inputSequence, input);
  if (state.lastAcceptedInput) bySequence.set(state.lastAcceptedInput.inputSequence, state.lastAcceptedInput);
  return [...bySequence.values()].sort((left, right) => left.sampledAt - right.sampledAt);
}

function appendQuakeMultiplayerAcceptedInputHistory(
  history: readonly QuakeMultiplayerLocalInputIntent[],
  input: QuakeMultiplayerLocalInputIntent,
): readonly QuakeMultiplayerLocalInputIntent[] {
  const withoutReplacement = history.filter((candidate) => candidate.inputSequence !== input.inputSequence);
  return [...withoutReplacement, input].slice(-QUAKE_MULTIPLAYER_ACCEPTED_INPUT_HISTORY_LIMIT);
}

export function pauseQuakeMultiplayerRoomPlayerSimulation(
  state: QuakeMultiplayerRoomPlayerSimulationState,
  now: number,
): QuakeMultiplayerRoomPlayerSimulationState {
  return {
    ...state,
    jumpReleased: true,
    lastAcceptedInput: undefined,
    lastSimulatedAt: now,
    pendingInputs: [],
  };
}

export function advanceQuakeMultiplayerRoomPlayerSimulation(
  player: QuakeMultiplayerAuthoritativePlayerState,
  state: QuakeMultiplayerRoomPlayerSimulationState,
  options: QuakeMultiplayerRoomSimulationAdvanceOptions,
): QuakeMultiplayerRoomSimulationAdvanceResult {
  const tickMs = normalizePositiveNumber(options.tickMs, QUAKE_MULTIPLAYER_ROOM_SIMULATION_TICK_MS);
  const maxCatchupTicks = Math.max(
    1,
    Math.floor(normalizePositiveNumber(
      options.maxCatchupTicks,
      QUAKE_MULTIPLAYER_MAX_ROOM_SIMULATION_CATCHUP_TICKS,
    )),
  );
  const maxInputHoldMs = normalizePositiveNumber(options.maxInputHoldMs, QUAKE_MULTIPLAYER_INPUT_HOLD_MS);
  const elapsedTicks = Math.floor((options.now - state.lastSimulatedAt) / tickMs);
  const ticksToRun = Math.min(maxCatchupTicks, Math.max(0, elapsedTicks));
  if (ticksToRun <= 0) {
    return { advancedTicks: 0, consumedInputSequences: [], hazardDamages: [], player, state };
  }

  let nextPlayer = player;
  let nextState = state;
  const consumedInputSequences: number[] = [];
  const hazardDamages: QuakeMultiplayerRoomHazardDamage[] = [];

  for (let index = 0; index < ticksToRun; index++) {
    const simulatedAt = nextState.lastSimulatedAt + tickMs;
    const selected = selectInputForSimulationTick(nextPlayer, nextState, simulatedAt, maxInputHoldMs);
    const pendingInputs = selected.pendingInputs;
    const hasMovementCollision =
      typeof options.collisionWorld?.floorAt === "function" &&
      typeof options.collisionWorld?.resolve === "function";
    const tickInput = selected.input
      ? {
          ...quakeMultiplayerInputAfterTeleportBackpedalLock(selected.input, nextState, simulatedAt),
          dt: tickMs / 1000,
        }
      : nextPlayer.alive && hasMovementCollision && (!nextState.grounded || quakeMultiplayerPlayerHasVelocity(nextPlayer.velocity))
        ? createQuakeMultiplayerIdleInput(nextPlayer, nextState, simulatedAt, tickMs)
        : null;
    let lastAcceptedInput = nextState.lastAcceptedInput;
    let lastAcceptedInputSequence = nextState.lastAcceptedInputSequence;
    let grounded = nextState.grounded;
    let jumpReleased = nextState.jumpReleased ?? true;
    let floorZ = nextState.floorZ;
    let fallVelocityZ = nextState.fallVelocityZ;

    if (tickInput) {
      const wasGrounded = nextState.grounded;
      const incomingVelocityZ = nextPlayer.velocity[2];
      const advanced = quakeMultiplayerAdvancePlayerWithInputResult(nextPlayer, tickInput, {
        now: simulatedAt,
        maxDt: tickMs / 1000,
        collisionWorld: hasMovementCollision ? options.collisionWorld : null,
        grounded: nextState.grounded,
        jumpReleased,
        currentGroundZ: nextState.floorZ,
        playerEyeHeight: options.playerEyeHeight,
      });
      nextPlayer = advanced.player;
      grounded = advanced.grounded ?? grounded;
      if (selected.input) {
        jumpReleased = !tickInput.buttons.jump;
      }
      floorZ = advanced.groundZ ?? floorZ;
      if (!wasGrounded && grounded) {
        const landingVelocityZ = incomingVelocityZ < 0 ? incomingVelocityZ : (fallVelocityZ ?? 0);
        const damage = quakePlayerFallDamageFromVelocityZ(landingVelocityZ);
        if (
          damage > 0 &&
          !quakeMultiplayerFallDamageBlockedByWater(nextPlayer, options.collisionWorld, options.playerEyeHeight)
        ) {
          hazardDamages.push({
            damagedAt: simulatedAt,
            damage,
            kind: "fall",
            waterLevel: 0,
          });
        }
        fallVelocityZ = undefined;
      } else if (grounded) {
        fallVelocityZ = undefined;
      } else {
        fallVelocityZ = nextPlayer.velocity[2] < 0 ? nextPlayer.velocity[2] : undefined;
      }
      if (selected.consumesInput && selected.input) {
        lastAcceptedInput = selected.input;
        lastAcceptedInputSequence = selected.input.inputSequence;
        if (!consumedInputSequences.includes(selected.input.inputSequence)) {
          consumedInputSequences.push(selected.input.inputSequence);
        }
      }
    }

    const hazard = quakeMultiplayerWaterMoveHazardDamagesForTick(nextPlayer, nextState, {
      collisionWorld: options.collisionWorld,
      playerEyeHeight: options.playerEyeHeight,
      radsuitActive: options.radsuitActive,
      simulatedAt,
    });
    nextState = hazard.state;
    hazardDamages.push(...hazard.damages);

    const { fallVelocityZ: _previousFallVelocityZ, ...stateWithoutFallVelocity } = nextState;
    nextState = {
      ...stateWithoutFallVelocity,
      ...(floorZ !== undefined ? { floorZ } : {}),
      ...(fallVelocityZ !== undefined ? { fallVelocityZ } : {}),
      grounded,
      jumpReleased,
      lastAcceptedInput,
      lastAcceptedInputSequence,
      lastSimulatedAt: simulatedAt,
      lastSimulatedTick: nextState.lastSimulatedTick + 1,
      pendingInputs,
    };
  }

  return {
    advancedTicks: ticksToRun,
    consumedInputSequences,
    hazardDamages,
    player: nextPlayer,
    state: nextState,
  };
}

export function quakeMultiplayerInputAfterTeleportBackpedalLock(
  input: QuakeMultiplayerLocalInputIntent,
  state: Pick<QuakeMultiplayerRoomPlayerSimulationState, "teleportBackpedalLockUntil">,
  now: number,
): QuakeMultiplayerLocalInputIntent {
  if (
    state.teleportBackpedalLockUntil === undefined ||
    now >= state.teleportBackpedalLockUntil ||
    input.move.forward >= 0
  ) {
    return input;
  }
  return {
    ...input,
    move: {
      ...input.move,
      forward: 0,
    },
  };
}

function createQuakeMultiplayerIdleInput(
  player: QuakeMultiplayerAuthoritativePlayerState,
  state: QuakeMultiplayerRoomPlayerSimulationState,
  simulatedAt: number,
  tickMs: number,
): QuakeMultiplayerLocalInputIntent {
  return {
    inputSequence: state.lastAcceptedInputSequence,
    sampledAt: simulatedAt,
    dt: tickMs / 1000,
    move: { forward: 0, side: 0, up: 0 },
    buttons: { attack: false, jump: false, use: false },
    rotX: player.rotX,
    rotY: player.rotY,
    activeWeapon: player.activeWeapon,
  };
}

function selectInputForSimulationTick(
  player: QuakeMultiplayerAuthoritativePlayerState,
  state: QuakeMultiplayerRoomPlayerSimulationState,
  simulatedAt: number,
  maxInputHoldMs: number,
): {
  consumesInput: boolean;
  input: QuakeMultiplayerLocalInputIntent | undefined;
  pendingInputs: readonly QuakeMultiplayerLocalInputIntent[];
} {
  const freshPendingInputs = state.pendingInputs.filter((input) =>
    input.inputSequence > state.lastAcceptedInputSequence
  );
  const queuedInput = freshPendingInputs[0];
  if (queuedInput) {
    return {
      consumesInput: true,
      input: queuedInput,
      pendingInputs: freshPendingInputs.slice(1),
    };
  }
  if (
    player.alive &&
    state.lastAcceptedInput &&
    simulatedAt - state.lastAcceptedInput.sampledAt <= maxInputHoldMs
  ) {
    return {
      consumesInput: false,
      input: state.lastAcceptedInput,
      pendingInputs: [],
    };
  }
  return {
    consumesInput: false,
    input: undefined,
    pendingInputs: [],
  };
}

function normalizePositiveNumber(value: number | undefined, fallback: number): number {
  if (!Number.isFinite(value) || value === undefined || value <= 0) return fallback;
  return value;
}

function quakeMultiplayerWaterMoveHazardDamagesForTick(
  player: QuakeMultiplayerAuthoritativePlayerState,
  state: QuakeMultiplayerRoomPlayerSimulationState,
  options: {
    collisionWorld?: Pick<QuakeCollisionWorld, "contentsAt"> | null;
    playerEyeHeight?: number;
    radsuitActive?: boolean;
    simulatedAt: number;
  },
): {
  damages: QuakeMultiplayerRoomHazardDamage[];
  state: QuakeMultiplayerRoomPlayerSimulationState;
} {
  const contentsAt = options.collisionWorld?.contentsAt;
  if (!player.alive || !contentsAt) return { damages: [], state };
  const playerEyeHeight = normalizePositiveNumber(
    options.playerEyeHeight,
    QUAKE_PLAYER_VIEW_Z - QUAKE_PLAYER_MINS_Z,
  );
  const { contents, waterLevel } = quakePlayerWaterState(
    contentsAt,
    player.origin,
    playerEyeHeight,
  );
  const damages: QuakeMultiplayerRoomHazardDamage[] = [];
  const drownStep = stepQuakePlayerDrownState(
    {
      airFinishedAt: state.airFinishedAt,
      drownDamage: state.drownDamage,
      ...(state.drownPainFinishedAt !== undefined ? { drownPainFinishedAt: state.drownPainFinishedAt } : {}),
    },
    {
      now: options.simulatedAt,
      radsuitActive: options.radsuitActive,
      waterLevel,
    },
  );
  const { drownPainFinishedAt: _previousDrownPainFinishedAt, ...stateWithoutDrownPain } = state;
  let nextState: QuakeMultiplayerRoomPlayerSimulationState = {
    ...stateWithoutDrownPain,
    airFinishedAt: drownStep.state.airFinishedAt,
    drownDamage: drownStep.state.drownDamage,
    ...(drownStep.state.drownPainFinishedAt !== undefined
      ? { drownPainFinishedAt: drownStep.state.drownPainFinishedAt }
      : {}),
  };
  if (drownStep.damage > 0) {
    damages.push({
      damagedAt: options.simulatedAt,
      damage: drownStep.damage,
      kind: "drown",
      waterLevel,
    });
  }

  if (waterLevel <= 0) {
    return { damages, state: quakeMultiplayerStateWithoutLiquidDamageTimer(nextState) };
  }
  const nextDamageAt = nextState.nextLiquidDamageAt ?? -Infinity;
  if (options.simulatedAt <= nextDamageAt) return { damages, state: nextState };
  if (contents === QUAKE_CONTENTS_LAVA) {
    const intervalMs = options.radsuitActive
      ? QUAKE_MULTIPLAYER_LIQUID_RADSUIT_DAMAGE_INTERVAL_MS
      : QUAKE_MULTIPLAYER_LAVA_DAMAGE_INTERVAL_MS;
    damages.push({
      damagedAt: options.simulatedAt,
      damage: 10 * waterLevel,
      kind: "lava",
      waterLevel,
    });
    return {
      damages,
      state: {
        ...nextState,
        nextLiquidDamageAt: options.simulatedAt + intervalMs,
      },
    };
  }
  if (contents === QUAKE_CONTENTS_SLIME && !options.radsuitActive) {
    damages.push({
      damagedAt: options.simulatedAt,
      damage: 4 * waterLevel,
      kind: "slime",
      waterLevel,
    });
    return {
      damages,
      state: {
        ...nextState,
        nextLiquidDamageAt: options.simulatedAt + QUAKE_MULTIPLAYER_SLIME_DAMAGE_INTERVAL_MS,
      },
    };
  }
  return { damages, state: nextState };
}

function quakeMultiplayerPlayerHasVelocity(velocity: readonly [number, number, number]): boolean {
  return (
    Math.abs(velocity[0]) > COLLISION_EPSILON ||
    Math.abs(velocity[1]) > COLLISION_EPSILON ||
    Math.abs(velocity[2]) > COLLISION_EPSILON
  );
}

function quakeMultiplayerStateWithoutLiquidDamageTimer(
  state: QuakeMultiplayerRoomPlayerSimulationState,
): QuakeMultiplayerRoomPlayerSimulationState {
  const next = { ...state };
  delete next.nextLiquidDamageAt;
  return next;
}

function quakeMultiplayerFallDamageBlockedByWater(
  player: QuakeMultiplayerAuthoritativePlayerState,
  collisionWorld: Pick<QuakeCollisionWorld, "contentsAt"> | null | undefined,
  playerEyeHeight: number | undefined,
): boolean {
  const contentsAt = collisionWorld?.contentsAt;
  if (!contentsAt) return false;
  const eyeHeight = normalizePositiveNumber(playerEyeHeight, QUAKE_PLAYER_VIEW_Z - QUAKE_PLAYER_MINS_Z);
  return quakePlayerWaterState(contentsAt, player.origin, eyeHeight).contents === QUAKE_CONTENTS_WATER;
}
