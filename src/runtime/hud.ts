export type QuakeKey = "silver" | "gold";
export type QuakeAmmoField = "shells" | "nails" | "rockets" | "cells";
export type QuakeWeaponId =
  | "axe"
  | "shotgun"
  | "supershotgun"
  | "nailgun"
  | "supernailgun"
  | "grenadelauncher"
  | "rocketlauncher"
  | "lightning";

const QUAKE_MAX_SHELLS = 100;
const QUAKE_MAX_NAILS = 200;
const QUAKE_MAX_ROCKETS = 100;
const QUAKE_MAX_CELLS = 100;
const QUAKE_CHANGELEVEL_MIN_HEALTH = 50;
const QUAKE_CHANGELEVEL_MAX_HEALTH = 100;
const QUAKE_CHANGELEVEL_MIN_SHELLS = 25;
const QUAKE_ARMOR_ITEM_FLAG_GREEN = 8192;
const QUAKE_ARMOR_ITEM_FLAG_YELLOW = 16384;
const QUAKE_ARMOR_ITEM_FLAG_RED = 32768;
const QUAKE_ARMOR_ITEM_FLAGS =
  QUAKE_ARMOR_ITEM_FLAG_GREEN | QUAKE_ARMOR_ITEM_FLAG_YELLOW | QUAKE_ARMOR_ITEM_FLAG_RED;
const QUAKE_CHANGELEVEL_STRIPPED_ITEM_FLAGS =
  65536 | // IT_SUPERHEALTH
  131072 | // IT_KEY1
  262144 | // IT_KEY2
  524288 | // IT_INVISIBILITY
  1048576 | // IT_INVULNERABILITY
  2097152 | // IT_SUIT
  4194304; // IT_QUAD
const QUAKE_DEFAULT_WEAPONS: readonly QuakeWeaponId[] = ["axe", "shotgun"];
const QUAKE_ALL_WEAPONS: readonly QuakeWeaponId[] = [
  "axe",
  "shotgun",
  "supershotgun",
  "nailgun",
  "supernailgun",
  "grenadelauncher",
  "rocketlauncher",
  "lightning",
];

export const QUAKE_WEAPON_ITEM_FLAGS: Record<QuakeWeaponId, number> = {
  shotgun: 1,
  supershotgun: 2,
  nailgun: 4,
  supernailgun: 8,
  grenadelauncher: 16,
  rocketlauncher: 32,
  lightning: 64,
  axe: 4096,
};

export const QUAKE_WEAPON_ITEM_FLAG_EXPRESSIONS: Record<QuakeWeaponId, string> = {
  shotgun: "IT_SHOTGUN",
  supershotgun: "IT_SUPER_SHOTGUN",
  nailgun: "IT_NAILGUN",
  supernailgun: "IT_SUPER_NAILGUN",
  grenadelauncher: "IT_GRENADE_LAUNCHER",
  rocketlauncher: "IT_ROCKET_LAUNCHER",
  lightning: "IT_LIGHTNING",
  axe: "IT_AXE",
};

const QUAKE_WEAPON_AMMO_FIELDS: Record<QuakeWeaponId, QuakeAmmoField | null> = {
  axe: null,
  shotgun: "shells",
  supershotgun: "shells",
  nailgun: "nails",
  supernailgun: "nails",
  grenadelauncher: "rockets",
  rocketlauncher: "rockets",
  lightning: "cells",
};
const QUAKE_WEAPON_AMMO_MINIMUMS: Record<QuakeWeaponId, number> = {
  axe: 0,
  shotgun: 1,
  supershotgun: 2,
  nailgun: 1,
  supernailgun: 2,
  grenadelauncher: 1,
  rocketlauncher: 1,
  lightning: 1,
};
const QUAKE_WEAPON_IMPULSES: Record<number, QuakeWeaponId> = {
  1: "axe",
  2: "shotgun",
  3: "supershotgun",
  4: "nailgun",
  5: "supernailgun",
  6: "grenadelauncher",
  7: "rocketlauncher",
  8: "lightning",
};

