import assert from "node:assert/strict";
import test from "node:test";

import { Window } from "happy-dom";

import { importTsModule } from "../importTsModule.mjs";

globalThis.__POLYCSS_VERSION__ ??= "0.0.0-test";

const { createQuakeEntityActivationFlow } = await importTsModule("src/runtime/app/entityActivationFlow.ts");
const { createQuakeIntermissionFlow } = await importTsModule("src/runtime/app/intermissionFlow.ts");
const { createQuakePlayerLifecycleFlow } = await importTsModule("src/runtime/app/playerLifecycleFlow.ts");
const { createQuakeRouteFlow } = await importTsModule("src/runtime/app/routeFlow.ts");
const { createCssQuakeSaveSession } = await importTsModule("src/runtime/app/saveSession.ts");
const { createQuakeSceneMountFlow } = await importTsModule("src/runtime/app/sceneMountFlow.ts");
const { mountQuakeBitmapText } = await importTsModule("src/runtime/bitmapText.ts");
const { createQuakeWorldController } = await importTsModule("src/runtime/world.ts");
const noop = () => {};
const episode = {
  index: 344, modelIndex: 41, classname: "func_episodegate",
  properties: { spawnflags: "2049", message: "The Doomed Dimension\\nhas been completed!" },
};
const boss = { index: 310, modelIndex: 38, classname: "func_bossgate", properties: {} };
const exit = { classname: "trigger_changelevel", index: 124, properties: { map: "start", target: "t18" } };

test("episode and boss gates use just the low four rune bits", async () => {
  const { quakeSolidGateIsSolid } = await importTsModule("src/runtime/solidGates.ts");
  for (let flags = 0; flags < 16; flags++) {
    for (const bit of [1, 2, 4, 8]) {
      const gate = { ...episode, properties: { spawnflags: String(2048 | bit) } };
      assert.equal(quakeSolidGateIsSolid(gate, flags | 2048), Boolean(flags & bit));
    }
    assert.equal(quakeSolidGateIsSolid(boss, flags | 2048), flags !== 15);
  }
});

test("open gates ignore solid touches while sealed gates retain their messages", () => {
  let flags = 0;
  let multiplayer = false;
  const messages = [];
  const flow = createQuakeEntityActivationFlow({
    currentServerFlags: () => flags,
    entities: () => new Map([[344, episode], [310, boss]]),
    isMultiplayerActive: () => multiplayer,
    targets: { isDisabled: () => false },
    text: { centerPrint: (message) => messages.push(message) },
  });
  flow.activateSolidTouch({ entityIndex: 344 });
  flow.activateSolidTouch({ entityIndex: 310 });
  flags = 15;
  flow.activateSolidTouch({ entityIndex: 344 });
  flow.activateSolidTouch({ entityIndex: 310 });
  assert.deepEqual(messages, ["YOU MUST COMPLETE THE EPISODES FIRST", "The Doomed Dimension\nhas been completed!"]);
  multiplayer = true;
  flow.activateSolidTouch({ entityIndex: 310 });
  assert.equal(messages.length, 3);
});

test("disabled gate brushes bypass movement, trace, and solid touch then restore", async () => {
  const { buildQuakeClipCollisionWorld } = await importTsModule("src/runtime/collision.ts");
  const world = buildQuakeClipCollisionWorld(createEpisodeGateCollisionFixture());
  assert.ok(world);
  assert.equal(typeof world.setBrushDisabled, "function");
  const from = [-1, 0.5, 0.5];
  const into = [0.5, 0.5, 0.5];

  assert.equal(world.floorContactAt(0.5, 0.5, 2, 0)?.entityIndex, 344);
  assert.equal(world.traceUse(from, into)?.entityIndex, 344);
  assert.equal(world.playerIntersectsBrush(344, [0, 0, 0], into, 0), true);
  const blocked = world.resolve([2, 0.5, 0.5], from, 0, 0, true);
  assert.ok(blocked.origin[0] <= 0);
  assert.equal(blocked.touches?.[0]?.entityIndex, 344);

  world.setBrushDisabled(344, true);
  assert.equal(world.traceUse(from, into), null);
  assert.equal(world.playerIntersectsBrush(344, [0, 0, 0], into, 0), false);
  assert.equal(world.floorContactAt(0.5, 0.5, 2, 0), null);
  const passed = world.resolve([2, 0.5, 0.5], from, 0, 0, true);
  assert.equal(passed.origin[0], 2);
  assert.deepEqual(passed.touches ?? [], []);

  world.setBrushDisabled(344, false);
  assert.equal(world.traceUse(from, into)?.entityIndex, 344);
});

