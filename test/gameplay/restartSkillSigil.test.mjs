import assert from "node:assert/strict";
import test from "node:test";

import { importTsModule } from "../importTsModule.mjs";

globalThis.__POLYCSS_VERSION__ ??= "0.0.0-test";

const sceneMountMod = await importTsModule("src/runtime/app/sceneMountFlow.ts");
const levelStatsMod = await importTsModule("src/runtime/app/levelStatsFlow.ts");
const entityActivationMod = await importTsModule("src/runtime/app/entityActivationFlow.ts");
const entitiesMod = await importTsModule("src/runtime/entities.ts");
const pickupsMod = await importTsModule("src/runtime/pickups.ts");
const audioMod = await importTsModule("src/runtime/audio.ts");
const hudMod = await importTsModule("src/runtime/hud.ts");
const saveSessionMod = await importTsModule("src/runtime/app/saveSession.ts");
const sessionMod = await importTsModule("src/runtime/app/session.ts");
const playerLifecycleMod = await importTsModule("src/runtime/app/playerLifecycleFlow.ts");
const moverInteractionMod = await importTsModule("src/runtime/app/moverInteractionFlow.ts");
const moversMod = await importTsModule("src/runtime/movers.ts");

test("sceneMountFlow.respawnScene resets all singleplayer world entities and stats while keeping multiplayer lightweight", () => {
  const events = [];
  let multiplayerActive = false;
  let playerOrigin = [50, 60, 2];

  const sceneMount = sceneMountMod.createQuakeSceneMountFlow({
    audio: { syncAmbientEntities: () => undefined },
    damageableBrushes: {
      clear: () => events.push("damageableBrushes.clear"),
      setup: (indexes) => events.push(`damageableBrushes.setup:${indexes.join(",")}`),
    },
    host: { style: { removeProperty: () => undefined } },
    isMultiplayerActive: () => multiplayerActive,
    movers: {
      clear: () => events.push("movers.clear"),
      setup: () => events.push("movers.setup"),
      touchingDoorTriggerFields: () => [],
    },
    onRespawnScene: () => events.push("onRespawnScene"),
    pickups: {
      clear: () => undefined,
      spawn: (_entities, _lib, origin) => events.push(`pickups.spawn:${origin.join(",")}`),
      syncCollision: () => undefined,
    },
    player: {
      currentOrigin: () => playerOrigin,
      eyeHeight: () => 1.5,
      isDead: () => false,
      isGameplayPaused: () => false,
      pauseHazards: () => undefined,
      resetForSceneDispose: () => undefined,
      resetInventory: () => undefined,
      syncDrownHazard: () => false,
      syncHazard: () => false,
    },
    pointHazards: {
      clear: () => events.push("pointHazards.clear"),
      setup: (indexes) => events.push(`pointHazards.setup:${indexes.join(",")}`),
      hazardAt: () => null,
    },
    shootables: {
      clear: () => undefined,
      spawn: () => events.push("shootables.spawn"),
      syncVisibility: (origin, force) => events.push(`shootables.syncVisibility:${origin.join(",")}:${force}`),
      setupMonsterJumpTriggers: () => events.push("shootables.jumpTriggers"),
    },
    state: {
      setCollisionWorld: () => undefined,
      setCurrentScene: () => undefined,
      setEntityIndex: () => undefined,
      setModelPivot: () => undefined,
      setTransitionSerial: () => undefined,
    },
    targets: {
      clear: () => events.push("targets.clear"),
      isDisabled: () => false,
      setup: () => events.push("targets.setup"),
    },
    triggers: {
      clear: () => events.push("triggers.clear"),
      resetActive: () => events.push("triggers.resetActive"),
      setup: () => undefined,
      sync: () => [],
    },
    viewmodel: { remove: () => undefined, syncTransform: () => undefined },
    weapons: { reset: () => events.push("weapons.reset") },
    world: { clear: () => undefined, mount: () => undefined, syncVisibility: () => undefined, schedulePresentationResync: () => undefined },
    afterMountScene: () => undefined,
    beforeDisposeScene: () => undefined,
    beforeRespawnSetup: () => events.push("beforeRespawnSetup"),
    clearPlayerDeath: () => events.push("clearPlayerDeath"),
    clearPostControllerState: () => undefined,
    clearPreControllerState: () => undefined,
    currentModelLibrary: () => null,
    currentProgramMetadata: () => null,
    playerForward: () => [1, 0, 0],
    powerupActive: () => false,
    setCamera: (spawn) => {
      playerOrigin = [...spawn.origin];
      events.push(`setCamera:${spawn.origin.join(",")}`);
    },
    syncCrosshairTarget: () => undefined,
    trace: () => undefined,
    transitionSerial: () => 0,
    focusCurrentMenu: () => undefined,
  });

  const scene = {
    label: "e1m1",
    collision: { pivot: { x: 0, y: 0, z: 0 } },
    entities: [],
    models: [],
    spawn: { origin: [1, 2, 3], rotX: 90, rotY: 180 },
    entityManifest: {
      runtime: {
        ambientEntityIndexes: [],
        damageableBrushEntityIndexes: [10],
        fireballEmitterEntityIndexes: [11],
        moverEntityIndexes: [12],
        moverSupportEntityIndexes: [],
        pickupEntityIndexes: [],
        shootableEntityIndexes: [],
        targetEntities: {},
      },
    },
  };

  const respawnedSp = sceneMount.respawnScene(scene, [50, 60, 2]);
  assert.equal(respawnedSp, true);
  assert.deepEqual(events, [
    "clearPlayerDeath",
    "beforeRespawnSetup",
    "weapons.reset",
    "damageableBrushes.setup:10",
    "targets.setup",
    "pointHazards.setup:11",
    "triggers.clear",
    "movers.setup",
    "setCamera:1,2,3",
    "shootables.spawn",
    "shootables.jumpTriggers",
    "shootables.syncVisibility:1,2,3:true",
    "pickups.spawn:1,2,3",
    "onRespawnScene",
  ]);

  // Multiplayer keeps lightweight respawn without touching movers, targets, weapons, or camera.
  events.length = 0;
  multiplayerActive = true;
  const respawnedMp = sceneMount.respawnScene(scene, [50, 60, 2]);
  assert.equal(respawnedMp, false);
  assert.deepEqual(events, [
    "clearPlayerDeath",
    "triggers.resetActive",
    "shootables.spawn",
    "shootables.jumpTriggers",
    "pickups.spawn:50,60,2",
  ]);
});

