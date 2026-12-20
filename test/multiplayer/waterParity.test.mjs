import assert from "node:assert/strict";
import test from "node:test";

import { importTsModule } from "../importTsModule.mjs";
import {
  createInput,
  createPlayer,
  simulation,
} from "./harness.mjs";

const constants = await importTsModule("src/runtime/constants.ts");
const hazards = await importTsModule("src/runtime/hazards.ts");
const physics = await importTsModule("src/runtime/playerPhysics.ts");

const SCALE = constants.QUAKE_COLLISION_UNIT_SCALE;
const EYE_HEIGHT = constants.QUAKE_PLAYER_VIEW_Z - constants.QUAKE_PLAYER_MINS_Z;
const GRAVITY = 800 * SCALE;
const JUMP_VELOCITY = 270 * SCALE;
const DT = 0.05;

function createOpenLiquidWorld({ contentsAt, floorZ = null }) {
  return {
    contentsAt,
    floorAt: () => floorZ,
    resolve: (target, _previous, eyeHeight) => {
      if (floorZ !== null && target[2] - eyeHeight <= floorZ) {
        return {
          grounded: true,
          groundZ: floorZ,
          origin: [target[0], target[1], floorZ + eyeHeight],
        };
      }
      return {
        grounded: false,
        groundZ: floorZ ?? target[2] - eyeHeight,
        origin: [target[0], target[1], target[2]],
      };
    },
  };
}

function assertVec3Close(actual, expected, label, epsilon = 1e-6) {
  for (let i = 0; i < 3; i++) {
    assert.ok(
      Math.abs(actual[i] - expected[i]) <= epsilon,
      `${label}[${i}] mismatch: actual=${actual[i]} expected=${expected[i]}`,
    );
  }
}

test("submerged jump matches singleplayer updateQuakePlayerPhysics across waterLevel 2 and 3", () => {
  for (const [label, waterTopOffsetQu, expectedWaterLevel] of [
    ["waist-deep", 35, 2],
    ["fully-submerged", 100, 3],
  ]) {
    const startOrigin = [0, 0, EYE_HEIGHT + 5];
    const startFootZ = startOrigin[2] - EYE_HEIGHT;
    const waterTopZ = startFootZ + waterTopOffsetQu * SCALE;
    const collisionWorld = createOpenLiquidWorld({
      contentsAt: (point) => (point[2] <= waterTopZ ? hazards.QUAKE_CONTENTS_WATER : -1),
      floorZ: null,
    });

    const waterState = hazards.quakePlayerWaterState(collisionWorld.contentsAt, startOrigin, EYE_HEIGHT);
    assert.equal(waterState.waterLevel, expectedWaterLevel, `${label} waterLevel`);

    const spVelocity = [0, 0, 0];
    physics.updateQuakePlayerPhysics(
      spVelocity,
      { forwardMove: 0, sideMove: 0, jump: true, yawDegrees: 0 },
      false,
      DT,
      GRAVITY,
      JUMP_VELOCITY,
      1,
      waterState,
    );
    const spOrigin = [
      startOrigin[0] + spVelocity[0] * DT,
      startOrigin[1] + spVelocity[1] * DT,
      startOrigin[2] + spVelocity[2] * DT,
    ];

    const player = createPlayer({ origin: startOrigin, velocity: [0, 0, 0], rotY: 0 });
    let state = {
      ...simulation.createQuakeMultiplayerRoomPlayerSimulationState({ playerId: player.playerId, now: 0 }),
      grounded: false,
      floorZ: undefined,
    };
    state = simulation.queueQuakeMultiplayerRoomInput(
      state,
      createInput(1, {
        sampledAt: 50,
        dt: DT,
        rotY: 0,
        move: { forward: 0, side: 0, up: 0 },
        buttons: { attack: false, jump: true, use: false },
      }),
    ).state;

    const result = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(player, state, {
      now: 50,
      tickMs: 50,
      maxCatchupTicks: 1,
      collisionWorld,
      playerEyeHeight: EYE_HEIGHT,
    });

    assert.ok(result.player.velocity[2] > 0, `${label}: submerged jump should move upward`);
    assertVec3Close(result.player.velocity, spVelocity, `${label} velocity`);
    assertVec3Close(result.player.origin, spOrigin, `${label} origin`);
  }
});

