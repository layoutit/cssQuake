import type { Vec3 } from "@layoutit/polycss";

import { COLLISION_EPSILON, QUAKE_COLLISION_UNIT_SCALE } from "./constants";
import { QUAKE_CONTENTS_SLIME, QUAKE_CONTENTS_SOLID, QUAKE_CONTENTS_WATER, quakeContentsIsLiquid } from "./hazards";

export const QUAKE_PMOVE_DT_CLAMP = 0.05;
export const QUAKE_PMOVE_MAX_SPEED = 320 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_BACK_SPEED = 200 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_FORWARD_SPEED = 200 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_SIDE_SPEED = 350 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_SPEED_KEY_MULTIPLIER = 2;
export const QUAKE_PMOVE_EDGE_DISTANCE = 16 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_EDGE_DROP = 34 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_EDGE_FRICTION = 2;
export const QUAKE_PLAYER_FALL_LAND_SOUND_VELOCITY = 300 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PLAYER_FALL_DAMAGE_VELOCITY = 650 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_WATER_DAMPING = 0.8;
export const QUAKE_PMOVE_WATER_SPEED_SCALE = 0.7;
export const QUAKE_PMOVE_WATER_IDLE_SINK = 60 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_WATER_SWIM_VELOCITY = 100 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_SLIME_SWIM_VELOCITY = 80 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_OTHER_LIQUID_SWIM_VELOCITY = 50 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_WATERJUMP_VELOCITY = 225 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_WATERJUMP_HORIZONTAL_SPEED = 50 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_WATERJUMP_MAX_SECONDS = 2;
export const QUAKE_PMOVE_WATERJUMP_PROBE_DISTANCE = 24 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_WATERJUMP_WAIST_OFFSET = 32 * QUAKE_COLLISION_UNIT_SCALE;
export const QUAKE_PMOVE_WATERJUMP_HEAD_OFFSET = 56 * QUAKE_COLLISION_UNIT_SCALE;

const QUAKE_PMOVE_ACCELERATE = 10;
const QUAKE_PMOVE_AIR_ACCELERATE = 10;
const QUAKE_PMOVE_AIR_WISH_SPEED = 30 * QUAKE_COLLISION_UNIT_SCALE;
const QUAKE_PMOVE_FRICTION = 4;
const QUAKE_PMOVE_STOP_SPEED = 100 * QUAKE_COLLISION_UNIT_SCALE;

export interface QuakePlayerMoveCommand {
  forwardMove: number;
  jump: boolean;
  pitchDegrees?: number;
  sideMove: number;
  yawDegrees: number;
}

export interface QuakePlayerWaterMoveState {
  contents?: number | null;
  waterLevel?: number;
}

export interface QuakePlayerWaterJumpProbe {
  contentsAt?: ((point: Vec3) => number | null | undefined) | null;
  eyeHeight: number;
  origin: readonly [number, number, number];
  traceUse?: ((start: Vec3, end: Vec3) => { fraction: number; planeNormal: Vec3 | null } | null) | null;
  yawDegrees: number;
}

export interface QuakePlayerWaterJumpState {
  moveDirX: number;
  moveDirY: number;
  remainingSeconds: number;
}

