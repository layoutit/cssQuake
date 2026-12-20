import assert from "node:assert/strict";
import test from "node:test";

import { importTsModule } from "../importTsModule.mjs";

globalThis.__POLYCSS_VERSION__ ??= "0.0.0-test";

const hudMod = await importTsModule("src/runtime/hud.ts");
const pickupsMod = await importTsModule("src/runtime/pickups.ts");
const entityActivationMod = await importTsModule("src/runtime/app/entityActivationFlow.ts");
const playerLifecycleMod = await importTsModule("src/runtime/app/playerLifecycleFlow.ts");
const routeFlowMod = await importTsModule("src/runtime/app/routeFlow.ts");
const sessionMod = await importTsModule("src/runtime/app/session.ts");
const playerMod = await importTsModule("src/runtime/player.ts");
const viewmodelAssetMod = await importTsModule("src/runtime/app/viewmodelAssetFlow.ts");

test("createQuakeChangelevelParms implements Quake 1.06 SetChangeParms clamping and item stripping", () => {
  const rich = hudMod.createInitialInventory();
  rich.health = 175; // megahealth
  rich.armor = 142;
  rich.armorType = 0.6; // yellow armor
  rich.shells = 12; // below 25 floor
  rich.nails = 88;
  rich.rockets = 19;
  rich.cells = 45;
  rich.weapons.add("supershotgun");
  rich.weapons.add("nailgun");
  rich.weapons.add("rocketlauncher");
  rich.activeWeapon = "rocketlauncher";
  rich.keys.add("silver");
  rich.keys.add("gold");
  hudMod.activateQuakeInventoryPowerup(rich, {
    activationField: "super_time",
    durationSeconds: 30,
    finishedField: "super_damage_finished",
    itemFlag: 4194304,
    itemFlagExpression: "IT_QUAD",
  }, 1000);
  // Set IT_SUPERHEALTH | IT_KEY1 | IT_KEY2 | weapon bits (do NOT manually poke armor bits — parms must derive them from armorType!)
  rich.itemFlags |= 65536 | 131072 | 262144 | hudMod.QUAKE_WEAPON_ITEM_FLAGS.rocketlauncher;

  const parms = hudMod.createQuakeChangelevelParms(rich);
  assert.equal(parms.health, 100, "megahealth > 100 clamps down to 100");
  assert.equal(parms.armor, 142);
  assert.equal(parms.armorType, 0.6);
  assert.equal(parms.shells, 25, "shells below 25 floor up to 25");
  assert.equal(parms.nails, 88);
  assert.equal(parms.rockets, 19);
  assert.equal(parms.cells, 45);
  assert.equal(parms.activeWeapon, "rocketlauncher");
  assert.equal(parms.weapons.includes("rocketlauncher"), true);
  assert.equal(parms.weapons.includes("nailgun"), true);
  assert.equal(parms.itemFlags & (65536 | 131072 | 262144 | 4194304), 0, "strips superhealth, keys, and powerup bits");
  assert.equal(parms.itemFlags & (8192 | 16384 | 32768), 16384, "derives exact IT_ARMOR2 flag from armorType 0.6");

  // applyQuakeInventoryDelta & applyQuakeDamageToInventory keep IT_ARMOR1/2/3 synced, and fallback armor pickups include armorType.
  const armorInv = hudMod.createInitialInventory();
  hudMod.applyQuakeInventoryDelta(armorInv, { armor: 100, armorType: 0.3 });
  assert.equal(armorInv.itemFlags & (8192 | 16384 | 32768), 8192);
  hudMod.applyQuakeInventoryDelta(armorInv, { armor: 200, armorType: 0.8 });
  assert.equal(armorInv.itemFlags & (8192 | 16384 | 32768), 32768, "upgrading armor clears stale IT_ARMOR1 and sets IT_ARMOR3");
  hudMod.applyQuakeDamageToInventory(armorInv, 500, { applyHealth: false });
  assert.equal(armorInv.armor, 0);
  assert.equal(armorInv.itemFlags & (8192 | 16384 | 32768), 0, "depleting armor clears IT_ARMOR flags");
  assert.deepEqual(pickupsMod.quakePickupEffectForEntity({ classname: "item_armor1", index: 1, properties: {} }, null), { armor: 100, armorType: 0.3 });
  assert.deepEqual(pickupsMod.quakePickupEffectForEntity({ classname: "item_armor2", index: 2, properties: {} }, null), { armor: 150, armorType: 0.6 });
  assert.deepEqual(pickupsMod.quakePickupEffectForEntity({ classname: "item_armorInv", index: 3, properties: {} }, null), { armor: 200, armorType: 0.8 });

  // Low health clamps up to 50; shells above 25 are preserved; armor 0 strips armorType & armor flags.
  const battered = hudMod.createInitialInventory();
  battered.health = 11;
  battered.shells = 64;
  battered.armor = 0;
  battered.armorType = 0.8;
  battered.itemFlags |= 32768;
  const batteredParms = hudMod.createQuakeChangelevelParms(battered);
  assert.equal(batteredParms.health, 50, "health < 50 bumps up to 50");
  assert.equal(batteredParms.shells, 64, "shells >= 25 preserved");
  assert.equal(batteredParms.armor, 0);
  assert.equal(batteredParms.armorType, 0);
  assert.equal(batteredParms.itemFlags & 32768, 0);

  // Mid-range health stays unchanged.
  const mid = hudMod.createInitialInventory();
  mid.health = 73;
  assert.equal(hudMod.createQuakeChangelevelParms(mid).health, 73);

  // Dead player (health <= 0) resets via SetNewParms().
  const dead = hudMod.createInitialInventory();
  dead.health = 0;
  dead.armor = 200;
  dead.armorType = 0.8;
  dead.rockets = 50;
  dead.weapons.add("rocketlauncher");
  dead.activeWeapon = "rocketlauncher";
  const deadParms = hudMod.createQuakeChangelevelParms(dead);
  assert.equal(deadParms.health, 100);
  assert.equal(deadParms.armor, 0);
  assert.equal(deadParms.armorType, 0);
  assert.equal(deadParms.shells, 25);
  assert.equal(deadParms.rockets, 0);
  assert.equal(deadParms.activeWeapon, "shotgun");
  assert.deepEqual([...deadParms.weapons], ["axe", "shotgun"]);
});