function createWorld() {
  const sceneElement = document.createElement("div");
  document.body.append(sceneElement);
  return createQuakeWorldController({
    applyMoverLeafTransform: noop, getOrigin: () => [0, 0, 0], sceneElement,
    syncButtonLeafVisual: noop, syncPickupsVisibility: noop,
  });
}

test("hidden models survive visibility changes and can be restored in the same face group", (t) => {
  installDom(t);
  const world = createWorld();
  const scene = createGateRenderScene();
  world.mount(scene);
  world.syncVisibility(true);
  const [leaf] = world.modelLeaves(41);
  assert.equal(leaf.element.isConnected, true);
  world.setModelHidden(41, true);
  world.syncVisibility(true);
  assert.equal(leaf.element.isConnected, false);
  world.setDebugShellVisible(true);
  assert.equal(leaf.element.isConnected, false);
  world.setDebugShellVisible(false);
  world.syncVisibility();
  world.setModelHidden(41, false);
  world.syncVisibility(true);
  assert.equal(leaf.element.isConnected, true);
  world.setModelHidden(41, true);
  world.clear();
  world.mount(scene);
  world.syncVisibility(true);
  assert.equal(world.modelLeaves(41)[0].element.isConnected, true);
  world.clear();
});

function createEpisodeGateCollisionFixture() {
  const planes = [
    { normal: [1, 0, 0], dist: 0 }, { normal: [-1, 0, 0], dist: -1 },
    { normal: [0, 1, 0], dist: 0 }, { normal: [0, -1, 0], dist: -1 },
    { normal: [0, 0, 1], dist: 0 }, { normal: [0, 0, -1], dist: -1 },
  ];
  const nodes = planes.map((_, index) => ({ plane: index, children: [index === planes.length - 1 ? -2 : index + 1, -1] }));
  return {
    clipNodes: nodes,
    leaves: [{ contents: -1 }, { contents: -2 }],
    nodes,
    runtime: {
      brushes: [{
        baseOffset: [0, 0, 0], classname: "func_episodegate", entityIndex: 344,
        headNode: 0, kind: "solid", modelIndex: 41, pointHeadNode: 0,
      }],
      groundGrid: { cellSize: 1, height: 1, nullSample: -32768, origin: [0, 0], samples: "AAA=", width: 1, zScale: 1 },
      hullMinsZ: 0,
      planes,
      pointHeadNode: 0,
      solidBrushIndexes: [0],
      triggerBrushIndexes: [],
    },
  };
}

function createGateRenderScene() {
  return {
    label: "start",
    renderBundle: {
      assetUrls: [],
      leafCount: 2,
      leafMetadata: [{ f: 0, m: 41, e: 344 }, { f: 1, m: 0 }],
      meshHtml: '<div class="polycss-mesh"><s></s><s></s></div>',
      polygonCount: 2,
    },
    visibility: {
      sourceFaceIndicesForRenderFace: (index) => [index],
      leafIndexAt: () => 0,
      visibleFaceGroupAt: () => ({ faces: new Set([0, 1]), key: "same" }),
      visibleLeavesAt: () => new Set([0]),
    },
  };
}

