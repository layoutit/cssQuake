import {
  syncQuakeHud as syncQuakeHudElements,
  type QuakeHudElements,
  type QuakePlayerInventory,
} from "../hud";
import type { QuakeWaterTintKind } from "../hazards";
import type { QuakePlayerDamageFeedback } from "../player";

const DEFAULT_QUAKE_HUD_DAMAGE_CUE_MS = 900;
const DEFAULT_QUAKE_HUD_DAMAGE_FLASH_MS = 260;
const DEFAULT_QUAKE_BONUS_FLASH_HOLD_MS = 80;

type QuakeHudTraceDetails = Record<string, unknown>;

export interface QuakeHudFlowOptions {
  bonusFlashHoldMs?: number;
  bonusOverlay: HTMLElement | null;
  classicHud: HTMLElement | null;
  currentServerFlags?: () => number;
  damageCueMs?: number;
  damageFlashMs?: number;
  damageOverlay: HTMLElement | null;
  hudElements: QuakeHudElements;
  inventory: () => QuakePlayerInventory;
  isPlayerDead: () => boolean;
  playDamageViewFeedback: (feedback: QuakePlayerDamageFeedback | undefined) => void;
  playDrownPainSound?: () => void;
  playPainSound: () => void;
  syncActiveWeaponViewModel: () => void;
  trace: (label: string, details?: QuakeHudTraceDetails) => void;
  waterOverlay?: HTMLElement | null;
}

export interface QuakeHudFlow {
  clearBonusOverlay: () => void;
  clearDeathDamageFeedback: () => void;
  dispose: () => void;
  flashDamageFeedback: (feedback?: QuakePlayerDamageFeedback) => void;
  flashBonusOverlay: () => void;
  onDamageFlash: (active: boolean, feedback?: QuakePlayerDamageFeedback) => void;
  setWaterTint: (kind: QuakeWaterTintKind | null) => void;
  showDeathDamageFeedback: () => void;
  sync: () => void;
}