test("createInventoryFromChangelevelParms restores carryover on episode maps and resets on start hub", () => {
  const source = hudMod.createInitialInventory();
  source.health = 82;
  source.armor = 100;
  source.armorType = 0.3;
  source.nails = 50;
  source.weapons.add("nailgun");
  source.activeWeapon = "nailgun";
  source.keys.add("gold");
  const parms = hudMod.createQuakeChangelevelParms(source);

  const e1m2 = hudMod.createInventoryFromChangelevelParms(parms, { targetMapName: "e1m2" });
  assert.equal(e1m2.health, 82);
  assert.equal(e1m2.armor, 100);
  assert.equal(e1m2.armorType, 0.3);
  assert.equal(e1m2.nails, 50);
  assert.equal(e1m2.activeWeapon, "nailgun");
  assert.equal(e1m2.weapons.has("nailgun"), true);
  assert.equal(e1m2.keys.size, 0);
  assert.deepEqual(e1m2.powerups, {});

  const startHub = hudMod.createInventoryFromChangelevelParms(parms, { targetMapName: "start" });
  assert.equal(startHub.health, 100);
  assert.equal(startHub.armor, 0);
  assert.equal(startHub.armorType, 0);
  assert.equal(startHub.nails, 0);
  assert.equal(startHub.activeWeapon, "shotgun");
  assert.equal(startHub.weapons.has("nailgun"), false);
});