export interface QuakePlayerInventory {
  health: number;
  armor: number;
  armorType: number;
  itemFlags: number;
  activeWeapon: QuakeWeaponId;
  weapons: Set<QuakeWeaponId>;
  shells: number;
  nails: number;
  rockets: number;
  cells: number;
  keys: Set<QuakeKey>;
  powerups: Record<string, QuakeInventoryPowerupState>;
}

export interface QuakeLevelCarryoverParms {
  health: number;
  armor: number;
  armorType: number;
  itemFlags: number;
  activeWeapon: QuakeWeaponId;
  weapons: readonly QuakeWeaponId[];
  shells: number;
  nails: number;
  rockets: number;
  cells: number;
}

export interface QuakeInventoryDelta {
  health?: number;
  healthMax?: number;
  armor?: number;
  armorType?: number;
  weapon?: QuakeInventoryWeaponDelta;
  shells?: number;
  nails?: number;
  rockets?: number;
  cells?: number;
  key?: QuakeKey;
}

export interface QuakeInventoryWeaponDelta {
  id: QuakeWeaponId;
  itemFlag: number;
  itemFlagExpression?: string;
  select?: boolean;
}

export interface QuakeInventoryPowerupBehavior {
  activationField: string;
  activationValue?: 1;
  durationSeconds: number;
  finishedExpression?: string;
  finishedField: string;
  itemFlag: number;
  itemFlagExpression: string;
  itemFlagMutation?: {
    expression: string;
    sourceField: "self.items";
    targetField: "other.items";
  };
}

export interface QuakeInventoryPowerupState {
  active: true;
  activationField: string;
  finishedAt: number;
  itemFlag: number;
  itemFlagExpression: string;
  itemFlagMutation?: QuakeInventoryPowerupBehavior["itemFlagMutation"];
}

export interface QuakeInventoryDamageResult {
  armorDamage: number;
  changed: boolean;
  healthDamage: number;
  rawDamage: number;
}

export interface QuakeInventoryDamageOptions {
  applyHealth?: boolean;
}

export interface QuakeWeaponChangeResult {
  changed: boolean;
  message?: "no weapon." | "not enough ammo.";
  weapon: QuakeWeaponId;
}

export type QuakeHudNumberReadoutId = "armor" | "health" | "healthDamage" | "ammo";

export type QuakeHudSlotId =
  | "armor-green"
  | "armor-yellow"
  | "armor-red"
  | "face-normal"
  | "face-invisibility"
  | "face-invulnerability"
  | "face-invisibility-invulnerability"
  | "face-quad"
  | "ammo-shells"
  | "ammo-nails"
  | "ammo-rockets"
  | "ammo-cells"
  | "key-silver"
  | "key-gold"
  | "powerup-invisibility"
  | "powerup-invulnerability"
  | "powerup-biosuit"
  | "powerup-quad";

export interface QuakeHudSlotDefinition {
  id: QuakeHudSlotId;
  qpic: string;
  row: "inventory" | "status";
  sourceX: number;
  sourceY: number;
  width: number;
  height: number;
  x: number;
  y: number;
}

export interface QuakeHudReadout {
  element: HTMLElement;
  digits: HTMLElement[];
  value: string;
}

export interface QuakeHudElementSources {
  root: HTMLElement | null;
  armor: HTMLElement | null;
  health: HTMLElement | null;
  healthDamage: HTMLElement | null;
  ammo: HTMLElement | null;
}

export interface QuakeHudElements {
  root: HTMLElement | null;
  readouts: Record<QuakeHudNumberReadoutId, QuakeHudReadout | null>;
  slots: Partial<Record<QuakeHudSlotId, HTMLElement>>;
}

const QUAKE_HUD_STATUS_ROW_Y = 24;
const QUAKE_HUD_ICON_SLOT_SIZE = 24;
const QUAKE_HUD_POWERUP_FIELDS = {
  biosuit: "radsuit_finished",
  invisibility: "invisible_finished",
  invulnerability: "invincible_finished",
  quad: "super_damage_finished",
} as const;

