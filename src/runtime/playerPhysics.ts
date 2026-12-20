import type { Vec3 } from "@layoutit/polycss";

import { COLLISION_EPSILON, QUAKE_COLLISION_UNIT_SCALE } from "./constants";
import { QUAKE_CONTENTS_SLIME, QUAKE_CONTENTS_WATER } from "./hazards";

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

export function updateQuakePlayerPhysics(
  velocity: Vec3,
  command: QuakePlayerMoveCommand,
  grounded: boolean,
  dt: number,
  gravity: number,
  jumpVelocity: number,
  frictionScale = 1,
  waterMove?: QuakePlayerWaterMoveState,
): boolean {
  const waterLevel = Math.max(0, Math.floor(waterMove?.waterLevel ?? 0));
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