test("entityActivationFlow carries singleplayer inventory across changelevel, resets on start, and skips multiplayer", async () => {
  const origWindow = globalThis.window;
  const origPerf = globalThis.performance;
  let now = 1000;
  const timers = new Map();
  let nextTimerId = 1;

  globalThis.window = {
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
  };
  Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => now } });

  try {
    const loaded = [];
    let multiplayerActive = false;
    const inventory = hudMod.createInitialInventory();
    inventory.health = 35;
    inventory.armor = 150;
    inventory.armorType = 0.6;
    inventory.shells = 10;
    inventory.nails = 75;
    inventory.weapons.add("nailgun");
    inventory.activeWeapon = "nailgun";
    inventory.keys.add("silver");

    const flow = entityActivationMod.createQuakeEntityActivationFlow({
      addBodyClasses: () => undefined,
      audio: { playEvent: () => false, playSound: () => false },
      clearAttackInput: () => undefined,
      currentCollisionWorld: () => null,
      currentGameLogic: () => null,
      entities: () => new Map(),
      getOrigin: () => [0, 0, 0],
      intermission: { show: () => undefined, syncCamera: () => undefined },
      isMultiplayerActive: () => multiplayerActive,
      loadMap: async (mapName, opts) => { loaded.push({ mapName, opts }); return true; },
      mapExists: () => true,
      movers: { activateEntity: () => false, forceDoorsDownAfter: () => undefined, get: () => null },
      pickups: { syncCollision: () => undefined },
      player: () => ({
        clearLevelState: () => undefined,
        currentOrigin: () => [0, 0, 0],
        damage: () => false,
        eyeHeight: () => 1,
        inventory: () => inventory,
        push: () => false,
        teleportTo: () => false,
      }),
      pointToPoly: (p) => [p.x, p.y, p.z],
      publishWorldChanged: () => undefined,
      shootables: { activate: () => false, destroy: () => false, has: () => false, triggerBossLightning: () => false },
      syncCrosshairTarget: () => undefined,
      syncSceneCamera: () => undefined,
      syncTouchedTriggers: () => [],
      targets: { disableEntity: () => undefined, entityIndexesFor: () => [], fire: () => undefined, isDisabled: () => false, useTargets: () => false },
      text: {
        centerPrint: () => undefined,
        clearCenterPrint: () => undefined,
        hasUseTargetsMessageText: () => false,
        setCenterPrint: () => undefined,
        showDirectCenterPrintMessageText: () => undefined,
      },
      transitionSerialIncrement: () => undefined,
      triggers: { activateCounterEntity: () => undefined, activateTeleporterEntity: () => false, setActive: () => undefined },
      viewmodel: { clearFireAnimation: () => undefined, syncTransform: () => undefined },
      world: { syncVisibility: () => undefined },
    });

    // Singleplayer e1m1 -> e1m2 carries over clamped health/shells + nailgun + yellow armor, strips silver key.
    flow.completeLevel({ classname: "trigger_changelevel", index: 1, properties: { map: "e1m2" } });
    // Duplicate trigger touch during intermission must be ignored.
    flow.completeLevel({ classname: "trigger_changelevel", index: 1, properties: { map: "e1m3" } });
    assert.equal(timers.size, 1);

    now = 2500;
    assert.equal(flow.requestIntermissionAdvance(), true);
    await Promise.resolve();
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].mapName, "e1m2");
    assert.equal(loaded[0].opts.carryoverInventory.health, 50);
    assert.equal(loaded[0].opts.carryoverInventory.shells, 25);
    assert.equal(loaded[0].opts.carryoverInventory.nails, 75);
    assert.equal(loaded[0].opts.carryoverInventory.armor, 150);
    assert.equal(loaded[0].opts.carryoverInventory.armorType, 0.6);
    assert.equal(loaded[0].opts.carryoverInventory.activeWeapon, "nailgun");

    // Returning to start hub resets (no carryover passed).
    flow.completeLevel({ classname: "trigger_changelevel", index: 2, properties: { map: "start" } });
    now = 4500;
    flow.requestIntermissionAdvance();
    await Promise.resolve();
    assert.equal(loaded.length, 2);
    assert.equal(loaded[1].mapName, "start");
    assert.equal(loaded[1].opts.carryoverInventory, undefined);

    // Multiplayer does not carry over singleplayer parms.
    multiplayerActive = true;
    flow.completeLevel({ classname: "trigger_changelevel", index: 3, properties: { map: "e1m4" } });
    now = 6500;
    flow.requestIntermissionAdvance();
    await Promise.resolve();
    assert.equal(loaded.length, 3);
    assert.equal(loaded[2].mapName, "e1m4");
    assert.equal(loaded[2].opts.carryoverInventory, undefined);
  } finally {
    globalThis.window = origWindow;
    Object.defineProperty(globalThis, "performance", { configurable: true, value: origPerf });
  }
});

