import assert from "node:assert/strict";
import test from "node:test";

import { importTsModule } from "../importTsModule.mjs";

const constants = await importTsModule("src/runtime/constants.ts");
const hazards = await importTsModule("src/runtime/hazards.ts");
const physics = await importTsModule("src/runtime/playerPhysics.ts");
const playerMod = await importTsModule("src/runtime/player.ts");
const audioMod = await importTsModule("src/runtime/audio.ts");
const entityActivationMod = await importTsModule("src/runtime/app/entityActivationFlow.ts");
const hudFlowMod = await importTsModule("src/runtime/app/hudFlow.ts");
const powerupFlowMod = await importTsModule("src/runtime/app/powerupFlow.ts");
const sceneMountMod = await importTsModule("src/runtime/app/sceneMountFlow.ts");

const SCALE = constants.QUAKE_COLLISION_UNIT_SCALE;
const EYE_HEIGHT = constants.QUAKE_PLAYER_VIEW_Z - constants.QUAKE_PLAYER_MINS_Z;
const MOVE_COMMAND_IDLE = {
  forwardMove: 0,
  jump: false,
  pitchDegrees: 0,
  sideMove: 0,
  yawDegrees: 270,
};

test("waterlevel two jump uses Quake swim-up velocity instead of normal jump velocity", () => {
  const velocity = [0, 0, -40 * SCALE];
  const grounded = physics.updateQuakePlayerPhysics(
    velocity,
    { ...MOVE_COMMAND_IDLE, jump: true },
    false,
    0,
    800 * SCALE,
    270 * SCALE,
    1,
    { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 2 },
  );

  assert.equal(grounded, false);
  assertApproxEqual(velocity[2], 100 * SCALE);
});

test("swim-up velocity follows liquid contents", () => {
  assert.equal(
    physics.quakePlayerSwimVelocityForContents(hazards.QUAKE_CONTENTS_WATER),
    100 * SCALE,
  );
  assert.equal(
    physics.quakePlayerSwimVelocityForContents(hazards.QUAKE_CONTENTS_SLIME),
    80 * SCALE,
  );
  assert.equal(
    physics.quakePlayerSwimVelocityForContents(hazards.QUAKE_CONTENTS_LAVA),
    50 * SCALE,
  );
});

test("SV_WaterMove applies Quake 1.06 60 u/s idle sink scaled by 0.7 instead of dry-land gravity", () => {
  const velocity = [0, 0, 0];
  physics.updateQuakePlayerPhysics(
    velocity,
    MOVE_COMMAND_IDLE,
    false,
    0.1,
    800 * SCALE,
    270 * SCALE,
    1,
    { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 3 },
  );

  // wishvel.z = -60, wishspeed = 42, addspeed = 42, accelspeed = min(42, 10 * 42 * 0.1) = 42
  assertApproxEqual(velocity[2], -42 * SCALE);
});

test("SV_WaterMove accelerates 3D along camera pitch and reaches 0.7 * maxspeed horizontally", () => {
  // Looking up 30 degrees (Quake pitch = -30, rotX = 120): swims +Z.
  const climbVel = [0, 0, 0];
  physics.updateQuakePlayerPhysics(
    climbVel,
    { forwardMove: 200 * SCALE, sideMove: 0, jump: false, pitchDegrees: -30, yawDegrees: 180 },
    true,
    0.05,
    800 * SCALE,
    270 * SCALE,
    1,
    { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 3 },
  );
  assert.ok(climbVel[0] > 0, "pitch -30 forward should move +X at yaw 180");
  assert.ok(climbVel[2] > 0, "pitch -30 (looking up) should swim upward (+Z)");

  // Looking down 30 degrees (Quake pitch = +30, rotX = 60): swims -Z.
  const diveVel = [0, 0, 0];
  physics.updateQuakePlayerPhysics(
    diveVel,
    { forwardMove: 200 * SCALE, sideMove: 0, jump: false, pitchDegrees: 30, yawDegrees: 180 },
    false,
    0.05,
    800 * SCALE,
    270 * SCALE,
    1,
    { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 3 },
  );
  assert.ok(diveVel[2] < 0, "pitch +30 (looking down) should swim downward (-Z)");

  // Sustained level forward swim exceeds the 30 u/s air-accel cap and approaches 0.7 * 320 = 224 u/s.
  const horizVel = [0, 0, 0];
  for (let i = 0; i < 40; i++) {
    physics.updateQuakePlayerPhysics(
      horizVel,
      { forwardMove: 400 * SCALE, sideMove: 0, jump: false, pitchDegrees: 0, yawDegrees: 180 },
      false,
      0.05,
      800 * SCALE,
      270 * SCALE,
      1,
      { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 2 },
    );
  }
  assert.ok(horizVel[0] > 180 * SCALE && horizVel[0] <= 224 * SCALE + 1e-6, `expected ~224 u/s, got ${horizVel[0] / SCALE}`);
});

test("SV_WaterMove applies water friction to submerged velocity", () => {
  const velocity = [100 * SCALE, 0, 0];
  physics.updateQuakePlayerPhysics(
    velocity,
    { forwardMove: 0, sideMove: 0, jump: true, pitchDegrees: 0, yawDegrees: 270 },
    false,
    0.05,
    800 * SCALE,
    270 * SCALE,
    1,
    { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 2 },
  );

  // dt * sv_friction (4) * speed = 0.2 * 100 -> 80 u/s horizontal, jump sets vz = 100 u/s.
  assertApproxEqual(velocity[0], 80 * SCALE);
  assertApproxEqual(velocity[2], 100 * SCALE);
});

test("feet-only water still applies normal gravity before liquid damping", () => {
  const velocity = [0, 0, 0];
  physics.updateQuakePlayerPhysics(
    velocity,
    MOVE_COMMAND_IDLE,
    false,
    0.25,
    800 * SCALE,
    270 * SCALE,
    1,
    { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 1 },
  );

  assertApproxEqual(velocity[2], -160 * SCALE);
});

