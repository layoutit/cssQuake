import type { QuakeSoundController, QuakeSoundManifest } from "../audio";
import type { QuakeAssetManifest } from "./session";

export interface QuakeSoundManifestFlowOptions {
  assetManifest(): QuakeAssetManifest;
  audio: QuakeSoundController;
  isDisposed(): boolean;
}

export interface QuakeSoundManifestFlow {
  ensureLoaded(): Promise<void>;
}

export function createQuakeSoundManifestFlow(
  options: QuakeSoundManifestFlowOptions,
): QuakeSoundManifestFlow {
  let soundManifestPromise: Promise<void> | null = null;
  let inFlightUrl: string | null = null;
  let loadedUrl: string | null = null;
  let requestGeneration = 0;

  function ensureLoaded(): Promise<void> {
    if (options.isDisposed()) return Promise.resolve();
    const url = options.assetManifest().assets.soundManifestUrl ?? null;
    if (!url) {
      requestGeneration += 1;
      soundManifestPromise = null;
      inFlightUrl = null;
      loadedUrl = null;
      options.audio.setManifest(null);
      return Promise.resolve();
    }
    if (loadedUrl === url) return Promise.resolve();
    if (soundManifestPromise && inFlightUrl === url) return soundManifestPromise;
    const generation = ++requestGeneration;
    inFlightUrl = url;
    const activePromise = loadSoundManifest(url, generation).finally(() => {
      if (soundManifestPromise === activePromise) {
        soundManifestPromise = null;
        inFlightUrl = null;
      }
    });
    soundManifestPromise = activePromise;
    return activePromise;
  }

  async function loadSoundManifest(url: string, generation: number): Promise<void> {
    const isCurrent = (): boolean =>
      !options.isDisposed() &&
      generation === requestGeneration &&
      options.assetManifest().assets.soundManifestUrl === url;
    try {
      const response = await fetch(url);
      if (response.status === 404) {
        if (isCurrent()) {
          loadedUrl = null;
          options.audio.setManifest(null);
        }
        return;
      }
      if (!response.ok) throw new Error(`Could not load ${url}.`);
      const manifest = normalizeQuakeSoundManifest(await response.json());
      if (!isCurrent()) return;
      loadedUrl = url;
      options.audio.setManifest(manifest);
    } catch (error) {
      console.warn(error);
      if (isCurrent()) {
        loadedUrl = null;
        options.audio.setManifest(null);
      }
    }
  }

  return {
    ensureLoaded,
  };
}

function normalizeQuakeSoundManifest(value: unknown): QuakeSoundManifest {
  const sounds: Record<string, string> = {};
  if (isRecord(value) && isRecord(value.sounds)) {
    for (const [key, url] of Object.entries(value.sounds)) {
      if (typeof url === "string") sounds[key] = url;
    }
  }
  return {
    version: isRecord(value) && typeof value.version === "number" ? value.version : 1,
    sounds,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
