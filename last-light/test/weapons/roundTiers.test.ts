// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    HealthTrait,
    readGameSeconds,
    readTickIndex,
    readWorldTick,
    requireAuthority,
    writeCommand,
    type Entity,
    type PlayerEntity,
    type ShotCheck,
} from "@spawnite/engine/core";
import {
    addPlayer,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { addItem, bagSave, countItem } from "@spawnite/engine/inventory";
import {
    dropRetiredRounds,
    readRoundItem,
    retiredRoundItems,
    RoundKind,
    weaponData,
    WeaponId,
} from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import {
    ammoRule,
    readLoaded,
    readLoadedKind,
    readSelectedKind,
} from "../../src/weapons/rules";
import { gameHitRule } from "../../src/rules/hitRule";
import { Material } from "../../src/gathering/resources";
import { playerHeadZone } from "../../src/pvp/rule";
import { magazineSave } from "../../src/weapons/save";
import {
    createHand,
    readStepFromKind,
    readSteppedKind,
    readTapKind,
    startReload,
} from "../../src/weapons/hand";
import { openNight, type NightScene } from "../night/scene";

//  A development world runs these cases about 1.2 times as long as a
//  deployed one: the two slowest take 9 to 10 s alone with the
//  development checks and 6.5 to 9.4 s without, measured at scale 3 on a
//  Linux desktop under load, and 22 s on a runner, past the default 5 s.
vi.setConfig({ testTimeout: 15_000 });

//  The free round and the round tiers in the room: a gun's plain round
//  never runs out, a crafted tier deals more against creatures and a little
//  more against players, one hit takes at most 90% of a full-health player,
//  a magazine holds one kind, and an old bag still loads.

/** A night at noon, run as a room's world. */
function openNoon() {
    return openNight({
        second: 300,
        lanterns: [[80, 80]],
        role: WorldRole.Room,
    });
}

/** A keeper of `name` at `x` holding `guns`, held a while, long enough to
 *  bank a whole reload. */
function joinKeeper(
    night: NightScene,
    guns: WeaponId[] = [WeaponId.Revolver],
    name = "ann",
    x = 0,
) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, 0),
        facing: Math.PI,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
    for (const gun of guns)
        addItem(requireAuthority(night.world), character, {
            item: gun,
            count: 1,
        });
    night.step(3);
    return { player, character };
}

type Keeper = ReturnType<typeof joinKeeper>;

/** Sends `count` rounds of `kind` into `gun` and steps a whole reload's
 *  time first, so the room's timing passes; answers the rounds loaded. */
function load(
    night: NightScene,
    keeper: Keeper,
    { gun = WeaponId.Revolver, count = 1, kind = RoundKind.Plain, id = 1 },
) {
    night.step(4);
    const before = readLoaded(keeper.character, gun);
    writeCommand(requireAuthority(night.world), keeper.player, {
        command: arms.commands.load,
        payload: { gun, count, id, kind },
    });
    night.step(1 / 60);
    return readLoaded(keeper.character, gun) - before;
}

/** A shot of `gun` from `keeper` as it lands now, as the ammo rule meets
 *  it. */
function shotCheck(
    night: NightScene,
    keeper: Keeper,
    gun: WeaponId,
): ShotCheck {
    const tick = readWorldTick(night.world);
    const tickIndex = readTickIndex(tick);
    const atSeconds = readGameSeconds({ world: night.world, tick });
    return {
        world: night.world,
        authority: requireAuthority(night.world),
        shooter: keeper.character,
        claim: {
            drawnHits: [],
            weapon: gun,
            step: tickIndex,
            tick: tickIndex,
            origin: [0, 1.6, -2],
            direction: [0, 0, 1],
            id: 0,
        },
        weapon: weaponData[gun].weapon,
        landedAtSeconds: atSeconds,
        now: 0,
        atSeconds,
        tickAtSeconds: atSeconds,
    };
}

/** Empties `gun` on `keeper` shot by shot. */
function fireOut(night: NightScene, keeper: Keeper, gun: WeaponId) {
    while (readLoaded(keeper.character, gun) > 0)
        expect(ammoRule(shotCheck(night, keeper, gun))).toBeUndefined();
}

/** The health the game's hit rule deals for a hit of `gun` from `keeper`
 *  on `target`, a player's character where `targetPlayer` is given. */
