import { MathUtils, Vector3, type Camera, type Vector3Like } from "three";
import {
    readLocalCharacter,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";

//  Every keeper carries a lit lantern at night, and each lantern's light is
//  one of the engine's shading pool's lights, at most 32, each costing the
//  GPU for every pixel it reaches (0.11 to 0.17 ms a lamp at High on an RTX
//  4070 SUPER). So the viewer's own lamp and the nearest few others
//  keep their whole light, and every other keeper's lamp keeps its lit glass
//  and its far glint and lights nothing: a crowd of 40 lights no more of the
//  ground than a group of 8, and no lamp goes dark by the pool's rank.
//  DayZ draws at most 16 dynamic lights in view, sorted by distance, and
//  Valheim's light level of detail takes a light to none before it turns
//  it off; Unity keeps its Important lights per pixel past its pixel light
//  count, and Godot fades a light out by distance. Sources are in the pull
//  request's Decisions.

/** Other keepers' lamps that keep their whole light, past the viewer's own:
 *  a group of 8 lights the ground whole, and a crowd lights no more. */
export const crowdLitLamps = 7;
/** Other keepers' lamps that may give any light at once: the nearest few
 *  and one more, so one lamp fades in as another fades out, and a burst of
 *  keepers joining or passing waits its turn rather than lighting more. */
export const crowdLightBudget = crowdLitLamps + 1;

/** How many lamps of a crowd give their whole light. */
export interface CrowdLighting {
    /** Other keepers' lamps that keep their whole light. */
    litLamps: number;
    /** Whether the viewer's own lamp gives its light. */
    isOwnLit: boolean;
}

/** The lighting `?crowdLamps=` asks: a count of other keepers' lamps, `all`,
 *  or `none`, which also puts out the viewer's own light. The build's own,
 *  `crowdLitLamps` and the viewer's, where it asks none. */
export function readCrowdLighting(value: string | null): CrowdLighting {
    if (value === null) return { litLamps: crowdLitLamps, isOwnLit: true };
    if (value === "all") return { litLamps: Infinity, isOwnLit: true };
    if (value === "none") return { litLamps: 0, isOwnLit: false };
    if (!/^\d+$/.test(value))
        throw new Error(
            `?crowdLamps=${value} is no lighting a crowd takes; give a count of other keepers' lamps, all, or none.`,
        );
    return { litLamps: Number(value), isOwnLit: true };
}

/** The lighting this page's crowd takes: the address's `?crowdLamps=` on a
 *  development page and one opened with `?profile`, so a profile prices the
 *  lamps alone with no code edit between its arms, and the build's own on a
 *  player's page and in the room. */
function readPageLighting() {
    if (typeof window === "undefined") return readCrowdLighting(null);
    const query = new URLSearchParams(window.location.search);
    if (!import.meta.env.DEV && !query.has("profile"))
        return readCrowdLighting(null);
    return readCrowdLighting(query.get("crowdLamps"));
}
/** Seconds between two ranks of the crowd. */
export const crowdRankSeconds = 0.25;
/** Seconds a lamp takes to fade between its whole light and none, eased:
 *  slower than the pool's 0.35 s, so a lamp that changes place reads as
 *  a light dimming rather than a slot handed over. */
export const crowdFadeSeconds = 0.8;
/** Metres a lamp that holds its light ranks ahead of the rest, so two
 *  keepers at about the same distance never swap at each rank. */
const heldMetres = 3;

/** One keeper's lamp in the crowd. */
export interface CrowdLamp {
    /** 0 to 1, linear in time. */
    fade: number;
    /** The fade eased, the share of its whole light the lamp gives. */
    share: number;
    /** Whether the last rank gave it its light. */
    isWanted: boolean;
    /** Whether it is the viewer's own, which the budget leaves out. */
    isOwn: boolean;
    /** Whether it joined since the last rank, so it lands at its place whole
     *  as the body that carries it appears. */
    isNew: boolean;
}

/** The crowd's lamps, by their carriers. */
export interface CrowdLamps<Key> {
    readonly lamps: Map<Key, CrowdLamp>;
    readonly lighting: CrowdLighting;
    rankSeconds: number;
}

export const createCrowdLamps = <Key>(
    lighting = readCrowdLighting(null),
): CrowdLamps<Key> => ({
    lamps: new Map(),
    lighting,
    rankSeconds: 0,
});

/** Adds `key`'s lamp, lit, to the crowd, and answers its record. */
export function joinCrowdLamp<Key>(crowd: CrowdLamps<Key>, key: Key) {
    let lamp = crowd.lamps.get(key);
    if (!lamp) {
        lamp = {
            fade: 0,
            share: 0,
            isWanted: false,
            isOwn: false,
            isNew: true,
        };
        crowd.lamps.set(key, lamp);
        crowd.rankSeconds = 0;
    }
    return lamp;
}

export function leaveCrowdLamp<Key>(crowd: CrowdLamps<Key>, key: Key) {
    crowd.lamps.delete(key);
}

/** What a frame of the crowd reads. */
export interface CrowdFrameOptions<Key> {
    seconds: number;
    /** The viewer's own carrier, whose lamp is whole, or none. */
    own: Key | null;
    /** Where the crowd is ranked from: the viewer's body, or the camera
     *  where the page holds none. */
    from: Vector3Like;
    /** Where `key`'s carrier stands, or none. */
    readAt: (key: Key) => Vector3Like | undefined;
}

interface Scored<Key> {
    key: Key;
    lamp: CrowdLamp;
    score: number;
}
const scored: Scored<unknown>[] = [];

/** Gives the viewer's own lamp and the nearest `litLamps` other lit lamps
 *  their whole light, as the crowd's lighting asks, and every other lamp
 *  none. */
function rankCrowdLamps<Key>(
    crowd: CrowdLamps<Key>,
    { own, from, readAt }: CrowdFrameOptions<Key>,
) {
    scored.length = 0;
    for (const [key, lamp] of crowd.lamps) {
        lamp.isWanted = false;
        lamp.isOwn = key === own;
        if (lamp.isOwn) {
            lamp.isWanted = crowd.lighting.isOwnLit;
            continue;
        }
        const at = readAt(key);
        if (!at) continue;
        const distance = Math.hypot(
            at.x - from.x,
            at.y - from.y,
            at.z - from.z,
        );
        //  The lamp's place by the rank before, so ties keep their order.
        scored.push({
            key,
            lamp,
            score: distance - (lamp.fade > 0 ? heldMetres : 0),
        });
    }
    scored.sort((first, second) => first.score - second.score);
    const count = Math.min(scored.length, crowd.lighting.litLamps);
    for (let index = 0; index < count; index++)
        scored[index].lamp.isWanted = true;
    scored.length = 0;
    //  A lamp that joins lands at its place whole while the budget holds
    //  room, as the body that carries it appears, and otherwise waits dark.
    let giving = countGiving(crowd);
    for (const lamp of crowd.lamps.values()) {
        if (!lamp.isNew) continue;
        lamp.isNew = false;
        if (!lamp.isWanted) continue;
        if (lamp.isOwn) lamp.fade = 1;
        else if (giving < readLightBudget(crowd)) {
            lamp.fade = 1;
            giving++;
        }
    }
}

/** Other keepers' lamps that may give any light at once, as
 *  `crowdLightBudget` says of the build's own. */
const readLightBudget = <Key>(crowd: CrowdLamps<Key>) =>
    crowd.lighting.litLamps + 1;

/** Puts out the faintest other keeper's lamp that gives light, one the
 *  rank no longer wants before one it does, and answers whether one was. */
function cutFaintestLamp<Key>(crowd: CrowdLamps<Key>) {
    let faintest: CrowdLamp | null = null;
    for (const lamp of crowd.lamps.values()) {
        if (lamp.isOwn || lamp.fade === 0) continue;
        if (
            !faintest ||
            (faintest.isWanted && !lamp.isWanted) ||
            (faintest.isWanted === lamp.isWanted && lamp.fade < faintest.fade)
        )
            faintest = lamp;
    }
    if (!faintest) return false;
    faintest.fade = 0;
    faintest.share = 0;
    return true;
}

/** How many other keepers' lamps give any light. */
function countGiving<Key>(crowd: CrowdLamps<Key>) {
    let giving = 0;
    for (const lamp of crowd.lamps.values())
        if (!lamp.isOwn && lamp.fade > 0) giving++;
    return giving;
}

/** Ranks the crowd every `crowdRankSeconds`, and at once when a lamp
 *  joins, then moves each lamp's fade toward its light. */
export function advanceCrowdLamps<Key>(
    crowd: CrowdLamps<Key>,
    frame: CrowdFrameOptions<Key>,
) {
    crowd.rankSeconds -= frame.seconds;
    //  A carrier that becomes or stops being the viewer's ranks the crowd
    //  at once, so the lamp it leaves takes a place among the others or
    //  fades: one lamp past the budget for one fade.
    let isOwnMoved = false;
    for (const [key, lamp] of crowd.lamps) {
        const isOwn = key === frame.own;
        if (isOwn !== lamp.isOwn) isOwnMoved = true;
        lamp.isOwn = isOwn;
    }
    if (crowd.rankSeconds <= 0 || isOwnMoved) {
        crowd.rankSeconds = crowdRankSeconds;
        rankCrowdLamps(crowd, frame);
    }
    //  The viewer's own lamp is whole from the frame its carrier becomes
    //  the viewer's, never waiting on a rank or a fade.
    for (const lamp of crowd.lamps.values())
        if (lamp.isOwn && crowd.lighting.isOwnLit) {
            lamp.isWanted = true;
            lamp.fade = 1;
        }
    const budget = readLightBudget(crowd);
    let giving = countGiving(crowd);
    //  Changes of carrier closer than a fade apart hold no more than that
    //  one: past it, the faintest lamp the rank no longer wants goes dark.
    while (giving > budget + 1 && cutFaintestLamp(crowd)) giving--;
    const step = frame.seconds / crowdFadeSeconds;
    //  A dark lamp the rank wants starts to rise only while fewer than the
    //  budget give light, so a swap never lights more than one extra.
    for (const lamp of crowd.lamps.values()) {
        if (lamp.isWanted && lamp.fade === 0 && !lamp.isOwn) {
            if (giving >= budget) continue;
            giving++;
        }
        lamp.fade = lamp.isWanted
            ? Math.min(1, lamp.fade + step)
            : Math.max(0, lamp.fade - step);
        //  A fade summed in steps lands a hair over 0.
        if (lamp.fade < 1e-9) lamp.fade = 0;
        lamp.share = MathUtils.smoothstep(lamp.fade, 0, 1);
    }
}

/** A world's crowd on a page, and the lamps that asked since it last moved
 *  on. */
interface PageCrowd {
    crowd: CrowdLamps<Entity>;
    asked: Set<Entity>;
}
const pageCrowds = new WeakMap<World, PageCrowd>();
//  ponytail: a switch for the profile that prices the lamps, read once as the
//  module loads; it goes once the lantern's cost is settled.
const pageLighting = readPageLighting();
const cameraAt = new Vector3();
const readCarrierAt = (entity: Entity) => entity.get(TransformTrait)?.position;

function readPage(world: World) {
    let page = pageCrowds.get(world);
    if (!page) {
        page = { crowd: createCrowdLamps(pageLighting), asked: new Set() };
        pageCrowds.set(world, page);
    }
    return page;
}

/** The world's crowd of carried lamps on this page. */
export const readPageCrowd = (world: World) => readPage(world).crowd;

/** What a lamp's frame hands `advancePageCrowd`. */
export interface PageCrowdFrameOptions {
    camera: Camera;
    /** The carrier whose lamp asks. */
    carrier: Entity;
    seconds: number;
}

/** Moves the world's crowd on by a frame, once a frame however many lamps
 *  ask: a lamp that asks a second time starts the next frame. It ranks from
 *  the local player's character, or from `camera` where the page holds none. */
export function advancePageCrowd(
    world: World,
    { camera, carrier, seconds }: PageCrowdFrameOptions,
) {
    const { crowd, asked } = readPage(world);
    if (asked.size > 0 && !asked.has(carrier)) {
        asked.add(carrier);
        return crowd;
    }
    asked.clear();
    asked.add(carrier);
    //  The lamps hang on characters, so the viewer's own is the local
    //  player's character, not the player.
    const own = readLocalCharacter(world) ?? null;
    advanceCrowdLamps(crowd, {
        seconds,
        own,
        from: (own && readCarrierAt(own)) ?? camera.getWorldPosition(cameraAt),
        readAt: readCarrierAt,
    });
    return crowd;
}