export function createQuakeHudFlow(options: QuakeHudFlowOptions): QuakeHudFlow {
  const damageCueMs = options.damageCueMs ?? DEFAULT_QUAKE_HUD_DAMAGE_CUE_MS;
  const damageFlashMs = options.damageFlashMs ?? DEFAULT_QUAKE_HUD_DAMAGE_FLASH_MS;
  const bonusFlashHoldMs = options.bonusFlashHoldMs ?? DEFAULT_QUAKE_BONUS_FLASH_HOLD_MS;
  let damageTimer: number | null = null;
  let damageSerial = 0;
  let damageFlashTimer: number | null = null;
  let damageFlashSerial = 0;
  let damageCueActive = false;
  let bonusTimer: number | null = null;
  let bonusSerial = 0;
  let activeWaterTint: QuakeWaterTintKind | null = null;

  function setWaterTint(kind: QuakeWaterTintKind | null): void {
    if (activeWaterTint === kind) return;
    activeWaterTint = kind;
    const overlay = options.waterOverlay;
    if (!overlay) return;
    if (kind) {
      overlay.setAttribute?.("data-liquid", kind);
      overlay.classList.add("quake-water-overlay-active");
    } else {
      overlay.classList.remove("quake-water-overlay-active");
    }
    options.trace("hud-water-overlay", { kind });
  }

  function clearDamageTimer(): void {
    if (damageTimer === null) return;
    window.clearTimeout(damageTimer);
    damageTimer = null;
  }

  function clearDamageFlashTimer(): void {
    damageFlashSerial += 1;
    if (damageFlashTimer === null) return;
    window.clearTimeout(damageFlashTimer);
    damageFlashTimer = null;
  }

  function setDamageCue(active: boolean): void {
    if (damageCueActive === active) return;
    damageCueActive = active;
    options.trace("hud-damage-cue", { active });
    if (active) {
      options.classicHud?.classList.add("quake-hud-damage");
    } else {
      options.classicHud?.classList.remove("quake-hud-damage");
    }
  }

  function setDamageOverlay(active: boolean): void {
    const overlay = options.damageOverlay;
    if (!overlay) return;
    const wasActive = overlay.classList.contains("quake-damage-overlay-active");
    if (wasActive === active) return;
    options.trace("hud-damage-overlay", { active });
    if (active) {
      overlay.classList.add("quake-damage-overlay-active");
    } else {
      overlay.classList.remove("quake-damage-overlay-active");
    }
  }

  function onDamageFlash(active: boolean, feedback?: QuakePlayerDamageFeedback): void {
    if (!active) {
      if (!options.isPlayerDead()) {
        setDamageOverlay(false);
        if (damageTimer === null) setDamageCue(false);
      }
      return;
    }

    setDamageOverlay(true);
    options.playDamageViewFeedback(feedback);
    const damageCueWasTimed = damageTimer !== null;
    clearDamageTimer();
    const serial = ++damageSerial;
    if (!damageCueWasTimed) setDamageCue(true);
    damageTimer = window.setTimeout(() => {
      if (serial !== damageSerial) return;
      setDamageCue(false);
      damageTimer = null;
    }, damageCueMs);
    if (!feedback?.lethal) {
      if (feedback?.kind === "drown" && options.playDrownPainSound) {
        options.playDrownPainSound();
      } else {
        options.playPainSound();
      }
    }
  }

  function flashDamageFeedback(feedback?: QuakePlayerDamageFeedback): void {
    clearDamageFlashTimer();
    const serial = ++damageFlashSerial;
    onDamageFlash(true, feedback);
    damageFlashTimer = window.setTimeout(() => {
      if (serial !== damageFlashSerial) return;
      damageFlashTimer = null;
      onDamageFlash(false);
    }, damageFlashMs);
  }

  function flashBonusOverlay(): void {
    const overlay = options.bonusOverlay;
    if (!overlay) return;
    bonusSerial += 1;
    if (bonusTimer !== null) {
      window.clearTimeout(bonusTimer);
      bonusTimer = null;
    }
    overlay.classList.add("quake-bonus-overlay-active");
    options.trace("hud-bonus-overlay", { active: true });
    const serial = bonusSerial;
    bonusTimer = window.setTimeout(() => {
      if (serial !== bonusSerial) return;
      bonusTimer = null;
      overlay.classList.remove("quake-bonus-overlay-active");
      options.trace("hud-bonus-overlay", { active: false });
    }, bonusFlashHoldMs);
  }

  function clearBonusOverlay(): void {
    bonusSerial += 1;
    if (bonusTimer !== null) {
      window.clearTimeout(bonusTimer);
      bonusTimer = null;
    }
    if (!options.bonusOverlay?.classList.contains("quake-bonus-overlay-active")) return;
    options.bonusOverlay.classList.remove("quake-bonus-overlay-active");
    options.trace("hud-bonus-overlay", { active: false });
  }

  function showDeathDamageFeedback(): void {
    clearDamageTimer();
    clearDamageFlashTimer();
    damageSerial += 1;
    setDamageOverlay(true);
    setDamageCue(true);
  }

  function clearDeathDamageFeedback(): void {
    clearDamageTimer();
    clearDamageFlashTimer();
    damageSerial += 1;
    setDamageCue(false);
    setDamageOverlay(false);
  }

  function sync(): void {
    const inventory = options.inventory();
    options.trace("hud-sync", {
      health: inventory.health,
      armor: inventory.armor,
      itemFlags: inventory.itemFlags,
      powerups: Object.keys(inventory.powerups),
      activeWeapon: inventory.activeWeapon,
      weapons: [...inventory.weapons],
      shells: inventory.shells,
    });
    syncQuakeHudElements(options.hudElements, inventory, options.currentServerFlags?.());
    options.syncActiveWeaponViewModel();
  }

  function dispose(): void {
    setWaterTint(null);
    options.waterOverlay?.removeAttribute?.("data-liquid");
    clearBonusOverlay();
    clearDeathDamageFeedback();
  }

  return {
    clearBonusOverlay,
    clearDeathDamageFeedback,
    dispose,
    flashDamageFeedback,
    flashBonusOverlay,
    onDamageFlash,
    setWaterTint,
    showDeathDamageFeedback,
    sync,
  };
}