export const QUAKE_HUD_ICON_SHEET_URL = "/q/hud-icons.png";
export const QUAKE_HUD_INVENTORY_URL = "/q/hud-inventory.png";
export const QUAKE_HUD_ICON_SHEET_WIDTH = QUAKE_HUD_ICON_SLOT_SIZE * 18;
export const QUAKE_HUD_SLOT_DEFINITIONS: readonly QuakeHudSlotDefinition[] = [
  quakeStatusHudSlot("armor-green", "sb_armor1", 0, 24, 24, 0, 0),
  quakeStatusHudSlot("armor-yellow", "sb_armor2", 1, 24, 24, 0, 0),
  quakeStatusHudSlot("armor-red", "sb_armor3", 2, 24, 24, 0, 0),
  quakeStatusHudSlot("face-normal", "face1", 3, 24, 24, 112, 0),
  quakeStatusHudSlot("face-invisibility", "face_invis", 4, 24, 24, 112, 0),
  quakeStatusHudSlot("face-invulnerability", "face_invul2", 5, 24, 24, 112, 0),
  quakeStatusHudSlot("face-invisibility-invulnerability", "face_inv2", 6, 24, 24, 112, 0),
  quakeStatusHudSlot("face-quad", "face_quad", 7, 24, 24, 112, 0),
  quakeStatusHudSlot("ammo-shells", "sb_shells", 8, 24, 24, 224, 0),
  quakeStatusHudSlot("ammo-nails", "sb_nails", 9, 24, 24, 224, 0),
  quakeStatusHudSlot("ammo-rockets", "sb_rocket", 10, 24, 24, 224, 0),
  quakeStatusHudSlot("ammo-cells", "sb_cells", 11, 24, 24, 224, 0),
  quakeInventoryHudSlot("key-silver", "sb_key1", 12, 16, 16, 192, 8),
  quakeInventoryHudSlot("key-gold", "sb_key2", 13, 16, 16, 208, 8),
  quakeInventoryHudSlot("powerup-invisibility", "sb_invis", 14, 16, 16, 224, 8),
  quakeInventoryHudSlot("powerup-invulnerability", "sb_invuln", 15, 16, 16, 240, 8),
  quakeInventoryHudSlot("powerup-biosuit", "sb_suit", 16, 16, 16, 256, 8),
  quakeInventoryHudSlot("powerup-quad", "sb_quad", 17, 16, 16, 272, 8),
];

export function createInitialInventory(): QuakePlayerInventory {
  const weapons = new Set(QUAKE_DEFAULT_WEAPONS);
  return {
    health: 100,
    armor: 0,
    armorType: 0,
    itemFlags: QUAKE_DEFAULT_WEAPONS.reduce((flags, weapon) => flags | QUAKE_WEAPON_ITEM_FLAGS[weapon], 0),
    activeWeapon: "shotgun",
    weapons,
    shells: 25,
    nails: 0,
    rockets: 0,
    cells: 0,
    keys: new Set(),
    powerups: {},
  };
}

export function createQuakeNewLevelParms(): QuakeLevelCarryoverParms {
  const initial = createInitialInventory();
  return {
    health: initial.health,
    armor: initial.armor,
    armorType: initial.armorType,
    itemFlags: initial.itemFlags,
    activeWeapon: initial.activeWeapon,
    weapons: [...initial.weapons],
    shells: initial.shells,
    nails: initial.nails,
    rockets: initial.rockets,
    cells: initial.cells,
  };
}

