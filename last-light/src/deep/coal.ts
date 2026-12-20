import {
    addTrait,
    createQuery,
    definePrefab,
    defineSave,
    destroy,
    DiedEvent,
    hashNumbers,
    InteractedEvent,
    InteractTrait,
    isWithinInteractReach,
    readEach,
    readEvents,
    readGameSecondsAfter,
    readSecondsUntil,
    readTickIndex,
    readUnixSeconds,
    removeTrait,
    setTrait,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import type { Vector3Like } from "three";
import { shadeDeathSeconds } from "../creatures/shadeHits";
import {
    emitItemsTaken,
    GatherRefusal,
    setGatherRefusal,
    TakeSource,
} from "../gathering/gather";
import { Material } from "../gathering/resources";
import { readWildCoal } from "../lantern/ladder";
import {
    ashenKinds,
    ShadeBandTrait,
    ShadeKind,
    ShadeTrait,
} from "../night/shades";
import { SiegeShadeTrait } from "../night/siege";
import { scaleZoneYield } from "../pvp/yields";
import { isInPvpZone } from "../pvp/zone";
import { destroyExpired } from "../rules/expiry";
import { EmberCoalView } from "./EmberCoalView";
import { EmberCoalPendingTrait, EmberCoalTrait } from "./traits";

export { EmberCoalPendingTrait, EmberCoalTrait } from "./traits";

//  The ember coal, the Deep's drop: a shade killed outside a siege, such
//  as the Deep's, drops its ember as a glowing coal on the ground where it
//  died, which stays fifteen minutes, as the design page
//  decides. A siege's creature drops embers that heal its lantern
//  instead. The coal stands once the shade's body has unravelled, so its
//  prompt never shows under a body still standing. Anyone takes the coal
//  with E, a single press, and it glows in the picture and is no
//  light in the rules. The world's record keeps each coal with its spot,
//  its ember and its expiry from the death on, so a restart neither loses
//  nor doubles one.

/** Seconds a coal stays where its shade died: fifteen minutes, long enough to survive
 *  a fight and come back for. */
export const emberCoalSeconds = 15 * 60;

/** Metres from a coal a body presses E on it within: the cargo bag's and
 *  the home chest's 2 m, an estimate. */
export const emberCoalReach = 2;

/** A coal's press. */
const emberCoalPress = { prompt: "Take the ember", radius: emberCoalReach };

/** A coal and its press. No collider, so nothing trips on it. A coal the
 *  world's record brings back comes from it, standing. */
export const emberCoalPrefab = definePrefab("emberCoal", {
    traits: [EmberCoalTrait, InteractTrait(emberCoalPress)],
    view: EmberCoalView,
});

/** What a new coal holds and where it lies. */
export interface EmberCoalOptions {
    position: Vector3Like;
    count: number;
    expiresAtSeconds: number;
    /** The room's game seconds it stands at, takes its press and shows
     *  from: its shade's unravel's end. Left out, it stands at once. */
    standsAtSeconds?: number;
}

/** Spawns an ember coal as `options` gives it. */
export function spawnEmberCoal(writer: Authority, options: EmberCoalOptions) {
    const { position, standsAtSeconds, ...record } = options;
    const coal = spawn(writer, emberCoalPrefab, {
        position: [position.x, position.y, position.z],
        traits: [EmberCoalTrait(record)],
    });
    if (standsAtSeconds === undefined) return coal;
    removeTrait(writer, coal, InteractTrait);
    addTrait(writer, coal, EmberCoalPendingTrait, { standsAtSeconds });
    return coal;
}

const coals = createQuery(EmberCoalTrait);
/** The Unix second `entity` goes at, for `destroyExpired`. */
const readCoalGoneAt = (entity: Entity) =>
    entity.get(EmberCoalTrait)?.expiresAtSeconds ?? Infinity;

/** Every ember coal in `world`. */
export function readEmberCoals(world: World): Entity[] {
    const found: Entity[] = [];
    readEach(world, coals, (_traits, coal) => {
        found.push(coal);
    });
    return found;
}

/** Drops a coal where each shade that died this step fell, holding its
 *  spawn ring's pay for its kind, scaled by the PvP yield of where it
 *  spawned. The coal stands once the body's unravel ends. */
export function dropEmberCoals(step: AuthoritativeStep) {
    for (const { entity } of readEvents(step, DiedEvent)) {
        const kind = entity?.get(ShadeTrait)?.kind;
        const at = entity?.get(TransformTrait)?.position;
        if (!entity || !kind || !at || kind === ShadeKind.Watcher) continue;
        if (entity.has(SiegeShadeTrait)) continue;
        //  The coal keys to where its shade spawned, so a pull across
        //  the zone's line neither adds nor drops the zone's yield. A
        //  shade with no spawn record keys to where it died.
        const spawned = entity.get(ShadeBandTrait);
        const band = spawned?.band ?? 1;
        const count = scaleZoneYield(
            spawned?.isZoneSpawn ?? isInPvpZone(at),
            Material.Ember,
            readWildCoal(ashenKinds[kind], band),
            //  The draw that rounds a part of one: the spot and the tick,
            //  the same on every end.
            hashNumbers(
                Math.round(at.x * 10),
                Math.round(at.z * 10),
                readTickIndex(step.tick),
            ),
        );
        spawnEmberCoal(step, {
            position: { x: at.x, y: at.y, z: at.z },
            count,
            expiresAtSeconds: readUnixSeconds(step) + emberCoalSeconds,
            standsAtSeconds: readGameSecondsAfter(step, shadeDeathSeconds),
        });
    }
}

const pending = createQuery(EmberCoalPendingTrait);
//  Scratch, written in place each step.
const due: Entity[] = [];

/** Stands each coal whose shade's unravel has ended: from this tick it
 *  shows on every page and takes its press. */
export function standEmberCoals(step: AuthoritativeStep) {
    due.length = 0;
    readEach(step.world, pending, ([{ standsAtSeconds }], coal) => {
        if (readSecondsUntil(step, standsAtSeconds) === 0) due.push(coal);
    });
    for (const coal of due) {
        removeTrait(step, coal, EmberCoalPendingTrait);
        addTrait(step, coal, InteractTrait, emberCoalPress);
    }
}

/** Puts a coal's ember in the bag of each player who pressed E on it this
 *  step, as much as the bag has room for, announces what went in, and
 *  takes an emptied coal away. A full bag shows on the gathering's
 *  readout. */
export function takeEmberCoals(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const coal = entity?.isAlive() ? entity.get(EmberCoalTrait) : undefined;
        const presser = record.by;
        if (!entity || !coal || !presser) continue;
        //  A coal past its fifteen minutes is gone, whether or not the step
        //  that takes it away has run yet.
        if (coal.expiresAtSeconds <= readUnixSeconds(step)) continue;
        if (!isWithinInteractReach(step.world, entity, presser)) continue;
        const taken = addItem(step, presser, {
            item: Material.Ember,
            count: coal.count,
        });
        if (taken === 0) {
            setGatherRefusal(step, presser, GatherRefusal.BagFull);
            continue;
        }
        const at = entity.get(TransformTrait)?.position;
        if (at)
            emitItemsTaken(step, entity, {
                item: Material.Ember,
                count: taken,
                by: presser,
                source: TakeSource.Coal,
                at,
            });
        if (taken >= coal.count) destroy(step, entity);
        else
            setTrait(step, entity, EmberCoalTrait, {
                ...coal,
                count: coal.count - taken,
            });
    }
}

/** Takes away each coal whose fifteen minutes have ended, one a restart
 *  brought back after its end among them. */
export function expireEmberCoals(step: AuthoritativeStep) {
    destroyExpired(step, coals, readCoalGoneAt);
}

/** Every ember coal in the world's record, one record a coal, with its
 *  spot, its ember and its expiry, so a restart brings each back once.
 *  The game lists it on `defineGame`'s `worldSaves`. */
export const emberCoalSave = defineSave({
    scopes: ["world"],
    each: EmberCoalTrait,
    version: 1,
});
