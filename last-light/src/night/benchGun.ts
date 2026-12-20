import {
    createQuery,
    definePlugin,
    defineSystem,
    Phase,
    readEach,
    setTrait,
    readEvents,
    ShotJudgedEvent,
    type AuthoritativeStep,
    type BotTurn,
    type BotWeapon,
    type BotFireContext,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    countItem,
    findItemInHand,
    HotbarTrait,
    InventoryTrait,
    moveStack,
    selectHotbarSlot,
} from "@spawnite/engine/inventory";
import {
    isGunId,
    RoundKind,
    weaponData,
    weaponIds,
    WeaponId,
} from "../weapons/arms";
import { armGun } from "../weapons/check";
import { MagazineTrait, readLoaded } from "../weapons/rules";
import { measureFullReloadSeconds } from "../weapons/hand";
import { readSceneSetting } from "../scenes/sceneTime";
import { slotGroups } from "../inventory/hotbar";

//  The bench's gun: a bench bot that holds a gun and fires it at the
//  night's creatures through the room's own shot, as a player's page sends
//  one, reloading as the page's quick hand does, so a capacity row
//  measures a night with its shots. The engine's bot sends each shot at
//  the gun's cycle while the room counts a round in the gun, as the page's
//  trigger pulls on nothing once its gun is empty, so the rate the room
//  judges is the gun's sustained fire, cycle and reload together.

/** The gun the page's `?benchGun=` or the room's `BENCH_GUN` names for the
 *  bench's bots, such as `blackwood-revolver`: none where neither does. */
export function readNamedBenchGun(): WeaponId | undefined {
    const setting = readSceneSetting("benchGun", "BENCH_GUN");
    if (!setting) return undefined;
    if (!isGunId(setting.value))
        throw new Error(
            `${setting.name} names no gun the bench's bots fire: give a revolver or a rifle, such as ${setting.isAddress ? "?benchGun=blackwood-revolver" : "BENCH_GUN=blackwood-revolver"}.`,
        );
    return setting.value;
}

/** The gun the bench's bots fire: the named one, else the revolver each
 *  player starts with, so a row that names none still fights. None where
 *  `BENCH_IDLE` stands the bots idle or `BENCH_TIERS` hands out the
 *  guns. */
export function readBenchGun(): WeaponId | undefined {
    const named = readNamedBenchGun();
    if (named !== undefined) return named;
    const isIdle = readSceneSetting("benchIdle", "BENCH_IDLE")?.value === "1";
    return isIdle || readBenchTiers() ? undefined : WeaponId.Revolver;
}

/** The weapon the engine's bot fires, by the name and settings the room
 *  registers `gun` with. */
export function readBenchWeapons(gun: WeaponId): readonly BotWeapon[] {
    return [{ name: gun, settings: weaponData[gun].weapon }];
}

const holders = createQuery(InventoryTrait, HotbarTrait);

/** The weapons group's slots, the hotbar's first. */
const weaponSlots = slotGroups[0]?.slots ?? 0;

/** Puts `gun` in each player's character's hand: the bag takes it as the
 *  check's armoury gives it, loaded, and the hotbar's first slot holds it.
 *  Every character with a hotbar is a player's, and in a bench room a
 *  bot's. */
export function armBenchGun(step: AuthoritativeStep, gun: WeaponId) {
    readEach(step.world, holders, (_, character) =>
        putGunInHand(step, character, gun),
    );
}

/** Puts `gun` in `character`'s hand, loaded where the bag lacks it, at
 *  its hotbar slot. */
function putGunInHand(
    step: AuthoritativeStep,
    character: Entity,
    gun: WeaponId,
) {
    if (findItemInHand(character)?.item === gun) return;
    if (countItem(character, gun) === 0) armGun(step, character, { gun });
    const stacks = character.get(InventoryTrait)?.stacks ?? [];
    const slot = stacks.findIndex((stack) => stack?.item === gun);
    if (slot < 0) return;
    //  The weapons group's slots come first in the bag's one list, so a
    //  gun among them stands at its own hotbar position.
    if (slot < weaponSlots) {
        selectHotbarSlot(step, character, slot);
        return;
    }
    moveStack(step, character, { from: slot, to: 0 });
    selectHotbarSlot(step, character, 0);
}