export function createQuakeChangelevelParms(inventory: QuakePlayerInventory): QuakeLevelCarryoverParms {
  // Quake 1.06 client.qc SetChangeParms(): dead players reset via SetNewParms().
  if (!Number.isFinite(inventory.health) || inventory.health <= 0) {
    return createQuakeNewLevelParms();
  }
  const health = Math.max(
    QUAKE_CHANGELEVEL_MIN_HEALTH,
    Math.min(QUAKE_CHANGELEVEL_MAX_HEALTH, Math.round(inventory.health)),
  );
  const rawArmor = Number.isFinite(inventory.armor) ? Math.max(0, inventory.armor) : 0;
  const rawArmorType = Number.isFinite(inventory.armorType) ? Math.max(0, inventory.armorType) : 0;
  const armor = rawArmor > 0 && rawArmorType > 0 ? rawArmor : 0;
  const armorType = armor > 0 ? Math.round(rawArmorType * 100) * 0.01 : 0;
  const shells = Math.max(
    QUAKE_CHANGELEVEL_MIN_SHELLS,
    Math.min(QUAKE_MAX_SHELLS, Number.isFinite(inventory.shells) ? inventory.shells : QUAKE_CHANGELEVEL_MIN_SHELLS),
  );
  const nails = Math.max(0, Math.min(QUAKE_MAX_NAILS, Number.isFinite(inventory.nails) ? inventory.nails : 0));
  const rockets = Math.max(0, Math.min(QUAKE_MAX_ROCKETS, Number.isFinite(inventory.rockets) ? inventory.rockets : 0));
  const cells = Math.max(0, Math.min(QUAKE_MAX_CELLS, Number.isFinite(inventory.cells) ? inventory.cells : 0));

  const weaponsSet = new Set<QuakeWeaponId>();
  for (const weapon of QUAKE_ALL_WEAPONS) {
    if (inventory.weapons.has(weapon) || (inventory.itemFlags & QUAKE_WEAPON_ITEM_FLAGS[weapon]) !== 0) {
      weaponsSet.add(weapon);
    }
  }
  if (weaponsSet.size === 0) {
    for (const weapon of QUAKE_DEFAULT_WEAPONS) weaponsSet.add(weapon);
  }

  let itemFlags = Number.isFinite(inventory.itemFlags) ? inventory.itemFlags : 0;
  itemFlags &= ~QUAKE_CHANGELEVEL_STRIPPED_ITEM_FLAGS;
  for (const state of Object.values(inventory.powerups)) {
    itemFlags &= ~state.itemFlag;
  }
  itemFlags = syncQuakeArmorItemFlags(itemFlags, armor, armorType);
  for (const weapon of weaponsSet) {
    itemFlags |= QUAKE_WEAPON_ITEM_FLAGS[weapon];
  }

  const candidate: QuakePlayerInventory = {
    health,
    armor,
    armorType,
    itemFlags,
    activeWeapon: "shotgun",
    weapons: weaponsSet,
    shells,
    nails,
    rockets,
    cells,
    keys: new Set(),
    powerups: {},
  };
  const activeWeapon = weaponsSet.has(inventory.activeWeapon)
    ? inventory.activeWeapon
    : quakeBestInventoryWeapon(candidate);

  return {
    health,
    armor,
    armorType,
    itemFlags,
    activeWeapon,
    weapons: [...weaponsSet],
    shells,
    nails,
    rockets,
    cells,
  };
}

export function createInventoryFromChangelevelParms(
  parms: QuakeLevelCarryoverParms | null | undefined,
  options: { targetMapName?: string } = {},
): QuakePlayerInventory {
  // Quake 1.06 client.qc DecodeLevelParms(): returning to maps/start.bsp resets via SetNewParms().
  if (!parms || options.targetMapName?.trim().toLowerCase() === "start") {
    return createInitialInventory();
  }
  const normalized = createQuakeChangelevelParms({
    health: parms.health,
    armor: parms.armor,
    armorType: parms.armorType,
    itemFlags: parms.itemFlags,
    activeWeapon: parms.activeWeapon,
    weapons: new Set(parms.weapons),
    shells: parms.shells,
    nails: parms.nails,
    rockets: parms.rockets,
    cells: parms.cells,
    keys: new Set(),
    powerups: {},
  });
  return {
    health: normalized.health,
    armor: normalized.armor,
    armorType: normalized.armorType,
    itemFlags: normalized.itemFlags,
    activeWeapon: normalized.activeWeapon,
    weapons: new Set(normalized.weapons),
    shells: normalized.shells,
    nails: normalized.nails,
    rockets: normalized.rockets,
    cells: normalized.cells,
    keys: new Set(),
    powerups: {},
  };
}

export function createQuakeHudElements(sources: QuakeHudElementSources): QuakeHudElements {
  const elements: QuakeHudElements = {
    root: sources.root,
    readouts: {
      armor: createQuakeHudReadout(sources.armor),
      health: createQuakeHudReadout(sources.health),
      healthDamage: createQuakeHudReadout(sources.healthDamage),
      ammo: createQuakeHudReadout(sources.ammo),
    },
    slots: {},
  };
  cacheQuakeHudSlots(elements);
  return elements;
}