export function checkQuakePlayerWaterJump(
  probe: QuakePlayerWaterJumpProbe,
): QuakePlayerWaterJumpState | null {
  // Quake 1.06 SV_CheckWaterJump (sv_user.c): waist solid at +24 qu ahead, open air 24 qu above it.
  const yaw = (probe.yawDegrees * Math.PI) / 180;
  const forwardX = -Math.cos(yaw);
  const forwardY = -Math.sin(yaw);
  const footZ = probe.origin[2] - Math.max(0, probe.eyeHeight);
  const waistZ = footZ + QUAKE_PMOVE_WATERJUMP_WAIST_OFFSET;
  const headZ = footZ + QUAKE_PMOVE_WATERJUMP_HEAD_OFFSET;
  const aheadX = probe.origin[0] + forwardX * QUAKE_PMOVE_WATERJUMP_PROBE_DISTANCE;
  const aheadY = probe.origin[1] + forwardY * QUAKE_PMOVE_WATERJUMP_PROBE_DISTANCE;
  const waistStart: Vec3 = [probe.origin[0], probe.origin[1], waistZ];
  const waistEnd: Vec3 = [aheadX, aheadY, waistZ];

  const waistTrace = probe.traceUse?.(waistStart, waistEnd) ?? null;
  const waistSolid =
    (waistTrace !== null && waistTrace.fraction < 1) ||
    probe.contentsAt?.(waistEnd) === QUAKE_CONTENTS_SOLID;
  if (!waistSolid) return null;

  let pushX = forwardX;
  let pushY = forwardY;
  if (waistTrace?.planeNormal) {
    // Reject walkable ramps (matching collision.ts WALKABLE_NORMAL_Z = 0.52) and ceilings.
    if (Math.abs(waistTrace.planeNormal[2]) >= 0.52) return null;
    const normalLen = Math.hypot(waistTrace.planeNormal[0], waistTrace.planeNormal[1]);
    if (normalLen > COLLISION_EPSILON) {
      pushX = -waistTrace.planeNormal[0] / normalLen;
      pushY = -waistTrace.planeNormal[1] / normalLen;
    }
  }

  // Probe head clearance along the actual push direction so oblique corners cannot shove into a tall wall.
  const headAheadX = probe.origin[0] + pushX * QUAKE_PMOVE_WATERJUMP_PROBE_DISTANCE;
  const headAheadY = probe.origin[1] + pushY * QUAKE_PMOVE_WATERJUMP_PROBE_DISTANCE;
  const headStart: Vec3 = [probe.origin[0], probe.origin[1], headZ];
  const headEnd: Vec3 = [headAheadX, headAheadY, headZ];
  const headTrace = probe.traceUse?.(headStart, headEnd) ?? null;
  const headEndContents = probe.contentsAt?.(headEnd) ?? null;
  const headBlocked =
    (headTrace !== null && headTrace.fraction < 1) ||
    headEndContents === QUAKE_CONTENTS_SOLID ||
    quakeContentsIsLiquid(headEndContents);
  if (headBlocked) return null;

  return {
    moveDirX: pushX * QUAKE_PMOVE_WATERJUMP_HORIZONTAL_SPEED,
    moveDirY: pushY * QUAKE_PMOVE_WATERJUMP_HORIZONTAL_SPEED,
    remainingSeconds: QUAKE_PMOVE_WATERJUMP_MAX_SECONDS,
  };
}