test("wading forward applies water damping once before integration, matching singleplayer", () => {
  const floorZ = 0;
  const startOrigin = [0, 0, floorZ + EYE_HEIGHT];
  const waterTopZ = floorZ + 10 * SCALE;
  const collisionWorld = createOpenLiquidWorld({
    contentsAt: (point) => (point[2] <= waterTopZ ? hazards.QUAKE_CONTENTS_WATER : -1),
    floorZ,
  });

  const waterState = hazards.quakePlayerWaterState(collisionWorld.contentsAt, startOrigin, EYE_HEIGHT);
  assert.equal(waterState.waterLevel, 1);

  const forwardMove = 200 * SCALE;
  const spVelocity = [0, 0, 0];
  physics.updateQuakePlayerPhysics(
    spVelocity,
    { forwardMove, sideMove: 0, jump: false, yawDegrees: 180 },
    true,
    DT,
    GRAVITY,
    JUMP_VELOCITY,
    1,
    waterState,
  );
  const spOrigin = [
    startOrigin[0] + spVelocity[0] * DT,
    startOrigin[1] + spVelocity[1] * DT,
    startOrigin[2] + spVelocity[2] * DT,
  ];

  const player = createPlayer({ origin: startOrigin, velocity: [0, 0, 0], rotY: 180 });
  let state = {
    ...simulation.createQuakeMultiplayerRoomPlayerSimulationState({ playerId: player.playerId, now: 0 }),
    grounded: true,
    floorZ,
  };
  state = simulation.queueQuakeMultiplayerRoomInput(
    state,
    createInput(1, {
      sampledAt: 50,
      dt: DT,
      rotY: 180,
      move: { forward: forwardMove, side: 0, up: 0 },
      buttons: { attack: false, jump: false, use: false },
    }),
  ).state;

  const result = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(player, state, {
    now: 50,
    tickMs: 50,
    maxCatchupTicks: 1,
    collisionWorld,
    playerEyeHeight: EYE_HEIGHT,
  });

  assertVec3Close(result.player.velocity, spVelocity, "wading velocity");
  assertVec3Close(result.player.origin, spOrigin, "wading origin");
});

test("grounded wading player decays velocity and coasts when inputs stop, matching singleplayer", () => {
  const floorZ = 0;
  const startOrigin = [0, 0, floorZ + EYE_HEIGHT];
  const startVelocity = [320 * SCALE, 0, 0];
  const waterTopZ = floorZ + 10 * SCALE;
  const collisionWorld = createOpenLiquidWorld({
    contentsAt: (point) => (point[2] <= waterTopZ ? hazards.QUAKE_CONTENTS_WATER : -1),
    floorZ,
  });

  const waterState = hazards.quakePlayerWaterState(collisionWorld.contentsAt, startOrigin, EYE_HEIGHT);
  const spVelocity = [...startVelocity];
  physics.updateQuakePlayerPhysics(
    spVelocity,
    { forwardMove: 0, sideMove: 0, jump: false, yawDegrees: 0 },
    true,
    DT,
    GRAVITY,
    JUMP_VELOCITY,
    1,
    waterState,
  );
  const spOrigin = [
    startOrigin[0] + spVelocity[0] * DT,
    startOrigin[1] + spVelocity[1] * DT,
    startOrigin[2] + spVelocity[2] * DT,
  ];

  const player = createPlayer({ origin: startOrigin, velocity: startVelocity, rotY: 0 });
  const state = {
    ...simulation.createQuakeMultiplayerRoomPlayerSimulationState({ playerId: player.playerId, now: 0 }),
    grounded: true,
    floorZ,
  };

  const result = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(player, state, {
    now: 50,
    tickMs: 50,
    maxCatchupTicks: 1,
    collisionWorld,
    playerEyeHeight: EYE_HEIGHT,
  });

  assertVec3Close(result.player.velocity, spVelocity, "grounded idle wading velocity");
  assertVec3Close(result.player.origin, spOrigin, "grounded idle wading origin");
});