export function syncQuakeHud(elements: QuakeHudElements, inventory: QuakePlayerInventory, serverflags?: number): void {
  const armor = formatHudNumber(inventory.armor);
  const health = formatHudNumber(inventory.health);
  const ammo = formatHudNumber(quakeInventoryAmmoForWeapon(inventory, inventory.activeWeapon));
  setHudValue(elements.readouts.armor, armor);
  setHudValue(elements.readouts.health, health);
  setHudValue(elements.readouts.healthDamage, health);
  setHudValue(elements.readouts.ammo, ammo);
  syncQuakeHudArmorSlot(elements, inventory);
  syncQuakeHudFaceSlot(elements, inventory);
  syncQuakeHudAmmoSlot(elements, quakeHudAmmoSlotForWeapon(inventory.activeWeapon));
  setHudSlotActive(elements.slots["key-silver"], inventory.keys.has("silver"));
  setHudSlotActive(elements.slots["key-gold"], inventory.keys.has("gold"));
  setHudSlotActive(elements.slots["powerup-invisibility"], quakeHudPowerupActive(inventory, QUAKE_HUD_POWERUP_FIELDS.invisibility));
  setHudSlotActive(elements.slots["powerup-invulnerability"], quakeHudPowerupActive(inventory, QUAKE_HUD_POWERUP_FIELDS.invulnerability));
  setHudSlotActive(elements.slots["powerup-biosuit"], quakeHudPowerupActive(inventory, QUAKE_HUD_POWERUP_FIELDS.biosuit));
  setHudSlotActive(elements.slots["powerup-quad"], quakeHudPowerupActive(inventory, QUAKE_HUD_POWERUP_FIELDS.quad));
  if (elements.root) {
    if (serverflags !== undefined && elements.root.getAttribute("data-serverflags") !== String(serverflags)) {
      elements.root.setAttribute("data-serverflags", String(serverflags));
    }
    const label = `Quake status: armor ${Math.max(0, Math.round(inventory.armor))}, health ${Math.max(0, Math.round(inventory.health))}, ${inventory.activeWeapon} ammo ${Math.max(0, Math.round(quakeInventoryAmmoForWeapon(inventory, inventory.activeWeapon)))}`;
    if (elements.root.getAttribute("aria-label") !== label) elements.root.setAttribute("aria-label", label);
  }
}

export function applyQuakeInventoryDelta(inventory: QuakePlayerInventory, delta: QuakeInventoryDelta): void {
  if (delta.health !== undefined) {
    inventory.health = Math.min(delta.healthMax ?? 100, inventory.health + delta.health);
  }
  if (delta.armor !== undefined) {
    if (delta.armorType !== undefined) {
      inventory.armor = delta.armor;
      inventory.armorType = delta.armorType;
    } else {
      inventory.armor = Math.max(inventory.armor, delta.armor);
    }
    inventory.itemFlags = syncQuakeArmorItemFlags(inventory.itemFlags, inventory.armor, inventory.armorType);
  }
  inventory.shells = Math.min(QUAKE_MAX_SHELLS, inventory.shells + (delta.shells ?? 0));
  inventory.nails = Math.min(QUAKE_MAX_NAILS, inventory.nails + (delta.nails ?? 0));
  inventory.rockets = Math.min(QUAKE_MAX_ROCKETS, inventory.rockets + (delta.rockets ?? 0));
  inventory.cells = Math.min(QUAKE_MAX_CELLS, inventory.cells + (delta.cells ?? 0));
  if (delta.weapon) {
    inventory.weapons.add(delta.weapon.id);
    inventory.itemFlags |= delta.weapon.itemFlag;
    if (delta.weapon.select) inventory.activeWeapon = delta.weapon.id;
  }
  if (delta.key) inventory.keys.add(delta.key);
}

export function quakeInventoryAmmoFieldForWeapon(weapon: QuakeWeaponId): QuakeAmmoField | null {
  return QUAKE_WEAPON_AMMO_FIELDS[weapon];
}

export function quakeInventoryAmmoForWeapon(inventory: QuakePlayerInventory, weapon: QuakeWeaponId): number {
  const field = quakeInventoryAmmoFieldForWeapon(weapon);
  return field ? inventory[field] : 0;
}

