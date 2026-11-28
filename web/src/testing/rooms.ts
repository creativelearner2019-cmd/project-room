import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Rules } from "../rules";
import type { Room } from "../rules";
export const seed = (): Room => Rules.normalize(JSON.parse(readFileSync(resolve(process.cwd(), "../data/room-northstar.json"), "utf8")));
export const pilot = (): Room => Rules.normalize(JSON.parse(readFileSync(resolve(process.cwd(), "../data/room-pilot.json"), "utf8")));
