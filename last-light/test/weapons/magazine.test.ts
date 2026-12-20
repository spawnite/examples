// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    addTrait,
    CommandStatus,
    dealDamage,
    DownedTrait,
    findCommandResult,
    FireRefusal,
    HealthTrait,
    readGameSeconds,
    readTickIndex,
    readWorldTick,
    requireAuthority,
    writeCommand,
    type ShotCheck,
} from "@spawnite/engine/core";
import { weapons } from "@spawnite/engine/weapons";
import {
    addPlayer,
    dropPlayer,
    rejoinPlayer,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import {
    GunFamily,
    readRoundItem,
    RoundKind,
    weaponData,
    WeaponId,
    weaponIds,
} from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import {
    ammoRule,
    MagazineTrait,
    readLoaded,
    readLoadedKind,
} from "../../src/weapons/rules";
import { magazineSave } from "../../src/weapons/save";
import { openNight, type NightScene } from "../night/scene";
import { selectGun } from "./inHand";

//  The respawn and reconnect case ran 3.8 to 4.3 s, then 5.1 s in a whole
//  suite and 5.8 s alone at a load of 10 once `main` was taken in, past
//  vitest's default 5 s.
vi.setConfig({ testTimeout: 15_000 });

//  The room's own count of each weapon's loaded rounds: a shot spends one
//  and an empty weapon fires nothing, a reload fills it no faster than the
//  weapon loads, and a weapon that leaves the bag gives its rounds back.

const noon = 300;

/** The counted round each test loads `gun` with: its charcoal round,
 *  since a gun's plain round never runs out. */
const countedKind = RoundKind.Charcoal;
const countedRound = (gun: WeaponId) => readRoundItem(gun, countedKind) ?? "";

/** A night at noon, run as a room's world where `isRoom`, else as a game
 *  played alone. */
function openNoon(isRoom = true) {
    return openNight({
        second: noon,
        lanterns: [[80, 80]],
        role: isRoom ? WorldRole.Room : undefined,
    });
}

/** Every gun's count at 0: the keeper's guns come empty, and the record
 *  keeps a 0, so an emptied gun stays empty. */
const emptyGuns = Object.fromEntries(weaponIds.map((gun) => [gun, 0]));

/** The record of a revolver loaded with six charcoal rounds. */
const chargedRevolver = {
    loaded: { ...emptyGuns, [WeaponId.Revolver]: 6 },
    kind: { [WeaponId.Revolver]: RoundKind.Charcoal },
    selected: { [GunFamily.Revolver]: RoundKind.Charcoal },
};

/** A keeper at the origin with the revolver and 24 of its charcoal
 *  rounds, the revolver held a while, long enough to bank a whole reload.
 *  Every gun comes to this keeper empty, where a gun new to a bag comes
 *  loaded with plain rounds, so these tests count from none. */
function joinKeeper(night: NightScene) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(0, 0, 0),
        facing: Math.PI,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: "ann",
        account: "ann",
        controlled: character,
    });
    const authority = requireAuthority(night.world);
    addTrait(authority, character, MagazineTrait, {
        loaded: emptyGuns,
    });
    addItem(authority, character, { item: WeaponId.Revolver, count: 1 });
    addItem(authority, character, {
        item: countedRound(WeaponId.Revolver),
        count: 24,
    });
    night.step(3);
    return { player, character };
}

/** Chooses `gun`'s counted kind as the family's round, as the ammo slot
 *  sends it, and steps: a load alone chooses nothing. */
function chooseCounted(
    night: NightScene,
    keeper: ReturnType<typeof joinKeeper>,
    gun = WeaponId.Revolver,
) {
    writeCommand(requireAuthority(night.world), keeper.player, {
        command: arms.commands.chooseRounds,
        payload: { gun, kind: countedKind },
        entity: keeper.character,
    });
    night.step(1 / 60);
}

/** Sends `count` rounds of `gun` into it, under the page's number `id`,
 *  and steps; answers the rounds the room loaded. */
function load(
    night: NightScene,
    keeper: ReturnType<typeof joinKeeper>,
    count: number,
    gun = WeaponId.Revolver,
    id = 1,
) {
    const before = readLoaded(keeper.character, gun);
    writeCommand(requireAuthority(night.world), keeper.player, {
        command: arms.commands.load,
        payload: { gun, count, id, kind: countedKind },
    });
    night.step(1 / 60);
    return readLoaded(keeper.character, gun) - before;
}

/** A shot of `gun`'s check as it lands now, as the room's rules meet it,
 *  under the page's number `id`. */
