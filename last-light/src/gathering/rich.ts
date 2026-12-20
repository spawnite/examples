import {
    hash32,
    hashNumbers,
    readHeldWorld,
    readUnixSeconds,
    type World,
} from "@spawnite/engine/core";
import { isValleyDeep } from "./bands";
import type { PlacedSite } from "./forestSites";
import { cycleSeconds } from "../night/clock";
import {
    NodeKind,
    nodeGathers,
    bandYields,
    readVariedYield,
    standTreeYield,
} from "./resources";

//  Rich nodes (N7-09): about one swing node in thirty gives three times
//  its yield, drawn again at each dawn. The draw is a hash of the world the
//  room holds, the wall clock's cycle and the site, so the room and every
//  page agree with nothing sent, and a room that restarts at noon draws the
//  set it drew at that dawn. Valheim's and Enshrouded's ore nodes are a
//  fixed find; a set drawn each dawn gives a trip past the line something
//  new to look for.

/** The share of swing nodes a dawn draws rich (N7-09), an estimate. */
export const richNodeShare = 1 / 30;

/** How many times its yield a rich node gives (N7-09). */
export const richYieldTimes = 3;

/** What a dawn's draw reads: a hash of the world's id, 0 where the room
 *  or page holds no world, and the wall clock's cycle, which opens on its
 *  dawn. */
export interface RichDraw {
    worldHash: number;
    dawn: number;
}

/** Keeps the draw apart from every other hash of a site. */
const richSalt = 0x5249_4348;

/** The draw `world` reads at `unixSeconds`. */
export function readRichDraw(world: World, unixSeconds: number): RichDraw {
    const id = readHeldWorld(world)?.id;
    return {
        worldHash: id === undefined ? 0 : hash32(id),
        dawn: Math.floor(unixSeconds / cycleSeconds),
    };
}

type RichSite = Pick<PlacedSite, "id" | "kind" | "x" | "z">;

/** Whether `draw` makes the site rich. */
export function isRichSite(site: RichSite, draw: RichDraw): boolean {
    if (site.kind === NodeKind.MarkedTree && isValleyDeep(site.x, site.z))
        return false;
    return (
        hashNumbers(hash32(site.id), draw.worldHash, draw.dawn, richSalt) <
        richNodeShare
    );
}

/** The most a node of `kind` ever gives: a rich one of its largest site,
 *  a stand tree's by its height, at its highest draw. */
export function readMostYield(kind: NodeKind): number {
    const plain = nodeGathers[kind].yield;
    const most =
        kind === NodeKind.MarkedTree
            ? Math.max(standTreeYield.most, plain)
            : Math.max(...(bandYields[kind] ?? [plain]));
    return readVariedYield(nodeGathers[kind], most, 1) * richYieldTimes;
}

/** Whether the site is rich in `world` now. */
export function isRichNode(world: World, site: RichSite): boolean {
    return isRichSite(site, readRichDraw(world, readUnixSeconds(world)));
}