test("shallow 1.5-unit lava puddle is sampled consistently at footZ + 1 across SP helper and MP room", () => {
  const floorZ = 0;
  const startOrigin = [0, 0, floorZ + EYE_HEIGHT];
  const lavaTopZ = floorZ + 1.5 * SCALE;
  const collisionWorld = createOpenLiquidWorld({
    contentsAt: (point) => (point[2] <= lavaTopZ ? hazards.QUAKE_CONTENTS_LAVA : -1),
    floorZ,
  });

  const waterState = hazards.quakePlayerWaterState(collisionWorld.contentsAt, startOrigin, EYE_HEIGHT);
  assert.equal(waterState.waterLevel, 1);
  assert.equal(waterState.contents, hazards.QUAKE_CONTENTS_LAVA);

  const player = createPlayer({ origin: startOrigin, velocity: [0, 0, 0], rotY: 0 });
  const state = {
    ...simulation.createQuakeMultiplayerRoomPlayerSimulationState({ playerId: player.playerId, now: 0 }),
    grounded: true,
    floorZ,
  };

  const result = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(player, state, {
    now: 50,
    tickMs: 50,
    maxCatchupTicks: 1,
    collisionWorld,
    playerEyeHeight: EYE_HEIGHT,
  });

  assert.deepEqual(
    result.hazardDamages.map(({ kind, damage, waterLevel }) => ({ kind, damage, waterLevel })),
    [{ kind: "lava", damage: 10, waterLevel: 1 }],
  );
});

test("holding jump swims continuously in waterLevel >= 2 but does not pogo-jump after exiting onto land", () => {
  const floorZ = 0;
  const startOrigin = [0, 0, floorZ + EYE_HEIGHT];
  let waterTopZ = floorZ + 40 * SCALE;
  const collisionWorld = createOpenLiquidWorld({
    contentsAt: (point) => (point[2] <= waterTopZ ? hazards.QUAKE_CONTENTS_WATER : -1),
    floorZ,
  });

  let player = createPlayer({ origin: startOrigin, velocity: [0, 0, 0], rotY: 0 });
  let state = {
    ...simulation.createQuakeMultiplayerRoomPlayerSimulationState({ playerId: player.playerId, now: 0 }),
    grounded: true,
    floorZ,
  };

  // Two consecutive ticks holding jump in waterLevel >= 2 both swim upward.
  for (const seq of [1, 2]) {
    state = simulation.queueQuakeMultiplayerRoomInput(
      state,
      createInput(seq, {
        sampledAt: seq * 50,
        dt: DT,
        rotY: 0,
        move: { forward: 0, side: 0, up: 0 },
        buttons: { attack: false, jump: true, use: false },
      }),
    ).state;
    const step = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(player, state, {
      now: seq * 50,
      tickMs: 50,
      maxCatchupTicks: 1,
      collisionWorld,
      playerEyeHeight: EYE_HEIGHT,
    });
    player = step.player;
    state = step.state;
    assert.ok(player.velocity[2] > 0, `submerged held-jump tick ${seq} should swim upward`);
  }

  // Exit onto dry ground while still holding jump: should stay grounded (no pogo).
  waterTopZ = floorZ - 10 * SCALE;
  player = { ...player, origin: [0, 0, floorZ + EYE_HEIGHT], velocity: [0, 0, 0] };
  state = { ...state, grounded: true, floorZ };
  state = simulation.queueQuakeMultiplayerRoomInput(
    state,
    createInput(3, {
      sampledAt: 150,
      dt: DT,
      rotY: 0,
      move: { forward: 0, side: 0, up: 0 },
      buttons: { attack: false, jump: true, use: false },
    }),
  ).state;
  const dryHeld = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(player, state, {
    now: 150,
    tickMs: 50,
    maxCatchupTicks: 1,
    collisionWorld,
    playerEyeHeight: EYE_HEIGHT,
  });
  assert.equal(dryHeld.state.grounded, true, "holding jump after water exit must not pogo-jump");
  assert.equal(dryHeld.player.velocity[2], 0);

  // Release jump, then press again: normal land jump works.
  state = simulation.queueQuakeMultiplayerRoomInput(
    dryHeld.state,
    createInput(4, {
      sampledAt: 200,
      dt: DT,
      rotY: 0,
      move: { forward: 0, side: 0, up: 0 },
      buttons: { attack: false, jump: false, use: false },
    }),
  ).state;
  const released = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(dryHeld.player, state, {
    now: 200,
    tickMs: 50,
    maxCatchupTicks: 1,
    collisionWorld,
    playerEyeHeight: EYE_HEIGHT,
  });
  state = simulation.queueQuakeMultiplayerRoomInput(
    released.state,
    createInput(5, {
      sampledAt: 250,
      dt: DT,
      rotY: 0,
      move: { forward: 0, side: 0, up: 0 },
      buttons: { attack: false, jump: true, use: false },
    }),
  ).state;
  const freshJump = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(released.player, state, {
    now: 250,
    tickMs: 50,
    maxCatchupTicks: 1,
    collisionWorld,
    playerEyeHeight: EYE_HEIGHT,
  });
  assert.equal(freshJump.state.grounded, false, "fresh jump press after release should jump");
  assert.ok(freshJump.player.velocity[2] > 0);
});