test("singleplayer respawn preserves moverInteractionFlow modelPivot and first-activation door sound", () => {
  const origWindow = globalThis.window;
  const origPerformanceNow = performance.now;
  let fakeNow = 1000;
  performance.now = () => fakeNow;
  const rafCallbacks = [];
  globalThis.window = {
    requestAnimationFrame: (cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    },
    cancelAnimationFrame: () => undefined,
  };
  try {
    const pivot = { x: 480, y: -352, z: 64 };
  const doorEntity = {
    classname: "func_door",
    index: 14,
    modelIndex: 1,
    properties: { angle: "90", speed: "100", sounds: "2" },
  };
  const doorModel = {
    index: 1,
    mins: { x: 500, y: -300, z: 64 },
    maxs: { x: 564, y: -284, z: 192 },
  };
  // Pivoted PolyCSS center of doorModel: X = ((500+564)/2 - 480)*0.02 = 1.04, Y = ((-300-284)/2 - (-352))*0.02 = 1.2, Z = ((64+192)/2 - 64)*0.02 = 1.28
  const pivotedDoorCenter = [1.04, 1.2, 1.28];
  let currentPlayerOrigin = pivotedDoorCenter;
  const playedEvents = [];
  let moverInteractions;
  const movers = moversMod.createQuakeMoversController({
    applyState: (state, movePlayer) => moverInteractions.applyState(state, movePlayer),
    fireTarget: () => undefined,
    groupUnlocked: (state) => moverInteractions.groupUnlocked(state),
    playerBlocks: (state, nextOffset, delta) => moverInteractions.playerBlocks(state, nextOffset, delta),
  });
  moverInteractions = moverInteractionMod.createQuakeMoverInteractionFlow({
    applyButtonLeafVisual: () => undefined,
    audio: {
      playEvent: (event) => {
        playedEvents.push(event);
        return true;
      },
      playSound: () => false,
    },
    compactInlineStyle: () => undefined,
    currentCollisionWorld: () => null,
    currentGroundEntity: () => null,
    doorMessageCooldownMs: 1000,
    getMover: (idx) => movers.get(idx),
    isDebugFlyModeActive: () => false,
    modelLeaves: () => [],
    playerCarryWithMover: () => undefined,
    playerDamage: () => false,
    playerEyeHeight: () => 1.08,
    playerInventory: () => hudMod.createInitialInventory(),
    playerOrigin: () => currentPlayerOrigin,
    requiredDoorText: () => null,
    shootables: {
      activeMonsters: () => [],
      damage: () => false,
      findTargetAtBounds: () => null,
      pushMonsterBlockers: () => ({ blocked: false, damaged: false }),
    },
    showCenterPrint: () => undefined,
    syncCrosshairTarget: () => undefined,
    syncShootablesVisibility: () => undefined,
  });

  const scene = {
    label: "e1m1",
    collision: { pivot },
    entities: [doorEntity],
    models: [doorModel],
    spawn: { origin: [0, 0, 1], rotX: 90, rotY: 270 },
    entityManifest: {
      runtime: {
        ambientEntityIndexes: [],
        damageableBrushEntityIndexes: [],
        fireballEmitterEntityIndexes: [],
        moverEntityIndexes: [14],
        moverSupportEntityIndexes: [],
        pickupEntityIndexes: [],
        shootableEntityIndexes: [],
        targetEntities: {},
      },
    },
  };

  const sceneMount = sceneMountMod.createQuakeSceneMountFlow({
    afterMountScene: () => undefined,
    audio: { syncAmbientEntities: () => undefined },
    beforeDisposeScene: () => undefined,
    beforeRespawnSetup: () => {
      moverInteractions.clear();
    },
    clearPlayerDeath: () => undefined,
    clearPostControllerState: () => undefined,
    clearPreControllerState: () => undefined,
    currentModelLibrary: () => null,
    currentProgramMetadata: () => null,
    damageableBrushes: { clear: () => undefined, setup: () => undefined },
    focusCurrentMenu: () => undefined,
    host: { style: { removeProperty: () => undefined } },
    isMultiplayerActive: () => false,
    movers,
    onRespawnScene: () => undefined,
    pickups: { clear: () => undefined, spawn: () => undefined, syncCollision: () => undefined },
    player: {
      currentOrigin: () => [0, 0, 1],
      eyeHeight: () => 1.5,
      isDead: () => false,
      isGameplayPaused: () => false,
      pauseHazards: () => undefined,
      resetForSceneDispose: () => undefined,
      resetInventory: () => undefined,
      syncDrownHazard: () => false,
      syncHazard: () => false,
    },
    playerForward: () => [1, 0, 0],
    pointHazards: { clear: () => undefined, hazardAt: () => null, setup: () => undefined },
    powerupActive: () => false,
    setCamera: () => undefined,
    shootables: {
      clear: () => undefined,
      setupMonsterJumpTriggers: () => undefined,
      spawn: () => undefined,
      syncVisibility: () => undefined,
    },
    state: {
      setCollisionWorld: () => undefined,
      setCurrentScene: () => undefined,
      setEntityIndex: () => undefined,
      setModelPivot: (nextPivot) => moverInteractions.setModelPivot(nextPivot),
      setTransitionSerial: () => undefined,
    },
    syncCrosshairTarget: () => undefined,
    targets: { clear: () => undefined, isDisabled: () => false, setup: () => undefined },
    trace: () => undefined,
    transitionSerial: () => 0,
    triggers: { clear: () => undefined, resetActive: () => undefined, setup: () => undefined, sync: () => [] },
    viewmodel: { remove: () => undefined, syncTransform: () => undefined },
    weapons: { reset: () => undefined },
    world: { clear: () => undefined, mount: () => undefined, schedulePresentationResync: () => undefined, syncVisibility: () => undefined },
  });

  // Respawn resets moverInteractions BEFORE setupEntityActions so modelPivot and soundModes survive.
  sceneMount.respawnScene(scene, [0, 0, 1]);
  const moverAfter = movers.get(14);
  assert.ok(moverAfter);
  // A player at the pivoted door center must block the door (if modelPivot had been zeroed, bounds shift by ~9.6 units and miss).
  assert.equal(moverInteractions.playerBlocks(moverAfter, [0, 0, 0], [0, 0.1, 0]), true);

  // First door activation after respawn must emit doorMove (not silenced by cleared soundModes).
  currentPlayerOrigin = [0, 0, 1];
  playedEvents.length = 0;
  movers.activateEntity(14);
  const tick1 = rafCallbacks.shift();
  assert.ok(tick1);
  fakeNow += 40;
  tick1(fakeNow);
  assert.deepEqual(playedEvents, ["doorMove"]);
  movers.clear();
  } finally {
    performance.now = origPerformanceNow;
    globalThis.window = origWindow;
  }
});