export function quakeWeaponForImpulse(impulse: number): QuakeWeaponId | null {
  return QUAKE_WEAPON_IMPULSES[impulse] ?? null;
}

export function changeQuakeInventoryWeaponByImpulse(
  inventory: QuakePlayerInventory,
  impulse: number,
): QuakeWeaponChangeResult | null {
  const weapon = quakeWeaponForImpulse(impulse);
  return weapon ? changeQuakeInventoryWeapon(inventory, weapon) : null;
}

export function changeQuakeInventoryWeapon(
  inventory: QuakePlayerInventory,
  weapon: QuakeWeaponId,
): QuakeWeaponChangeResult {
  if (!quakeInventoryHasWeapon(inventory, weapon)) {
    return { changed: false, message: "no weapon.", weapon };
  }
  if (quakeInventoryAmmoForWeapon(inventory, weapon) < QUAKE_WEAPON_AMMO_MINIMUMS[weapon]) {
    return { changed: false, message: "not enough ammo.", weapon };
  }
  inventory.activeWeapon = weapon;
  return { changed: true, weapon };
}

export function quakeBestInventoryWeapon(inventory: QuakePlayerInventory): QuakeWeaponId {
  if (inventory.cells >= 1 && quakeInventoryHasWeapon(inventory, "lightning")) return "lightning";
  if (inventory.nails >= 2 && quakeInventoryHasWeapon(inventory, "supernailgun")) return "supernailgun";
  if (inventory.shells >= 2 && quakeInventoryHasWeapon(inventory, "supershotgun")) return "supershotgun";
  if (inventory.nails >= 1 && quakeInventoryHasWeapon(inventory, "nailgun")) return "nailgun";
  if (inventory.shells >= 1 && quakeInventoryHasWeapon(inventory, "shotgun")) return "shotgun";
  return "axe";
}

export function selectQuakeBestInventoryWeapon(inventory: QuakePlayerInventory): QuakeWeaponId {
  const weapon = quakeBestInventoryWeapon(inventory);
  inventory.activeWeapon = weapon;
  return weapon;
}

export function quakeInventoryHasWeapon(
  inventory: Pick<QuakePlayerInventory, "itemFlags"> & Partial<Pick<QuakePlayerInventory, "weapons">>,
  weapon: QuakeWeaponId,
): boolean {
  return inventory.weapons?.has(weapon) === true || (inventory.itemFlags & QUAKE_WEAPON_ITEM_FLAGS[weapon]) !== 0;
}

export function quakeInventoryOwnsWeapon(
  inventory: Pick<QuakePlayerInventory, "itemFlags"> & Partial<Pick<QuakePlayerInventory, "weapons">>,
  weapon: QuakeInventoryWeaponDelta,
): boolean {
  return inventory.weapons?.has(weapon.id) === true || (inventory.itemFlags & weapon.itemFlag) !== 0;
}

export function applyQuakeDamageToInventory(
  inventory: QuakePlayerInventory,
  amount: number,
  options: QuakeInventoryDamageOptions = {},
): QuakeInventoryDamageResult {
  const rawDamage = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (rawDamage <= 0) {
    return {
      armorDamage: 0,
      changed: false,
      healthDamage: 0,
      rawDamage: 0,
    };
  }

  let armorDamage = 0;
  if (inventory.armor > 0 && inventory.armorType > 0) {
    armorDamage = Math.ceil(inventory.armorType * rawDamage);
    if (armorDamage >= inventory.armor) {
      armorDamage = inventory.armor;
      inventory.armorType = 0;
    }
    inventory.armor = Math.max(0, inventory.armor - armorDamage);
    if (inventory.armor <= 0) {
      inventory.armorType = 0;
      inventory.itemFlags = syncQuakeArmorItemFlags(inventory.itemFlags, 0, 0);
    }
  }

  const healthDamage = options.applyHealth === false
    ? 0
    : Math.max(0, Math.ceil(rawDamage - armorDamage));
  if (healthDamage > 0) inventory.health = Math.max(0, inventory.health - healthDamage);

  return {
    armorDamage,
    changed: armorDamage > 0 || healthDamage > 0,
    healthDamage,
    rawDamage,
  };
}