test("clearLevelComplete, quitToMainMenu, startNewGame, popstate, and loadMap clear intermission cleanly", async () => {
  let clearedTimers = 0;
  let clearedIntermissions = 0;
  let currentMap = "e1m2";
  const newGameLoadCalls = [];
  let resetCalls = [];
  let respawnCalls = 0;

  const lifecycle = playerLifecycleMod.createQuakePlayerLifecycleFlow({
    addBodyClasses: () => undefined,
    appLoading: () => false,
    clearAttackInput: () => undefined,
    clearBonusOverlay: () => undefined,
    clearCrosshairHit: () => undefined,
    clearCrosshairTarget: () => undefined,
    clearCrouchInput: () => undefined,
    clearDeathDamageFeedback: () => undefined,
    clearDeathOverlay: () => undefined,
    clearDebugFlyInput: () => undefined,
    clearGameRoute: () => undefined,
    clearIntermission: () => { clearedIntermissions += 1; },
    clearLevelLoadTimer: () => { clearedTimers += 1; },
    clearMegahealthRot: () => undefined,
    clearMobileMoveInput: () => undefined,
    clearMoveInput: () => undefined,
    clearPowerups: () => undefined,
    clearText: () => undefined,
    clearTextCenterPrint: () => undefined,
    clearWeaponViewPunch: () => undefined,
    controls: { lock: () => undefined, unlock: () => undefined, update: () => undefined },
    currentCollisionWorld: () => ({}),
    currentMapName: () => currentMap,
    currentResult: () => ({ label: currentMap }),
    exitPointerLockIfHost: () => undefined,
    focusHost: () => undefined,
    gameplayStarted: () => true,
    hasBodyClass: () => false,
    hasDeathOverlay: () => false,
    hideMainMenu: () => undefined,
    isMainMenuOpen: () => false,
    isMenuPanelOpen: () => false,
    jumpVelocity: 4,
    loadMap: async (mapName, opts) => {
      newGameLoadCalls.push({ mapName, opts });
      return true;
    },
    player: () => ({
      resetInventory: (carryover) => { resetCalls.push(carryover); },
      respawn: () => { respawnCalls += 1; },
    }),
    pointerTrace: () => undefined,
    removeBodyClasses: () => undefined,
    setGameplayStarted: () => undefined,
    setLoading: () => undefined,
    setPlayerDead: () => undefined,
    showDeathDamageFeedback: () => undefined,
    showDeathOverlay: () => undefined,
    showMainMenu: () => undefined,
    startMap: () => "start",
    syncPlayerCollision: () => undefined,
    trace: () => undefined,
    viewmodel: { clearFireAnimation: () => undefined },
  });

  lifecycle.quitToMainMenu();
  assert.equal(clearedTimers, 1, "quitToMainMenu must cancel levelLoadTimer via clearLevelComplete");
  assert.equal(clearedIntermissions, 1, "quitToMainMenu must also clear intermission overlay");

  // Starting New Game from e1m2 loads startMap() ("start") with null carryover.
  await lifecycle.startNewGame();
  assert.equal(clearedTimers, 2, "startNewGame must cancel levelLoadTimer");
  assert.equal(clearedIntermissions, 2, "startNewGame must clear intermission overlay");
  assert.equal(newGameLoadCalls.length, 1);
  assert.equal(newGameLoadCalls[0].mapName, "start");
  assert.equal(newGameLoadCalls[0].opts.carryoverInventory, null);

  // Starting New Game when already on startMap() clears carryover and respawns in place.
  currentMap = "start";
  await lifecycle.startNewGame();
  assert.deepEqual(resetCalls, [null], "same-map startNewGame must clear levelEntryCarryover before respawn");
  assert.equal(respawnCalls, 1);
  assert.equal(lifecycle.shouldOpenMainMenuOnEscape(), true);

  // Same-map popstate to `/` invokes onBeforeRouteChange so intermission timer is cancelled before showing menu.
  const origWindow = globalThis.window;
  let routeClears = 0;
  let menuOpens = 0;
  globalThis.window = {
    location: new URL("http://localhost/"),
    history: { pushState: () => undefined, replaceState: () => undefined },
  };
  try {
    const routeFlow = routeFlowMod.createQuakeRouteFlow({
      applyView: () => undefined,
      clearStartupState: () => undefined,
      currentMapName: () => "e1m1",
      currentView: () => ({ origin: [0, 0, 1], rotX: 90, rotY: 270 }),
      hasCurrentScene: () => true,
      hideMainMenu: () => undefined,
      isDisposed: () => false,
      isLoadInFlight: () => false,
      isLoading: () => false,
      loadMap: async () => true,
      mapExists: () => true,
      menuEnabled: true,
      onBeforeRouteChange: () => { routeClears += 1; },
      setAssetsRegenerating: () => undefined,
      setGameplayStarted: () => undefined,
      setLoadingError: () => undefined,
      showMainMenu: () => { menuOpens += 1; },
      startMap: () => "e1m1",
      viewFromUrlView: (v) => v,
      viewToUrlView: (v) => v,
    });
    routeFlow.handlePopState();
    assert.equal(routeClears, 1, "same-map popstate must trigger onBeforeRouteChange before showing menu");
    assert.equal(menuOpens, 1);
  } finally {
    globalThis.window = origWindow;
  }

  // Also verify session.loadMap invokes onBeforeLoadStart before fetch and forwards carryover + activeWeapon.
  let beforeLoadStartCalls = 0;
  const preloadedWeapons = [];
  const mountedOptions = [];
  const loader = sessionMod.createQuakeAppMapLoader({
    completeSceneReadiness: async (wp) => { await wp; },
    createProgressTracker: () => ({ setStatus: () => undefined, startTask: () => () => undefined }),
    fetchScene: async (_url, mapName) => ({ label: mapName }),
    isDisposed: () => false,
    mapLoadView: () => null,
    mountScene: (_scene, onBeforeMount, opts) => {
      onBeforeMount?.();
      mountedOptions.push(opts);
    },
    onBeforeLoadStart: () => { beforeLoadStartCalls += 1; },
    onCurrentMapChange: () => undefined,
    preloadMapAssets: async () => undefined,
    preloadSceneAssets: async () => undefined,
    preloadWeapon: async (_progress, activeWeapon) => {
      preloadedWeapons.push(activeWeapon);
      return activeWeapon ?? "shotgun";
    },
    resumeGameplayAfterMapLoad: () => undefined,
    sceneUrl: (m) => `/q/${m}.json`,
    setGameplayStarted: () => undefined,
    setLoading: () => undefined,
    syncUrlView: () => undefined,
    updateUrl: () => undefined,
  });

  const carry = hudMod.createQuakeChangelevelParms({
    ...hudMod.createInitialInventory(),
    activeWeapon: "rocketlauncher",
    rockets: 12,
    weapons: new Set(["axe", "shotgun", "rocketlauncher"]),
  });
  await loader.loadMap("e1m2", { carryoverInventory: carry });
  await loader.loadMap("start", { carryoverInventory: carry });

  assert.equal(beforeLoadStartCalls, 2);
  assert.deepEqual(preloadedWeapons, ["rocketlauncher", null]);
  assert.equal(mountedOptions[0].carryoverInventory.activeWeapon, "rocketlauncher");
  assert.equal(mountedOptions[1].carryoverInventory, null, "start hub load strips carryover defensively");
});