test("live singleplayer skill filters levelStats totals and propagates through entityActivationFlow", () => {
  const entities = [
    { classname: "monster_army", index: 1, properties: {} }, // all skills
    { classname: "monster_ogre", index: 2, properties: { spawnflags: "256" } }, // NOT_EASY -> spawns on Normal/Hard/Nightmare
    { classname: "monster_shambler", index: 3, properties: { spawnflags: "768" } }, // NOT_EASY | NOT_MEDIUM -> Hard/Nightmare only
    { classname: "monster_dog", index: 4, properties: { spawnflags: "1024" } }, // NOT_HARD -> Easy/Normal only
    { classname: "trigger_secret", index: 5, properties: {} },
    { classname: "trigger_secret", index: 6, properties: { spawnflags: "256" } }, // NOT_EASY
  ];

  assert.deepEqual(levelStatsMod.quakeLevelStatsTotalsForEntities(entities, { skill: 0 }), { monsters: 2, secrets: 1 });
  assert.deepEqual(levelStatsMod.quakeLevelStatsTotalsForEntities(entities, { skill: 1 }), { monsters: 3, secrets: 2 });
  assert.deepEqual(levelStatsMod.quakeLevelStatsTotalsForEntities(entities, { skill: 2 }), { monsters: 3, secrets: 2 });
  assert.deepEqual(levelStatsMod.quakeLevelStatsTotalsForEntities(entities, { skill: 3 }), { monsters: 3, secrets: 2 });

  let sharedSkill = 0;
  const activatedSkills = [];
  const lightningSkills = [];
  const centerPrints = [];

  const flow = entityActivationMod.createQuakeEntityActivationFlow({
    addBodyClasses: () => undefined,
    audio: { playEvent: () => false, playSound: () => false },
    clearAttackInput: () => undefined,
    currentCollisionWorld: () => null,
    currentGameLogic: () => null,
    entities: () => new Map([
      [10, { classname: "monster_boss", index: 10, properties: {} }],
      [11, { classname: "event_lightning", index: 11, properties: {} }],
    ]),
    getOrigin: () => [0, 0, 0],
    getSkill: () => sharedSkill,
    intermission: { show: () => undefined, syncCamera: () => undefined },
    loadMap: async () => true,
    mapExists: () => true,
    movers: { activateEntity: () => false, forceDoorsDownAfter: () => undefined, get: () => null },
    pickups: { syncCollision: () => undefined },
    player: () => ({
      clearLevelState: () => undefined,
      currentOrigin: () => [0, 0, 0],
      damage: () => false,
      eyeHeight: () => 1,
      push: () => false,
      teleportTo: () => false,
    }),
    pointToPoly: (p) => [p.x, p.y, p.z],
    publishWorldChanged: () => undefined,
    setSkill: (next) => { sharedSkill = next; },
    shootables: {
      activate: (_idx, opts) => { activatedSkills.push(opts.skill); return true; },
      destroy: () => false,
      has: () => false,
      triggerBossLightning: (opts) => { lightningSkills.push(opts.skill); return true; },
    },
    syncCrosshairTarget: () => undefined,
    syncSceneCamera: () => undefined,
    syncTouchedTriggers: () => [],
    targets: { disableEntity: () => undefined, entityIndexesFor: () => [], fire: () => undefined, isDisabled: () => false, useTargets: () => false },
    text: {
      centerPrint: (m) => centerPrints.push(m),
      clearCenterPrint: () => undefined,
      hasUseTargetsMessageText: () => false,
      setCenterPrint: () => undefined,
      showDirectCenterPrintMessageText: () => false,
    },
    transitionSerialIncrement: () => undefined,
    triggers: { activateCounterEntity: () => undefined, activateTeleporterEntity: () => false, setActive: () => undefined },
    viewmodel: { clearFireAnimation: () => undefined, syncTransform: () => undefined },
    world: { syncVisibility: () => undefined },
  });

  flow.activateSpecialTrigger({ classname: "trigger_setskill", index: 216, properties: { message: "2" } });
  assert.equal(sharedSkill, 2);
  assert.equal(centerPrints.at(-1), "SKILL 2");
  flow.activateEntity(10);
  flow.activateEntity(11);
  assert.deepEqual(activatedSkills, [2]);
  assert.deepEqual(lightningSkills, [2]);
});