export function activateQuakeInventoryPowerup(
  inventory: QuakePlayerInventory,
  powerup: QuakeInventoryPowerupBehavior,
  now = performance.now(),
): QuakeInventoryPowerupState | null {
  if (!Number.isFinite(powerup.durationSeconds) || powerup.durationSeconds <= 0) return null;
  if (
    powerup.itemFlagMutation &&
    (
      powerup.itemFlagMutation.expression !== "other.items | self.items" ||
      powerup.itemFlagMutation.sourceField !== "self.items" ||
      powerup.itemFlagMutation.targetField !== "other.items"
    )
  ) {
    return null;
  }
  const state: QuakeInventoryPowerupState = {
    active: true,
    activationField: powerup.activationField,
    finishedAt: now + powerup.durationSeconds * 1000,
    itemFlag: powerup.itemFlag,
    itemFlagExpression: powerup.itemFlagExpression,
    ...(powerup.itemFlagMutation ? { itemFlagMutation: powerup.itemFlagMutation } : {}),
  };
  inventory.itemFlags |= powerup.itemFlag;
  inventory.powerups[powerup.finishedField] = state;
  return state;
}

export function clearQuakeInventoryPowerup(
  inventory: QuakePlayerInventory,
  finishedField: string,
): QuakeInventoryPowerupState | null {
  const state = inventory.powerups[finishedField];
  if (!state) return null;
  delete inventory.powerups[finishedField];
  inventory.itemFlags &= ~state.itemFlag;
  return state;
}

export function clearQuakeInventoryPowerups(inventory: QuakePlayerInventory): void {
  for (const state of Object.values(inventory.powerups)) {
    inventory.itemFlags &= ~state.itemFlag;
  }
  inventory.powerups = {};
}

function formatHudNumber(value: number): string {
  return String(Math.max(0, Math.min(999, Math.round(value)))).padStart(3, " ");
}

function createQuakeHudReadout(element: HTMLElement | null): QuakeHudReadout | null {
  if (!element) return null;
  return {
    element,
    digits: Array.from(element.querySelectorAll<HTMLElement>(".quake-hud-digit")),
    value: "",
  };
}

function cacheQuakeHudSlots(elements: QuakeHudElements): void {
  const root = elements.root;
  if (!root) return;
  root.style.setProperty("--quake-hud-icons-width", String(QUAKE_HUD_ICON_SHEET_WIDTH));
  for (const definition of QUAKE_HUD_SLOT_DEFINITIONS) {
    const slot = root.querySelector<HTMLElement>(`[data-qslot="${definition.id}"]`);
    if (!slot) continue;
    slot.style.setProperty("--quake-hud-slot-source-x", String(definition.sourceX));
    slot.style.setProperty("--quake-hud-slot-source-y", String(definition.sourceY));
    slot.style.setProperty("--quake-hud-slot-x", String(definition.x));
    slot.style.setProperty("--quake-hud-slot-y", String(definition.y));
    slot.style.setProperty("--quake-hud-slot-width", String(definition.width));
    slot.style.setProperty("--quake-hud-slot-height", String(definition.height));
    elements.slots[definition.id] = slot;
  }
}

function setHudValue(readout: QuakeHudReadout | null, value: string): void {
  if (!readout || readout.value === value) return;
  readout.value = value;
  const digits = readout.digits;
  for (let i = 0; i < digits.length; i++) {
    const digit = value[i] ?? " ";
    if (digit >= "0" && digit <= "9") {
      digits[i]?.style.setProperty("--quake-hud-digit-index", digit);
      if (digits[i]) digits[i].style.opacity = "1";
    } else {
      digits[i]?.style.removeProperty("--quake-hud-digit-index");
      if (digits[i]) digits[i].style.opacity = "0";
    }
  }
}

function syncQuakeHudArmorSlot(elements: QuakeHudElements, inventory: QuakePlayerInventory): void {
  const activeSlot = inventory.armor > 0 ? quakeHudArmorSlot(inventory.armorType) : null;
  setExclusiveHudSlot(elements, ["armor-green", "armor-yellow", "armor-red"], activeSlot);
}

