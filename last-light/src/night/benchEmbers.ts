import {
    destroy,
    DownedTrait,
    editTrait,
    findCharacter,
    measureLength,
    readGameSeconds,
    readPlayers,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import type { Vector3Like } from "three";
import { gameValley } from "../lantern/valley";
import { findPineSiege } from "../pine/event";
import { pineWard } from "../pine/rules";
import { readSceneSetting } from "../scenes/sceneTime";
import { EmberBenchProbeTrait, EmberDropTrait } from "./embers";
import { findBotNumber } from "./hunter";
import { isRunning } from "./siege";

//  The bench's ember runners, a measuring option off by default: the
//  bench's bots never run embers, so a bench room never prices the
//  runners' step. With it, the bench keeps a landed drop of the Pine's at
//  the feet of each of its first Pine bots standing in the Pine's ward
//  while the event runs. Each bot reaches the probe through the same
//  drop search as a real ember. The probe stays at its feet.

/** Seconds a kept drop lies, after which the bench lays a fresh one: far
 *  past a bench's window, and far past a night's own drop's 45 s, so the
 *  room's cap puts out the night's own drops first. */
const keptLifeSeconds = 3_600;

/** The Pine bots the bench keeps a drop at the feet of, from the room's
 *  `BENCH_EMBER_RUNNERS` or the page's `?benchEmberRunners=`: a whole
 *  number from 1 to the Pine's `pine` bots. None where neither names
 *  one. */
export function readEmberRunnersBench(pine: number | undefined) {
    const setting = readSceneSetting(
        "benchEmberRunners",
        "BENCH_EMBER_RUNNERS",
    );
    if (!setting) return undefined;
    if (pine === undefined)
        throw new Error(
            setting.isAddress
                ? `${setting.name} keeps drops at the feet of the Pine's bots: name ?benchPine= too, such as ?benchPine=1&benchEmberRunners=1.`
                : `${setting.name} keeps drops at the feet of the Pine's bots: name BENCH_PINE too, such as BENCH_PINE=1 BENCH_EMBER_RUNNERS=1.`,
        );
    const count = Number(setting.value);
    if (
        setting.value.trim() === "" ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > pine
    )
        throw new Error(
            `${setting.name} names no count of the Pine's ${pine} bots: give a whole number from 1 to ${pine}, such as ${setting.isAddress ? "?benchEmberRunners=1" : "BENCH_EMBER_RUNNERS=1"}.`,
        );
    return count;
}

//  The drop kept at each runner bot's feet, by world. An entity is a
//  number, so the world is the weak key.
//  ponytail: a replay's continue starts this afresh and lays a second drop
//  beside each kept one; a bench room never continues, and a trait on the
//  bot's character would lift it.
const keptDrops = new WeakMap<World, Map<Entity, Entity>>();

/** The bots standing at a kept drop that still lies: the count a row
 *  reads to check the option ran. */
export function countEmberRunners(world: World) {
    let count = 0;
    for (const drop of keptDrops.get(world)?.values() ?? [])
        if (drop.isAlive()) count++;
    return count;
}

//  The bots standing in the ward this step, written in place.
const standing = new Set<Entity>();

/** Keeps a landed drop of the running Pine's at the feet of each of the
 *  Pine's bots `Bot 1` to `Bot count` standing in the Pine's ward, moved
 *  to it each step, and puts out the drop of a bot that left the ward or
 *  the room or was knocked out, or of every bot once the event stops
 *  running. */
export function keepEmberRunners(step: AuthoritativeStep, count: number) {
    const world = step.world;
    let kept = keptDrops.get(world);
    if (!kept) keptDrops.set(world, (kept = new Map()));
    const pine = findPineSiege(world);
    standing.clear();
    if (pine && isRunning(pine))
        for (const player of readPlayers(world)) {
            const number = findBotNumber(player);
            if (number === undefined || number > count) continue;
            const character = findCharacter(world, player);
            const feet = character?.get(TransformTrait)?.position;
            if (
                !feet ||
                character?.has(DownedTrait) ||
                measureLength(
                    feet.x - gameValley.pine.x,
                    feet.z - gameValley.pine.z,
                ) > pineWard.radius.start
            )
                continue;
            standing.add(player);
            keepDropAt(step, { kept, player, pine, feet });
        }
    for (const [player, drop] of kept) {
        if (standing.has(player)) continue;
        if (drop.isAlive()) destroy(step, drop);
        kept.delete(player);
    }
}

/** What `keepDropAt` reads beside the step. */
interface KeepDropOptions {
    kept: Map<Entity, Entity>;
    player: Entity;
    pine: Entity;
    feet: Vector3Like;
}

/** Moves `player`'s kept drop of `pine` to `feet`, or lays one there. */
function keepDropAt(
    step: AuthoritativeStep,
    { kept, player, pine, feet }: KeepDropOptions,
) {
    const drop = kept.get(player);
    if (drop?.isAlive() && drop.get(EmberDropTrait)?.siege === pine) {
        editTrait(step, drop, TransformTrait).position.set(
            feet.x,
            feet.y,
            feet.z,
        );
        return;
    }
    if (drop?.isAlive()) destroy(step, drop);
    const now = readGameSeconds(step);
    kept.set(
        player,
        spawn(step, {
            position: [feet.x, feet.y, feet.z],
            traits: [
                EmberBenchProbeTrait,
                EmberDropTrait({
                    siege: pine,
                    fromX: feet.x,
                    fromY: feet.y,
                    fromZ: feet.z,
                    landsAtSeconds: now,
                    flashAtSeconds: now + keptLifeSeconds,
                    goneAtSeconds: now + keptLifeSeconds,
                }),
            ],
        }),
    );
}