test("SV_CheckWater Probe 3 samples eye height (footZ + 46 qu) instead of top of head (footZ + 56 qu)", () => {
  const footZ = 0;
  const origin = [0, 0, footZ + EYE_HEIGHT];
  // Water surface at footZ + 50 qu: 4 qu above eyes (46 qu), 6 qu below top of head (56 qu).
  const waterTopZ = footZ + 50 * SCALE;
  const contentsAt = (pt) => (pt[2] <= waterTopZ ? hazards.QUAKE_CONTENTS_WATER : -1);

  const state = hazards.quakePlayerWaterState(contentsAt, origin, EYE_HEIGHT);
  assert.equal(state.waterLevel, 3, "eyes submerged at footZ + 50 qu must report waterLevel 3");
  assert.equal(state.contents, hazards.QUAKE_CONTENTS_WATER);

  // Water surface at footZ + 44 qu: 2 qu below eyes (46 qu) -> waterLevel 2.
  const lowerTopZ = footZ + 44 * SCALE;
  const lowerState = hazards.quakePlayerWaterState(
    (pt) => (pt[2] <= lowerTopZ ? hazards.QUAKE_CONTENTS_WATER : -1),
    origin,
    EYE_HEIGHT,
  );
  assert.equal(lowerState.waterLevel, 2, "water below eyes must stay waterLevel 2");
});

test("Quake 1.06 drowning state machine waits 12s, escalates 4..14->10 every 1s, and respects pause and radsuit", () => {
  let state = hazards.createQuakePlayerDrownState(0);

  // At 12,000 ms (exact boundary), still holding breath; schedules next check at 12,001 ms.
  let step = hazards.stepQuakePlayerDrownState(state, { now: 12_000, waterLevel: 3 });
  assert.equal(step.damage, 0);
  assert.equal(step.nextCheckAt, 12_001);
  state = step.state;

  // Pause for 5,000 ms shifts deadline to 17,000 ms.
  state = hazards.shiftQuakePlayerDrownState(state, 5_000);
  step = hazards.stepQuakePlayerDrownState(state, { now: 16_999, waterLevel: 3 });
  assert.equal(step.damage, 0);

  // Escalating QuakeC sequence: 4, 6, 8, 10, 12, 14, 10, 12.
  const expected = [4, 6, 8, 10, 12, 14, 10, 12];
  let now = 17_001;
  for (const dmg of expected) {
    step = hazards.stepQuakePlayerDrownState(state, { now, waterLevel: 3 });
    assert.equal(step.damage, dmg, `drown damage at now=${now}`);
    state = step.state;
    now = step.nextCheckAt;
  }

  // Radsuit or surfacing resets air and damage.
  step = hazards.stepQuakePlayerDrownState(state, { now, waterLevel: 3, radsuitActive: true });
  assert.equal(step.damage, 0);
  assert.equal(step.nextCheckAt, null);
  assert.equal(step.state.airFinishedAt, now + hazards.QUAKE_DROWN_AIR_MS);
  assert.equal(step.state.drownDamage, hazards.QUAKE_DROWN_INITIAL_DAMAGE);
});

test("holding jump while pitching upward preserves faster pitched climb velocity", () => {
  const velocity = [0, 0, 0];
  for (let i = 0; i < 120; i++) {
    physics.updateQuakePlayerPhysics(
      velocity,
      { forwardMove: 400 * SCALE, sideMove: 0, jump: true, pitchDegrees: -60, yawDegrees: 180 },
      false,
      1 / 60,
      800 * SCALE,
      270 * SCALE,
      1,
      { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 3 },
    );
  }
  assert.ok(
    velocity[2] / SCALE > 190,
    `expected W + Space at -60 pitch to preserve climb speed > 190 u/s, got ${(velocity[2] / SCALE).toFixed(1)}`,
  );
});