export function updateQuakePlayerPhysics(
  velocity: Vec3,
  command: QuakePlayerMoveCommand,
  grounded: boolean,
  dt: number,
  gravity: number,
  jumpVelocity: number,
  frictionScale = 1,
  waterMove?: QuakePlayerWaterMoveState,
  waterJump?: QuakePlayerWaterJumpState | null,
): boolean {
  const waterLevel = Math.max(0, Math.floor(waterMove?.waterLevel ?? 0));
  if (waterJump && waterJump.remainingSeconds > 0) {
    // Quake 1.06 SV_WaterJump (sv_user.c) + SV_Physics_Client (sv_phys.c):
    // no gravity while FL_WATERJUMP is active in water; cancel immediately if backing off, grounded, or stalled.
    if (command.forwardMove < -COLLISION_EPSILON || grounded || velocity[2] <= COLLISION_EPSILON) {
      waterJump.remainingSeconds = 0;
    } else if (waterLevel === 0) {
      // Quake 1.06 SV_WaterJump still writes movedir on the clearing tick so the player carries over the lip.
      waterJump.remainingSeconds = 0;
      velocity[0] = waterJump.moveDirX;
      velocity[1] = waterJump.moveDirY;
      velocity[2] -= gravity * dt;
      return false;
    } else {
      waterJump.remainingSeconds = Math.max(0, waterJump.remainingSeconds - dt);
      if (waterJump.remainingSeconds <= 0) {
        waterJump.remainingSeconds = 0;
      } else {
        velocity[0] = waterJump.moveDirX;
        velocity[1] = waterJump.moveDirY;
        return false;
      }
    }
  }
  const swimming = waterLevel >= 2;
  const yaw = (command.yawDegrees * Math.PI) / 180;
  const forwardX = -Math.cos(yaw);
  const forwardY = -Math.sin(yaw);
  const rightX = -Math.sin(yaw);
  const rightY = Math.cos(yaw);
  let wishVelocityX = forwardX * command.forwardMove + rightX * command.sideMove;
  let wishVelocityY = forwardY * command.forwardMove + rightY * command.sideMove;
  let wishSpeed = Math.hypot(wishVelocityX, wishVelocityY);
  if (wishSpeed > QUAKE_PMOVE_MAX_SPEED) {
    const scale = QUAKE_PMOVE_MAX_SPEED / wishSpeed;
    wishVelocityX *= scale;
    wishVelocityY *= scale;
    wishSpeed = QUAKE_PMOVE_MAX_SPEED;
  }
  const wishDirectionX = wishSpeed > COLLISION_EPSILON ? wishVelocityX / wishSpeed : 0;
  const wishDirectionY = wishSpeed > COLLISION_EPSILON ? wishVelocityY / wishSpeed : 0;

  if (swimming) {
    // Quake 1.06 SV_WaterMove (sv_user.c) + PlayerJump (client.qc).
    const pitch = ((command.pitchDegrees ?? 0) * Math.PI) / 180;
    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    let wishVelX = cosPitch * forwardX * command.forwardMove + rightX * command.sideMove;
    let wishVelY = cosPitch * forwardY * command.forwardMove + rightY * command.sideMove;
    let wishVelZ = -sinPitch * command.forwardMove;
    if (
      Math.abs(command.forwardMove) <= COLLISION_EPSILON &&
      Math.abs(command.sideMove) <= COLLISION_EPSILON &&
      !command.jump
    ) {
      wishVelZ -= QUAKE_PMOVE_WATER_IDLE_SINK;
    }

    const rawWishLength = Math.hypot(wishVelX, wishVelY, wishVelZ);
    const scaledWishSpeed = Math.min(rawWishLength, QUAKE_PMOVE_MAX_SPEED) * QUAKE_PMOVE_WATER_SPEED_SCALE;

    const speed = Math.hypot(velocity[0], velocity[1], velocity[2]);
    let newspeed = 0;
    if (speed > COLLISION_EPSILON) {
      newspeed = Math.max(0, speed - dt * QUAKE_PMOVE_FRICTION * speed);
      const frictionFactor = newspeed / speed;
      velocity[0] *= frictionFactor;
      velocity[1] *= frictionFactor;
      velocity[2] *= frictionFactor;
    }

    if (scaledWishSpeed > COLLISION_EPSILON && rawWishLength > COLLISION_EPSILON) {
      const addSpeed = scaledWishSpeed - newspeed;
      if (addSpeed > 0) {
        const accelSpeed = Math.min(addSpeed, QUAKE_PMOVE_ACCELERATE * scaledWishSpeed * dt);
        velocity[0] += accelSpeed * (wishVelX / rawWishLength);
        velocity[1] += accelSpeed * (wishVelY / rawWishLength);
        velocity[2] += accelSpeed * (wishVelZ / rawWishLength);
      }
    }

    if (command.jump) {
      velocity[2] = Math.max(velocity[2], quakePlayerSwimVelocityForContents(waterMove?.contents));
      grounded = false;
    } else if (grounded && velocity[2] > COLLISION_EPSILON) {
      grounded = false;
    }
    return grounded;
  }

  if (grounded) {
    velocity[2] = 0;
    applyQuakeFriction(velocity, dt, frictionScale);
    applyQuakeAccelerate(velocity, wishDirectionX, wishDirectionY, wishSpeed, QUAKE_PMOVE_ACCELERATE, dt);
    if (command.jump) {
      velocity[2] += jumpVelocity;
      grounded = false;
    }
  } else {
    applyQuakeAirAccelerate(velocity, wishVelocityX, wishVelocityY, wishSpeed, dt);
  }

  if (!grounded) velocity[2] -= gravity * dt;
  if (waterLevel > 0) applyQuakeWaterDamping(velocity, waterLevel, dt);
  return grounded;
}

