import assert from "node:assert/strict";
import test from "node:test";

import { importTsModule } from "../importTsModule.mjs";

globalThis.__POLYCSS_VERSION__ ??= "0.0.0-test";

const sessionMod = await importTsModule("src/runtime/app/session.ts");
const routeFlowMod = await importTsModule("src/runtime/app/routeFlow.ts");
const loadingFlowMod = await importTsModule("src/runtime/app/loadingFlow.ts");
const saveSessionMod = await importTsModule("src/runtime/app/saveSession.ts");
const sceneMountMod = await importTsModule("src/runtime/app/sceneMountFlow.ts");
const soundManifestMod = await importTsModule("src/runtime/app/soundManifestFlow.ts");
const warmupMod = await importTsModule("src/runtime/app/assetWarmupFlow.ts");
const renderBundleMod = await importTsModule("src/runtime/renderBundleMesh.ts");

async function flushMicrotasks(turns = 8) {
  for (let index = 0; index < turns; index += 1) {
    await Promise.resolve();
  }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("createQuakeAppMapLoader drops superseded map loads without clobbering loading state or mounting stale scenes", async () => {
  const e1m1Fetch = deferred();
  const e1m2Fetch = deferred();
  const e1m1Weapon = deferred();
  const e1m2Weapon = deferred();
  const mounted = [];
  const urlUpdates = [];
  const loadingEvents = [];
  let settledCount = 0;

  const loader = sessionMod.createQuakeAppMapLoader({
    completeSceneReadiness: async (weaponPromise, _progress, isStale) => {
      await weaponPromise;
      if (isStale?.()) return;
      loadingEvents.push({ active: false });
    },
    createProgressTracker: () => ({ setStatus: () => {}, startTask: () => () => {} }),
    fetchScene: (_url, mapName) => (mapName === "e1m1" ? e1m1Fetch.promise : e1m2Fetch.promise),
    isDisposed: () => false,
    mapLoadView: () => null,
    mountScene: (scene, onBeforeMount) => {
      onBeforeMount?.();
      mounted.push(scene.label);
    },
    onCurrentMapChange: () => {},
    onLoadSettled: () => { settledCount += 1; },
    preloadMapAssets: async () => {},
    preloadSceneAssets: async () => {},
    preloadWeapon: () => (mounted.length === 0 && loadingEvents.length === 1 ? e1m1Weapon.promise : e1m2Weapon.promise),
    resumeGameplayAfterMapLoad: () => {},
    sceneUrl: (mapName) => `/q/${mapName}.json`,
    setGameplayStarted: () => {},
    setLoading: (active, status) => { loadingEvents.push({ active, status }); },
    syncUrlView: () => {},
    updateUrl: (mapName) => { urlUpdates.push(mapName); },
  });

  const p1 = loader.loadMap("e1m1");
  const p2 = loader.loadMap("e1m2");
  assert.equal(loader.isLoadInFlight(), true);

  // Newer load (e1m2) finishes first.
  e1m2Fetch.resolve({ label: "e1m2" });
  e1m2Weapon.resolve("shotgun");
  assert.equal(await p2, true);
  await flushMicrotasks();

  assert.equal(loader.isLoadInFlight(), false);
  assert.deepEqual(mounted, ["e1m2"]);
  assert.deepEqual(urlUpdates, ["e1m2"]);
  assert.equal(settledCount, 1);

  // Superseded load (e1m1) resolves AND its weapon rejects later -> must NOT mount, clear loading, or throw.
  const loadingCountBefore = loadingEvents.length;
  e1m1Weapon.reject(new Error("stale weapon failure"));
  e1m1Fetch.resolve({ label: "e1m1" });
  assert.equal(await p1, false);
  await flushMicrotasks();

  assert.deepEqual(mounted, ["e1m2"], "stale load must never mount after being superseded");
  assert.deepEqual(urlUpdates, ["e1m2"]);
  assert.equal(loadingEvents.length, loadingCountBefore);
  assert.equal(settledCount, 1);

  // Also test stale load rejecting while newer load is still in flight -> must NOT call setLoading(false).
  const slowFail = deferred();
  const activeFetch = deferred();
  const activeWeapon = deferred();
  let callNum = 0;
  const loadingStates = [];
  const loader2 = sessionMod.createQuakeAppMapLoader({
    completeSceneReadiness: async (wp, _p, isStale) => {
      await wp;
      if (!isStale?.()) loadingStates.push(false);
    },
    createProgressTracker: () => ({ startTask: () => () => {} }),
    fetchScene: () => (++callNum === 1 ? slowFail.promise : activeFetch.promise),
    isDisposed: () => false,
    mapLoadView: () => null,
    mountScene: () => {},
    onCurrentMapChange: () => {},
    preloadMapAssets: async () => {},
    preloadSceneAssets: async () => {},
    preloadWeapon: () => activeWeapon.promise,
    resumeGameplayAfterMapLoad: () => {},
    sceneUrl: (m) => `/q/${m}.json`,
    setGameplayStarted: () => {},
    setLoading: (active) => { loadingStates.push(active); },
    syncUrlView: () => {},
    updateUrl: () => {},
  });

  const stalePromise = loader2.loadMap("e1m1");
  const currentPromise = loader2.loadMap("e1m3");
  slowFail.reject(new Error("network drop on stale map"));
  await stalePromise;
  assert.deepEqual(loadingStates, [true, true], "stale rejection must not dismiss loading overlay for active load");
  activeFetch.resolve({ label: "e1m3" });
  activeWeapon.resolve("axe");
  await currentPromise;
  assert.deepEqual(loadingStates, [true, true, false]);
});

test("fetchQuakeScene and warmup loaders map SyntaxError to QuakeAssetsRegeneratingError and always complete progress tasks", async () => {
  const origFetch = globalThis.fetch;
  let completedTasks = 0;
  const progress = {
    startTask: () => () => { completedTasks += 1; },
  };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => { throw new SyntaxError("Unexpected end of JSON input"); },
  });
  try {
    await assert.rejects(
      () => sessionMod.fetchQuakeScene("/q/e1m1.json", "e1m1", progress),
      sessionMod.QuakeAssetsRegeneratingError,
    );
    assert.equal(completedTasks, 1, "fetchQuakeScene must complete its progress task on error");

    const warmup = warmupMod.createQuakeAssetWarmupFlow({
      assetManifest: () => sessionMod.FALLBACK_QUAKE_ASSET_MANIFEST,
      isDisposed: () => false,
      onPickupModelLibrary: () => {},
      onProgramMetadata: () => {},
    });
    await assert.rejects(() => warmup.loadPickupModels(progress), { name: "QuakeAssetsRegeneratingError" });
    await assert.rejects(() => warmup.loadProgramMetadata(progress), { name: "QuakeAssetsRegeneratingError" });
    assert.equal(completedTasks, 3, "warmup loaders must complete progress tasks in finally");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("createQuakeRouteFlow queues popstate fired during loading and flushes to the latest URL when loading finishes", async () => {
  const origWindow = globalThis.window;
  let loading = true;
  let currentHref = "http://localhost/?map=e1m2";
  const loadedMaps = [];
  const syncedRoutes = [];

  globalThis.window = {
    location: {
      get href() { return currentHref; },
      get search() { return new URL(currentHref).search; },
      get pathname() { return new URL(currentHref).pathname; },
    },
    history: { pushState: () => {}, replaceState: () => {} },
  };

  try {
    const routeFlow = routeFlowMod.createQuakeRouteFlow({
      applyView: () => {},
      clearStartupState: () => {},
      currentMapName: () => "e1m1",
      currentView: () => ({ origin: [0, 0, 0], rotX: 90, rotY: 270 }),
      hasCurrentScene: () => true,
      hideMainMenu: () => { syncedRoutes.push("play"); },
      isDisposed: () => false,
      isLoading: () => loading,
      loadMap: async (mapName) => { loadedMaps.push(mapName); },
      mapExists: () => true,
      menuEnabled: true,
      setAssetsRegenerating: () => {},
      setGameplayStarted: () => {},
      setLoadingError: () => {},
      showMainMenu: () => { syncedRoutes.push("menu"); },
      startMap: () => "start",
      viewFromUrlView: (v) => v,
      viewToUrlView: (v) => v,
    });

    // Browser Back fires while e1m1 is still loading -> queued, not dropped!
    routeFlow.handlePopState();
    assert.deepEqual(loadedMaps, [], "should not start load while another load is active");

    // User hits Back again to e1m3 before load finishes -> latest URL wins on flush.
    currentHref = "http://localhost/?map=e1m3";
    routeFlow.handlePopState();

    loading = false;
    routeFlow.flushPendingPopState();
    await Promise.resolve();
    await Promise.resolve();

    assert.deepEqual(loadedMaps, ["e1m3"], "queued popstate must flush to latest browser URL");
    assert.deepEqual(syncedRoutes, ["play"]);
  } finally {
    globalThis.window = origWindow;
  }
});

test("createQuakeSceneMountFlow validates collision before disposing the currently mounted scene", () => {
  let disposedCount = 0;
  let worldClearedCount = 0;

  const sceneMount = sceneMountMod.createQuakeSceneMountFlow({
    audio: { syncAmbientEntities: () => {} },
    damageableBrushes: { clear: () => {}, setup: () => {} },
    host: { style: { removeProperty: () => {} } },
    movers: { clear: () => {}, setup: () => {}, touchingDoorTriggerFields: () => [] },
    pickups: { clear: () => {}, spawn: () => {}, syncCollision: () => {} },
    player: {
      currentOrigin: () => [0, 0, 0],
      eyeHeight: () => 1.5,
      isDead: () => false,
      isGameplayPaused: () => false,
      pauseHazards: () => {},
      resetForSceneDispose: () => {},
      resetInventory: () => {},
      syncDrownHazard: () => false,
      syncHazard: () => false,
    },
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
    world: { clear: () => { worldClearedCount += 1; }, mount: () => {}, syncVisibility: () => {}, schedulePresentationResync: () => {} },
    afterMountScene: () => {},
    beforeDisposeScene: () => { disposedCount += 1; },
    clearPlayerDeath: () => {},
    clearPostControllerState: () => {},
    clearPreControllerState: () => {},
    currentModelLibrary: () => null,
    currentProgramMetadata: () => null,
    playerForward: () => [1, 0, 0],
    powerupActive: () => false,
    setCamera: () => {},
    syncCrosshairTarget: () => {},
    trace: () => {},
    transitionSerial: () => 0,
    focusCurrentMenu: () => {},
  });

  assert.throws(
    () => sceneMount.mountScene({ label: "broken-map", collision: null }),
    /missing collision data/,
  );
  assert.equal(disposedCount, 0, "failed collision preflight must not dispose current scene");
  assert.equal(worldClearedCount, 0, "failed collision preflight must not clear current world");
});

test("createQuakeSoundManifestFlow retries after transient failure and reloads when soundManifestUrl updates", async () => {
  const origFetch = globalThis.fetch;
  const origWarn = console.warn;
  console.warn = () => {};
  const applied = [];
  let manifestUrl = "/q/sounds.json";
  let attempt = 0;

  globalThis.fetch = async (url) => {
    attempt += 1;
    if (attempt === 1) throw new Error("transient network failure");
    return {
      ok: true,
      status: 200,
      json: async () => ({ version: 1, sounds: { "player/inh2o.wav": `${url}#inh2o` } }),
    };
  };

  try {
    const flow = soundManifestMod.createQuakeSoundManifestFlow({
      assetManifest: () => ({
        ...sessionMod.FALLBACK_QUAKE_ASSET_MANIFEST,
        assets: { ...sessionMod.FALLBACK_QUAKE_ASSET_MANIFEST.assets, soundManifestUrl: manifestUrl },
      }),
      audio: { setManifest: (m) => { applied.push(m); } },
      isDisposed: () => false,
    });

    // First attempt fails -> sets null, does NOT poison cache permanently.
    await flow.ensureLoaded();
    assert.equal(applied.at(-1), null);

    // Retry succeeds on same URL.
    await flow.ensureLoaded();
    assert.equal(applied.at(-1)?.sounds["player/inh2o.wav"], "/q/sounds.json#inh2o");

    // Repeat call for same loaded URL is deduplicated (no extra fetch).
    const attemptsBefore = attempt;
    await flow.ensureLoaded();
    assert.equal(attempt, attemptsBefore);

    // When asset manifest upgrades to a versioned soundManifestUrl, ensureLoaded fetches the new URL.
    manifestUrl = "/q/v2/sounds.json";
    await flow.ensureLoaded();
    assert.equal(applied.at(-1)?.sounds["player/inh2o.wav"], "/q/v2/sounds.json#inh2o");
  } finally {
    globalThis.fetch = origFetch;
    console.warn = origWarn;
  }
});

test("renderBundleMesh evicts failed leafFrameStyles, stylesheet link, and image preload caches so retries succeed", async () => {
  const origFetch = globalThis.fetch;
  const origDocument = globalThis.document;
  const origImage = globalThis.Image;
  const origHTMLLinkElement = globalThis.HTMLLinkElement;

  class FakeLinkElement {
    constructor() {
      this.rel = "";
      this.href = "";
      this.isConnected = true;
      this.sheet = null;
      this.listeners = new Map();
      this.removed = false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    emit(type) {
      for (const fn of [...(this.listeners.get(type) ?? [])]) fn();
    }
    remove() {
      this.removed = true;
      this.isConnected = false;
    }
  }

  const createdLinks = [];
  let linkAttempt = 0;
  globalThis.HTMLLinkElement = FakeLinkElement;
  globalThis.document = {
    head: {
      append(el) {
        createdLinks.push(el);
        linkAttempt += 1;
        queueMicrotask(() => {
          if (linkAttempt === 1) {
            el.emit("error");
          } else {
            el.sheet = {};
            el.emit("load");
          }
        });
      },
      querySelectorAll: () => [],
    },
    createElement: (tag) => (tag === "link" ? new FakeLinkElement() : { innerHTML: "", content: { querySelectorAll: () => [] } }),
    querySelectorAll: () => [],
  };

  let styleJsonAttempt = 0;
  globalThis.fetch = async () => {
    styleJsonAttempt += 1;
    if (styleJsonAttempt === 1) return { ok: false, status: 503 };
    return {
      ok: true,
      status: 200,
      json: async () => ({ version: 3, frames: [[]] }),
    };
  };

  let imgAttempt = 0;
  globalThis.Image = class FakeImage {
    constructor() {
      this.onload = null;
      this.onerror = null;
    }
    set src(_v) {
      imgAttempt += 1;
      queueMicrotask(() => {
        if (imgAttempt === 1) {
          this.onerror?.();
        } else {
          this.onload?.();
        }
      });
    }
    decode() {
      return Promise.resolve();
    }
  };

  try {
    const bundle = {
      assetUrls: ["/q/test-retry-tex.png"],
      assetUrlsComplete: true,
      leafFrameStylesIndex: 0,
      leafFrameStylesUrl: "/q/test-retry-frames.json",
      meshHtml: "",
      styleKey: "test-retry-style-key",
      styleUrl: "/q/test-retry-style.css",
    };

    // Attempt 1: leafFrameStyles fetch fails (503) -> must evict rejected promise; link error -> removed from DOM & cache.
    await assert.rejects(() => renderBundleMod.preloadQuakeRenderBundleAssets(bundle), /Could not load/);
    assert.equal(createdLinks.length, 1);
    assert.equal(createdLinks[0].removed, true, "errored stylesheet <link> must be removed for retry");

    // Attempt 2: leafFrameStyles + stylesheet link succeed; image errors on attempt 1 -> evicted from preload cache.
    await renderBundleMod.preloadQuakeRenderBundleAssets(bundle);
    assert.equal(createdLinks.length, 2, "errored stylesheet must be re-requested on retry");
    assert.equal(styleJsonAttempt, 2, "rejected leafFrameStyles promise must be evicted and retried");
    assert.equal(imgAttempt, 1);

    // Attempt 3: image retry runs because failed attempt 1 was evicted, and succeeds.
    await renderBundleMod.preloadQuakeRenderBundleAssets(bundle);
    assert.equal(imgAttempt, 2, "failed image preload must be evicted and retried");

    // Attempt 4: now succeeded -> cached, no extra image load.
    await renderBundleMod.preloadQuakeRenderBundleAssets(bundle);
    assert.equal(imgAttempt, 2, "succeeded image preload must remain cached");
  } finally {
    globalThis.fetch = origFetch;
    globalThis.document = origDocument;
    globalThis.Image = origImage;
    globalThis.HTMLLinkElement = origHTMLLinkElement;
  }
});

test("createQuakeRouteFlow escapes error screens when isLoadInFlight is false and suppresses stale route presentation", async () => {
  const origWindow = globalThis.window;
  let currentHref = "http://localhost/?map=e1m2";
  const fetches = [];
  const events = [];
  let loading = true; // e.g. error screen keeps loading overlay visible
  let currentMap = "e1m1";

  globalThis.window = {
    location: {
      get href() { return currentHref; },
      get search() { return new URL(currentHref).search; },
      get pathname() { return new URL(currentHref).pathname; },
    },
    history: { pushState: () => {}, replaceState: () => {} },
  };

  try {
    let routeFlow;
    const loader = sessionMod.createQuakeAppMapLoader({
      completeSceneReadiness: async (wp, _p, isStale) => {
        await wp;
        if (isStale?.()) return;
        loading = false;
      },
      createProgressTracker: () => ({ setStatus: () => {}, startTask: () => () => {} }),
      fetchScene: (_url, mapName) => {
        const d = deferred();
        fetches.push({ mapName, d });
        events.push(`fetch:${mapName}`);
        return d.promise;
      },
      hasPendingNavigation: () => routeFlow.hasPendingPopState(),
      isDisposed: () => false,
      mapLoadView: () => null,
      mountScene: (scene, onBeforeMount) => {
        onBeforeMount?.();
        events.push(`mount:${scene.label}`);
      },
      onCurrentMapChange: (m) => { currentMap = m; },
      onLoadSettled: () => routeFlow.flushPendingPopState(),
      preloadMapAssets: async () => {},
      preloadSceneAssets: async () => {},
      preloadWeapon: async () => "shotgun",
      resumeGameplayAfterMapLoad: () => {},
      sceneUrl: (m) => `/q/${m}.json`,
      setGameplayStarted: () => {},
      setLoading: (active) => { loading = active; },
      syncUrlView: () => {},
      updateUrl: (m, mode) => { events.push(`url:${m}:${mode}`); },
    });

    routeFlow = routeFlowMod.createQuakeRouteFlow({
      applyView: () => {},
      clearStartupState: () => {},
      currentMapName: () => currentMap,
      currentView: () => ({ origin: [0, 0, 0], rotX: 90, rotY: 270 }),
      hasCurrentScene: () => true,
      hideMainMenu: () => { events.push("hideMainMenu"); },
      isDisposed: () => false,
      isLoadInFlight: () => loader.isLoadInFlight(),
      isLoading: () => loading,
      loadMap: (m, o) => loader.loadMap(m, o),
      mapExists: () => true,
      menuEnabled: true,
      setAssetsRegenerating: () => {},
      setGameplayStarted: () => {},
      setLoadingError: (e) => { events.push(`error:${e.message}`); },
      showMainMenu: () => { events.push("showMainMenu"); },
      startMap: () => "start",
      viewFromUrlView: (v) => v,
      viewToUrlView: (v) => v,
    });

    // Error screen has loading=true, but isLoadInFlight()=false -> popstate must escape immediately.
    routeFlow.handlePopState();
    assert.equal(fetches.length, 1);
    assert.equal(fetches[0].mapName, "e1m2");

    // Queue another popstate (e1m3) while e1m2 is in flight; e1m2 fails -> no error clobber, e1m3 starts cleanly.
    currentHref = "http://localhost/?map=e1m3";
    routeFlow.handlePopState();
    assert.equal(routeFlow.hasPendingPopState(), true);
    fetches[0].d.reject(new Error("e1m2 failed"));
    await flushMicrotasks();

    assert.equal(events.some((e) => e.startsWith("error:")), false, "aborted load error must not clobber queued popstate");
    assert.equal(fetches.length, 2);
    assert.equal(fetches[1].mapName, "e1m3");

    // Supersede routeFlow's e1m3 with direct loadMap("e1m4") -> stale e1m3 must not syncPresentation.
    const pDirect = loader.loadMap("e1m4");
    fetches[2].d.resolve({ label: "e1m4" });
    assert.equal(await pDirect, true);
    const hideCountAfterDirect = events.filter((e) => e === "hideMainMenu").length;
    fetches[1].d.resolve({ label: "e1m3" });
    await flushMicrotasks();
    assert.equal(events.filter((e) => e === "hideMainMenu").length, hideCountAfterDirect);
  } finally {
    globalThis.window = origWindow;
  }
});

test("saveSession.load aborts cleanly when its same-map loadMap call is superseded", async () => {
  const origWindow = globalThis.window;
  const store = new Map();
  store.set("cssquake.save.v1", JSON.stringify({
    version: 1,
    savedAt: 1700000000000,
    mapName: "e1m2",
    view: { origin: [10, 20, 30], rotX: 90, rotY: 180 },
    player: { health: 77 },
    pickups: {},
    shootables: {},
    movers: {},
    targets: {},
  }));
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
  };

  try {
    const fetches = [];
    let currentMap = "e1m1";
    let currentScene = { label: "e1m1" };
    const appliedSlots = [];
    const notifications = [];

    const loader = sessionMod.createQuakeAppMapLoader({
      completeSceneReadiness: async (wp, _p, isStale) => {
        await wp;
        if (isStale?.()) return;
      },
      createProgressTracker: () => ({ setStatus: () => {}, startTask: () => () => {} }),
      fetchScene: (_url, mapName) => {
        const d = deferred();
        fetches.push({ mapName, d });
        return d.promise;
      },
      isDisposed: () => false,
      mapLoadView: () => null,
      mountScene: (scene, onBeforeMount) => {
        onBeforeMount?.();
        currentScene = scene;
      },
      onCurrentMapChange: (m) => { currentMap = m; },
      preloadMapAssets: async () => {},
      preloadSceneAssets: async () => {},
      preloadWeapon: async () => "shotgun",
      resumeGameplayAfterMapLoad: () => {},
      sceneUrl: (m) => `/q/${m}.json`,
      setGameplayStarted: () => {},
      setLoading: () => {},
      syncUrlView: () => {},
      updateUrl: () => {},
    });

    const saveSession = saveSessionMod.createCssQuakeSaveSession({
      activeWeaponView: () => ({ rotX: 90, rotY: 270 }),
      canSaveNow: () => true,
      clearAttackInput: () => {},
      clearBonusOverlay: () => {},
      clearCrouchInput: () => {},
      clearCrosshairHit: () => {},
      clearCrosshairTarget: () => {},
      clearLevelComplete: () => {},
      clearMegahealthRot: () => {},
      clearMobileMoveInput: () => {},
      clearMoveInput: () => {},
      clearPlayerDeath: () => {},
      clearPowerupTimers: () => {},
      clearWeaponViewPunch: () => {},
      currentMapName: () => currentMap,
      currentOrigin: () => [0, 0, 0],
      hasCurrentScene: (m) => Boolean(currentScene && (!m || currentMap === m)),
      loadMap: (m, o) => loader.loadMap(m, o),
      mapExists: () => true,
      notify: (msg) => { notifications.push(msg); },
      resetActiveTriggers: () => {},
      resetWeapons: () => {},
      reschedulePowerupTimers: () => {},
      restoreDamageableBrushes: () => {},
      restoreMovers: () => {},
      restorePickups: () => {},
      restorePlayer: (p) => { appliedSlots.push(p); },
      restoreShootables: () => {},
      restoreTargets: () => {},
      setGameplayStarted: () => {},
      snapshotDamageableBrushes: () => ({ brushes: [] }),
      snapshotMovers: () => ({}),
      snapshotPickups: () => ({}),
      snapshotPlayer: () => ({}),
      snapshotShootables: () => ({}),
      snapshotTargets: () => ({}),
      syncCrosshairTarget: () => {},
      syncHud: () => {},
      syncSceneCameraAt: () => {},
      syncShootablesVisibility: () => {},
      syncViewmodel: () => {},
      syncWorldVisibility: () => {},
      trace: () => {},
    });

    const pSave = saveSession.load();
    const pFresh = loader.loadMap("e1m2");
    fetches[1].d.resolve({ label: "e1m2-fresh" });
    assert.equal(await pFresh, true);
    fetches[0].d.resolve({ label: "e1m2-stale" });
    assert.equal(await pSave, false);

    assert.equal(currentScene.label, "e1m2-fresh");
    assert.deepEqual(appliedSlots, []);
    assert.deepEqual(notifications, []);
  } finally {
    globalThis.window = origWindow;
  }
});

test("renderBundleMesh evicts bad leafFrameStyles version/frame and handles /q/v2 asset root without double-prefixing", async () => {
  const origFetch = globalThis.fetch;
  const origDocument = globalThis.document;
  const origImage = globalThis.Image;

  globalThis.document = {
    head: { append: () => {}, querySelectorAll: () => [] },
    createElement: () => ({ innerHTML: "", content: { querySelectorAll: () => [] } }),
    querySelectorAll: () => [],
  };

  let versionAttempt = 0;
  let frameAttempt = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("bad-ver")) {
      versionAttempt += 1;
      return { ok: true, status: 200, json: async () => ({ version: versionAttempt === 1 ? 999 : 3, frames: [[]] }) };
    }
    frameAttempt += 1;
    return { ok: true, status: 200, json: async () => ({ version: 3, frames: frameAttempt === 1 ? [] : [[]] }) };
  };

  const fetchedSrcs = [];
  globalThis.Image = class FakeImage {
    set src(v) {
      fetchedSrcs.push(v);
      queueMicrotask(() => this.onload?.());
    }
    decode() { return Promise.resolve(); }
  };

  try {
    const badVerBundle = { assetUrls: [], assetUrlsComplete: true, leafFrameStylesIndex: 0, leafFrameStylesUrl: "/q/bad-ver.json", meshHtml: "" };
    await assert.rejects(() => renderBundleMod.preloadQuakeRenderBundleAssets(badVerBundle), /version 999/);
    await renderBundleMod.preloadQuakeRenderBundleAssets(badVerBundle);
    assert.equal(versionAttempt, 2);

    const missingFrameBundle = { assetUrls: [], assetUrlsComplete: true, leafFrameStylesIndex: 0, leafFrameStylesUrl: "/q/missing-frame.json", meshHtml: "" };
    await assert.rejects(() => renderBundleMod.preloadQuakeRenderBundleAssets(missingFrameBundle), /missing frame 0/);
    await renderBundleMod.preloadQuakeRenderBundleAssets(missingFrameBundle);
    assert.equal(frameAttempt, 2);

    const rbV2 = await importTsModule("src/runtime/renderBundleMesh.ts", {
      define: { "import.meta.env.VITE_QUAKE_ASSET_ROOT": JSON.stringify("/q/v2") },
    });
    let taskStarts = 0;
    const progress = { startTask: () => { taskStarts += 1; return () => {}; } };
    const v2Bundle = { assetUrls: ["/q/tex-idempotent.png"], assetUrlsComplete: true, meshHtml: "" };
    await rbV2.preloadQuakeRenderBundleAssets(v2Bundle, progress);
    await rbV2.preloadQuakeRenderBundleAssets(v2Bundle, progress);
    assert.deepEqual(fetchedSrcs, ["/q/v2/tex-idempotent.png"]);
    assert.equal(taskStarts, 1);
  } finally {
    globalThis.fetch = origFetch;
    globalThis.document = origDocument;
    globalThis.Image = origImage;
  }
});