test("drowning lifecycle isolates drown ticks from point/slime hazards, pause, death, timer churn, radsuit expiry, and underwater restore", () => {
  const env = createFakeClockEnv();
  try {
    // 1) Point hazard at 11.5s does not drop first 4-dmg drown tick at 12.001s.
    {
      env.setNow(0);
      const h = createSubmergedHarness(env, hazards.QUAKE_CONTENTS_WATER);
      env.setNow(11_500);
      h.setPointHazard({ amount: 5, kind: "fireball" });
      h.sceneMount.syncHazards(h.player.currentOrigin());
      h.setPointHazard(null);
      env.fireTimersUpTo(15_500);
      assert.deepEqual(
        h.damageLog.slice(1).map((d) => d.amount),
        [4, 6, 8, 10],
        "fireball nextDamageAt must not drop drown ticks",
      );
      h.sceneMount.disposeCurrentScene();
      assert.equal(env.activeTimers().length, 0);
    }

    // 2) Deep slime (waterLevel=3, 12 dmg/s) does not suppress concurrent drowning ticks.
    {
      env.setNow(0);
      const h = createSubmergedHarness(env, hazards.QUAKE_CONTENTS_SLIME);
      h.player.inventory().armor = 200;
      h.player.inventory().armorType = 0.8;
      h.player.inventory().health = 100;
      env.fireTimersUpTo(15_500);
      const after12s = h.damageLog.filter((d) => d.at >= 12_000).map((d) => d.amount);
      assert.ok(after12s.includes(4) && after12s.includes(6) && after12s.includes(8), `expected drown ticks alongside slime, got ${JSON.stringify(after12s)}`);
      assert.ok(after12s.includes(12), `expected slime ticks alongside drown, got ${JSON.stringify(after12s)}`);
      h.sceneMount.disposeCurrentScene();
      assert.equal(env.activeTimers().length, 0);
    }

    // 3) Pause/resume keeps biosuit alive, stops timers, and never mutates drownState while paused or dead.
    {
      env.setNow(0);
      const h = createSubmergedHarness(env, hazards.QUAKE_CONTENTS_WATER);
      env.setNow(11_900);
      h.setPaused(true);
      h.player.pauseHazards();
      assert.equal(env.activeTimers().length, 0, "pauseHazards must cancel active hazard/drown timers");
      env.setNow(13_500);
      h.sceneMount.syncHazards(h.player.currentOrigin());
      env.setNow(15_000);
      h.sceneMount.syncHazards(h.player.currentOrigin());
      env.setNow(16_900);
      h.setPaused(false);
      h.sceneMount.resumeAfterPause(5_000);
      h.sceneMount.syncHazards(h.player.currentOrigin());
      env.fireTimersUpTo(18_500);
      assert.equal(h.damageLog[0]?.amount, 4, "first post-unpause drown hit must remain 4 dmg");
      h.sceneMount.disposeCurrentScene();

      // Active biosuit survives 20s pause and arms drowning automatically when its timer expires while stationary.
      env.setNow(20_000);
      const hSuit = createSubmergedHarness(env, hazards.QUAKE_CONTENTS_WATER);
      hSuit.powerups.startPowerup(
        { index: 1, classname: "item_artifact_envirosuit", properties: {} },
        {
          activationField: "rad_time",
          durationSeconds: 10,
          finishedField: "radsuit_finished",
          itemFlag: 0,
          itemFlagExpression: "",
        },
      );
      hSuit.sceneMount.syncHazards(hSuit.player.currentOrigin());
      env.setNow(22_000);
      hSuit.setPaused(true);
      hSuit.powerups.pauseTimers();
      hSuit.player.pauseHazards();
      env.setNow(42_000);
      hSuit.setPaused(false);
      hSuit.powerups.resumeAfterPause(20_000);
      hSuit.sceneMount.resumeAfterPause(20_000);
      hSuit.sceneMount.syncHazards(hSuit.player.currentOrigin());
      assert.equal(hSuit.powerups.powerupActive("radsuit_finished"), true, "biosuit must survive 20s pause");
      // Suit expires at 50_000 -> drowning starts 12s later at 62_001 without any player input.
      env.fireTimersUpTo(63_500);
      assert.deepEqual(
        hSuit.damageLog.map((d) => d.amount),
        [4, 6],
        "expiring biosuit timer while stationary underwater must arm drowning",
      );
      hSuit.sceneMount.disposeCurrentScene();
    }

    // 4) 60 Hz swimming avoids per-frame setTimeout churn and stationary drowning has 0 extra 1ms boundary wakes.
    {
      env.setNow(0);
      const h = createSubmergedHarness(env, hazards.QUAKE_CONTENTS_WATER);
      env.resetCounts();
      for (let frame = 1; frame <= 900; frame++) {
        env.setNow(frame * (1000 / 60));
        h.sceneMount.syncHazards(h.player.currentOrigin());
      }
      // 3 drown hits in 15s = 3 drownTimer reschedules + 3 damageFlashTimers = 6 total (down from 900).
      assert.ok(
        env.counts().setTimeoutCalls <= 6,
        `expected <= 6 setTimeout calls across 900 swim frames, got ${env.counts().setTimeoutCalls}`,
      );
      h.sceneMount.disposeCurrentScene();

      env.setNow(0);
      const hStat = createSubmergedHarness(env, hazards.QUAKE_CONTENTS_WATER);
      env.resetCounts();
      const wakes = [];
      for (let i = 0; i < 10; i++) {
        const next = env.activeTimers().sort((a, b) => a.at - b.at)[0];
        if (!next || next.at > 16_000) break;
        const fired = env.fireNextTimer();
        wakes.push({ at: fired.at, dmgCount: hStat.damageLog.length });
      }
      // Every drown wake delivers damage immediately (no 1ms retry wakes); only 260ms damageFlashTimers fire in between.
      const shortRetryWakes = wakes.filter((w, idx) => idx > 0 && w.at - wakes[idx - 1].at <= 5);
      assert.equal(shortRetryWakes.length, 0, `expected 0 1ms boundary retry wakes, got ${JSON.stringify(wakes)}`);
      assert.deepEqual(
        hStat.damageLog.map((d) => ({ at: d.at, amount: d.amount })),
        [
          { at: 12_001, amount: 4 },
          { at: 13_002, amount: 6 },
          { at: 14_003, amount: 8 },
          { at: 15_004, amount: 10 },
        ],
      );
      hStat.sceneMount.disposeCurrentScene();
    }

    // 5) Same-map save/load underwater resets stale drownState, arms drowning while idle, and schedules move frame if ungrounded.
    {
      env.setNow(0);
      const h = createSubmergedHarness(env, hazards.QUAKE_CONTENTS_WATER);
      const saved = h.player.snapshotProgress();
      saved.grounded = false;
      env.fireTimersUpTo(16_500);
      assert.ok(h.damageLog.length >= 4);
      h.damageLog.length = 0;

      env.setNow(16_600);
      h.sceneMount.resetDrownState();
      const rafBefore = env.rafCalls();
      h.player.restoreProgress(saved);
      assert.ok(env.rafCalls() > rafBefore, "restoring ungrounded underwater save must schedule move frame");
      h.sceneMount.syncHazards(h.player.currentOrigin());
      assert.ok(env.activeTimers().length >= 1, "reloading underwater save must arm drown timer immediately");

      env.fireTimersUpTo(28_500);
      assert.equal(h.damageLog.length, 0, "fresh 12s air window must apply after reload");
      env.fireTimersUpTo(29_000);
      assert.deepEqual(h.damageLog.map((d) => d.amount), [4], "first drown after reload must be 4 dmg");
      h.sceneMount.disposeCurrentScene();
    }

    // 6) Teleporting via entityActivationFlow re-syncs hazards immediately.
    {
      let syncedOrigin = null;
      const entities = new Map([
        [1, { index: 1, classname: "trigger_teleport", properties: { target: "dest1" } }],
        [2, { index: 2, classname: "info_teleport_destination", origin: { x: 10, y: 20, z: 30 }, angle: 90, properties: { targetname: "dest1" } }],
      ]);
      const flow = entityActivationMod.createQuakeEntityActivationFlow({
        addBodyClasses: () => {},
        audio: { playEvent: () => {}, playSound: () => {} },
        clearAttackInput: () => {},
        currentCollisionWorld: () => null,
        currentGameLogic: () => null,
        entities: () => entities,
        getOrigin: () => [0, 0, 0],
        intermission: { show: () => {}, syncCamera: () => {} },
        loadMap: async () => {},
        mapExists: () => false,
        movers: { activateEntity: () => false, forceDoorsDownAfter: () => {}, get: () => undefined },
        pickups: { syncCollision: () => {} },
        player: () => ({
          clearLevelState: () => {},
          currentOrigin: () => [10, 20, 30],
          damage: () => false,
          eyeHeight: () => EYE_HEIGHT,
          push: () => false,
          teleportTo: () => true,
        }),
        pointToPoly: (p) => [p.x, p.y, p.z],
        publishWorldChanged: () => {},
        shootables: { activate: () => {}, destroy: () => {}, has: () => false, triggerBossLightning: () => {} },
        syncCrosshairTarget: () => {},
        syncHazards: (origin) => {
          syncedOrigin = origin;
          return false;
        },
        syncSceneCamera: () => {},
        syncTouchedTriggers: () => [],
        targets: {
          disableEntity: () => {},
          entityIndexesFor: (name) => (name === "dest1" ? [2] : []),
          fire: () => {},
          isDisabled: () => false,
          useTargets: () => {},
        },
        text: {
          centerPrint: () => {},
          clearCenterPrint: () => {},
          hasUseTargetsMessageText: () => false,
          setCenterPrint: () => {},
          showDirectCenterPrintMessageText: () => false,
        },
        transitionSerialIncrement: () => {},
        triggers: { activateCounterEntity: () => {}, activateTeleporterEntity: () => {}, setActive: () => {} },
        viewmodel: { clearFireAnimation: () => {}, syncTransform: () => {} },
        world: { syncVisibility: () => {} },
      });
      assert.equal(flow.activateTeleport(entities.get(1)), true);
      assert.deepEqual(syncedOrigin, [10, 20, 30], "teleportPlayer must re-sync hazards at destination");
    }
  } finally {
    env.restore();
  }
});