function readHit(
    night: NightScene,
    keeper: Keeper,
    gun: WeaponId,
    target: Entity,
    { targetPlayer = null as PlayerEntity | null, zone = "" } = {},
) {
    return gameHitRule.modifyDamage?.({
        world: night.world,
        target,
        targetPlayer,
        instigator: { entity: keeper.character, player: keeper.player },
        isSelf: false,
        damage: {
            amount: weaponData[gun].weapon.damage * (zone ? 2 : 1),
            weapon: gun,
            source: keeper.character,
            ...(zone && { zone }),
        },
    } as never);
}

describe("the free round", () => {
    it("loads the start revolver whole, and fires any gun past any count with no round in the bag", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night, [WeaponId.Revolver, WeaponId.Rifle]);
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(6);
        for (let magazine = 0; magazine < 4; magazine++) {
            fireOut(night, keeper, WeaponId.Revolver);
            expect(load(night, keeper, { count: 6 })).toBe(6);
        }
        fireOut(night, keeper, WeaponId.Rifle);
        expect(load(night, keeper, { gun: WeaponId.Rifle, count: 5 })).toBe(5);
        expect(readLoadedKind(keeper.character, WeaponId.Rifle)).toBe(
            RoundKind.Plain,
        );
    });

    it("times a load after a shot that leaves rounds from the cycle's end, and after a speedloader's emptying shot from the shot", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night, [
            WeaponId.Revolver,
            WeaponId.BlackwoodRevolver,
        ]);
        const send = (gun: WeaponId, count: number, id: number) => {
            writeCommand(requireAuthority(night.world), keeper.player, {
                command: arms.commands.load,
                payload: { gun, count, id, kind: RoundKind.Plain },
            });
            night.step(1 / 60);
        };
        //  A round fired leaves five: its top-up waits the 0.8 s cycle and
        //  the 0.4 s round, less the room's 0.25 s of slack.
        expect(
            ammoRule(shotCheck(night, keeper, WeaponId.Revolver)),
        ).toBeUndefined();
        night.step(0.6);
        send(WeaponId.Revolver, 1, 1);
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(5);
        night.step(0.4);
        send(WeaponId.Revolver, 1, 2);
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(6);
        //  The speedloader's cylinder emptied loads from the shot: 1.2 s.
        fireOut(night, keeper, WeaponId.BlackwoodRevolver);
        night.step(1);
        send(WeaponId.BlackwoodRevolver, 6, 3);
        expect(readLoaded(keeper.character, WeaponId.BlackwoodRevolver)).toBe(
            6,
        );
    });
});