export function quakePlayerFallDamageFromVelocityZ(velocityZ: number): number {
  // QuakeC PlayerPostThink only damages the hard land2 branch; the 300-650 band is sound-only.
  return Number.isFinite(velocityZ) && velocityZ < -QUAKE_PLAYER_FALL_DAMAGE_VELOCITY ? 5 : 0;
}

export function quakePlayerSwimVelocityForContents(contents: number | null | undefined): number {
  if (contents === QUAKE_CONTENTS_WATER) return QUAKE_PMOVE_WATER_SWIM_VELOCITY;
  if (contents === QUAKE_CONTENTS_SLIME) return QUAKE_PMOVE_SLIME_SWIM_VELOCITY;
  return QUAKE_PMOVE_OTHER_LIQUID_SWIM_VELOCITY;
}

function applyQuakeFriction(velocity: Vec3, dt: number, frictionScale: number): void {
  const speed = Math.hypot(velocity[0], velocity[1]);
  if (speed <= COLLISION_EPSILON) return;
  const control = speed < QUAKE_PMOVE_STOP_SPEED ? QUAKE_PMOVE_STOP_SPEED : speed;
  const friction = QUAKE_PMOVE_FRICTION * Math.max(0, frictionScale);
  const newspeed = Math.max(0, speed - dt * control * friction) / speed;
  velocity[0] *= newspeed;
  velocity[1] *= newspeed;
  velocity[2] *= newspeed;
}

function applyQuakeAccelerate(
  velocity: Vec3,
  wishdirX: number,
  wishdirY: number,
  wishspeed: number,
  accel: number,
  dt: number,
): void {
  if (wishspeed <= COLLISION_EPSILON) return;
  const currentspeed = velocity[0] * wishdirX + velocity[1] * wishdirY;
  const addspeed = wishspeed - currentspeed;
  if (addspeed <= 0) return;
  const accelspeed = Math.min(addspeed, accel * dt * wishspeed);
  velocity[0] += accelspeed * wishdirX;
  velocity[1] += accelspeed * wishdirY;
}

function applyQuakeWaterDamping(velocity: Vec3, waterLevel: number, dt: number): void {
  const damping = Math.max(0, 1 - QUAKE_PMOVE_WATER_DAMPING * waterLevel * dt);
  velocity[0] *= damping;
  velocity[1] *= damping;
  velocity[2] *= damping;
}

function applyQuakeAirAccelerate(
  velocity: Vec3,
  wishVelocityX: number,
  wishVelocityY: number,
  wishspeed: number,
  dt: number,
): void {
  const speed = Math.hypot(wishVelocityX, wishVelocityY);
  if (speed <= COLLISION_EPSILON) return;
  const wishdirX = wishVelocityX / speed;
  const wishdirY = wishVelocityY / speed;
  const wishspd = Math.min(speed, QUAKE_PMOVE_AIR_WISH_SPEED);
  const currentspeed = velocity[0] * wishdirX + velocity[1] * wishdirY;
  const addspeed = wishspd - currentspeed;
  if (addspeed <= 0) return;
  const accelspeed = Math.min(addspeed, QUAKE_PMOVE_AIR_ACCELERATE * wishspeed * dt);
  velocity[0] += accelspeed * wishdirX;
  velocity[1] += accelspeed * wishdirY;
}