function createFakeClockEnv() {
  let nowMs = 0;
  let nextTimerId = 1;
  let setTimeoutCalls = 0;
  let clearTimeoutCalls = 0;
  let rafCount = 0;
  const timers = new Map();
  const origPerformanceNow = performance.now.bind(performance);
  const origWindow = globalThis.window;

  globalThis.performance.now = () => nowMs;
  globalThis.window = {
    setTimeout(fn, delay = 0) {
      setTimeoutCalls += 1;
      const id = nextTimerId++;
      timers.set(id, { at: nowMs + Math.max(0, delay), fn });
      return id;
    },
    clearTimeout(id) {
      clearTimeoutCalls += 1;
      timers.delete(id);
    },
    requestAnimationFrame() {
      rafCount += 1;
      return rafCount;
    },
    cancelAnimationFrame() {},
  };

  return {
    now: () => nowMs,
    setNow: (t) => { nowMs = t; },
    activeTimers: () => [...timers.entries()].map(([id, t]) => ({ id, at: t.at })),
    counts: () => ({ setTimeoutCalls, clearTimeoutCalls }),
    rafCalls: () => rafCount,
    resetCounts: () => { setTimeoutCalls = 0; clearTimeoutCalls = 0; },
    fireNextTimer: () => {
      let bestId = null;
      let bestAt = Infinity;
      for (const [id, t] of timers.entries()) {
        if (t.at < bestAt) {
          bestAt = t.at;
          bestId = id;
        }
      }
      if (bestId === null) return null;
      const entry = timers.get(bestId);
      timers.delete(bestId);
      nowMs = Math.max(nowMs, entry.at);
      entry.fn();
      return { id: bestId, at: nowMs };
    },
    fireTimersUpTo: (limitMs) => {
      for (let steps = 0; steps < 200; steps++) {
        let bestId = null;
        let bestAt = Infinity;
        for (const [id, t] of timers.entries()) {
          if (t.at <= limitMs && t.at < bestAt) {
            bestAt = t.at;
            bestId = id;
          }
        }
        if (bestId === null) break;
        const entry = timers.get(bestId);
        timers.delete(bestId);
        nowMs = Math.max(nowMs, entry.at);
        entry.fn();
      }
      nowMs = Math.max(nowMs, limitMs);
    },
    restore: () => {
      globalThis.performance.now = origPerformanceNow;
      globalThis.window = origWindow;
    },
  };
}