function syncQuakeHudFaceSlot(elements: QuakeHudElements, inventory: QuakePlayerInventory): void {
  const invisible = quakeHudPowerupActive(inventory, QUAKE_HUD_POWERUP_FIELDS.invisibility);
  const invulnerable = quakeHudPowerupActive(inventory, QUAKE_HUD_POWERUP_FIELDS.invulnerability);
  const activeSlot = invisible && invulnerable
    ? "face-invisibility-invulnerability"
    : quakeHudPowerupActive(inventory, QUAKE_HUD_POWERUP_FIELDS.quad)
      ? "face-quad"
      : invulnerable
        ? "face-invulnerability"
        : invisible
          ? "face-invisibility"
          : "face-normal";
  setExclusiveHudSlot(
    elements,
    ["face-normal", "face-invisibility", "face-invulnerability", "face-invisibility-invulnerability", "face-quad"],
    activeSlot,
  );
}

function syncQuakeHudAmmoSlot(elements: QuakeHudElements, activeSlot: QuakeHudSlotId | null): void {
  setExclusiveHudSlot(elements, ["ammo-shells", "ammo-nails", "ammo-rockets", "ammo-cells"], activeSlot);
}

function setExclusiveHudSlot(
  elements: QuakeHudElements,
  slotIds: readonly QuakeHudSlotId[],
  activeSlot: QuakeHudSlotId | null,
): void {
  for (const slotId of slotIds) {
    setHudSlotActive(elements.slots[slotId], slotId === activeSlot);
  }
}

function setHudSlotActive(element: HTMLElement | undefined, active: boolean): void {
  if (!element || element.hidden === !active) return;
  element.hidden = !active;
}

function quakeArmorItemFlag(armorType: number): number {
  if (armorType >= 0.8) return QUAKE_ARMOR_ITEM_FLAG_RED;
  if (armorType >= 0.6) return QUAKE_ARMOR_ITEM_FLAG_YELLOW;
  if (armorType > 0) return QUAKE_ARMOR_ITEM_FLAG_GREEN;
  return 0;
}

function syncQuakeArmorItemFlags(itemFlags: number, armor: number, armorType: number): number {
  const cleared = itemFlags & ~QUAKE_ARMOR_ITEM_FLAGS;
  return armor > 0 && armorType > 0 ? cleared | quakeArmorItemFlag(armorType) : cleared;
}

function quakeHudArmorSlot(armorType: number): QuakeHudSlotId {
  if (armorType >= 0.8) return "armor-red";
  if (armorType >= 0.6) return "armor-yellow";
  return "armor-green";
}

function quakeHudAmmoSlotForWeapon(weapon: QuakeWeaponId): QuakeHudSlotId | null {
  const field = quakeInventoryAmmoFieldForWeapon(weapon);
  if (field === "shells") return "ammo-shells";
  if (field === "nails") return "ammo-nails";
  if (field === "rockets") return "ammo-rockets";
  if (field === "cells") return "ammo-cells";
  return null;
}

function quakeHudPowerupActive(inventory: QuakePlayerInventory, finishedField: string): boolean {
  return Boolean(inventory.powerups[finishedField]);
}

function quakeStatusHudSlot(
  id: QuakeHudSlotId,
  qpic: string,
  sheetIndex: number,
  width: number,
  height: number,
  x: number,
  y: number,
): QuakeHudSlotDefinition {
  return quakeHudSlot(id, qpic, "status", sheetIndex, width, height, x, y + QUAKE_HUD_STATUS_ROW_Y);
}

function quakeInventoryHudSlot(
  id: QuakeHudSlotId,
  qpic: string,
  sheetIndex: number,
  width: number,
  height: number,
  x: number,
  y: number,
): QuakeHudSlotDefinition {
  return quakeHudSlot(id, qpic, "inventory", sheetIndex, width, height, x, y);
}

function quakeHudSlot(
  id: QuakeHudSlotId,
  qpic: string,
  row: "inventory" | "status",
  sheetIndex: number,
  width: number,
  height: number,
  x: number,
  y: number,
): QuakeHudSlotDefinition {
  return {
    id,
    qpic,
    row,
    sourceX: sheetIndex * QUAKE_HUD_ICON_SLOT_SIZE,
    sourceY: 0,
    width,
    height,
    x,
    y,
  };
}