describe("the round tiers", () => {
    it("deals 1.5 and 2 times on a creature, and 1.1 and 1.2 times on a player", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night, [WeaponId.Revolver]);
        const other = joinKeeper(night, [], "bea", 4);
        const authority = requireAuthority(night.world);
        const common = spawnBareCharacter(night.world, {
            position: new Vector3(-4, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        const dealt: Record<string, number[]> = {};
        //  To the hundredth: 25 times 1.1 is a float's 27.500000000000004.
        const round = (health = 0) => Math.round(health * 100) / 100;
        for (const kind of [
            RoundKind.Plain,
            RoundKind.Charcoal,
            RoundKind.HeartCharcoal,
        ]) {
            const item = readRoundItem(WeaponId.Revolver, kind);
            if (item) addItem(authority, keeper.character, { item, count: 6 });
            fireOut(night, keeper, WeaponId.Revolver);
            expect(load(night, keeper, { count: 6, kind })).toBe(6);
            ammoRule(shotCheck(night, keeper, WeaponId.Revolver));
            dealt[kind] = [
                round(readHit(night, keeper, WeaponId.Revolver, common)),
                round(
                    readHit(night, keeper, WeaponId.Revolver, other.character, {
                        targetPlayer: other.player,
                    }),
                ),
            ];
        }
        expect(dealt).toEqual({
            [RoundKind.Plain]: [10, 25],
            [RoundKind.Charcoal]: [15, 27.5],
            [RoundKind.HeartCharcoal]: [20, 30],
        });
    });

    it("takes at most 90% of a full-health player in one hit, the rifle's head with the third tier", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night, [WeaponId.Rifle]);
        const other = joinKeeper(night, [], "bea", 4);
        const item = readRoundItem(WeaponId.Rifle, RoundKind.HeartCharcoal);
        if (!item) throw new Error("No third-tier rifle round.");
        addItem(requireAuthority(night.world), keeper.character, {
            item,
            count: 3,
        });
        fireOut(night, keeper, WeaponId.Rifle);
        expect(
            load(night, keeper, {
                gun: WeaponId.Rifle,
                count: 3,
                kind: RoundKind.HeartCharcoal,
            }),
        ).toBe(3);
        ammoRule(shotCheck(night, keeper, WeaponId.Rifle));
        const onPlayer = { targetPlayer: other.player };
        expect(
            readHit(night, keeper, WeaponId.Rifle, other.character, onPlayer),
        ).toBe(72);
        expect(
            readHit(night, keeper, WeaponId.Rifle, other.character, {
                ...onPlayer,
                zone: playerHeadZone.name,
            }),
        ).toBe(90);
    });

    it("holds one kind a magazine: a load of another kind empties it first, its crafted rounds back in the bag", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night, [WeaponId.Revolver]);
        const charcoal = readRoundItem(WeaponId.Revolver, RoundKind.Charcoal);
        if (!charcoal) throw new Error("No charcoal round.");
        addItem(requireAuthority(night.world), keeper.character, {
            item: charcoal,
            count: 8,
        });
        fireOut(night, keeper, WeaponId.Revolver);
        expect(
            load(night, keeper, { count: 6, kind: RoundKind.Charcoal }),
        ).toBe(6);
        expect(countItem(keeper.character, charcoal)).toBe(2);
        expect(readSelectedKind(keeper.character, WeaponId.Revolver)).toBe(
            RoundKind.Plain,
        );
        ammoRule(shotCheck(night, keeper, WeaponId.Revolver));
        expect(load(night, keeper, { count: 1, kind: RoundKind.Plain })).toBe(
            -4,
        );
        expect(readLoadedKind(keeper.character, WeaponId.Revolver)).toBe(
            RoundKind.Plain,
        );
        expect(countItem(keeper.character, charcoal)).toBe(7);
        expect(readSelectedKind(keeper.character, WeaponId.Revolver)).toBe(
            RoundKind.Plain,
        );
    });

    it("steps a held reload to the next kind the bag holds, plain, charcoal, heart-charcoal and back, and empties the hand to load it", () => {
        const held = (kinds: RoundKind[]) => (kind: RoundKind) =>
            kind === RoundKind.Plain || kinds.includes(kind) ? 1 : 0;
        const gun = WeaponId.Revolver;
        const all = held([RoundKind.Charcoal, RoundKind.HeartCharcoal]);
        const step = (from: RoundKind, readInBag = all) =>
            readSteppedKind(from, readInBag);
        expect(step(RoundKind.Plain)).toBe(RoundKind.Charcoal);
        expect(step(RoundKind.Charcoal)).toBe(RoundKind.HeartCharcoal);
        expect(step(RoundKind.HeartCharcoal)).toBe(RoundKind.Plain);
        expect(step(RoundKind.Plain, held([RoundKind.HeartCharcoal]))).toBe(
            RoundKind.HeartCharcoal,
        );
        expect(step(RoundKind.Plain, held([]))).toBeNull();
        //  The step's reload empties the magazine and loads the new kind,
        //  starting as the cycle ends since rounds were left.
        const hand = createHand(gun);
        hand.loaded = 4;
        hand.readyAt = 10.8;
        expect(startReload(hand, 10.2, 6, RoundKind.Charcoal)).toBe(true);
        expect(hand).toMatchObject({ loaded: 0, kind: RoundKind.Charcoal });
        expect(hand.reload?.nextAt).toBeCloseTo(11.2);
    });

    it("steps a hold from the kind loaded at the press in that gun alone, and from the new gun's own kind after a swap inside the hold", () => {
        const revolver = createHand(WeaponId.Revolver);
        revolver.kind = RoundKind.Charcoal;
        const rifle = createHand(WeaponId.Rifle);
        const press = { gun: WeaponId.Rifle, kind: RoundKind.Plain };
        //  The tap switched the rifle to charcoal; the hold steps from plain.
        rifle.kind = RoundKind.Charcoal;
        expect(readStepFromKind(press, rifle)).toBe(RoundKind.Plain);
        //  The revolver drawn inside the hold steps from its own kind.
        expect(readStepFromKind(press, revolver)).toBe(RoundKind.Charcoal);
        expect(readStepFromKind(null, revolver)).toBe(RoundKind.Charcoal);
    });

    it("reloads a tap and a dry pull with the family's chosen kind while the bag or the magazine holds it, plain otherwise", () => {
        const hand = createHand(WeaponId.Revolver);
        const none = () => 0;
        const some = (kind: RoundKind) => (kind === RoundKind.Charcoal ? 6 : 0);
        //  Charcoal spent out of an empty bag: plain, so the gun never runs
        //  dry.
        hand.kind = RoundKind.Charcoal;
        expect(readTapKind(hand, RoundKind.Charcoal, none)).toBe(
            RoundKind.Plain,
        );
        expect(readTapKind(hand, RoundKind.Charcoal, some)).toBe(
            RoundKind.Charcoal,
        );
        //  Charcoal still in the magazine: no swap to plain.
        hand.loaded = 3;
        expect(readTapKind(hand, RoundKind.Charcoal, none)).toBe(
            RoundKind.Charcoal,
        );
    });

    it("refuses a swap whose crafted rounds the bag has no room to take back, losing none", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night, [WeaponId.Revolver]);
        const authority = requireAuthority(night.world);
        const charcoal = readRoundItem(WeaponId.Revolver, RoundKind.Charcoal);
        const heart = readRoundItem(WeaponId.Revolver, RoundKind.HeartCharcoal);
        if (!charcoal || !heart) throw new Error("No crafted rounds.");
        addItem(authority, keeper.character, { item: charcoal, count: 6 });
        fireOut(night, keeper, WeaponId.Revolver);
        expect(
            load(night, keeper, { count: 6, kind: RoundKind.Charcoal }),
        ).toBe(6);
        //  The bag full of wood and 12 heart-charcoal rounds: taking 6
        //  leaves their slot, so no slot is free for the charcoal.
        addItem(authority, keeper.character, { item: heart, count: 12 });
        addItem(authority, keeper.character, {
            item: Material.Wood,
            count: 100_000,
        });
        expect(
            load(night, keeper, {
                count: 6,
                kind: RoundKind.HeartCharcoal,
                id: 2,
            }),
        ).toBe(0);
        expect(readLoadedKind(keeper.character, WeaponId.Revolver)).toBe(
            RoundKind.Charcoal,
        );
        expect(countItem(keeper.character, heart)).toBe(12);
    });
});