function createSubmergedHarness(env, liquidContents) {
  let origin = [0, 0, EYE_HEIGHT];
  let paused = false;
  let pointHazard = null;
  const damageLog = [];
  let sceneMount = null;

  const collisionWorld = {
    contentsAt: () => liquidContents,
    floorAt: () => 0,
    touchingTriggers: () => [],
  };

  const player = playerMod.createQuakePlayerController({
    activateSolidTouch: () => {},
    canUseGameplayInput: () => !paused,
    canTakeDamage: () => true,
    controls: {
      getOrigin: () => [...origin],
      setOrigin: (next) => { origin = [...next]; },
      update: () => {},
      unlock: () => {},
    },
    getPitch: () => 0,
    getYaw: () => 0,
    getCollisionWorld: () => collisionWorld,
    getCurrentScene: () => null,
    gravity: 800 * SCALE,
    isGameplayPaused: () => paused,
    jumpVelocity: 270 * SCALE,
    onDamageFlash: (active, fb) => {
      if (active && fb) damageLog.push({ at: env.now(), amount: fb.amount, healthAfter: player.inventory().health });
    },
    onDeath: () => ({ soundPlayed: false }),
    onHazardState: () => {},
    onInventoryChanged: () => {},
    onRespawn: () => {},
    pointToPoly: (p) => [p.x, p.y, p.z],
    resolveShootablesCollision: (r) => r,
    syncCamera: () => {},
    syncCrosshairTarget: () => {},
    syncHazards: (o, t) => sceneMount.syncHazards(o ?? player.currentOrigin(), t),
    syncPickups: () => {},
    syncTouchedTriggers: () => [],
    syncViewmodel: () => {},
    syncWorldVisibility: () => {},
    transitionSerial: () => 0,
  });

  const powerups = powerupFlowMod.createQuakePowerupFlow({
    getInventory: () => player.inventory(),
    hasCurrentScene: () => true,
    isDisposed: () => false,
    isPaused: () => paused,
    isPlayerDead: () => player.isDead(),
    onPowerupExpired: (finishedField, reason) => {
      if (reason === "timer" && finishedField === "radsuit_finished" && !paused && !player.isDead()) {
        sceneMount.resetDrownState();
        sceneMount.syncHazards(player.currentOrigin());
      }
    },
    syncHud: () => {},
    trace: () => {},
  });

  sceneMount = sceneMountMod.createQuakeSceneMountFlow({
    audio: { syncAmbientEntities: () => {} },
    damageableBrushes: { clear: () => {}, setup: () => {} },
    host: { style: { removeProperty: () => {} } },
    movers: { clear: () => {}, setup: () => {}, touchingDoorTriggerFields: () => [] },
    pickups: { clear: () => {}, spawn: () => {}, syncCollision: () => {} },
    player,
    pointHazards: { clear: () => {}, setup: () => {}, hazardAt: () => pointHazard },
    shootables: { clear: () => {}, spawn: () => {}, syncVisibility: () => {}, setupMonsterJumpTriggers: () => {} },
    state: {
      setCollisionWorld: () => {},
      setCurrentScene: () => {},
      setEntityIndex: () => {},
      setModelPivot: () => {},
      setTransitionSerial: () => {},
    },
    targets: { clear: () => {}, isDisabled: () => false, setup: () => {} },
    triggers: { clear: () => {}, resetActive: () => {}, setup: () => {}, sync: () => [] },
    viewmodel: { remove: () => {}, syncTransform: () => {} },
    weapons: { reset: () => {} },
    world: { clear: () => {}, mount: () => {}, syncVisibility: () => {}, schedulePresentationResync: () => {} },
    afterMountScene: () => {},
    beforeDisposeScene: () => {},
    clearPlayerDeath: () => {},
    clearPostControllerState: () => {},
    clearPreControllerState: () => {},
    currentModelLibrary: () => null,
    currentProgramMetadata: () => null,
    playerForward: () => [1, 0, 0],
    powerupActive: (field) => powerups.powerupActive(field),
    setCamera: (sp) => player.spawn(sp),
    syncCrosshairTarget: () => {},
    trace: () => {},
    transitionSerial: () => 0,
    focusCurrentMenu: () => {},
  });

  // Mount minimal collision world through sceneMount so currentCollisionWorld is populated.
  const stubScene = {
    label: "water-test",
    collision: {
      leaves: [{ contents: liquidContents }],
      nodes: [{ plane: 0, children: [-1, -1] }],
      pivot: { x: 0, y: 0, z: 0 },
      runtime: {
        brushes: [{ headNode: -1, baseOffset: [0, 0, 0], solid: false }],
        groundGrid: {
          cellSize: 16,
          height: 1,
          nullSample: -32768,
          origin: [0, 0],
          samples: "AAA=",
          width: 1,
          zScale: 1,
        },
        hullMinsZ: constants.QUAKE_PLAYER_MINS_Z,
        planes: [{ normal: [0, 0, 1], dist: 0 }],
        pointHeadNode: 0,
        solidBrushIndexes: [],
        triggerBrushIndexes: [],
      },
    },
    entities: [],
    entityManifest: {
      runtime: {
        ambientEntityIndexes: [],
        damageableBrushEntityIndexes: [],
        fireballEmitterEntityIndexes: [],
        moverEntityIndexes: [],
        moverSupportEntityIndexes: [],
        pickupEntityIndexes: [],
        shootableEntityIndexes: [],
      },
    },
    models: [],
    spawn: { origin: [0, 0, EYE_HEIGHT], groundZ: 0, eyeHeight: EYE_HEIGHT, yaw: 0 },
  };
  sceneMount.mountScene(stubScene);

  return {
    damageLog,
    player,
    powerups,
    sceneMount,
    setPaused: (v) => { paused = v; },
    setPointHazard: (h) => { pointHazard = h; },
  };
}

function assertApproxEqual(actual, expected) {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `expected ${actual} to approximately equal ${expected}`,
  );
}