function shotCheck(
    night: NightScene,
    keeper: ReturnType<typeof joinKeeper>,
    gun = WeaponId.Revolver,
    id = 0,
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
            id,
        },
        weapon: weaponData[gun].weapon,
        landedAtSeconds: atSeconds,
        now: 0,
        atSeconds,
        tickAtSeconds: atSeconds,
    };
}

/** Six times, a revolver shot, then `waitSeconds` on a round sent again
 *  each frame until the room takes it, for at most 2 s, and fired the
 *  moment it goes in. Answers when each round went in and its sends. */
function topUpAfterShots(
    night: NightScene,
    keeper: ReturnType<typeof joinKeeper>,
    waitSeconds: number,
) {
    const rounds: { at: number; tries: number; isTaken: boolean }[] = [];
    for (let shot = 0; shot < 6; shot++) {
        ammoRule(shotCheck(night, keeper));
        night.step(waitSeconds);
        let tries = 0;
        let isTaken = false;
        while (!isTaken && tries < 120) {
            tries++;
            isTaken = load(night, keeper, 1) === 1;
        }
        rounds.push({ at: readGameSeconds(night.world), tries, isTaken });
    }
    return rounds;
}

describe("the room's magazine", () => {
    it("spends a round on each accepted shot, and refuses one from an empty gun", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        expect(ammoRule(shotCheck(night, keeper))).toMatch(/no round/);
        expect(load(night, keeper, 2)).toBe(2);
        expect(ammoRule(shotCheck(night, keeper))).toBeUndefined();
        expect(
            ammoRule(shotCheck(night, keeper, WeaponId.Revolver, 7)),
        ).toBeUndefined();
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(0);
        //  The magazine names the last shot it spent a round on, which the
        //  page reads as that shot's answer.
        expect(keeper.character.get(MagazineTrait)?.lastShot).toEqual({
            id: 7,
            landedAtSeconds: readGameSeconds(night.world),
        });
        expect(ammoRule(shotCheck(night, keeper))).toMatch(/no round/);
    });

    it("loads a round each 0.4 s from the end of a shot's 0.8 s cycle, with its slack given once", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        const item = countedRound(WeaponId.Revolver);
        //  A whole reload banked while idle: six at once, no more.
        expect(load(night, keeper, 6)).toBe(6);
        expect(load(night, keeper, 1)).toBe(0);
        //  A shot that leaves rounds restarts the timing from its cycle's
        //  end: a round at once, or 0.4 s on, is refused and takes nothing
        //  from the bag; one 1.2 s on goes in.
        ammoRule(shotCheck(night, keeper));
        expect(load(night, keeper, 1)).toBe(0);
        night.step(0.4);
        expect(load(night, keeper, 1)).toBe(0);
        expect(countItem(keeper.character, item)).toBe(18);
        night.step(0.8);
        expect(load(night, keeper, 1)).toBe(1);
        //  Four more shots leave room for four, then rounds sent each 0.2 s:
        //  the slack covers one early round, never a run of them, so half
        //  go in.
        for (let shot = 0; shot < 4; shot++) ammoRule(shotCheck(night, keeper));
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(2);
        let loaded = 0;
        for (let round = 0; round < 4; round++) {
            night.step(0.2);
            loaded += load(night, keeper, 1);
        }
        expect(loaded).toBeLessThanOrEqual(2);
    });

    it("never fires a page that tops up 0.25 s early faster than one shot each 1.2 s", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        expect(load(night, keeper, 6)).toBe(6);
        //  The page sends each round 0.95 s after its shot, the 1.2 s an
        //  honest page waits less the slack.
        const rounds = topUpAfterShots(night, keeper, 0.95);
        expect(rounds.every(({ isTaken }) => isTaken)).toBe(true);
        //  The slack lets the first round in early once; the five after it
        //  take their whole 1.2 s each, to the step's rounding, where a
        //  slack given at every shot takes 0.95 s.
        const seconds = rounds[rounds.length - 1].at - rounds[0].at;
        const gap = seconds / (rounds.length - 1);
        expect(gap).toBeGreaterThan(1.18);
        expect(gap).toBeLessThan(1.2 + 2 / 30);
    });

    it("takes each round of an honest page that fires the moment one goes in at its first send", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        expect(load(night, keeper, 6)).toBe(6);
        const rounds = topUpAfterShots(night, keeper, 1.2);
        expect(rounds.map(({ tries }) => tries)).toEqual([1, 1, 1, 1, 1, 1]);
    });

    it("takes a new rifle's clip only after its 2.25 s, and a round to top up 0.375 s after the bolt's 1.3 s", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        const authority = requireAuthority(night.world);
        addItem(authority, keeper.character, {
            item: WeaponId.Rifle,
            count: 1,
        });
        addItem(authority, keeper.character, {
            item: countedRound(WeaponId.Rifle),
            count: 20,
        });
        night.step(1 / 60);
        expect(load(night, keeper, 5, WeaponId.Rifle)).toBe(0);
        night.step(3);
        expect(load(night, keeper, 5, WeaponId.Rifle)).toBe(5);
        expect(
            ammoRule(shotCheck(night, keeper, WeaponId.Rifle)),
        ).toBeUndefined();
        expect(readLoaded(keeper.character, WeaponId.Rifle)).toBe(4);
        night.step(0.6);
        expect(load(night, keeper, 1, WeaponId.Rifle)).toBe(0);
        night.step(0.9);
        expect(load(night, keeper, 1, WeaponId.Rifle)).toBe(1);
    });

    it("replaces the blackwood refit's cylinder whole by its speedloader, 1.2 s after a shot's 0.4 s cycle, the live rounds thrown out", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        const authority = requireAuthority(night.world);
        const gun = WeaponId.BlackwoodRevolver;
        const item = countedRound(gun);
        addItem(authority, keeper.character, { item: gun, count: 1 });
        night.step(3);
        expect(load(night, keeper, 6, gun)).toBe(6);
        expect(countItem(keeper.character, item)).toBe(18);
        ammoRule(shotCheck(night, keeper, gun));
        expect(readLoaded(keeper.character, gun)).toBe(5);
        //  Inside the cycle and the speedloader's 1.2 s: refused, and
        //  nothing taken.
        night.step(1);
        expect(load(night, keeper, 6, gun)).toBe(0);
        expect(countItem(keeper.character, item)).toBe(18);
        night.step(0.6);
        load(night, keeper, 6, gun);
        expect(readLoaded(keeper.character, gun)).toBe(6);
        expect(countItem(keeper.character, item)).toBe(12);
        //  No more than a cylinder at once.
        night.step(1.2);
        expect(load(night, keeper, 7, gun)).toBe(0);
        expect(countItem(keeper.character, item)).toBe(12);
    });

    it("starts a weapon's timing again as it comes back into the bag", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        const authority = requireAuthority(night.world);
        const rifle = { item: WeaponId.Rifle, count: 1 };
        addItem(authority, keeper.character, rifle);
        addItem(authority, keeper.character, {
            item: countedRound(WeaponId.Rifle),
            count: 20,
        });
        night.step(1 / 60);
        removeItem(authority, keeper.character, rifle);
        night.step(3);
        addItem(authority, keeper.character, rifle);
        night.step(1 / 60);
        expect(load(night, keeper, 5, WeaponId.Rifle)).toBe(0);
        night.step(3);
        expect(load(night, keeper, 5, WeaponId.Rifle)).toBe(5);
    });

    it("keeps the magazine through a respawn and a reconnect", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        const item = countedRound(WeaponId.Revolver);
        expect(load(night, keeper, 3)).toBe(3);
        ammoRule(shotCheck(night, keeper));
        dealDamage(requireAuthority(night.world), keeper.character, {
            amount: 1_000,
        });
        night.step(0.1);
        expect(keeper.character.has(DownedTrait)).toBe(true);
        night.step(30);
        expect(keeper.character.has(DownedTrait)).toBe(false);
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(2);
        dropPlayer(night.world, keeper.player);
        night.step(1);
        rejoinPlayer(night.world, keeper.player);
        night.step(1 / 60);
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(2);
        expect(countItem(keeper.character, item)).toBe(21);
    });

    it("counts the magazine on the step in a game played alone too, a full cylinder refusing more", async () => {
        const night = await openNoon(false);
        const keeper = joinKeeper(night);
        const item = countedRound(WeaponId.Revolver);
        expect(load(night, keeper, 6)).toBe(6);
        expect(load(night, keeper, 1)).toBe(0);
        expect(countItem(keeper.character, item)).toBe(18);
    });

    it("records the page's number for the last load it took rounds for, in a room and alone, and none it refused", async () => {
        for (const isRoom of [true, false]) {
            const night = await openNoon(isRoom);
            const keeper = joinKeeper(night);
            const readLast = () =>
                keeper.character.get(MagazineTrait)?.lastLoad;
            const before = readGameSeconds(night.world);
            load(night, keeper, 2, WeaponId.Revolver, 4);
            const taken = readLast();
            expect(taken?.id).toBe(4);
            expect(taken?.loadedAtSeconds).toBeGreaterThanOrEqual(before);
            //  The bag holds no rifle: refused, and the record stands.
            load(night, keeper, 1, WeaponId.Rifle, 5);
            expect(readLast()).toEqual(taken);
        }
    });

    it("gives a weapon's loaded rounds back to the bag as the weapon leaves it", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        const item = countedRound(WeaponId.Revolver);
        load(night, keeper, 3);
        removeItem(requireAuthority(night.world), keeper.character, {
            item: WeaponId.Revolver,
            count: 1,
        });
        night.step(1 / 60);
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(0);
        expect(countItem(keeper.character, item)).toBe(24);
    });

    it("keeps the loaded rounds in the record, which a character made again takes back, and gives back those of a gun its bag lost", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        const item = countedRound(WeaponId.Revolver);
        chooseCounted(night, keeper);
        expect(load(night, keeper, 6)).toBe(6);
        const context = (character: typeof keeper.character) => ({
            world: night.world,
            player: keeper.player,
            target: character,
            entity: character,
            writer: requireAuthority(night.world),
        });
        const saved = magazineSave.read(context(keeper.character) as never);
        expect(saved).toEqual(chargedRevolver);
        //  A character with no record holds none.
        const absent = joinKeeper(night);
        expect(readLoaded(absent.character, WeaponId.Revolver)).toBe(0);
        expect(magazineSave.read(context(absent.character) as never)).toEqual({
            loaded: emptyGuns,
        });
        //  One made again takes the record back, with its bag's rounds.
        magazineSave.restore(context(absent.character) as never, saved);
        night.step(1 / 60);
        expect(readLoaded(absent.character, WeaponId.Revolver)).toBe(6);
        expect(countItem(absent.character, item)).toBe(24);
        //  A record of a gun the bag no longer holds gives its rounds back.
        removeItem(requireAuthority(night.world), absent.character, {
            item: WeaponId.Revolver,
            count: 1,
        });
        magazineSave.restore(context(absent.character) as never, saved);
        night.step(1 / 60);
        expect(readLoaded(absent.character, WeaponId.Revolver)).toBe(0);
        expect(countItem(absent.character, item)).toBe(30);
        //  A count above the magazine, as a later change that shrank it
        //  would leave, comes back whole: no round is lost.
        magazineSave.restore(context(keeper.character) as never, {
            loaded: { [WeaponId.Revolver]: 7 },
        });
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(7);
        //  The reload a choice asked for is never saved: a restore ends
        //  it at a new count that asks no gun, so the page reloads
        //  nothing for a choice from before the restore.
        expect(
            keeper.character.get(MagazineTrait)?.choiceReload[
                GunFamily.Revolver
            ],
        ).toEqual({ count: 2, gun: null, kind: RoundKind.Charcoal });
    });
    it("gives a long gun's charcoal rounds back as it leaves the bag, and keeps their kind and the family's choice in the record", async () => {
        const night = await openNoon();
        const keeper = joinKeeper(night);
        const authority = requireAuthority(night.world);
        const gun = WeaponId.Rifle;
        const item = countedRound(gun);
        addItem(authority, keeper.character, { item: gun, count: 1 });
        addItem(authority, keeper.character, { item, count: 5 });
        night.step(3);
        chooseCounted(night, keeper, gun);
        expect(load(night, keeper, 5, gun)).toBe(5);
        const context = {
            world: night.world,
            player: keeper.player,
            target: keeper.character,
            entity: keeper.character,
            writer: authority,
        };
        const saved = magazineSave.read(context as never);
        expect(saved).toEqual({
            loaded: { ...emptyGuns, [gun]: 5 },
            kind: { [gun]: RoundKind.Charcoal },
            selected: { [GunFamily.Rifle]: RoundKind.Charcoal },
        });
        removeItem(authority, keeper.character, { item: gun, count: 1 });
        night.step(1 / 60);
        expect(countItem(keeper.character, item)).toBe(5);
        expect(readLoaded(keeper.character, gun)).toBe(0);
        magazineSave.restore(context as never, saved);
        expect(readLoaded(keeper.character, gun)).toBe(5);
        expect(readLoadedKind(keeper.character, gun)).toBe(RoundKind.Charcoal);
    });
});

