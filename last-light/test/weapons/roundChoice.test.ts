// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    addTrait,
    CommandRefusal,
    CommandStatus,
    control,
    findCommandResult,
    releaseControl,
    HealthTrait,
    requireAuthority,
    setTrait,
    Simulation,
    writeCommand,
} from "@spawnite/engine/core";
import {
    addPlayer,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { addItem, removeItem } from "@spawnite/engine/inventory";
import {
    GunFamily,
    GunRefusal,
    readRoundItem,
    RoundKind,
    WeaponId,
    weaponIds,
} from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import {
    MagazineTrait,
    readLoadedKind,
    readSelectedKind,
} from "../../src/weapons/rules";
import { openNight, type NightScene } from "../night/scene";

//  The game's default, set here so that our runners scale it too.
vi.setConfig({ testTimeout: 30_000 });

//  The ammo slot's choice in the room: the player asks for a round kind
//  for a gun, and the room writes it as the kind that gun's family loads
//  next, where the gun is held and the kind is plain, in the bag or loaded.

const noon = 300;
const emptyGuns = Object.fromEntries(weaponIds.map((gun) => [gun, 0]));
const charcoal = readRoundItem(WeaponId.Revolver, RoundKind.Charcoal) ?? "";

function openNoon(isRoom: boolean) {
    return openNight({
        second: noon,
        lanterns: [[80, 80]],
        role: isRoom ? WorldRole.Room : undefined,
    });
}

/** A keeper with the revolver, and `rounds` of its charcoal rounds. */
function joinKeeper(night: NightScene, rounds: number) {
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
    addTrait(authority, character, MagazineTrait, { loaded: emptyGuns });
    addItem(authority, character, { item: WeaponId.Revolver, count: 1 });
    if (rounds > 0)
        addItem(authority, character, { item: charcoal, count: rounds });
    night.step(3);
    return { player, character };
}

/** Asks for `kind` for `gun` from `keeper`, steps, and answers the
 *  room's result. */
function choose(
    night: NightScene,
    keeper: ReturnType<typeof joinKeeper>,
    kind: RoundKind,
    gun = WeaponId.Revolver,
) {
    const id = writeCommand(requireAuthority(night.world), keeper.player, {
        command: arms.commands.chooseRounds,
        payload: { gun, kind },
        entity: keeper.character,
    });
    night.step(1 / 60);
    return findCommandResult(night.world, keeper.player, id);
}

/** How many choices the room accepted for `keeper`'s revolver family. */
const readCount = (keeper: ReturnType<typeof joinKeeper>) =>
    keeper.character.get(MagazineTrait)?.choiceReload[GunFamily.Revolver]
        ?.count ?? 0;

describe("the room's choice of a gun's rounds", () => {
    it("chooses a kind the bag holds as the family's next, in a room and alone", async () => {
        for (const isRoom of [true, false]) {
            const night = await openNoon(isRoom);
            const keeper = joinKeeper(night, 6);
            expect(choose(night, keeper, RoundKind.Charcoal)?.status).toBe(
                CommandStatus.Accepted,
            );
            expect(readSelectedKind(keeper.character, WeaponId.Revolver)).toBe(
                RoundKind.Charcoal,
            );
            expect(
                keeper.character.get(MagazineTrait)?.selected[
                    GunFamily.Revolver
                ],
            ).toBe(RoundKind.Charcoal);
            expect(readCount(keeper)).toBe(1);
            //  Plain never runs out, so it is always a choice.
            expect(choose(night, keeper, RoundKind.Plain)?.status).toBe(
                CommandStatus.Accepted,
            );
            expect(readSelectedKind(keeper.character, WeaponId.Revolver)).toBe(
                RoundKind.Plain,
            );
            //  Each accepted choice counts, the kind already chosen too,
            //  which the player's page reloads on.
            expect(choose(night, keeper, RoundKind.Plain)?.status).toBe(
                CommandStatus.Accepted,
            );
            expect(readCount(keeper)).toBe(3);
            //  The reload it asks for names the gun the choice was for.
            expect(
                keeper.character.get(MagazineTrait)?.choiceReload[
                    GunFamily.Revolver
                ],
            ).toEqual({
                count: 3,
                gun: WeaponId.Revolver,
                kind: RoundKind.Plain,
            });
        }
    });

    it("refuses a kind with none in the bag or the gun, and a gun the bag does not hold", async () => {
        const night = await openNoon(true);
        const keeper = joinKeeper(night, 0);
        expect(choose(night, keeper, RoundKind.Charcoal)).toMatchObject({
            status: CommandStatus.Refused,
            reason: GunRefusal.NoRounds,
        });
        expect(
            choose(night, keeper, RoundKind.Plain, WeaponId.Rifle),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: GunRefusal.NotHeld,
        });
        expect(readSelectedKind(keeper.character, WeaponId.Revolver)).toBe(
            RoundKind.Plain,
        );
        expect(readCount(keeper)).toBe(0);
    });

    it("refuses a choice that arrives for a character the player no longer controls, and chooses nothing for the one that took its place", async () => {
        const night = await openNoon(true);
        const keeper = joinKeeper(night, 6);
        const authority = requireAuthority(night.world);
        //  The first character leaves the player's control and another
        //  takes it, as a respawn hands it over; the change commits as the
        //  tick ends.
        const next = spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: Math.PI,
            health: HealthTrait.schema,
        });
        addTrait(authority, next, MagazineTrait, { loaded: emptyGuns });
        addItem(authority, next, { item: WeaponId.Revolver, count: 1 });
        addItem(authority, next, { item: charcoal, count: 6 });
        releaseControl(authority, keeper.character);
        control(authority, keeper.player, next, {
            simulation: Simulation.Server,
        });
        night.step(1 / 60);
        //  A choice the page sent for the first character arrives late.
        const id = writeCommand(authority, keeper.player, {
            command: arms.commands.chooseRounds,
            payload: { gun: WeaponId.Revolver, kind: RoundKind.Charcoal },
            entity: keeper.character,
        });
        night.step(1 / 60);
        expect(findCommandResult(night.world, keeper.player, id)).toMatchObject(
            {
                status: CommandStatus.Refused,
                reason: CommandRefusal.NotControlled,
            },
        );
        expect(readSelectedKind(next, WeaponId.Revolver)).toBe(RoundKind.Plain);
        expect(
            next.get(MagazineTrait)?.choiceReload[GunFamily.Revolver],
        ).toBeUndefined();
    });

    it("ends the reload a choice asked for once its gun leaves the bag, though it comes back before the page looks", async () => {
        const night = await openNoon(true);
        const keeper = joinKeeper(night, 6);
        const authority = requireAuthority(night.world);
        expect(choose(night, keeper, RoundKind.Charcoal)?.status).toBe(
            CommandStatus.Accepted,
        );
        removeItem(authority, keeper.character, {
            item: WeaponId.Revolver,
            count: 1,
        });
        night.step(1 / 60);
        addItem(authority, keeper.character, {
            item: WeaponId.Revolver,
            count: 1,
        });
        night.step(1 / 60);
        expect(
            keeper.character.get(MagazineTrait)?.choiceReload[
                GunFamily.Revolver
            ],
        ).toEqual({ count: 2, gun: null, kind: RoundKind.Charcoal });
        //  The choice itself stays.
        expect(readSelectedKind(keeper.character, WeaponId.Revolver)).toBe(
            RoundKind.Charcoal,
        );
    });

    it("chooses the kind loaded in the gun with none left in the bag", async () => {
        const night = await openNoon(true);
        const keeper = joinKeeper(night, 0);
        setTrait(
            requireAuthority(night.world),
            keeper.character,
            MagazineTrait,
            {
                loaded: { ...emptyGuns, [WeaponId.Revolver]: 3 },
                kind: { [WeaponId.Revolver]: RoundKind.Charcoal },
            },
        );
        night.step(1 / 60);
        expect(choose(night, keeper, RoundKind.Charcoal)?.status).toBe(
            CommandStatus.Accepted,
        );
    });

    it.each([
        {
            case: "a reload from empty begun before the choice",
            loaded: 0,
            loadedKind: RoundKind.Plain,
            rounds: 6,
            loads: RoundKind.Plain,
        },
        {
            case: "a reload of the kind loaded running on",
            loaded: 2,
            loadedKind: RoundKind.Plain,
            rounds: 6,
            loads: RoundKind.Plain,
        },
        {
            case: "a load over another kind",
            loaded: 2,
            loadedKind: RoundKind.Charcoal,
            rounds: 6,
            loads: RoundKind.Plain,
        },
        {
            case: "the chosen kind run out, plain loaded in its place",
            loaded: 0,
            loadedKind: RoundKind.Charcoal,
            rounds: 0,
            loads: RoundKind.Plain,
        },
    ])(
        "keeps the choice through $case: a load chooses nothing",
        async ({ loaded, loadedKind, rounds, loads }) => {
            const night = await openNoon(false);
            const keeper = joinKeeper(night, rounds);
            setTrait(
                requireAuthority(night.world),
                keeper.character,
                MagazineTrait,
                {
                    loaded: { ...emptyGuns, [WeaponId.Revolver]: loaded },
                    kind: { [WeaponId.Revolver]: loadedKind },
                    selected: { [GunFamily.Revolver]: RoundKind.Charcoal },
                },
            );
            night.step(1 / 60);
            const sent = writeCommand(
                requireAuthority(night.world),
                keeper.player,
                {
                    command: arms.commands.load,
                    payload: {
                        gun: WeaponId.Revolver,
                        count: 1,
                        id: 1,
                        kind: loads,
                    },
                },
            );
            night.step(1 / 60);
            expect(
                findCommandResult(night.world, keeper.player, sent)?.status,
            ).toBe(CommandStatus.Accepted);
            expect(readLoadedKind(keeper.character, WeaponId.Revolver)).toBe(
                loads,
            );
            expect(readSelectedKind(keeper.character, WeaponId.Revolver)).toBe(
                RoundKind.Charcoal,
            );
            expect(readCount(keeper)).toBe(0);
        },
    );
});