/** The shots the room judged and their hits, from the bench's start. */
export interface ShotTally {
    shots: number;
    hits: number;
    /** The hits on a weak spot, a creature's head. */
    weakSpotHits: number;
}

//  By world: an entity is a number, so the world is the weak key.
const tallies = new WeakMap<World, ShotTally>();

/** The shots the room judged and their hits so far, which a bench row
 *  reads as counters over its window. */
export function readShotTally(world: World): ShotTally {
    const tally = tallies.get(world);
    return tally ? { ...tally } : { shots: 0, hits: 0, weakSpotHits: 0 };
}

/** Counts each shot the step judged and its hits. A refused shot, such as
 *  one from an empty gun, is judged by no rule's ray and is not counted. */
export function countBenchShots(step: AuthoritativeStep) {
    let tally = tallies.get(step.world);
    for (const { record } of readEvents(step, ShotJudgedEvent)) {
        if (!tally)
            tallies.set(
                step.world,
                (tally = { shots: 0, hits: 0, weakSpotHits: 0 }),
            );
        tally.shots++;
        tally.hits += record.hits.length;
        for (const hit of record.hits) if (hit.isWeakSpot) tally.weakSpotHits++;
    }
}

/** Seconds a load is sent past the speedloader's or the clip's own, for
 *  the trip the bot's last shot took to the room. */
const loadLagSeconds = 0.1;

/** Seconds between two asks for the same load, where the room said it is
 *  still loading. */
const loadRetrySeconds = 0.25;

/** One bot's reload as it stands: the room's seconds since it saw the gun
 *  empty, none while rounds are in, its last ask, and its loads' number. */
interface BenchReload {
    emptyFor: number | null;
    askedAt: number;
    loads: number;
}

//  Each bot's reload, by world.
const reloads = new WeakMap<World, Map<Entity, BenchReload>>();

/** Works a bot's reload on its move, as the page's quick hand does: once
 *  the room counts its gun empty it starts the reload, and once the reload's
 *  seconds have passed it sends the rounds that went in, a whole magazine
 *  of plain rounds, again each quarter second while the room still loads. */
export function reloadBenchGun(turn: BotTurn, gun: WeaponId) {
    const { world, player, character, send } = turn;
    if (!player || !character) return;
    const loaded = character.get(MagazineTrait)?.loaded[gun];
    let byBot = reloads.get(world);
    if (!byBot) reloads.set(world, (byBot = new Map()));
    let reload = byBot.get(player);
    if (!reload)
        byBot.set(player, (reload = { emptyFor: null, askedAt: 0, loads: 0 }));
    if (loaded === undefined || loaded > 0) {
        reload.emptyFor = null;
        return;
    }
    const { magazine } = weaponData[gun].rounds;
    if (reload.emptyFor === null) {
        reload.emptyFor = 0;
        reload.askedAt = -Infinity;
        send("arms.reload", { gun, loaded: 0, rounds: magazine });
        return;
    }
    reload.emptyFor += turn.moveSeconds;
    if (
        reload.emptyFor < measureFullReloadSeconds(gun) + loadLagSeconds ||
        reload.emptyFor - reload.askedAt < loadRetrySeconds
    )
        return;
    reload.askedAt = reload.emptyFor;
    send("arms.load", {
        gun,
        count: magazine,
        id: ++reload.loads,
        kind: RoundKind.Plain,
    });
}

/** Whether the bench's bots fire through each reload, as they did before
 *  they held their fire on an empty gun, where the bots' `BENCH_DRY_FIRE=1`
 *  asks: a row that bridges to the rows taken before. The bots read it in
 *  their own process, where a bot's hooks run. */
export function readBenchDryFire(): boolean {
    const value =
        typeof process === "undefined" ? undefined : process.env.BENCH_DRY_FIRE;
    if (value === undefined) return false;
    if (value !== "1")
        throw new Error(
            `BENCH_DRY_FIRE=${value} fires the bots through each reload with 1: give BENCH_DRY_FIRE=1, or leave it out.`,
        );
    return true;
}