test("player respawn preserves changelevel entry loadout until resetInventory(null) or restoreProgress", () => {
  const scene = {
    label: "e1m2",
    spawn: { origin: [0, 0, 1.72], rotX: 90, rotY: 270 },
  };
  const controller = playerMod.createQuakePlayerController({
    controls: {
      getOrigin: () => [0, 0, 1.72],
      getRotation: () => ({ rotX: 90, rotY: 270 }),
      setOrigin: () => undefined,
      update: () => undefined,
    },
    getCollisionWorld: () => null,
    getCurrentScene: () => scene,
    getMovers: () => [],
    getPlayerForward: () => [1, 0, 0],
    jumpVelocity: 4,
    onDamageFlash: () => undefined,
    onDeath: () => undefined,
    onHazardState: () => undefined,
    onInventoryChanged: () => undefined,
    onRespawn: () => undefined,
    pointToPoly: (p) => [p.x, p.y, p.z],
    resolveShootablesCollision: (r) => r,
    syncCamera: () => undefined,
    syncCrosshairTarget: () => undefined,
    syncHazards: () => false,
    syncPickups: () => undefined,
    syncTouchedTriggers: () => [],
    syncViewmodel: () => undefined,
    syncWorldVisibility: () => undefined,
    transitionSerial: () => 0,
  });

  const entryInv = hudMod.createInitialInventory();
  entryInv.health = 80;
  entryInv.armor = 100;
  entryInv.armorType = 0.6;
  entryInv.nails = 60;
  entryInv.weapons.add("nailgun");
  entryInv.activeWeapon = "nailgun";
  const entryParms = hudMod.createQuakeChangelevelParms(entryInv);

  controller.resetInventory(entryParms, { targetMapName: "e1m2" });
  assert.equal(controller.inventory().activeWeapon, "nailgun");
  assert.equal(controller.inventory().armor, 100);
  assert.equal(controller.inventory().nails, 60);

  // Pick up rocket launcher mid-level and lose armor, then respawn -> restores e1m2 entry loadout (not axe+shotgun, not mid-level rocket launcher).
  controller.inventory().weapons.add("rocketlauncher");
  controller.inventory().rockets = 20;
  controller.inventory().armor = 10;
  controller.respawn();
  assert.equal(controller.inventory().activeWeapon, "nailgun");
  assert.equal(controller.inventory().armor, 100);
  assert.equal(controller.inventory().armorType, 0.6);
  assert.equal(controller.inventory().nails, 60);
  assert.equal(controller.inventory().weapons.has("rocketlauncher"), false);
  assert.equal(controller.inventory().rockets, 0);

  // Clearing carryover (New Game) restores default axe+shotgun on respawn.
  controller.resetInventory(null);
  controller.respawn();
  assert.equal(controller.inventory().activeWeapon, "shotgun");
  assert.equal(controller.inventory().armor, 0);
  assert.equal(controller.inventory().nails, 0);
  assert.equal(controller.inventory().weapons.has("nailgun"), false);

  // snapshotProgress persists levelEntryCarryover (Quake 1.06 spawn_parms), so Save -> Load -> Die keeps e1m2 entry loadout.
  controller.resetInventory(entryParms, { targetMapName: "e1m2" });
  controller.inventory().weapons.add("rocketlauncher");
  controller.inventory().rockets = 12;
  const snap = controller.snapshotProgress();
  assert.equal(snap.levelEntryCarryover?.activeWeapon, "nailgun");
  controller.resetInventory(null);
  controller.restoreProgress(snap);
  assert.equal(controller.inventory().weapons.has("rocketlauncher"), true);
  controller.respawn();
  assert.equal(controller.inventory().activeWeapon, "nailgun");
  assert.equal(controller.inventory().armor, 100);
  assert.equal(controller.inventory().armorType, 0.6);
  assert.equal(controller.inventory().nails, 60);
  assert.equal(controller.inventory().weapons.has("rocketlauncher"), false);

  // Legacy v1 save without levelEntryCarryover clears stale carryover safely on restoreProgress.
  const { levelEntryCarryover: _omitted, ...legacySnap } = snap;
  controller.resetInventory(entryParms, { targetMapName: "e1m2" });
  controller.restoreProgress(legacySnap);
  controller.respawn();
  assert.equal(controller.inventory().activeWeapon, "shotgun");
  assert.equal(controller.inventory().weapons.has("nailgun"), false);
});