test("item_sigil extracts Quake 1.06 serverflags bit, rune message, runekey sound, and rejects dead players", () => {
  const e1Rune = { classname: "item_sigil", index: 109, properties: { spawnflags: "2049", target: "t4" } };
  const e2Rune = { classname: "item_sigil", index: 110, properties: { spawnflags: "2" } };
  const armor = { classname: "item_armor1", index: 20, properties: {} };

  assert.equal(pickupsMod.quakePickupSigilFlagForEntity(e1Rune), 1);
  assert.equal(pickupsMod.quakePickupSigilFlagForEntity(e2Rune), 2);
  assert.equal(pickupsMod.quakePickupSigilFlagForEntity(armor), 0);
  assert.equal(pickupsMod.quakePickupMessageForEntity(e1Rune, null), "You got the rune!");
  assert.equal(audioMod.quakePickupSoundPath(e1Rune, null), "misc/runekey.wav");

  const alive = hudMod.createInitialInventory();
  const dead = hudMod.createInitialInventory();
  dead.health = 0;
  assert.equal(pickupsMod.quakeCanPickupForInventory(e1Rune, alive, null), true);
  assert.equal(pickupsMod.quakeCanPickupForInventory(e1Rune, dead, null), false);
});

test("saveSession persists skill and serverflags, reloads same-map on skill mismatch, and does not leak skill on superseded load", async () => {
  const origWindow = globalThis.window;
  const store = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
  };

  try {
    let currentMap = "e1m2";
    let currentSkill = 2;
    let currentServerFlags = 1;
    let loadShouldSupersede = false;
    const loadMapCalls = [];
    const preloadCalls = [];

    const loader = sessionMod.createQuakeAppMapLoader({
      completeSceneReadiness: async (wp) => { await wp; },
      createProgressTracker: () => ({ setStatus: () => undefined, startTask: () => () => undefined }),
      fetchScene: async (_u, mapName) => ({ label: mapName }),
      isDisposed: () => false,
      mapLoadView: () => null,
      mountScene: (_s, onBeforeMount) => onBeforeMount?.(),
      onCurrentMapChange: (m) => { currentMap = m; },
      onServerFlagsChange: (f) => { currentServerFlags = f; },
      onSkillChange: (s) => { currentSkill = s; },
      preloadMapAssets: async () => undefined,
      preloadSceneAssets: async (_s, _p, opts) => {
        preloadCalls.push({ liveSkill: currentSkill, requestedSkill: opts?.skill });
      },
      preloadWeapon: async () => "shotgun",
      resumeGameplayAfterMapLoad: () => undefined,
      sceneUrl: (m) => `/q/${m}.json`,
      setGameplayStarted: () => undefined,
      setLoading: () => undefined,
      syncUrlView: () => undefined,
      updateUrl: () => undefined,
    });

    const saveSession = saveSessionMod.createCssQuakeSaveSession({
      activeWeaponView: () => ({ rotX: 90, rotY: 270 }),
      canSaveNow: () => true,
      clearAttackInput: () => undefined,
      clearBonusOverlay: () => undefined,
      clearCrouchInput: () => undefined,
      clearCrosshairHit: () => undefined,
      clearCrosshairTarget: () => undefined,
      clearLevelComplete: () => undefined,
      clearMegahealthRot: () => undefined,
      clearMobileMoveInput: () => undefined,
      clearMoveInput: () => undefined,
      clearPlayerDeath: () => undefined,
      clearPowerupTimers: () => undefined,
      clearWeaponViewPunch: () => undefined,
      currentMapName: () => currentMap,
      currentOrigin: () => [0, 0, 1],
      currentServerFlags: () => currentServerFlags,
      currentSkill: () => currentSkill,
      hasCurrentScene: (m) => !m || currentMap === m,
      loadMap: async (m, opts) => {
        loadMapCalls.push({ m, opts });
        if (loadShouldSupersede) return false;
        return loader.loadMap(m, opts);
      },
      mapExists: () => true,
      notify: () => undefined,
      resetActiveTriggers: () => undefined,
      resetWeapons: () => undefined,
      reschedulePowerupTimers: () => undefined,
      restoreDamageableBrushes: () => undefined,
      restoreMovers: () => undefined,
      restorePickups: () => undefined,
      restorePlayer: () => undefined,
      restoreServerFlags: (flags) => { currentServerFlags = flags; },
      restoreShootables: () => undefined,
      restoreSkill: (skill) => { currentSkill = skill; },
      restoreTargets: () => undefined,
      setGameplayStarted: () => undefined,
      snapshotDamageableBrushes: () => ({ brushes: [] }),
      snapshotMovers: () => ({}),
      snapshotPickups: () => ({}),
      snapshotPlayer: () => ({}),
      snapshotShootables: () => ({}),
      snapshotTargets: () => ({}),
      syncCrosshairTarget: () => undefined,
      syncHud: () => undefined,
      syncSceneCameraAt: () => undefined,
      syncShootablesVisibility: () => undefined,
      syncViewmodel: () => undefined,
      syncWorldVisibility: () => undefined,
      trace: () => undefined,
    });

    // Save on e1m2 with skill=2, serverflags=1.
    saveSession.save();
    const rawSaved = JSON.parse(store.get("cssquake.save.v1"));
    assert.equal(rawSaved.skill, 2);
    assert.equal(rawSaved.serverflags, 1);

    // Change live skill to 0 (Easy) & serverflags to 0 while still on e1m2, then load save -> must reload e1m2 with skill=2!
    currentSkill = 0;
    currentServerFlags = 0;
    const loaded = await saveSession.load();
    assert.equal(loaded, true);
    assert.equal(loadMapCalls.length, 1);
    assert.equal(loadMapCalls[0].m, "e1m2");
    assert.equal(loadMapCalls[0].opts.skill, 2);
    assert.equal(loadMapCalls[0].opts.serverflags, 1);
    // Preload receives target skill=2 while live skill is still 0 (before onBeforeMount commits).
    assert.deepEqual(preloadCalls.at(-1), { liveSkill: 0, requestedSkill: 2 });
    assert.equal(currentSkill, 2);
    assert.equal(currentServerFlags, 1);

    // Legacy v1 save without `skill` defaults to skill 0, reloading same-map when currentSkill is 2.
    const legacySlot = JSON.parse(store.get("cssquake.save.v1"));
    delete legacySlot.skill;
    delete legacySlot.serverflags;
    store.set("cssquake.save.v1", JSON.stringify(legacySlot));
    assert.equal(await saveSession.load(), true);
    assert.equal(loadMapCalls.length, 2);
    assert.equal(loadMapCalls[1].opts.skill, 0);
    assert.equal(loadMapCalls[1].opts.serverflags, 0);
    assert.equal(currentSkill, 0);
    assert.equal(currentServerFlags, 0);

    // Restore v1 slot with skill=2, serverflags=1 for superseded-load test.
    store.set("cssquake.save.v1", JSON.stringify(rawSaved));

    // If loadMap is superseded on cross-map load, live skill and serverflags must NOT mutate.
    currentMap = "e1m1";
    currentSkill = 0;
    currentServerFlags = 0;
    loadShouldSupersede = true;
    assert.equal(await saveSession.load(), false);
    assert.equal(currentSkill, 0);
    assert.equal(currentServerFlags, 0);

    // Cross-map startNewGame does not mutate live skill/serverflags when loadMap is superseded,
    // and commits skill=0, serverflags=0 via loadMap when it succeeds.
    let campaignResets = 0;
    let crouchClears = 0;
    let flyClears = 0;
    let powerupClears = 0;
    let newGameMap = "e1m2";
    let supersedeNewGame = true;
    const newGameLoadCalls = [];
    const lifecycle = playerLifecycleMod.createQuakePlayerLifecycleFlow({
      addBodyClasses: () => undefined,
      appLoading: () => false,
      clearAttackInput: () => undefined,
      clearBonusOverlay: () => undefined,
      clearCrosshairHit: () => undefined,
      clearCrosshairTarget: () => undefined,
      clearCrouchInput: () => { crouchClears += 1; },
      clearDeathDamageFeedback: () => undefined,
      clearDeathOverlay: () => undefined,
      clearDebugFlyInput: () => { flyClears += 1; },
      clearGameRoute: () => undefined,
      clearLevelLoadTimer: () => undefined,
      clearMegahealthRot: () => undefined,
      clearMobileMoveInput: () => undefined,
      clearMoveInput: () => undefined,
      clearPowerups: () => { powerupClears += 1; },
      clearText: () => undefined,
      clearTextCenterPrint: () => undefined,
      clearWeaponViewPunch: () => undefined,
      controls: { lock: () => undefined, unlock: () => undefined, update: () => undefined },
      currentCollisionWorld: () => ({}),
      currentMapName: () => newGameMap,
      currentResult: () => ({ label: newGameMap }),
      exitPointerLockIfHost: () => undefined,
      focusHost: () => undefined,
      gameplayStarted: () => true,
      hasBodyClass: () => false,
      hasDeathOverlay: () => false,
      hideMainMenu: () => undefined,
      isMainMenuOpen: () => false,
      isMenuPanelOpen: () => false,
      jumpVelocity: 4,
      loadMap: async (m, opts) => {
        newGameLoadCalls.push({ m, opts });
        if (supersedeNewGame) return false;
        return loader.loadMap(m, opts);
      },
      onResetCampaign: () => { campaignResets += 1; },
      player: () => ({ resetInventory: () => undefined, respawn: () => undefined }),
      pointerTrace: () => undefined,
      removeBodyClasses: () => undefined,
      setGameplayStarted: () => undefined,
      setLoading: () => undefined,
      setPlayerDead: () => undefined,
      showDeathDamageFeedback: () => undefined,
      showDeathOverlay: () => undefined,
      showMainMenu: () => undefined,
      startMap: () => "e1m1",
      syncPlayerCollision: () => undefined,
      trace: () => undefined,
      viewmodel: { clearFireAnimation: () => undefined },
    });

    currentSkill = 2;
    currentServerFlags = 1;
    assert.equal(await lifecycle.startNewGame(), false);
    assert.equal(campaignResets, 0);
    assert.equal(currentSkill, 2);
    assert.equal(currentServerFlags, 1);

    supersedeNewGame = false;
    assert.equal(await lifecycle.startNewGame(), true);
    assert.equal(newGameLoadCalls.at(-1).opts.skill, 0);
    assert.equal(newGameLoadCalls.at(-1).opts.serverflags, 0);
    assert.equal(currentSkill, 0);
    assert.equal(currentServerFlags, 0);

    // Same-map startNewGame calls onResetCampaign and clears crouch/debug-fly inputs.
    newGameMap = "e1m1";
    assert.equal(await lifecycle.startNewGame(), true);
    assert.equal(campaignResets, 1);
    assert.ok(crouchClears >= 1);
    assert.ok(flyClears >= 1);

    // respawnFromFlyMode clears active powerups.
    const beforeFlyPowerupClears = powerupClears;
    assert.equal(lifecycle.respawnFromFlyMode(), true);
    assert.equal(powerupClears, beforeFlyPowerupClears + 1);
  } finally {
    globalThis.window = origWindow;
  }
});

test("quakeSceneSupportsSkillFiltering distinguishes Easy-only baked scenes from multi-skill scenes", () => {
  const easyBakedEntities = [
    { classname: "monster_army", index: 1, properties: {} },
    { classname: "monster_dog", index: 2, properties: { spawnflags: "1024" } }, // NOT_HARD
  ];
  const multiSkillEntities = [
    ...easyBakedEntities,
    { classname: "monster_ogre", index: 3, properties: { spawnflags: "256" } }, // NOT_EASY
  ];
  assert.equal(entitiesMod.quakeSceneSupportsSkillFiltering(easyBakedEntities), false);
  assert.equal(entitiesMod.quakeSceneSupportsSkillFiltering(multiSkillEntities), true);
});
