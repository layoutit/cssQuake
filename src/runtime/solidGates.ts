import type { QuakeEntity } from "../types/quake";
import { quakeEntitySpawnflags } from "./entities";

export type QuakeSolidGateKind = "boss" | "episode";

export interface QuakeSolidGateActivation {
  kind: QuakeSolidGateKind;
  message: string;
}

export function isQuakeSolidGate(entity: QuakeEntity): boolean {
  return entity.classname === "func_episodegate" || entity.classname === "func_bossgate";
}

export function quakeSolidGateIsSolid(entity: QuakeEntity, serverflags: number): boolean {
  const runes = serverflags & 15;
  if (entity.classname === "func_episodegate") return (runes & quakeEntitySpawnflags(entity)) !== 0;
  return entity.classname === "func_bossgate" && runes !== 15;
}

export function quakeSolidGateActivation(entity: QuakeEntity): QuakeSolidGateActivation | null {
  if (entity.classname === "func_episodegate") {
    return {
      kind: "episode",
      message: quakeSolidGateMessage(entity, "THIS EPISODE IS LOCKED"),
    };
  }
  if (entity.classname === "func_bossgate") {
    return {
      kind: "boss",
      message: quakeSolidGateMessage(entity, "YOU MUST COMPLETE THE EPISODES FIRST"),
    };
  }
  return null;
}

function quakeSolidGateMessage(entity: QuakeEntity, fallback: string): string {
  const message = entity.properties.message;
  return String(message || fallback).replace(/\\n/g, "\n");
}