test("entityActivationFlow handles NO_INTERMISSION, SUB_UseTargets, load failure recovery, and viewmodel preloadForWeapon", async () => {
  const origWindow = globalThis.window;
  const origPerf = globalThis.performance;
  const origFetch = globalThis.fetch;
  const origConsoleError = console.error;
  let now = 1000;
  const timers = new Map();
  let nextTimerId = 1;
  globalThis.window = {
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => { timers.delete(id); },
  };
  Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => now } });
  console.error = () => undefined;

  try {
    const bodyClasses = new Set();
    const centerPrints = [];
    const loaded = [];
    const usedTargets = [];
    const clearedTriggers = [];
    let cleanupCalls = 0;
    let shown = 0;
    let failNextLoad = false;

    const flow = entityActivationMod.createQuakeEntityActivationFlow({
      addBodyClasses: (...cs) => cs.forEach((c) => bodyClasses.add(c)),
      audio: { playEvent: () => false, playSound: () => false },
      clearAttackInput: () => undefined,
      clearLevelComplete: () => {
        bodyClasses.delete("quake-level-complete");
        flow.clearLevelLoadTimer();
      },
      currentCollisionWorld: () => null,
      currentGameLogic: () => null,
      entities: () => new Map(),
      getOrigin: () => [0, 0, 0],
      intermission: { show: () => { shown += 1; }, syncCamera: () => undefined },
      isMultiplayerActive: () => false,
      loadMap: async (mapName, opts) => {
        if (failNextLoad) throw new Error("network down");
        loaded.push({ mapName, opts });
        return true;
      },
      mapExists: (m) => m === "e1m1" || m === "e1m2",
      movers: { activateEntity: () => false, forceDoorsDownAfter: () => undefined, get: () => null },
      onLevelCompleteCleanup: () => { cleanupCalls += 1; },
      pickups: { syncCollision: () => undefined },
      player: () => ({
        clearLevelState: () => undefined,
        currentOrigin: () => [0, 0, 0],
        damage: () => false,
        eyeHeight: () => 1,
        inventory: () => hudMod.createInitialInventory(),
        push: () => false,
        teleportTo: () => false,
      }),
      pointToPoly: (p) => [p.x, p.y, p.z],
      publishWorldChanged: () => undefined,
      shootables: { activate: () => false, destroy: () => false, has: () => false, triggerBossLightning: () => false },
      syncCrosshairTarget: () => undefined,
      syncSceneCamera: () => undefined,
      syncTouchedTriggers: () => [],
      targets: {
        disableEntity: () => undefined,
        entityIndexesFor: () => [],
        fire: () => undefined,
        isDisabled: () => false,
        useTargets: (entity) => { usedTargets.push(entity.index); return true; },
      },
      text: {
        centerPrint: (m) => centerPrints.push(m),
        clearCenterPrint: () => undefined,
        hasUseTargetsMessageText: () => false,
        setCenterPrint: (m) => centerPrints.push(m),
        showDirectCenterPrintMessageText: () => false,
      },
      transitionSerialIncrement: () => undefined,
      triggers: {
        activateCounterEntity: () => undefined,
        activateTeleporterEntity: () => false,
        clearUsedTrigger: (idx) => { clearedTriggers.push(idx); },
        setActive: () => undefined,
      },
      viewmodel: { clearFireAnimation: () => undefined, syncTransform: () => undefined },
      world: { syncVisibility: () => undefined },
    });

    // 1. start.bsp -> e2m1 (spawnflags=1 NO_INTERMISSION, unmapped shareware episode) does not softlock.
    flow.completeLevel({ classname: "trigger_changelevel", index: 217, properties: { map: "e2m1", spawnflags: "1" } });
    assert.equal(shown, 0);
    assert.equal(bodyClasses.has("quake-level-complete"), false);
    assert.equal(centerPrints.at(-1), "REGISTERED VERSION ONLY");
    assert.deepEqual(clearedTriggers, [217]);

    // 2. start.bsp -> e1m1 (spawnflags=1 NO_INTERMISSION, mapped) skips intermission and loads immediately.
    flow.completeLevel({ classname: "trigger_changelevel", index: 219, properties: { map: "e1m1", spawnflags: "1", target: "t18" } });
    await Promise.resolve();
    assert.equal(shown, 0);
    assert.equal(timers.size, 0);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].mapName, "e1m1");
    assert.deepEqual(usedTargets, [219]);
    assert.equal(cleanupCalls, 1);

    // 3. loadMap failure during advanceIntermission clears quake-level-complete and unmarks trigger (no softlock).
    bodyClasses.clear();
    failNextLoad = true;
    flow.completeLevel({ classname: "trigger_changelevel", index: 345, properties: { map: "e1m2" } });
    assert.equal(shown, 1);
    now = 3000;
    flow.requestIntermissionAdvance();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(bodyClasses.has("quake-level-complete"), false, "failed advanceIntermission must not softlock body class");
    assert.equal(centerPrints.at(-1), "COULD NOT LOAD E1M2");
    assert.equal(clearedTriggers.includes(345), true);

    // 4. viewmodelAssetFlow.preloadForWeapon fetches carried weapon model and falls back to v_shot.mdl.
    const fetchedUrls = [];
    globalThis.fetch = async (url) => {
      fetchedUrls.push(String(url));
      return { ok: true, json: async () => ({ source: url.includes("v_rock2") ? "progs/v_rock2.mdl" : "progs/v_shot.mdl", frames: [] }) };
    };
    const vmFlow = viewmodelAssetMod.createQuakeViewmodelAssetFlow({
      activeWeapon: () => "rocketlauncher",
      assetManifest: () => ({
        version: 1,
        startMap: "e1m1",
        maps: [],
        assets: {
          weaponModelUrl: "/q/v_shot.json",
          weaponModelUrls: {
            "progs/v_shot.mdl": "/q/v_shot.json",
            "progs/v_rock2.mdl": "/q/v_rock2.json",
          },
          pickupModelsUrl: "/q/pickups.json",
          programMetadataUrl: "/q/progs.json",
        },
      }),
      isDisposed: () => false,
      trace: () => undefined,
      viewmodel: { hasWeapon: () => true, mount: () => undefined },
    });
    await vmFlow.preloadForWeapon(undefined, "rocketlauncher");
    await vmFlow.preloadForWeapon(undefined, "lightning");
    assert.deepEqual(fetchedUrls, ["/q/v_rock2.json", "/q/v_shot.json"]);
  } finally {
    globalThis.window = origWindow;
    Object.defineProperty(globalThis, "performance", { configurable: true, value: origPerf });
    globalThis.fetch = origFetch;
    console.error = origConsoleError;
  }
});