test("dead player with knockback velocity does not synthesize idle ticks or mutate updatedAt", () => {
  const floorZ = 0;
  const collisionWorld = createOpenLiquidWorld({
    contentsAt: () => -1,
    floorZ,
  });
  const deadPlayer = createPlayer({
    alive: false,
    origin: [0, 0, floorZ + EYE_HEIGHT],
    velocity: [200 * SCALE, 0, 50 * SCALE],
    updatedAt: 100,
  });
  const pausedState = simulation.pauseQuakeMultiplayerRoomPlayerSimulation(
    {
      ...simulation.createQuakeMultiplayerRoomPlayerSimulationState({ playerId: deadPlayer.playerId, now: 100 }),
      grounded: false,
      jumpReleased: false,
    },
    100,
  );
  assert.equal(pausedState.jumpReleased, true, "pause must reset jumpReleased");

  const result = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(deadPlayer, pausedState, {
    now: 600,
    tickMs: 50,
    maxCatchupTicks: 10,
    collisionWorld,
    playerEyeHeight: EYE_HEIGHT,
  });
  assert.equal(result.player.updatedAt, 100, "dead player updatedAt must not mutate on idle ticks");
  assert.deepEqual(result.player.velocity, deadPlayer.velocity);
  assert.equal(result.state.fallVelocityZ, undefined);
});