test("SV_CheckWaterJump detects climbable waist-high walls and SV_WaterJump arcs out cleanly", () => {
  const origin = [0, 0, EYE_HEIGHT];
  // Yaw 180 faces +X (forwardX = +1, forwardY = 0).
  const climbable = physics.checkQuakePlayerWaterJump({
    contentsAt: (pt) => (pt[2] < 48 * SCALE && pt[0] > 16 * SCALE ? hazards.QUAKE_CONTENTS_SOLID : -1),
    eyeHeight: EYE_HEIGHT,
    origin,
    traceUse: (start, end) => (
      start[2] < 48 * SCALE && end[0] > 16 * SCALE
        ? { fraction: 0.6, planeNormal: [-1, 0, 0] }
        : null
    ),
    yawDegrees: 180,
  });
  assert.ok(climbable, "waist wall with open air above must trigger waterjump");
  assertApproxEqual(climbable.moveDirX, 50 * SCALE);
  assertApproxEqual(climbable.moveDirY, 0);
  assert.equal(climbable.remainingSeconds, 2);

  // Wall taller than head (blocked at footZ + 56 qu) must NOT trigger waterjump.
  const tooTall = physics.checkQuakePlayerWaterJump({
    contentsAt: (pt) => (pt[0] > 16 * SCALE ? hazards.QUAKE_CONTENTS_SOLID : -1),
    eyeHeight: EYE_HEIGHT,
    origin,
    traceUse: () => ({ fraction: 0.5, planeNormal: [-1, 0, 0] }),
    yawDegrees: 180,
  });
  assert.equal(tooTall, null, "tall wall blocking head must not trigger waterjump");

  // Walkable underwater ramp (|nz| >= 0.52) must NOT trigger waterjump.
  const rampHit = physics.checkQuakePlayerWaterJump({
    contentsAt: () => -1,
    eyeHeight: EYE_HEIGHT,
    origin,
    traceUse: (start) => (start[2] < 48 * SCALE ? { fraction: 0.5, planeNormal: [-0.8, 0, 0.6] } : null),
    yawDegrees: 180,
  });
  assert.equal(rampHit, null, "walkable ramp (normal.z >= 0.52) must not trigger waterjump");

  // Oblique wall normal: head clearance must be checked along -planeNormal (push dir), not forward.
  const obliqueTallWall = physics.checkQuakePlayerWaterJump({
    contentsAt: (pt) => (pt[1] > 16 * SCALE ? hazards.QUAKE_CONTENTS_SOLID : -1),
    eyeHeight: EYE_HEIGHT,
    origin,
    traceUse: (start, end) => (
      start[2] < 48 * SCALE
        ? { fraction: 0.5, planeNormal: [0, -1, 0] }
        : (end[1] > 16 * SCALE ? { fraction: 0.5, planeNormal: [0, -1, 0] } : null)
    ),
    yawDegrees: 180,
  });
  assert.equal(obliqueTallWall, null, "head probe must follow -planeNormal push direction");

  // SV_WaterJump skips gravity while waterLevel > 0, pushes movedir on waterLevel === 0 clear tick, and cancels on S.
  const vel = [climbable.moveDirX, climbable.moveDirY, physics.QUAKE_PMOVE_WATERJUMP_VELOCITY];
  const grounded1 = physics.updateQuakePlayerPhysics(
    vel,
    { forwardMove: 400 * SCALE, sideMove: 0, jump: false, pitchDegrees: 0, yawDegrees: 180 },
    false,
    0.1,
    800 * SCALE,
    270 * SCALE,
    1,
    { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 2 },
    climbable,
  );
  assert.equal(grounded1, false);
  assertApproxEqual(vel[0], 50 * SCALE);
  assertApproxEqual(vel[2], 225 * SCALE);
  assertApproxEqual(climbable.remainingSeconds, 1.9);

  // Clearing waterline (waterLevel === 0) still writes moveDirX/Y on that transition frame and applies gravity.
  vel[0] = 0;
  vel[1] = 0;
  physics.updateQuakePlayerPhysics(
    vel,
    MOVE_COMMAND_IDLE,
    false,
    0.1,
    800 * SCALE,
    270 * SCALE,
    1,
    { contents: null, waterLevel: 0 },
    climbable,
  );
  assert.equal(climbable.remainingSeconds, 0, "waterjump must clear once waterLevel reaches 0");
  assertApproxEqual(vel[0], 50 * SCALE);
  assertApproxEqual(vel[2], (225 - 80) * SCALE);

  // Pressing backward (S) immediately cancels waterjump so player is never locked out.
  const backCancel = { moveDirX: 50 * SCALE, moveDirY: 0, remainingSeconds: 2 };
  physics.updateQuakePlayerPhysics(
    [50 * SCALE, 0, 225 * SCALE],
    { forwardMove: -200 * SCALE, sideMove: 0, jump: false, pitchDegrees: 0, yawDegrees: 180 },
    false,
    0.05,
    800 * SCALE,
    270 * SCALE,
    1,
    { contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 2 },
    backCancel,
  );
  assert.equal(backCancel.remainingSeconds, 0, "pressing S must cancel waterjump immediately");
});