/** Fires `gun` once alone from `keeper`, sent as the player's page sends
 *  it, and steps; answers the command's result. */
function fireAlone(
    night: NightScene,
    keeper: ReturnType<typeof joinKeeper>,
    gun = WeaponId.Revolver,
) {
    const id = sendShotAlone(night, keeper, gun);
    night.step(1 / 60);
    return findCommandResult(night.world, keeper.player, id);
}

/** Queues a shot of `gun` alone from `keeper` for the next step, aimed and
 *  resolved as Last Light's trigger sends it; answers its request id. */
function sendShotAlone(
    night: NightScene,
    keeper: ReturnType<typeof joinKeeper>,
    gun = WeaponId.Revolver,
) {
    return writeCommand(requireAuthority(night.world), keeper.player, {
        command: weapons.commands.fire,
        payload: {
            weapon: gun,
            from: new Vector3(0, 1.4, -0.3),
            toward: new Vector3(0, 0, -1),
            throughCrosshair: false,
            resolved: true,
        },
        entity: keeper.character,
    });
}

describe("the magazine in a game played alone", () => {
    /** A keeper alone with the revolver in hand. */
    async function armAlone() {
        const night = await openNoon(false);
        const keeper = joinKeeper(night);
        selectGun(night.world, keeper, WeaponId.Revolver);
        night.step(1 / 60);
        return { night, keeper };
    }

    it("fires the revolver with rounds and refuses it empty, by the ammo rule", async () => {
        const { night, keeper } = await armAlone();
        expect(fireAlone(night, keeper)).toMatchObject({
            status: CommandStatus.Refused,
            reason: FireRefusal.RuleRefused,
            detail: "ammo",
        });
        expect(load(night, keeper, 2)).toBe(2);
        expect(fireAlone(night, keeper)?.status).toBe(CommandStatus.Accepted);
        expect(fireAlone(night, keeper)?.status).toBe(CommandStatus.Accepted);
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(0);
        expect(fireAlone(night, keeper)?.status).toBe(CommandStatus.Refused);
    });

    it("meets a shot sent in a load's own step with the magazine as it stood before the load, whichever was sent first", async () => {
        for (const isShotFirst of [true, false]) {
            const { night, keeper } = await armAlone();
            const loadOrder = () =>
                writeCommand(requireAuthority(night.world), keeper.player, {
                    command: arms.commands.load,
                    payload: {
                        gun: WeaponId.Revolver,
                        count: 1,
                        id: 1,
                        kind: RoundKind.Charcoal,
                    },
                });
            if (!isShotFirst) loadOrder();
            const shot = sendShotAlone(night, keeper);
            if (isShotFirst) loadOrder();
            night.step(1 / 60);

            expect(
                findCommandResult(night.world, keeper.player, shot)?.status,
                `shot sent first: ${isShotFirst}`,
            ).toBe(CommandStatus.Refused);
            expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(1);
        }
    });

    it("replaces the blackwood refit's cylinder by its speedloader after a shot, as in a room", async () => {
        const night = await openNoon(false);
        const keeper = joinKeeper(night);
        const authority = requireAuthority(night.world);
        const gun = WeaponId.BlackwoodRevolver;
        const item = countedRound(gun);
        addItem(authority, keeper.character, { item: gun, count: 1 });
        selectGun(night.world, keeper, gun);
        night.step(3);
        expect(load(night, keeper, 6, gun)).toBe(6);
        expect(fireAlone(night, keeper, gun)?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(readLoaded(keeper.character, gun)).toBe(5);
        load(night, keeper, 6, gun);
        expect(readLoaded(keeper.character, gun)).toBe(6);
        expect(countItem(keeper.character, item)).toBe(12);
    });

    it("gives a gun's loaded rounds back as it leaves the bag, and keeps them through a restart's record", async () => {
        const { night, keeper } = await armAlone();
        const item = countedRound(WeaponId.Revolver);
        chooseCounted(night, keeper);
        expect(load(night, keeper, 6)).toBe(6);
        const context = {
            world: night.world,
            player: keeper.player,
            target: keeper.character,
            entity: keeper.character,
            writer: requireAuthority(night.world),
        };
        //  A restart keeps the loaded rounds the bag no longer holds.
        expect(magazineSave.read(context as never)).toEqual(chargedRevolver);
        removeItem(requireAuthority(night.world), keeper.character, {
            item: WeaponId.Revolver,
            count: 1,
        });
        night.step(1 / 60);
        expect(readLoaded(keeper.character, WeaponId.Revolver)).toBe(0);
        expect(countItem(keeper.character, item)).toBe(24);
    });
});