test("packet stall past maxInputHoldMs while holding jump does not trigger a spurious second jump on landing", () => {
  const floorZ = 0;
  const ceilingZ = 64 * SCALE;
  const collisionWorld = {
    contentsAt: () => -1,
    floorAt: () => floorZ,
    resolve: (target, _previous, eyeHeight) => {
      const z = Math.min(ceilingZ, Math.max(floorZ + eyeHeight, target[2]));
      const grounded = z <= floorZ + eyeHeight;
      return {
        grounded,
        groundZ: floorZ,
        origin: [target[0], target[1], z],
      };
    },
  };

  let player = createPlayer({ origin: [0, 0, floorZ + EYE_HEIGHT], velocity: [0, 0, 0], rotY: 0 });
  let state = {
    ...simulation.createQuakeMultiplayerRoomPlayerSimulationState({ playerId: player.playerId, now: 0 }),
    grounded: true,
    floorZ,
  };
  state = simulation.queueQuakeMultiplayerRoomInput(
    state,
    createInput(1, {
      sampledAt: 50,
      dt: DT,
      rotY: 0,
      move: { forward: 0, side: 0, up: 0 },
      buttons: { attack: false, jump: true, use: false },
    }),
  ).state;

  // Advance through jump, landing, and >250ms packet stall (to t=350ms).
  for (let t = 50; t <= 350; t += 50) {
    const step = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(player, state, {
      now: t,
      tickMs: 50,
      maxCatchupTicks: 1,
      collisionWorld,
      playerEyeHeight: EYE_HEIGHT,
    });
    player = step.player;
    state = step.state;
  }
  assert.equal(state.grounded, true);
  assert.equal(state.jumpReleased, false, "idle stall must not clear held jump state");

  // Next held-jump packet arrives at t=400ms: must stay grounded.
  state = simulation.queueQuakeMultiplayerRoomInput(
    state,
    createInput(2, {
      sampledAt: 400,
      dt: DT,
      rotY: 0,
      move: { forward: 0, side: 0, up: 0 },
      buttons: { attack: false, jump: true, use: false },
    }),
  ).state;
  const afterStall = simulation.advanceQuakeMultiplayerRoomPlayerSimulation(player, state, {
    now: 400,
    tickMs: 50,
    maxCatchupTicks: 1,
    collisionWorld,
    playerEyeHeight: EYE_HEIGHT,
  });
  assert.equal(afterStall.state.grounded, true, "held jump after packet stall must not pogo-jump");
  assert.equal(afterStall.player.velocity[2], 0);
});

test("underwater ramp slide preserves velocity Z and upward ground-snap preserves wall-clipped XY", async () => {
  const movement = await importTsModule("src/runtime/multiplayer/movement.ts");

  // 1. Underwater ramp slide: resolve lifts Z slightly on horizontal motion while velocity[2] === 0.
  const rampWorld = {
    contentsAt: () => hazards.QUAKE_CONTENTS_WATER,
    floorAt: () => null,
    resolve: (target) => ({
      grounded: false,
      groundZ: 0,
      origin: [target[0], target[1], target[2] + 0.05],
    }),
  };
  const rampStart = createPlayer({ origin: [0, 0, EYE_HEIGHT + 5], velocity: [0, 0, 0], rotY: 180 });
  const rampResult = movement.quakeMultiplayerAdvancePlayerWithInputResult(
    rampStart,
    createInput(1, {
      sampledAt: 50,
      dt: DT,
      rotY: 180,
      move: { forward: 200 * SCALE, side: 0, up: 0 },
      buttons: { attack: false, jump: false, use: false },
    }),
    {
      now: 50,
      maxDt: DT,
      collisionWorld: rampWorld,
      grounded: false,
      playerEyeHeight: EYE_HEIGHT,
    },
  );
  assert.equal(rampResult.player.velocity[2], 0, "underwater ramp deflection must not manufacture persistent Z velocity");

  // 2. Upward ground-snap override must keep wall-clipped X rather than teleporting to raw target.x.
  const wallStopX = 2 * SCALE;
  const wallSnapWorld = {
    contentsAt: () => -1,
    floorAt: () => 0,
    resolve: (target, _previous, eyeHeight) => ({
      grounded: true,
      groundZ: 0,
      origin: [Math.min(target[0], wallStopX), target[1], eyeHeight],
    }),
  };
  const wallStart = createPlayer({ origin: [0, 0, EYE_HEIGHT], velocity: [200 * SCALE, 0, 0], rotY: 180 });
  const wallResult = movement.quakeMultiplayerAdvancePlayerWithInputResult(
    wallStart,
    createInput(1, {
      sampledAt: 50,
      dt: DT,
      rotY: 180,
      move: { forward: 200 * SCALE, side: 0, up: 0 },
      buttons: { attack: false, jump: true, use: false },
    }),
    {
      now: 50,
      maxDt: DT,
      collisionWorld: wallSnapWorld,
      grounded: true,
      currentGroundZ: 0,
      playerEyeHeight: EYE_HEIGHT,
    },
  );
  assert.equal(wallResult.grounded, false);
  assert.ok(wallResult.player.origin[0] <= wallStopX + 1e-6, `player X ${wallResult.player.origin[0]} must not clip past wall ${wallStopX}`);
});
