import {
    measureLength,
    readAuthorityWorld,
    readField,
    type Authority,
    type Entity,
    type TickSource,
} from "@spawnite/engine/core";
import { GroupTrait, setGroupRecord } from "../group/group";
import { forgetBenchStamp } from "./pineHold";
import type { Spark } from "../lantern/sparks";
import {
    LanternTrait,
    readLanternLights as readLights,
    type LanternLevel,
} from "../lantern/lantern";

//  The night's one door to the lanterns: it reads each lantern's light
//  through the lantern's own `src/lantern/lantern.ts`, and marks its
//  group's bell and level through this file alone, so the night never
//  reaches into the lantern's or the group's record anywhere else.

/** A lantern's light, as the night reads it. */
export interface LanternLight {
    entity: Entity;
    x: number;
    /** The height of its foot. */
    y: number;
    z: number;
    radius: number;
    /** Its group's level. */
    level: LanternLevel;
    isLit: boolean;
    /** The night number its group's bell was rung on; -1 before it ever
     *  was. */
    bellNight: number;
    /** The player id of the player who planted it; empty for a fixture. */
    planter: string;
    /** The sparks its group holds, which a bell's rise reads. */
    sparks: readonly Spark[];
    /** Unix seconds its group's bell rests until after a lost night, or
     *  -1 (`src/night/rest.ts`). */
    restEndsAtSeconds: number;
}

const lightPools = new WeakMap<LanternLight[], LanternLight[]>();
const noSparks: readonly Spark[] = [];

/** Every lantern's current light. Where supplied, `into` and its
 *  records are scratch, valid until the next read into that array. */
export function readLanternLights(source: TickSource, into?: LanternLight[]) {
    const lights = into ?? [];
    let pool = into && lightPools.get(into);
    if (into && !pool) lightPools.set(into, (pool = []));
    let count = 0;
    for (const light of readLights(source)) {
        let kept = pool?.[count];
        if (!kept) {
            kept = {
                entity: light.entity,
                x: 0,
                y: 0,
                z: 0,
                radius: 0,
                level: light.level,
                isLit: false,
                bellNight: -1,
                planter: "",
                sparks: noSparks,
                restEndsAtSeconds: -1,
            };
            if (pool) pool[count] = kept;
        }
        kept.entity = light.entity;
        kept.x = light.position.x;
        kept.y = light.position.y;
        kept.z = light.position.z;
        kept.radius = light.radius;
        kept.level = light.level;
        kept.isLit = light.isLit;
        kept.bellNight = readField(light.group, GroupTrait, "bellNight") ?? -1;
        kept.planter = readField(light.entity, LanternTrait, "planter") ?? "";
        kept.sparks = readField(light.group, GroupTrait, "sparks") ?? noSparks;
        kept.restEndsAtSeconds =
            readField(light.group, GroupTrait, "restEndsAtSeconds") ?? -1;
        lights[count++] = kept;
    }
    lights.length = count;
    return lights;
}

/** The player ids of `lantern`'s group, in the order they joined: none
 *  for a fixture a scene placed. */
export function readLanternGroup(lantern: Entity): readonly string[] {
    return lantern.get(LanternTrait)?.group?.get(GroupTrait)?.members ?? [];
}

/** Marks `lantern`'s group's bell rung on night `night`, a stamp nobody
 *  vouches for: the bench marks its own after, `markBenchStamp`.
 *  ponytail: the night's key stands in for the lantern's own bell verb,
 *  which the lantern stream lands; this write then goes. */
export function ringBell(authority: Authority, lantern: Entity, night: number) {
    forgetBenchStamp(readAuthorityWorld(authority, "ringBell"), lantern);
    const group = lantern.get(LanternTrait)?.group;
    if (group?.has(GroupTrait))
        setGroupRecord(authority, group, { bellNight: night });
}

/** The lantern whose light `feet` stand in, or within `reach` of whose
 *  post, nearest first. */
export function findLantern(
    lanterns: readonly LanternLight[],
    feet: { x: number; z: number },
    reach?: number,
) {
    let found: LanternLight | undefined;
    let nearest = Infinity;
    for (const lantern of lanterns) {
        const away = measureLength(feet.x - lantern.x, feet.z - lantern.z);
        if (away <= (reach ?? lantern.radius) && away < nearest) {
            found = lantern;
            nearest = away;
        }
    }
    return found;
}
