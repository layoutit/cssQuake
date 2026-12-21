import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { importTsModule } from "../importTsModule.mjs";

globalThis.__POLYCSS_VERSION__ ??= "0.0.0-test";
const { createQuakeWorldController } = await importTsModule("src/runtime/world.ts");
const { flashQuakeShootable, countQuakeShootableHandles, forEachQuakeShootableHandle } =
  await importTsModule("src/runtime/shootables/presentation.ts");
const { createQuakeEffectSpriteFlow } = await importTsModule("src/runtime/app/effectSpriteFlow.ts");
const { createQuakeShootablesController } = await importTsModule("src/runtime/shootables.ts", {
  define: { "import.meta.env.DEV": "false" },
});
const noop = () => {};

function installDom(t) {
  const window = new Window({ url: "http://localhost/?map=start" });
  const requested = [];
  const previous = new Map();
  class Image {
    set src(url) {
      requested.push(url);
      this.onload?.();
    }
    async decode() {}
  }
  const globals = {
    window, Image, getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  };
  for (const name of ["document", "HTMLElement", "Element", "Node", "MutationObserver"]) {
    globals[name] = window[name];
  }
  for (const [name, value] of Object.entries(globals)) {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  t.after(() => {
    window.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return requested;
}

function mountWorld(animated = false) {
  const sceneElement = document.createElement("div");
  document.body.append(sceneElement);
  const world = createQuakeWorldController({
    applyMoverLeafTransform: noop, getOrigin: () => [0, 0, 0], sceneElement,
    syncButtonLeafVisual: noop, syncPickupsVisibility: noop,
  });
  const groups = [{ key: "one", faces: new Set([0]) }, { key: "both", faces: new Set([0, 1]) }];
  const pages = [0, 1].map(index => ({ index, url: `/q/page${index}.png`, varName: `--bg${index}` }));
  const leafPageIndexes = [0, 1];
  world.mount({
    label: "start",
    renderBundle: {
      assetUrls: [], leafCount: 2, polygonCount: 2,
      leafMetadata: [{ f: 0, m: 0 }, { f: 1, m: 41 }],
      meshHtml: `<div class="polycss-mesh">
        <s data-f="0" data-poly-index="0" style="background-image:url(/q/first.png);--pnx:1"></s>
        <s data-f="1" data-poly-index="1" style="background-image:url(/q/second.png);--pnx:1"
          ${animated ? 'data-sprite="/q/anim.png" data-frames="2"' : ""}></s></div>`,
      atlasResidency: {
        mode: "pvs-pages", pages, leafPageIndexes,
        visibilityLeafPages: [[0], [0, 1]], visibilityLeafPrewarmPages: [[0], [0, 1]],
      },
    },
    visibility: {
      sourceFaceIndicesForRenderFace: index => [index],
      leafIndexAt: ([x]) => x,
      visibleFaceGroupAt: ([x]) => groups[x],
      visibleLeavesAt: ([x]) => groups[x].faces,
    },
  });
  return { world, pages, leafPageIndexes };
}

test("100 same-key world syncs skip style reads, URL parsing and atlas scans, while waits preload mounted leaves", async (t) => {
  const requested = installDom(t);
  const { world, pages, leafPageIndexes } = mountWorld();
  const origin = [0, 0, 0];
  world.syncVisibilityAt(origin, true);
  const getAttribute = t.mock.method(Element.prototype, "getAttribute");
  pages.map = t.mock.fn(pages.map);
  const original = globalThis.URLSearchParams;
  let parses = 0;
  globalThis.URLSearchParams = class extends original {
    constructor(...args) { super(...args); parses++; }
  };
  t.after(() => { globalThis.URLSearchParams = original; });
  let pageReads = 0;
  Object.defineProperty(leafPageIndexes, 0, { get() { pageReads++; return 0; } });
  const styleReads = () => getAttribute.mock.calls.filter(call => call.arguments[0] === "style").length;
  for (let i = 0; i < 100; i++) world.syncVisibilityAt(origin);
  assert.equal(styleReads(), 0);
  assert.equal(parses, 0);
  assert.equal(pages.map.mock.callCount(), 0);
  assert.equal(pageReads, 0);
  assert.ok(!requested.includes("/q/first.png"));
  await world.waitForVisibleTextures();
  assert.ok(requested.includes("/q/first.png"), requested.join(", "));
  assert.ok(!requested.includes("/q/second.png"));
  assert.equal(styleReads(), 1);
  await world.waitForVisibleTextures();
  assert.equal(styleReads(), 1);

  window.history.replaceState(null, "", "?map=next");
  const before = parses;
  world.syncVisibilityAt([1, 0, 0]);
  world.syncVisibilityAt([1, 0, 0]);
  assert.equal(parses - before, 1);
  assert.equal(pages.map.mock.callCount(), 1);
  assert.ok(pageReads > 0);
  await world.waitForVisibleTextures();
  assert.ok(requested.includes("/q/second.png"));
  world.clear();
});

test("world leaves are stripped once across PVS changes, model hide/reveal and all presentation resyncs", async (t) => {
  installDom(t);
  const remove = t.mock.method(Element.prototype, "removeAttribute");
  const { world } = mountWorld();
  const leaves = [world.modelLeaves(0)[0], world.modelLeaves(41)[0]];
  const styleRemovals = leaves.map(({ element }) => t.mock.method(element.style, "removeProperty"));
  world.syncVisibilityAt([0, 0, 0]);
  assert.equal(leaves[1].element.isConnected, false);
  world.syncVisibilityAt([1, 0, 0]);
  assert.equal(leaves[1].element.isConnected, true);
  world.setModelHidden(41, true);
  assert.equal(leaves[1].element.isConnected, false);
  world.setModelHidden(41, false);
  world.syncVisibilityAt([1, 0, 0], true);
  const tasks = [];
  t.mock.method(window, "setTimeout", callback => tasks.push(callback));
  const resync = world.schedulePresentationResync();
  assert.ok(tasks.length);
  for (const task of tasks) task();
  await resync;
  for (const { element } of leaves) {
    assert.ok(element.isConnected);
    assert.equal(element.style.getPropertyValue("--pnx"), "");
    for (const name of ["data-poly-index", "data-f", "data-tex"]) {
      assert.equal(remove.mock.calls.filter(call => call.this === element && call.arguments[0] === name).length, 1, name);
    }
  }
  for (const removeProperty of styleRemovals) {
    assert.ok(!removeProperty.mock.calls.some(call => call.arguments[0] === "--pnx"));
  }
  world.clear();
});

test("world.clear disconnects mesh and animated texture observers and cancels pending presentation", (t) => {
  installDom(t);
  const observers = [];
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
  };
  const cancel = t.mock.method(window, "cancelAnimationFrame");
  const { world } = mountWorld(true);
  const element = document.createElement("div");
  world.pixelate({ element });
  assert.equal(observers.length, 2);
  const meshObserver = observers.find(observer => observer.target === element);
  meshObserver.callback([{ target: element }]);
  world.clear();
  assert.ok(observers.every(observer => observer.disconnected));
  assert.equal(cancel.mock.callCount(), 1);
});

test("visibleLeavesAt reuses each leaf's PVS set when the camera returns", async () => {
  const { buildVisibility } = await importTsModule("src/prepare/visibility.ts");
  const bounds = { x: 0, y: 0, z: 0 };
  const visibility = buildVisibility(
    [{ normal: { x: 1, y: 0, z: 0 }, dist: 0 }, { normal: { x: 0, y: 1, z: 0 }, dist: 0 }],
    [{ plane: 0, children: [-1, 1] }, { plane: 1, children: [-2, -3] }],
    [
      { contents: 0, visOffset: 0, mins: bounds, maxs: bounds, firstMarkSurface: 0, markSurfaceCount: 0 },
      { contents: 0, visOffset: 1, mins: bounds, maxs: bounds, firstMarkSurface: 0, markSurfaceCount: 0 },
      { contents: 0, visOffset: -1, mins: bounds, maxs: bounds, firstMarkSurface: 0, markSurfaceCount: 0 },
    ],
    [],
    new Uint8Array([1, 2]),
    [],
    [],
    bounds,
  );
  assert.ok(visibility);

  const first = visibility.visibleLeavesAt([1, 0, 0]);
  assert.deepEqual([...first], [0, 1]);
  const second = visibility.visibleLeavesAt([-1, 0, 0]);
  assert.deepEqual([...second], [1, 2]);
  assert.equal(visibility.visibleLeavesAt([-1, -1, 0]), null);
  assert.strictEqual(visibility.visibleLeavesAt([2, 0, 0]), first);
  assert.strictEqual(visibility.visibleLeavesAt([-2, 0, 0]), second);
});

const { createQuakeShootablePrewarmLeavesAt } = await importTsModule(
  "src/runtime/shootables/prewarmLeaves.ts",
);
const { createQuakeMoversController } = await importTsModule("src/runtime/movers.ts");

test("shootable prewarm leaves cache by scene, leaf, and open-mover revision", (t) => {
  installDom(t);
  const mover = createQuakeMoversController({
    applyState: noop,
    fireTarget: noop,
    groupUnlocked: () => true,
    playerBlocks: () => false,
  });
  const door = {
    classname: "func_door",
    index: 7,
    model: "*1",
    modelIndex: 1,
    properties: { classname: "func_door", model: "*1", speed: "100", wait: "-1" },
  };
  t.after(() => mover.clear());
  mover.setup([door], [{
    faceCount: 0,
    firstFace: 0,
    headNodes: [0, 0, 0, 0],
    hulls: [],
    index: 1,
    mins: { x: 0, y: 0, z: 0 },
    maxs: { x: 64, y: 16, z: 16 },
    origin: { x: 0, y: 0, z: 0 },
  }], { x: 0, y: 0, z: 0 });

  let visibleCalls = 0;
  const makeScene = (id) => ({
    id,
    visibility: {
      leafIndexAt: (point) => point[0] < 10 ? 0 : 1,
      metadata: {
        leaves: [
          { adjacentLeafIndexes: [1], leafIndex: 0, visibleLeafIndexes: [0] },
          { adjacentLeafIndexes: [2], leafIndex: 1, visibleLeafIndexes: [1] },
          { adjacentLeafIndexes: [], leafIndex: 2, visibleLeafIndexes: [2] },
        ],
      },
      visibleLeavesAt: (point) => {
        visibleCalls++;
        return new Set([point[0] < 10 ? 0 : 1]);
      },
    },
  });
  let scene = makeScene(1);
  const prewarmLeavesAt = createQuakeShootablePrewarmLeavesAt({
    getEntity: (entityIndex) => entityIndex === door.index ? door : undefined,
    getMovers: () => mover,
    getScene: () => scene,
    modelLeaves: () => [{ leafIndex: 2 }],
  });

  mover.debugStats = () => { throw new Error("prewarm must not clone mover stats"); };
  const first = prewarmLeavesAt([0, 0, 0]);
  assert.deepEqual([...first], [0, 1]);
  assert.equal(prewarmLeavesAt([1, 0, 0]), first);
  assert.equal(visibleCalls, 1, "same scene/leaf/revision is a cache hit before visibleLeavesAt");

  assert.equal(mover.activateEntity(door.index), true);
  const opened = prewarmLeavesAt([0, 0, 0]);
  assert.notEqual(opened, first);
  assert.ok(opened?.has(2), "an opening door contributes its model leaves");
  assert.equal(visibleCalls, 2, "door opening invalidates the cache");

  const snapshot = mover.snapshotProgress();
  snapshot.movers[0].mode = "closed";
  mover.restoreProgress(snapshot);
  assert.deepEqual([...prewarmLeavesAt([0, 0, 0])], [0, 1]);
  assert.equal(visibleCalls, 3, "restore to closed invalidates the cache");

  prewarmLeavesAt([20, 0, 0]);
  assert.equal(visibleCalls, 4, "leaf transition invalidates the cache");
  scene = makeScene(2);
  prewarmLeavesAt([20, 0, 0]);
  assert.equal(visibleCalls, 5, "scene transition invalidates the cache");
});

test("flashQuakeShootable has no forced layout or dead hurt-class churn", (t) => {
  installDom(t);
  const element = document.createElement("div");
  Object.defineProperty(element, "offsetWidth", {
    configurable: true,
    get() { throw new Error("flashQuakeShootable must not read offsetWidth"); },
  });
  flashQuakeShootable({ handle: { element } });
  assert.equal(element.classList.contains("quake-shootable-hurt"), false);
});

test("unchanged shootable visibility skips the debug snapshot sorts", (t) => {
  installDom(t);
  const shootables = createQuakeShootablesController({
    addMesh: () => null,
    damagePlayer: () => false,
    fireTarget: noop,
    floorAt: () => 0,
    getPlayerEyeHeight: () => 1,
    getPlayerForward: () => [1, 0, 0],
    getPlayerOrigin: () => [0, 0, 0],
    hasLineOfSight: () => true,
    isInPlayerView: () => true,
    leafIndexAt: () => 0,
    monsterRuntimeEnabled: () => false,
    pixelate: noop,
    pointToPoly: (point) => [point.x, point.y, point.z],
    schedulePresentationResync: noop,
    shouldSpawn: () => true,
    visibleLeavesAt: () => new Set([0]),
  });
  const origin = [0, 0, 0];
  shootables.syncVisibility(origin, true);
  const originalSort = Array.prototype.sort;
  const sort = t.mock.fn(originalSort);
  Array.prototype.sort = sort;
  t.after(() => { Array.prototype.sort = originalSort; });
  shootables.syncVisibility(origin);
  // Four candidate sorts and two selection-key sorts are part of visibility itself.
  assert.equal(sort.mock.callCount(), 6);
  window.history.replaceState(null, "", "?debug");
  sort.mock.resetCalls();
  shootables.syncVisibility(origin);
  assert.equal(sort.mock.callCount(), 6 + 11, "debug still records the complete snapshot");
});

test("shootable handles include the active handle just once with or without frame handles", () => {
  const handle = {};
  const other = {};
  for (const [active, frames, expected] of [[null, [], []], [handle, [], [handle]], [handle, [handle, other], [handle, other]]]) {
    const state = { handle: active, frameHandles: new Map(frames.entries()) };
    const seen = [];
    forEachQuakeShootableHandle(state, item => seen.push(item));
    assert.deepEqual(seen, expected);
    assert.equal(countQuakeShootableHandles(state), expected.length);
  }
});

test("effect sprite flow batches active explosion viewport reads before writes", async (t) => {
  installDom(t);
  const writes = [];
  const reads = [];
  const layer = document.createElement("div");
  Object.defineProperty(layer, "clientWidth", {
    configurable: true,
    get() { reads.push(writes.length); return 800; },
  });
  Object.defineProperty(layer, "clientHeight", {
    configurable: true,
    get() { reads.push(writes.length); return 600; },
  });
  const sprite = {
    sourcePath: "explosion",
    texture: { url: "explosion.png", width: 64, height: 32 },
    frames: [0, 1].map(index => ({ index, width: 32, height: 32, x: 32 * index, y: 0 })),
    frameDurationMs: 100,
  };
  t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    json: async () => ({ explosionSprite: "explosion", sprites: { explosion: sprite } }),
  }));
  let tick;
  globalThis.requestAnimationFrame = callback => { tick = callback; return 1; };
  globalThis.cancelAnimationFrame = noop;
  const flow = createQuakeEffectSpriteFlow({
    canShow: () => true,
    decodeImage: async () => undefined,
    effectSpritesUrl: () => "/q/effects.json",
    isGameplayPaused: () => false,
    layer,
    maxSprites: 2,
    now: () => 1000,
    viewOrigin: () => [0, 0, 0],
    viewRotation: () => ({ rotX: 90, rotY: 270 }),
  });
  try {
    assert.equal(await flow.preload(), true);
    for (const node of layer.children) {
      for (const key of ["width", "height"]) {
        Object.defineProperty(node.style, key, { configurable: true, set: () => writes.push(key) });
      }
      flow.spawnExplosion({ origin: [0, 4, 0] });
      assert.deepEqual(reads, [0, 0]);
      assert.deepEqual(writes, ["width", "height"]);
      reads.length = writes.length = 0;
    }
    tick(1100);
    assert.deepEqual(reads, [0, 0]);
    assert.deepEqual(writes, ["width", "height", "width", "height"]);
  } finally {
    flow.dispose();
  }
});