/** Whether a bench bot may fire `weapon`: while the room counts a round
 *  in it, as the page's trigger does, read from the bot's copy of the
 *  world. A weapon that is no gun has no magazine to count. */
export function canFireBenchGun(
    { character }: BotFireContext,
    { name }: BotWeapon,
) {
    return !isGunId(name) || readLoaded(character, name) > 0;
}

/** Whether every player's gun stays loaded, where the page's
 *  `?benchLoaded=1` or the room's `BENCH_LOADED=1` asks: a crowd client
 *  that sends no reload fires its gun on, as players who reload do. */
export function readBenchLoaded(): boolean {
    const setting = readSceneSetting("benchLoaded", "BENCH_LOADED");
    if (!setting) return false;
    if (setting.value !== "1")
        throw new Error(
            `${setting.name} keeps every player's gun loaded with 1: give ${setting.isAddress ? "?benchLoaded=1" : "BENCH_LOADED=1"}, or leave it out.`,
        );
    return true;
}

const armed = createQuery(MagazineTrait);

/** Fills the magazine of each gun a character holds in hand. */
export function fillHeldGuns(step: AuthoritativeStep) {
    readEach(step.world, armed, ([magazine], character) => {
        const held = findItemInHand(character)?.item;
        if (held === undefined || !isGunId(held)) return;
        const { magazine: full } = weaponData[held].rounds;
        if ((magazine.loaded[held] ?? 0) >= full) return;
        setTrait(step, character, MagazineTrait, {
            ...magazine,
            loaded: { ...magazine.loaded, [held]: full },
        });
    });
}

/** The bench's loaded guns: each player's gun in hand filled on each step,
 *  for a crowd that sends no reload. */
export const loadedBench = definePlugin(() => ({
    name: "loaded-bench",
    systems: [
        defineSystem({
            name: "fillHeldGuns",
            phase: Phase.Rules,
            description:
                "Fills the magazine of each gun a character holds, where the bench keeps guns loaded.",
            run: fillHeldGuns,
        }),
    ],
}));

/** Whether each player holds one of every revolver and long gun tier in
 *  turn, where the page's `?benchTiers=1` or the room's `BENCH_TIERS=1`
 *  asks: a crowd's row then holds the mixed guns a match holds, each tier
 *  in its own look. */
export function readBenchTiers(): boolean {
    const setting = readSceneSetting("benchTiers", "BENCH_TIERS");
    if (!setting) return false;
    if (setting.value !== "1")
        throw new Error(
            `${setting.name} gives each player a gun tier in turn with 1: give ${setting.isAddress ? "?benchTiers=1" : "BENCH_TIERS=1"}, or leave it out.`,
        );
    return true;
}

/** Every gun a keeper holds in hand, the revolvers' tiers then the long
 *  guns', which `tierBench` hands out in turn. */
export const benchTiers: readonly WeaponId[] = weaponIds;

//  Each player's place in the turn, by the order the bench first met
//  them. An entity is a number, so the world is the weak key.
const tierTurns = new WeakMap<World, Map<Entity, number>>();

/** Puts the next of `benchTiers` in each player's character's hand, by
 *  the order the bench first met them, and keeps it there. */
export function armBenchTiers(step: AuthoritativeStep) {
    let turns = tierTurns.get(step.world);
    if (!turns) tierTurns.set(step.world, (turns = new Map()));
    const met = turns;
    readEach(step.world, holders, (_, character) => {
        let turn = met.get(character);
        if (turn === undefined) met.set(character, (turn = met.size));
        putGunInHand(step, character, benchTiers[turn % benchTiers.length]);
    });
}

/** The bench's mixed tiers: each player holds a gun tier in turn. */
export const tierBench = definePlugin(() => ({
    name: "tier-bench",
    systems: [
        defineSystem({
            name: "armBenchTiers",
            phase: Phase.Rules,
            description:
                "Puts a gun tier in each player's hand in turn, where the bench asks for mixed tiers.",
            run: armBenchTiers,
        }),
    ],
}));