test("createQuakeSoundManifestFlow resists ABA races and ignores writes after dispose", async () => {
  const origFetch = globalThis.fetch;
  const origWarn = console.warn;
  console.warn = () => {};
  let disposed = false;
  let manifestUrl = "/q/sounds.json";
  const applied = [];
  const req1 = deferred();
  const req2 = deferred();
  const req3 = deferred();
  let call = 0;

  globalThis.fetch = () => {
    call += 1;
    if (call === 1) return req1.promise;
    if (call === 2) return req2.promise;
    return req3.promise;
  };

  try {
    const flow = soundManifestMod.createQuakeSoundManifestFlow({
      assetManifest: () => ({
        ...sessionMod.FALLBACK_QUAKE_ASSET_MANIFEST,
        assets: { ...sessionMod.FALLBACK_QUAKE_ASSET_MANIFEST.assets, soundManifestUrl: manifestUrl },
      }),
      audio: { setManifest: (m) => { applied.push(m); } },
      isDisposed: () => disposed,
    });

    const p1 = flow.ensureLoaded();
    manifestUrl = "/q/v2/sounds.json";
    const p2 = flow.ensureLoaded();
    req2.resolve({ ok: true, status: 200, json: async () => ({ version: 2, sounds: { "s.wav": "v2" } }) });
    await p2;

    manifestUrl = "/q/sounds.json";
    const p3 = flow.ensureLoaded();
    req3.resolve({ ok: true, status: 200, json: async () => ({ version: 1, sounds: { "s.wav": "v1-fresh" } }) });
    await p3;

    // Stale req1 fails after req3 succeeded on the same URL -> must NOT wipe req3's manifest.
    req1.reject(new Error("stale req1 timeout"));
    await p1;
    assert.equal(applied.at(-1)?.sounds?.["s.wav"], "v1-fresh");

    // Disposed flow ignores further ensureLoaded calls.
    disposed = true;
    manifestUrl = "/q/v3/sounds.json";
    await flow.ensureLoaded();
    assert.equal(applied.at(-1)?.sounds?.["s.wav"], "v1-fresh");
  } finally {
    globalThis.fetch = origFetch;
    console.warn = origWarn;
  }
});