function installDom(t) {
  const window = new Window({ url: "http://localhost/" });
  const previous = new Map();
  for (const key of ["window", "document", "HTMLElement", "Element", "Node", "MutationObserver", "getComputedStyle"]) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    const value = key === "getComputedStyle" ? window.getComputedStyle.bind(window) : window[key];
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  t.after(() => {
    window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
}

function createLifecycle(overrides) {
  return createQuakePlayerLifecycleFlow({
    clearAttackInput: noop, clearCrouchInput: noop, clearDebugFlyInput: noop,
    clearMoveInput: noop, clearMobileMoveInput: noop, clearWeaponViewPunch: noop,
    clearTextCenterPrint: noop, clearDeathOverlay: noop, clearGameRoute: noop,
    clearMegahealthRot: noop, clearPowerups: noop, clearCrosshairTarget: noop,
    controls: { update: noop }, currentResult: () => ({}), exitPointerLockIfHost: noop,
    gameplayStarted: () => true, setGameplayStarted: noop, setLoading: noop, showMainMenu: noop,
    removeBodyClasses: (...names) => document.body.classList.remove(...names),
    startMap: () => "start", viewmodel: { clearFireAnimation: noop },
    ...overrides,
  });
}

function createSaveSession(overrides) {
  const empty = () => ({});
  return createCssQuakeSaveSession({
    activeWeaponView: () => ({ rotX: 90, rotY: 270 }), currentOrigin: () => [0, 0, 0],
    canSaveNow: () => true, hasCurrentScene: () => true, mapExists: () => true,
    clearAttackInput: noop, clearCrouchInput: noop, clearMoveInput: noop, clearMobileMoveInput: noop,
    clearBonusOverlay: noop, clearCrosshairHit: noop, clearCrosshairTarget: noop, clearMegahealthRot: noop,
    clearPlayerDeath: noop, clearPowerupTimers: noop, clearWeaponViewPunch: noop, notify: noop,
    resetActiveTriggers: noop, resetWeapons: noop, reschedulePowerupTimers: noop,
    restoreDamageableBrushes: noop, restoreMovers: noop, restorePickups: noop, restorePlayer: noop,
    restoreShootables: noop, restoreTargets: noop, setGameplayStarted: noop,
    snapshotDamageableBrushes: empty, snapshotMovers: empty, snapshotPickups: empty, snapshotPlayer: empty,
    snapshotShootables: empty, snapshotTargets: empty, syncCrosshairTarget: noop, syncHud: noop,
    syncSceneCameraAt: noop, syncShootablesVisibility: noop, syncViewmodel: noop, syncWorldVisibility: noop,
    trace: noop, ...overrides,
  });
}

test("start mount, respawn, New Game and same-map save restore keep collision and rendering together", async t => {
  installDom(t);
  const { createInitialInventory, createQuakeHudElements, syncQuakeHud } = await importTsModule("src/runtime/hud.ts");
  const hud = createQuakeHudElements({ root: document.createElement("div") });
  let flags = 1;
  let collision;
  let multiplayer = false;
  const currentServerFlags = () => flags;
  const currentMapName = () => "start";
  const world = createWorld();
  const scene = {
    ...createGateRenderScene(), collision: createEpisodeGateCollisionFixture(),
    spawn: { origin: [-1, 0.5, 0.5] }, entities: [episode], models: [],
    entityManifest: { runtime: {
      ambientEntityIndexes: [], moverEntityIndexes: [], moverSupportEntityIndexes: [],
      shootableEntityIndexes: [], pickupEntityIndexes: [],
    } },
  };
  const mount = createQuakeSceneMountFlow({
    currentServerFlags, isMultiplayerActive: () => multiplayer,
    world: { ...world, schedulePresentationResync: noop }, host: document.body,
    audio: { syncAmbientEntities: noop }, damageableBrushes: { clear: noop, setup: noop },
    movers: { clear: noop, setup: noop }, pickups: { clear: noop, spawn: noop, syncCollision: noop },
    player: { currentOrigin: () => scene.spawn.origin, eyeHeight: () => 0, resetForSceneDispose: noop,
      resetInventory: noop, isDead: () => false, isGameplayPaused: () => true, pauseHazards: noop },
    pointHazards: { clear: noop, setup: noop },
    shootables: { clear: noop, spawn: noop, syncVisibility: noop, setupMonsterJumpTriggers: noop },
    state: { setCollisionWorld: (value) => { collision = value; }, setCurrentScene: noop,
      setEntityIndex: noop, setModelPivot: noop, setTransitionSerial: noop },
    targets: { clear: noop, setup: noop }, triggers: { clear: noop, sync: () => [] },
    viewmodel: { remove: noop, syncTransform: noop }, weapons: { reset: noop },
    afterMountScene: noop, beforeDisposeScene: noop, clearPlayerDeath: noop, clearPostControllerState: noop,
    clearPreControllerState: noop, currentModelLibrary: noop, currentProgramMetadata: noop,
    setCamera: noop, syncCrosshairTarget: noop, focusCurrentMenu: noop,
  });
  function assertSealed(sealed) {
    assert.equal(collision.traceUse(scene.spawn.origin, [0.5, 0.5, 0.5])?.entityIndex, sealed ? 344 : undefined);
    assert.equal(world.modelLeaves(41)[0].element.isConnected, sealed);
  }
  const lifecycle = createLifecycle({
    currentMapName, clearLevelLoadTimer: noop, onResetCampaign: () => { flags = 0; },
    player: () => ({ respawn() { mount.respawnScene(scene, scene.spawn.origin); world.syncVisibility(true); } }),
  });
  const save = createSaveSession({
    currentMapName, currentServerFlags, clearLevelComplete: lifecycle.clearLevelComplete,
    restoreServerFlags: (value) => { flags = value; }, syncSolidGates: mount.syncSolidGates,
    syncHud: () => syncQuakeHud(hud, createInitialInventory(), flags),
    syncWorldVisibility: (force) => { world.syncVisibility(force); assertSealed(true); },
  });
  mount.mountScene(scene);
  assertSealed(true);
  save.save();
  await lifecycle.startNewGame();
  assertSealed(false);
  assert.equal(await save.load(), true);
  assert.equal(hud.root.dataset.serverflags, "1");
  assertSealed(true);
  mount.respawnScene(scene, scene.spawn.origin);
  world.syncVisibility(true);
  assertSealed(true);
  flags = 0;
  mount.mountScene(scene);
  assertSealed(false);
  multiplayer = true;
  mount.mountScene(scene);
  assertSealed(true);
  mount.disposeCurrentScene();
  assert.equal(collision, null);
  assert.deepEqual(world.modelLeaves(41), []);
});

function createExit(t, { map = "e1m7", multiplayer = false, fail = false } = {}) {
  installDom(t);
  const root = document.createElement("div");
  root.hidden = true;
  const intermission = createQuakeIntermissionFlow({ root, renderBitmapText: mountQuakeBitmapText });
  const timers = new Map();
  const loads = [];
  const cleared = [];
  const messages = [];
  let now = 0;
  let serial = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.method(window, "setTimeout", (callback, delay) => {
    timers.set(++serial, { callback, delay });
    return serial;
  });
  t.mock.method(window, "clearTimeout", (id) => timers.delete(id));
  const currentMapName = () => map;
  const lifecycle = createLifecycle({
    currentMapName, clearLevelLoadTimer: () => flow.clearLevelLoadTimer(), clearIntermission: intermission.clear,
    loadMap: async () => true,
  });
  const flow = createQuakeEntityActivationFlow({
    addBodyClasses: (...names) => document.body.classList.add(...names),
    audio: { playEvent: noop }, clearAttackInput: noop, clearLevelComplete: lifecycle.clearLevelComplete,
    currentGameLogic: () => null, currentMapName, isMultiplayerActive: () => multiplayer,
    intermission: {
      show: () => intermission.show({ mapName: map, elapsedSeconds: 42, secretsFound: 1, totalSecrets: 1,
        monstersKilled: 3, totalMonsters: 4 }),
      showFinale: intermission.showFinale, syncCamera: noop,
    },
    loadMap: async (name, options) => {
      loads.push({ name, options });
      if (fail) throw new Error("unavailable");
      lifecycle.clearLevelComplete();
      return true;
    },
    mapExists: () => true, player: () => ({ clearLevelState: noop }),
    publishWorldChanged: noop, targets: { useTargets: noop },
    text: { clearCenterPrint: noop, setCenterPrint: (text) => messages.push(text) },
    triggers: { clearUsedTrigger: (index) => cleared.push(index) },
    transitionSerialIncrement: noop, viewmodel: { clearFireAnimation: noop },
  });
  function timer() {
    assert.equal(timers.size, 1);
    return timers.values().next().value;
  }
  function assertCleared() {
    assert.equal(timers.size, 0);
    assert.equal(flow.isLevelLoadPending(), false);
    assert.equal(flow.requestIntermissionAdvance(), false);
    assert.equal(intermission.active(), false);
    assert.equal(root.hidden, true);
    assert.equal(root.children.length, 0);
    assert.equal(document.body.classList.contains("quake-level-complete"), false);
  }
  return { flow, root, timer, loads, messages, cleared, lifecycle, currentMapName, assertCleared,
    advance(ms) { now += ms; return flow.requestIntermissionAdvance(); } };
}

test("e1m7 stats and bitmap finale each guard input and replace their timer before loading start", t => {
  const game = createExit(t);
  game.flow.completeLevel(exit);
  assert.match(game.root.textContent, /^COMPLETEDTIME0:42SECRETS1\/ 1KILLS3\/ 4$/);
  const stats = game.timer();
  assert.equal(game.advance(999), true);
  assert.equal(game.timer(), stats);
  assert.equal(game.advance(1), true);
  const finale = game.timer();
  assert.notEqual(finale, stats);
  assert.equal(game.root.querySelector(".quake-intermission-stats"), null);
  const lines = [...game.root.querySelectorAll(".quake-intermission-finale .quake-bitmap-source")];
  assert.equal(lines.length, 12);
  assert.equal(lines[2].textContent, "it rose, you grip the Rune of Earth");
  assert.equal(lines.at(-1).textContent, "Elder World!");
  assert.ok(game.root.querySelector(".quake-bitmap-glyph"));
  stats.callback();
  game.flow.completeLevel(exit);
  game.advance(999);
  assert.equal(game.loads.length, 0);
  assert.equal(game.timer(), finale);
  game.advance(1);
  finale.callback();
  game.assertCleared();
  assert.deepEqual(game.loads, [{ name: "start", options: {
    carryoverInventory: null, loadingStatus: "Loading", resumeGameplay: true,
  } }]);
});

test("automatic advance shows the finale once and returns to start", t => {
  const game = createExit(t);
  game.flow.completeLevel(exit);
  game.timer().callback();
  assert.ok(game.root.querySelector(".quake-intermission-finale"));
  assert.equal(game.loads.length, 0);
  game.timer().callback();
  assert.equal(game.loads[0].name, "start");
  game.assertCleared();
});

for (const action of ["clearLevelComplete", "quitToMainMenu", "startNewGame", "popstate", "load"]) {
  test(action + " cancels the finale and releases the exit trigger", async t => {
    const game = createExit(t);
    game.flow.completeLevel(exit);
    game.advance(1000);
    const stale = game.timer();
    const { currentMapName, lifecycle } = game;
    if (action === "popstate") {
      createQuakeRouteFlow({
        currentMapName, isDisposed: () => false, isLoading: () => false, hasCurrentScene: () => true,
        startMap: currentMapName, mapExists: () => true, menuEnabled: true,
        onBeforeRouteChange: lifecycle.clearLevelComplete, clearStartupState: noop, showMainMenu: noop,
      }).handlePopState();
    } else if (action === "load") {
      const session = createSaveSession({ currentMapName, clearLevelComplete: lifecycle.clearLevelComplete });
      session.save();
      assert.equal(await session.load(), true);
    } else {
      await lifecycle[action]();
    }
    stale.callback();
    game.assertCleared();
    assert.deepEqual(game.cleared, [124]);
    assert.deepEqual(game.loads, []);
  });
}

test("failed hub load tears down the finale and lets the player retry the exit", async t => {
  const game = createExit(t, { fail: true });
  t.mock.method(console, "error", noop);
  game.flow.completeLevel(exit);
  game.advance(1000);
  game.advance(1000);
  await Promise.resolve();
  game.assertCleared();
  assert.deepEqual(game.cleared, [124]);
  assert.deepEqual(game.messages, ["COULD NOT LOAD START"]);
});

for (const mode of ["multiplayer", "NO_INTERMISSION", "other map"]) {
  test(mode + " skips the Episode 1 finale", t => {
    const game = createExit(t, { multiplayer: mode === "multiplayer", map: mode === "other map" ? "e1m6" : "e1m7" });
    const skip = mode === "NO_INTERMISSION";
    game.flow.completeLevel(skip ? { ...exit, properties: { map: "start", spawnflags: "1" } } : exit);
    if (!skip) game.advance(1000);
    assert.equal(game.loads.length, 1);
    game.assertCleared();
  });
}