describe("an old bag", () => {
    it("keeps an emptied gun's 0 in the record, so a restore leaves it empty", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night, [WeaponId.Revolver]);
        const context = {
            world: night.world,
            player: keeper.player,
            target: keeper.character,
            entity: keeper.character,
            writer: requireAuthority(night.world),
        };
        fireOut(night, keeper, WeaponId.Revolver);
        const saved = magazineSave.read(context as never);
        expect(saved.loaded).toEqual({ [WeaponId.Revolver]: 0 });
        magazineSave.restore(context as never, saved);
        night.step(1 / 60);
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(0);
    });

    it("takes the retired rounds out of a home chest's stacks as its record loads", () => {
        expect(
            dropRetiredRounds([
                { item: "revolver-round", count: 30 },
                null,
                { item: "resin", count: 4 },
                { item: "stone-shot", count: 2 },
            ]),
        ).toEqual([null, null, { item: "resin", count: 4 }, null]);
    });

    it("loads with its retired rounds, which leave the bag as nothing, and an old magazine's stone shot as plain rounds", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night, []);
        const writer = requireAuthority(night.world);
        const context = {
            world: night.world,
            player: keeper.player,
            target: keeper.character,
            entity: keeper.character,
            writer,
        };
        bagSave.restore(context as never, {
            slots: [
                { item: WeaponId.Rifle, count: 1 },
                { item: "revolver-round", count: 48 },
                { item: "ember-shot", count: 4 },
                { item: "stone-shot", count: 9 },
            ],
            equipment: {},
        });
        const migrate = magazineSave.migrations?.[2];
        if (!migrate) throw new Error("No step to version 2.");
        const saved = migrate({
            loaded: { [WeaponId.Rifle]: 5 },
            lesser: { [WeaponId.Rifle]: 3 },
        }) as never;
        magazineSave.restore(context as never, saved);
        night.step(1 / 60);
        for (const item of retiredRoundItems)
            expect(countItem(keeper.character, item), item).toBe(0);
        expect(readLoaded(keeper.character, WeaponId.Rifle)).toBe(5);
        expect(readLoadedKind(keeper.character, WeaponId.Rifle)).toBe(
            RoundKind.Plain,
        );
        expect(readSelectedKind(keeper.character, WeaponId.Rifle)).toBe(
            RoundKind.Plain,
        );
    });
});