test("createQuakeLoadingFlow exits waitForReadiness without console pollution when superseded", async () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origPerformance = globalThis.performance;

  let rafQueue = [];
  let nowMs = 1000;
  const makeEl = () => {
    const attrs = new Map();
    const classes = new Set();
    return {
      hidden: false,
      textContent: "",
      style: { setProperty: () => {}, removeProperty: () => {} },
      classList: {
        add: (...n) => n.forEach((x) => classes.add(x)),
        remove: (...n) => n.forEach((x) => classes.delete(x)),
        contains: (n) => classes.has(n),
        toggle: (n, f) => (f ? classes.add(n) : classes.delete(n)),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      removeAttribute: (k) => attrs.delete(k),
      append: () => {},
    };
  };

  const progressEl = makeEl();
  globalThis.document = {
    body: makeEl(),
    createDocumentFragment: () => makeEl(),
    createElement: () => makeEl(),
  };
  globalThis.performance = { now: () => nowMs };
  globalThis.window = {
    requestAnimationFrame: (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    },
    cancelAnimationFrame: () => {},
    setTimeout: (fn) => { queueMicrotask(fn); return 1; },
    clearTimeout: () => {},
  };

  try {
    const loadingChanges = [];
    const loadingFlow = loadingFlowMod.createQuakeLoadingFlow({
      dom: {
        loadingOverlay: makeEl(),
        loadingStatus: makeEl(),
        loadingProgress: progressEl,
        loadingProgressFill: makeEl(),
        loadingAction: makeEl(),
        mainMenu: makeEl(),
      },
      initialLoading: false,
      previewEnabled: false,
      currentMapName: () => "e1m1",
      hasCurrentResult: () => true,
      isDisposed: () => false,
      isGameplayStarted: () => false,
      isLevelTransitionActive: () => false,
      isMainMenuOpen: () => false,
      isMenuPanelOpen: () => false,
      clearAttackInput: () => {},
      clearBonusOverlay: () => {},
      clearCrosshairTarget: () => {},
      clearCrouchInput: () => {},
      clearDebugFlyInput: () => {},
      clearMobileMoveInput: () => {},
      clearMoveInput: () => {},
      clearWeaponViewPunch: () => {},
      hideStatsOverlay: () => {},
      onLoadingChange: (active) => { loadingChanges.push(active); },
      renderBitmapText: () => {},
      setControlsLoading: () => {},
      syncCrosshairTarget: () => {},
      syncDebugFlyMode: () => {},
      syncStatsOverlayAvailability: () => {},
      trace: () => {},
    });

    let stale = false;
    loadingFlow.setLoading(true);
    const tracker = loadingFlow.createProgressTracker("World e1m1.bsp");
    const readinessPromise = loadingFlow.completeSceneReadiness(
      Promise.resolve("shotgun"),
      async (wp) => { await wp; },
      tracker,
      () => stale,
    );
    await flushMicrotasks();
    assert.equal(rafQueue.length, 1);

    // Supersede while waiting in waitForReadiness -> next rAF exits cleanly with no setLoading(false) or progress change.
    stale = true;
    const ariaBefore = progressEl.getAttribute("aria-valuenow");
    const cb = rafQueue.shift();
    nowMs += 16;
    cb(nowMs);
    await readinessPromise;

    assert.equal(progressEl.getAttribute("aria-valuenow"), ariaBefore);
    assert.deepEqual(loadingChanges, [true]);
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    globalThis.performance = origPerformance;
  }
});