test("underwater tint, surface gasp thresholds, drown/pain routing, and h2odeath follow Quake 1.06", () => {
  // v_cshift tint only activates at waterLevel === 3.
  assert.equal(hazards.quakeWaterTintForState({ contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 2 }), null);
  assert.equal(hazards.quakeWaterTintForState({ contents: hazards.QUAKE_CONTENTS_WATER, waterLevel: 3 }), "water");
  assert.equal(hazards.quakeWaterTintForState({ contents: hazards.QUAKE_CONTENTS_SLIME, waterLevel: 3 }), "slime");
  assert.equal(hazards.quakeWaterTintForState({ contents: hazards.QUAKE_CONTENTS_LAVA, waterLevel: 3 }), "lava");

  // Surface gasp thresholds: <=3s silent, 3..12s light (gasp1), >12s heavy (gasp2).
  const drown0 = hazards.createQuakePlayerDrownState(0);
  assert.equal(hazards.quakePlayerSurfaceGaspKind(drown0, 2_500), null);
  assert.equal(hazards.quakePlayerSurfaceGaspKind(drown0, 3_000), null);
  assert.equal(hazards.quakePlayerSurfaceGaspKind(drown0, 4_000), "light");
  assert.equal(hazards.quakePlayerSurfaceGaspKind(drown0, 12_000), "light");
  assert.equal(hazards.quakePlayerSurfaceGaspKind(drown0, 12_001), "heavy");

  // HUD flow sets data-liquid + active class, routes drown pain separately, and skips pain sound on lethal hits.
  const classes = new Set();
  const attrs = new Map();
  const overlayEl = {
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (name) => classes.has(name),
    },
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
  let painCalls = 0;
  let drownPainCalls = 0;
  const env = createFakeClockEnv();
  try {
    const hudFlow = hudFlowMod.createQuakeHudFlow({
      bonusOverlay: null,
      classicHud: null,
      damageOverlay: null,
      hudElements: { root: null, armor: null, health: null, healthDamage: null, ammo: null },
      inventory: () => ({ health: 100, armor: 0, armorType: 0, itemFlags: 0, activeWeapon: "shotgun", weapons: new Set(["shotgun"]), shells: 25, nails: 0, rockets: 0, cells: 0, keys: new Set(), powerups: {} }),
      isPlayerDead: () => false,
      playDamageViewFeedback: () => {},
      playDrownPainSound: () => { drownPainCalls += 1; },
      playPainSound: () => { painCalls += 1; },
      syncActiveWeaponViewModel: () => {},
      trace: () => {},
      waterOverlay: overlayEl,
    });
    hudFlow.setWaterTint("slime");
    assert.equal(attrs.get("data-liquid"), "slime");
    assert.equal(classes.has("quake-water-overlay-active"), true);
    hudFlow.setWaterTint(null);
    assert.equal(classes.has("quake-water-overlay-active"), false);
    assert.equal(attrs.get("data-liquid"), "slime", "data-liquid persists during 90ms opacity fade-out");
    hudFlow.setWaterTint("water");
    assert.equal(attrs.get("data-liquid"), "water");
    assert.equal(classes.has("quake-water-overlay-active"), true);
    hudFlow.onDamageFlash(true, { amount: 4, kind: "drown" });
    assert.equal(drownPainCalls, 1);
    assert.equal(painCalls, 0);
    hudFlow.onDamageFlash(true, { amount: 12, kind: "slime" });
    assert.equal(painCalls, 1);
    hudFlow.onDamageFlash(true, { amount: 100, kind: "drown", lethal: true });
    assert.equal(drownPainCalls, 1, "lethal drown must not overlap drown pain with h2odeath");
    hudFlow.dispose();
    assert.equal(classes.size, 0, "hudFlow.dispose must clear underwater tint");
    assert.equal(attrs.has("data-liquid"), false);

    // Non-gibbed underwater death plays player/h2odeath.wav without drawing DeathSound random; gib still gibs.
    const deathEvents = [];
    const subPlayer = playerMod.createQuakePlayerController({
      activateSolidTouch: () => {},
      canUseGameplayInput: () => true,
      canTakeDamage: () => true,
      controls: { getOrigin: () => [0, 0, EYE_HEIGHT], setOrigin: () => {}, update: () => {}, unlock: () => {} },
      getPitch: () => 0,
      getYaw: () => 0,
      getCollisionWorld: () => ({
        contentsAt: () => hazards.QUAKE_CONTENTS_WATER,
        floorAt: () => 0,
        resolve: (o) => ({ origin: o, groundZ: 0, grounded: false }),
      }),
      getCurrentScene: () => null,
      gravity: 800 * SCALE,
      jumpVelocity: 270 * SCALE,
      onDamageFlash: () => {},
      onDeath: (details) => { deathEvents.push(details); return { soundPlayed: true }; },
      onHazardState: () => {},
      onInventoryChanged: () => {},
      onRespawn: () => {},
      pointToPoly: (p) => [p.x, p.y, p.z],
      resolveShootablesCollision: (r) => r,
      syncCamera: () => {},
      syncCrosshairTarget: () => {},
      syncHazards: () => false,
      syncPickups: () => {},
      syncTouchedTriggers: () => [],
      syncViewmodel: () => {},
      syncWorldVisibility: () => {},
      transitionSerial: () => 0,
      quakecRandom: () => 0.1,
    });
    subPlayer.damage(100, { kind: "drown" });
    assert.equal(deathEvents.length, 1);
    assert.equal(deathEvents[0].soundPath, playerMod.QUAKE_PLAYER_WATER_DEATH_SOUND_PATH);
    assert.equal(deathEvents[0].soundRandom, null, "waterlevel 3 death must not consume DeathSound random");

    // Verify all 7 new sound events resolve against a manifest containing the prepared WAVs.
    const soundController = audioMod.createQuakeSoundController();
    soundController.setManifest({
      version: 1,
      sounds: {
        "player/inh2o.wav": "/q/s/inh2o.wav",
        "player/slimbrn2.wav": "/q/s/slimbrn2.wav",
        "player/inlava.wav": "/q/s/inlava.wav",
        "misc/outwater.wav": "/q/s/outwater.wav",
        "player/gasp1.wav": "/q/s/gasp1.wav",
        "player/gasp2.wav": "/q/s/gasp2.wav",
        "player/drown1.wav": "/q/s/drown1.wav",
        "player/h2ojump.wav": "/q/s/h2ojump.wav",
      },
    });
    const playedUrls = [];
    const origAudio = globalThis.Audio;
    globalThis.Audio = class {
      constructor(url) { this.url = url; this.volume = 1; }
      play() { playedUrls.push(this.url); return Promise.resolve(); }
    };
    try {
      soundController.unlock();
      soundController.setMuted(false);
      for (const evt of ["waterEnter", "slimeEnter", "lavaEnter", "waterExit", "waterGaspLight", "waterGaspHeavy", "drownPain", "waterJump"]) {
        assert.equal(soundController.playEvent(evt), true, `sound event ${evt} must play`);
      }
      assert.equal(playedUrls.length, 8);
    } finally {
      globalThis.Audio = origAudio;
      soundController.dispose();
    }

    // 60 Hz waterline bobbing throttles splash audio (350ms cooldown), and idle-above-water dive starts fresh 12s air.
    {
      const splashEvents = [];
      let origin = [0, 0, 200 * SCALE];
      const player = playerMod.createQuakePlayerController({
        activateSolidTouch: () => {},
        canUseGameplayInput: () => true,
        canTakeDamage: () => true,
        controls: { getOrigin: () => [...origin], setOrigin: (n) => { origin = [...n]; }, update: () => {}, unlock: () => {} },
        getPitch: () => 0,
        getYaw: () => 0,
        getCollisionWorld: () => null,
        getCurrentScene: () => null,
        gravity: 800 * SCALE,
        jumpVelocity: 270 * SCALE,
        onDamageFlash: () => {},
        onDeath: () => ({ soundPlayed: false }),
        onHazardState: () => {},
        onInventoryChanged: () => {},
        onRespawn: () => {},
        pointToPoly: (p) => [p.x, p.y, p.z],
        resolveShootablesCollision: (r) => r,
        syncCamera: () => {},
        syncCrosshairTarget: () => {},
        syncHazards: () => false,
        syncPickups: () => {},
        syncTouchedTriggers: () => [],
        syncViewmodel: () => {},
        syncWorldVisibility: () => {},
        transitionSerial: () => 0,
      });
      const sm = sceneMountMod.createQuakeSceneMountFlow({
        audio: {
          syncAmbientEntities: () => {},
          playEvent: (evt) => { splashEvents.push({ at: env.now(), evt }); return true; },
        },
        damageableBrushes: { clear: () => {}, setup: () => {} },
        host: { style: { removeProperty: () => {} } },
        movers: { clear: () => {}, setup: () => {}, touchingDoorTriggerFields: () => [] },
        pickups: { clear: () => {}, spawn: () => {}, syncCollision: () => {} },
        player,
        pointHazards: { clear: () => {}, setup: () => {}, hazardAt: () => null },
        shootables: { clear: () => {}, spawn: () => {}, syncVisibility: () => {}, setupMonsterJumpTriggers: () => {} },
        state: {
          setCollisionWorld: () => {},
          setCurrentScene: () => {},
          setEntityIndex: () => {},
          setModelPivot: () => {},
          setTransitionSerial: () => {},
        },
        targets: { clear: () => {}, isDisabled: () => false, setup: () => {} },
        triggers: { clear: () => {}, resetActive: () => {}, setup: () => {}, sync: () => [] },
        viewmodel: { remove: () => {}, syncTransform: () => {} },
        weapons: { reset: () => {} },
        world: { clear: () => {}, mount: () => {}, syncVisibility: () => {}, schedulePresentationResync: () => {} },
        afterMountScene: () => {},
        beforeDisposeScene: () => {},
        clearPlayerDeath: () => {},
        clearPostControllerState: () => {},
        clearPreControllerState: () => {},
        currentModelLibrary: () => null,
        currentProgramMetadata: () => null,
        playerForward: () => [1, 0, 0],
        powerupActive: () => false,
        setCamera: (sp) => player.spawn(sp),
        syncCrosshairTarget: () => {},
        trace: () => {},
        transitionSerial: () => 0,
        focusCurrentMenu: () => {},
      });
      // Plane at z = 0: below z = 0 is water (-3), above z = 0 is empty (-1).
      env.setNow(0);
      sm.mountScene({
        label: "bob-test",
        collision: {
          leaves: [{ contents: -1 }, { contents: hazards.QUAKE_CONTENTS_WATER }],
          nodes: [{ plane: 0, children: [-1, -2] }],
          pivot: { x: 0, y: 0, z: 0 },
          runtime: {
            brushes: [{ headNode: -1, baseOffset: [0, 0, 0], solid: false }],
            groundGrid: { cellSize: 16, height: 1, nullSample: -32768, origin: [0, 0], samples: "AAA=", width: 1, zScale: 1 },
            hullMinsZ: constants.QUAKE_PLAYER_MINS_Z,
            planes: [{ normal: [0, 0, 1], dist: 0 }],
            pointHeadNode: 0,
            solidBrushIndexes: [],
            triggerBrushIndexes: [],
          },
        },
        entities: [],
        entityManifest: {
          runtime: {
            ambientEntityIndexes: [],
            damageableBrushEntityIndexes: [],
            fireballEmitterEntityIndexes: [],
            moverEntityIndexes: [],
            moverSupportEntityIndexes: [],
            pickupEntityIndexes: [],
            shootableEntityIndexes: [],
          },
        },
        models: [],
        spawn: { origin: [0, 0, 200 * SCALE], groundZ: 200 * SCALE - EYE_HEIGHT, eyeHeight: EYE_HEIGHT, yaw: 0 },
      });
      // Stand idle above water for 15s, then dive to WL3 -> must NOT take immediate drown damage or gasp on quick surface.
      env.setNow(15_000);
      sm.syncHazards([0, 0, -20 * SCALE]);
      assert.equal(player.inventory().health, 100, "diving after 15s idle above water must start fresh 12s breath");
      env.setNow(15_200);
      sm.syncHazards([0, 0, 200 * SCALE]);
      assert.equal(splashEvents.some((e) => e.evt.startsWith("waterGasp")), false, "brief 0.2s dive must not gasp");

      // Bob across WL 0 <-> 1 at 60 Hz for 1 second -> throttled to <= 4 splashes instead of 60.
      splashEvents.length = 0;
      for (let f = 1; f <= 60; f++) {
        env.setNow(20_000 + f * (1000 / 60));
        sm.syncHazards([0, 0, f % 2 === 0 ? EYE_HEIGHT + 10 * SCALE : EYE_HEIGHT - 10 * SCALE]);
      }
      assert.ok(splashEvents.length <= 4, `60 Hz waterline bobbing must be throttled (got ${splashEvents.length})`);
      sm.disposeCurrentScene();
    }
  } finally {
    env.restore();
  }
});
